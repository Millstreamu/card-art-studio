// ---------- storage: IndexedDB on this device, mirrored to the artifact's private per-user store when available ----------
const Local = {
  db: null,
  open() { if (this.db) return this.db; this.db = new Promise((res, rej) => { try { const r = indexedDB.open('quercus-studio', 1); r.onupgradeneeded = () => { r.result.createObjectStore('meta'); r.result.createObjectStore('data'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); } catch (e) { rej(e); } }); return this.db; },
  async tx(store, mode, fn) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction(store, mode); const s = t.objectStore(store); const r = fn(s); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); },
  async list() { try { const d = await this.open(); return await new Promise((res) => { const out = []; const c = d.transaction('meta').objectStore('meta').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out.push(cur.value); cur.continue(); } else res(out); }; c.onerror = () => res([]); }); } catch (e) { return []; } },
  async load(id) { try { const s = await this.tx('data', 'readonly', (s) => s.get(id)); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
  async save(meta, json) { try { await this.tx('data', 'readwrite', (s) => s.put(json, meta.id)); await this.tx('meta', 'readwrite', (s) => s.put(meta, meta.id)); return true; } catch (e) { return false; } },
  async remove(id) { try { await this.tx('data', 'readwrite', (s) => s.delete(id)); await this.tx('meta', 'readwrite', (s) => s.delete(id)); } catch (e) { } },
};
const CHUNK = 180000;
const Cloud = {
  db: null, uid: null, ok: false,
  col() { return this.db.doc('data/users/' + this.uid + '/studio').collection('drawings'); },
  async list() { const snap = await this.col().get(); return snap.docs.filter(d => d.exists).map(d => ({ id: d.id, ...d.data() })); },
  async load(id) {
    const m = await this.col().doc(id).get(); if (!m.exists) return null; const meta = m.data(); let s = '';
    for (let i = 0; i < meta.parts; i++) { const p = await this.col().doc(id).collection('parts').doc(String(i)).get(); if (!p.exists) return null; s += p.data().d; }
    return JSON.parse(s);
  },
  async save(meta, json) {
    const ref = this.col().doc(meta.id); const n = Math.ceil(json.length / CHUNK) || 1;
    for (let i = 0; i < n; i++) await ref.collection('parts').doc(String(i)).set({ d: json.slice(i * CHUNK, (i + 1) * CHUNK) });
    const prev = this.parts[meta.id] || 0;
    await ref.set({ ...meta, parts: n });
    for (let i = n; i < prev; i++) await ref.collection('parts').doc(String(i)).delete();
    this.parts[meta.id] = n;
  },
  parts: {},
  async remove(id) { const ref = this.col().doc(id); const m = await ref.get(); const n = m.exists ? m.data().parts || 0 : 0; await ref.delete(); for (let i = 0; i < n; i++) await ref.collection('parts').doc(String(i)).delete(); },
};
let downloads = null;
let lastLocal = '', lastCloud = '', cloudNote = '';

function docMeta(thumb) { return { id: doc.id, name: doc.name, w: doc.w, h: doc.h, created: doc.created, updated: doc.updated, thumb, v: 1 }; }
async function saveNow() {
  if (!doc) return; const json = JSON.stringify(serializeDoc());
  if (json === lastLocal && (!Cloud.ok || json === lastCloud)) return;
  const meta = docMeta(thumbDataURL());
  if (json !== lastLocal && await Local.save(meta, json)) lastLocal = json;
  store('current', doc.id);
  if (Cloud.ok && json !== lastCloud) {
    try { await Cloud.save(meta, json); lastCloud = json; cloudNote = ''; }
    catch (e) { cloudNote = e && e.code === 'quota_exceeded' ? 'Cloud storage is full. Delete old drawings or export project files.' : 'Couldn’t sync to your account just now. Saved on this device.'; if (e && e.code === 'invalid_argument') Cloud.ok = false; }
  }
}
const scheduleSave = debounce(saveNow, 1500);
window.addEventListener('pagehide', () => { saveNow(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });

async function listAll() {
  const local = await Local.list(); const map = new Map(local.map(m => [m.id, { ...m, where: 'local' }]));
  if (Cloud.ok) { try { for (const m of await Cloud.list()) { const l = map.get(m.id); if (!l || (m.updated || 0) >= (l.updated || 0)) map.set(m.id, { ...m, where: 'cloud' }); Cloud.parts[m.id] = m.parts; } } catch (e) { } }
  return [...map.values()].sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
async function loadById(id, hint) {
  let o = null;
  if (hint === 'cloud' && Cloud.ok) { try { o = await Cloud.load(id); } catch (e) { } }
  if (!o) o = await Local.load(id);
  if (!o && Cloud.ok) { try { o = await Cloud.load(id); } catch (e) { } }
  return o;
}
function openDoc(d, fresh) {
  doc = d; activeLayerId = doc.layers[doc.layers.length - 1].id; undoStack.length = redoStack.length = 0; sel.clear(); selXf = null; live = null; pe = null; closePops();
  thumbMap.clear(); TOOLS.poly.reset();
  const j = JSON.stringify(serializeDoc()); lastLocal = fresh ? '' : j; lastCloud = fresh ? '' : j;
  $('#docName').value = doc.name; setSym(doc.sym.mode); renderLayers(); fitView();
  $('#btnUndo').disabled = true; $('#btnRedo').disabled = true; if (currentTool === 'select') buildOptions(); syncSnapBtn(); vertCache.key = null;
  if (fresh) scheduleSave();
  store('current', doc.id);
}

// ---------- sample artwork so the studio opens with something to look at ----------
function sampleDoc() {
  const d = newDoc(PRESETS[3], { name: 'Sample: Frost Shard' }); d.guideShade = 0.35;
  const P = (pts, fill, extra = {}) => ({ id: uid(), t: 'path', sub: [{ p: pts, c: true, s: false }], fill, op: 1, ...extra });
  const badge = d.layers[0]; badge.name = 'Badge';
  badge.items.push(P([300, 36, 564, 216, 564, 684, 300, 864, 36, 684, 36, 216], '#e9eef3'), P([300, 62, 540, 228, 540, 672, 300, 838, 60, 672, 60, 228], '#1f3a55'),
    P([300, 520, 540, 600, 540, 672, 300, 838, 60, 672, 60, 600], '#14273a'), P([300, 112, 492, 250, 492, 420, 300, 300, 108, 420, 108, 250], '#2d5274'));
  const crystal = newLayer('Crystal'); const g = uid();
  crystal.items.push(P([300, 168, 300, 742, 196, 440], '#a3dbef'), P([300, 168, 404, 440, 300, 742], '#5591b8'), P([300, 168, 336, 330, 300, 470, 268, 330], '#d4f2fa'),
    P([190, 320, 232, 470, 176, 610, 128, 468], '#76b7d8', { gid: g }), P([410, 320, 472, 468, 424, 610, 368, 470], '#3f6f95', { gid: g }));
  const fx = newLayer('Sparkles');
  for (const [x, y, r] of [[438, 236, 30], [160, 262, 20], [452, 640, 16]]) fx.items.push({ id: uid(), t: 'path', sub: [starSub(x, y, r, r, 4, 0.22)], fill: '#ffffff', op: 1 });
  fx.items.push({ id: uid(), t: 'stroke', pts: [244, 560, 1.5, 262, 600, 4, 282, 640, 5, 300, 680, 1.5], fill: '#d4f2fa', op: 0.9 });
  d.layers = [badge, crystal, fx]; d.sym.mode = 'off';
  return d;
}

// ---------- gallery ----------
async function openGallery() {
  await saveNow();
  const D = dialog('Gallery'); const grid = el('div', { class: 'gallery' }); D.body.append(grid);
  const nc = el('button', { class: 'gcard newcard', html: icon('plus') + '<span>New drawing</span>' }); nc.onclick = () => { D.close(); newDrawingDialog(); }; grid.append(nc);
  grid.append(el('p', { class: 'note', text: 'Loading drawings…' }));
  const items = await listAll(); grid.lastChild.remove();
  for (const m of items) {
    const card = el('div', { class: 'gcard' + (doc && m.id === doc.id ? ' current' : '') });
    const open = el('button', { class: 'th', title: 'Open ' + (m.name || 'Untitled') }); if (m.thumb && m.thumb.startsWith('data:image/')) open.append(el('img', { src: m.thumb, alt: '' }));
    open.onclick = async () => { if (doc && m.id === doc.id) return D.close(); const o = await loadById(m.id, m.where); if (!o) return toast('That drawing couldn’t be opened'); D.close(); openDoc(deserializeDoc(o)); };
    const when = new Date(m.updated || Date.now()).toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const meta = el('div', { class: 'meta' }, el('b', { text: m.name || 'Untitled' }), el('small', { text: `${m.w} × ${m.h} · ${when}` }));
    const tools = el('div', { class: 'gtools' });
    const dup = el('button', { class: 'tb', title: 'Duplicate', html: icon('dup') }); dup.onclick = async () => { const o = await loadById(m.id, m.where); if (!o) return; const n = deserializeDoc(o); n.id = uid(); n.name = (n.name || 'Untitled') + ' copy'; n.created = n.updated = Date.now(); D.close(); openDoc(n, true); await saveNow(); openGallery(); };
    const del = el('button', { class: 'tb', title: 'Delete', html: icon('trash') }); del.onclick = () => confirmDlg('Delete drawing', `Delete “${m.name || 'Untitled'}”? This can’t be undone.`, 'Delete', async () => { await Local.remove(m.id); if (Cloud.ok) { try { await Cloud.remove(m.id); } catch (e) { } } if (doc && m.id === doc.id) { const rest = (await listAll()).filter(x => x.id !== m.id); const o = rest.length ? await loadById(rest[0].id, rest[0].where) : null; openDoc(o ? deserializeDoc(o) : newDoc(), !o); } D.close(); openGallery(); });
    tools.append(dup, el('span', { class: 'spacer' }), del);
    card.append(open, meta, tools); grid.append(card);
  }
  D.body.append(el('p', { class: 'note', text: (Cloud.ok ? 'Drawings save automatically to your account, so they follow you between devices. ' : 'Drawings save automatically in this browser. Export a project file to keep a copy elsewhere. ') + cloudNote }));
  D.foot.append(oBtn('Back up all drawings', 'dup', backupAll), oBtn('Import file', 'export', () => $('#fileProj').click()));
  D.body.append(el('p', { class: 'note', text: 'Import file opens a project, a backup, or an SVG as a new drawing with editable shapes.' }));
}
$('#btnGallery').onclick = openGallery;

function newDrawingDialog() {
  const D = dialog('New drawing'); let pick = PRESETS[0], bg = '#ffffff';
  const name = el('input', { type: 'text', value: 'Untitled', id: 'newName' }); D.body.append(el('label', { class: 'field' }, el('span', { text: 'Name' }), name));
  const grid = el('div', { class: 'presets' }); const W = el('input', { type: 'number', min: 64, max: 4096, value: pick.w, id: 'newW' }), H = el('input', { type: 'number', min: 64, max: 4096, value: pick.h, id: 'newH' });
  const draw = () => { grid.innerHTML = ''; for (const p of PRESETS) { const k = 54 / Math.max(p.w, p.h); const b = el('button', { class: 'preset' + (p === pick ? ' on' : '') }, el('div', { class: 'shape', style: `width:${p.w * k}px;height:${p.h * k}px;${p.guide === 'hex' ? 'clip-path:polygon(50% 0,100% 24%,100% 76%,50% 100%,0 76%,0 24%)' : p.guide === 'circle' ? 'border-radius:50%' : ''}` }), el('b', { text: p.name }), el('small', { text: `${p.w} × ${p.h} · ${p.note}` })); b.onclick = () => { pick = p; W.value = p.w; H.value = p.h; draw(); }; grid.append(b); } };
  draw(); D.body.append(el('div', { class: 'field' }, el('span', { text: 'Size' }), grid));
  D.body.append(el('div', { class: 'row', style: 'display:flex;gap:10px' }, el('label', { class: 'field', style: 'flex:1' }, el('span', { text: 'Width px' }), W), el('label', { class: 'field', style: 'flex:1' }, el('span', { text: 'Height px' }), H)));
  const bgRow = el('div', { class: 'seg' }); const drawBg = () => { bgRow.innerHTML = ''; for (const [c, n] of [['#ffffff', 'White'], ['#f4efe4', 'Parchment'], [null, 'Transparent']]) { const b = el('button', { class: bg === c ? 'on' : '', text: n }); b.onclick = () => { bg = c; drawBg(); }; bgRow.append(b); } }; drawBg();
  D.body.append(el('div', { class: 'field' }, el('span', { text: 'Background' }), bgRow));
  D.foot.append(oBtn('Cancel', null, D.close), oBtn('Create', 'check', async () => {
    const w = clamp(Math.round(+W.value) || pick.w, 64, 4096), h = clamp(Math.round(+H.value) || pick.h, 64, 4096);
    await saveNow(); D.close(); openDoc(newDoc(pick, { w, h, name: name.value.trim() || 'Untitled', bg }), true); scheduleSave();
  }, 'primary'));
}

// ---------- export ----------
const slug = (s) => (s || 'card-art').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card-art';
const inClaude = !!(window.claude && window.claude.use);
async function offerFile(filename, data, fallback) {
  if (downloads) {
    try { await downloads.save({ filename, data }); toast('Saved ' + filename); return; }
    catch (e) { if (e && e.code === 'declined') return toast('Save cancelled'); if (e && e.code === 'rate_limited') return toast('A save is already waiting for you'); }
  }
  if (!inClaude) { // installed / GitHub Pages copy: share sheet on iPad (Save Image, Save to Files), plain download elsewhere
    const file = new File([data], filename, { type: data.type || 'application/octet-stream' });
    if (navigator.maxTouchPoints > 1 && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { const a = el('a', { href: URL.createObjectURL(data), download: filename }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Saved ' + filename); return; } catch (e) { }
  }
  fallback();
}
// Files are prepared while the dialog is open, so the Save tap can hand them over straight away.
let prepared = null, prepSeq = 0;
async function prepareExport(o) {
  const seq = ++prepSeq; prepared = null; const base = slug(doc.name); let f;
  if (o.fmt === 'png') {
    const px = exportPx(o), { blob, canvas } = await renderPNGBlob(px ? 1 : o.scale, { ...o, ...(px || {}) });
    f = { name: base + (px ? `-${canvas.width}x${canvas.height}` : '') + '.png', data: blob, canvas };
  }
  else if (o.fmt === 'svg') { const svg = buildSVG(o); f = { name: base + '.svg', data: new Blob([svg], { type: 'image/svg+xml' }), text: svg, kind: 'SVG' }; }
  else { const j = JSON.stringify(serializeDoc()); f = { name: base + '.json', data: new Blob([j], { type: 'application/json' }), text: j, kind: 'Project file' }; }
  if (seq === prepSeq) prepared = f; return f;
}
// Exact pixel size for PNG export: {width, height, crop}. Remembered per drawing.
function exportPx(o) {
  if (o.scale !== 'px') return null; const p = (o.px && o.px[doc.id]) || { w: doc.w, h: doc.h, crop: false };
  const w = clamp(Math.round(p.w) || doc.w, 8, 8192), h = p.crop ? clamp(Math.round(p.h) || doc.h, 8, 8192) : Math.max(1, Math.round(w * doc.h / doc.w));
  return { width: w, height: h, crop: !!p.crop };
}
function exportDialog() {
  const D = dialog('Export'); const o = store('export') || { fmt: 'png', scale: 2, bg: true, mask: false }; if (typeof o.px !== 'object' || !o.px) o.px = {};
  const body = el('div', { style: 'display:flex;flex-direction:column;gap:14px' }); D.body.append(body);
  const draw = () => {
    body.innerHTML = ''; store('export', o); prepareExport(o);
    body.append(oSeg('Format', [['png', 'PNG image'], ['svg', 'SVG vector'], ['json', 'Project file']], o.fmt, (v) => { o.fmt = v; draw(); }));
    if (o.fmt === 'png') {
      body.append(oSeg('Size', [[1, `1× · ${doc.w}×${doc.h}`], [2, `2× · ${doc.w * 2}×${doc.h * 2}`], [4, `4×`], ['px', 'Exact size']], o.scale, (v) => { o.scale = v; draw(); }));
      if (o.scale === 'px') {
        const cur = exportPx(o), save = (p) => { o.px[doc.id] = { ...cur, w: cur.width, h: cur.height, ...p }; store('export', o); prepareExport(o); };
        const Wi = el('input', { type: 'number', min: 8, max: 8192, value: cur.width }), Hi = el('input', { type: 'number', min: 8, max: 8192, value: cur.height });
        Wi.oninput = () => { if (!cur.crop) Hi.value = Math.round(+Wi.value * doc.h / doc.w); }; Hi.oninput = () => { if (!cur.crop) Wi.value = Math.round(+Hi.value * doc.w / doc.h); };
        Wi.onchange = Hi.onchange = () => { save({ w: +Wi.value, h: +Hi.value }); draw(); };
        const row = el('div', { style: 'display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap' }, el('label', { class: 'field', style: 'width:110px' }, el('span', { text: 'Width px' }), Wi), el('label', { class: 'field', style: 'width:110px' }, el('span', { text: 'Height px' }), Hi));
        row.append(oChkX('Fill exactly (crops edges)', cur.crop, (v) => { save({ crop: v, h: v ? cur.height : Math.round(cur.width * doc.h / doc.w) }); draw(); }));
        body.append(row);
        const quick = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' });
        for (const [lab, w, h] of [['BoosterPack art 688 × 528', 688, 528], ['Ability icon 96', 96, 96], ['Icon @2x 192', 192, 192], ['Icon 512', 512, 512]]) {
          const same = Math.abs(w / h - doc.w / doc.h) < 0.012; const b = el('button', { class: 'chk' + (cur.width === w && cur.height === h ? ' on' : ''), text: lab }); b.onclick = () => { save({ w, h, crop: !same }); draw(); }; quick.append(b);
        }
        body.append(quick);
      }
    }
    if (o.fmt !== 'json') {
      const row = el('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' });
      if (doc.bg) row.append(oChkX('Include background', o.bg, (v) => { o.bg = v; draw(); }));
      if (doc.guide !== 'none') row.append(oChkX('Crop to ' + GUIDES.find(g => g.id === doc.guide).name.toLowerCase(), o.mask, (v) => { o.mask = v; draw(); }));
      body.append(row);
    }
    body.append(el('p', { class: 'note', text: o.fmt === 'png' ? (o.scale === 'px' && exportPx(o).crop ? 'The drawing is scaled to cover the size and centred, so its edges are trimmed to fit. ' : '') + 'Reference layers are left out. Without a background the PNG keeps transparency, ready to drop into a card frame.' : o.fmt === 'svg' ? 'Clean vector paths, one group per layer. Opens in Figma, Illustrator, Inkscape and Affinity.' : 'Keeps every layer and shape so you can carry on editing. Open it later from Gallery → Import project file.' }));
  };
  draw();
  D.foot.append(oBtn('Cancel', null, D.close), oBtn('Save file', 'export', async () => {
    const f = prepared || await prepareExport(o); D.close();
    await offerFile(f.name, f.data, () => f.canvas ? showImage(f.canvas.toDataURL('image/png')) : showText(f.kind, f.text));
  }, 'primary'));
}
// Back up every drawing as one file (also how you move drawings between the claude.ai copy and an installed copy)
async function backupAll() {
  await saveNow(); const drawings = []; for (const m of await listAll()) { const o = await loadById(m.id, m.where); if (o) drawings.push(o); }
  const j = JSON.stringify({ kind: 'quercus-studio-backup', v: 1, made: Date.now(), drawings });
  await offerFile('quercus-studio-backup-' + new Date().toISOString().slice(0, 10) + '.json', new Blob([j], { type: 'application/json' }), () => showText('Backup', j));
}
async function importDrawings(list) {
  const prev = doc; let n = 0;
  for (const o of list) {
    try { const d = deserializeDoc(o); doc = d; const json = JSON.stringify(serializeDoc(d)); const meta = docMeta(thumbDataURL()); doc = prev; await Local.save(meta, json); if (Cloud.ok) { try { await Cloud.save(meta, json); } catch (e) { } } n++; } catch (e) { doc = prev; }
  }
  doc = prev; return n;
}
function oChkX(label, val, on) { const b = el('button', { class: 'chk' + (val ? ' on' : ''), text: label }); b.onclick = () => on(!val); return b; }
function showImage(url) {
  const D = dialog('Your image'); D.body.append(el('img', { class: 'preview-img', src: url, alt: doc.name }), el('p', { class: 'note', text: 'Touch and hold the image, then choose Save to Photos or Copy.' }));
  D.foot.append(oBtn('Done', null, D.close, 'primary'));
}
function showText(kind, text) {
  const D = dialog(kind); const ta = el('textarea', { class: 'code', readonly: true }); ta.value = text.length > 400000 ? text.slice(0, 400000) + '…' : text;
  D.body.append(el('p', { class: 'note', text: 'Saving files isn’t available here, so copy this instead and paste it into a file.' }), ta);
  D.foot.append(oBtn('Copy', 'dup', async () => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (e) { ta.focus(); ta.select(); toast('Selected. Use Copy from the menu'); } }), oBtn('Done', null, D.close, 'primary'));
}
$('#btnExport').onclick = exportDialog;

// ---------- imports ----------
$('#btnRef').onclick = () => $('#fileRef').click();
const isSVGFile = (f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);
const baseName = (f) => f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Imported';
// Shapes from an SVG go into new layers above the active one, centred, scaled down if they don't fit
function importSVGInto(text, name) {
  let r; try { r = parseSVGShapes(text); } catch (e) { toast('That SVG couldn’t be read'); return 0; }
  if (!r.groups.length) { toast('No shapes found in that SVG'); return 0; }
  const k = Math.min(1, doc.w / r.w, doc.h / r.h), m = [k, 0, 0, k, r2((doc.w - r.w * k) / 2), r2((doc.h - r.h * k) / 2)];
  pushUndo(); let at = layerIndex(activeLayerId) + 1, last = null, count = 0;
  for (const g of r.groups) { const L = newLayer(r.groups.length > 1 ? g.name : name); L.items = g.items.map(it => isIdentity(m) ? it : transformItem(it, m)); count += L.items.length; doc.layers.splice(at++, 0, L); last = L; }
  activeLayerId = last.id; changed();
  toast(`Imported ${count} shape${count === 1 ? '' : 's'}` + (r.skipped ? ` · skipped ${r.skipped} text element${r.skipped === 1 ? '' : 's'} (convert text to outlines first)` : ''));
  return count;
}
function docFromSVG(text, name) {
  const r = parseSVGShapes(text); if (!r.groups.length) throw new Error('empty');
  const k = Math.min(1, 4096 / r.w, 4096 / r.h), w = clamp(Math.round(r.w * k), 64, 4096), h = clamp(Math.round(r.h * k), 64, 4096);
  const d = newDoc({ w, h }, { name, bg: null }); const m = [w / r.w, 0, 0, h / r.h, 0, 0];
  d.layers = r.groups.map(g => { const L = newLayer(r.groups.length > 1 ? g.name : name); L.items = g.items.map(it => isIdentity(m) ? it : transformItem(it, m)); return L; });
  return d;
}
$('#fileRef').addEventListener('change', (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (isSVGFile(f)) {
    const D = dialog('Import SVG', 'small'); D.body.append(el('p', { class: 'note', text: 'Bring the SVG in as shapes you can edit and recolour, or as a locked picture to trace over.' }));
    D.foot.append(oBtn('As a reference', 'image', () => { D.close(); addReference(f); }), oBtn('As editable shapes', 'poly', () => { D.close(); f.text().then(t => importSVGInto(t, baseName(f))); }, 'primary'));
    return;
  }
  addReference(f);
});
function addReference(f) {
  const r = new FileReader(); r.onload = () => {
    const im = new Image(); im.onload = () => {
      const k = Math.min(1, 2000 / Math.max(im.width, im.height)); const c = mkCanvas(Math.round(im.width * k), Math.round(im.height * k)); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      const src = f.type === 'image/png' && c.width * c.height < 1.2e6 ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86);
      const s = Math.min(doc.w / c.width, doc.h / c.height); const w = c.width * s, h = c.height * s;
      pushUndo(); const L = newLayer('Reference'); Object.assign(L, { opacity: 0.5, locked: true, ref: true });
      L.items.push({ id: uid(), t: 'image', src, x: (doc.w - w) / 2, y: (doc.h - h) / 2, w, h, op: 1 });
      doc.layers.push(L); changed(); toast('Reference added at 50%, locked. It’s left out of exports and fills.');
    }; im.onerror = () => toast('That image couldn’t be read'); im.src = r.result;
  }; r.readAsDataURL(f);
}
$('#fileProj').addEventListener('change', (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  f.text().then(async (t) => {
    if (isSVGFile(f) || /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(t)) {
      try { const d = docFromSVG(t, baseName(f)); await saveNow(); $$('.scrim').forEach(s => s.remove()); openDoc(d, true); scheduleSave(); toast('New drawing from ' + f.name); }
      catch (err) { toast('That SVG couldn’t be read'); }
      return;
    }
    try {
      const o = JSON.parse(t);
      if (o.kind === 'quercus-studio-backup' && Array.isArray(o.drawings)) { await saveNow(); const n = await importDrawings(o.drawings); $$('.scrim').forEach(s => s.remove()); toast(`Restored ${n} drawing${n === 1 ? '' : 's'}`); openGallery(); return; }
      if (!o.layers || !o.w) throw 0; const d = deserializeDoc(o); d.id = uid(); await saveNow(); $$('.scrim').forEach(s => s.remove()); openDoc(d, true); scheduleSave(); toast('Imported ' + d.name);
    } catch (err) { toast('That file isn’t a studio project or backup'); }
  });
});

// ---------- boot ----------
async function boot(hotData) {
  const s = store('settings'); if (s) { for (const k in s) { if (settings[k] && typeof settings[k] === 'object' && !Array.isArray(settings[k])) Object.assign(settings[k], s[k]); else settings[k] = s[k]; } }
  PALETTES.mine.c = store('mine') || []; paletteId = store('palette') || 'frost'; if (!PALETTES[paletteId]) paletteId = 'frost';
  if (store('noside')) $('#app').classList.add('noside');
  if (store('paintClosed')) $('#paintSec').classList.add('collapsed');
  if (!inClaude && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  renderPalette(); renderRecent(); renderPaint();
  $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === currentTool));
  resize(); new ResizeObserver(() => { resize(); if (doc) fitView(); }).observe(stage);
  let opened = false; const localList = await Local.list(); const freshDevice = !localList.length;
  if (hotData && hotData.doc) { try { openDoc(deserializeDoc(hotData.doc)); opened = true; } catch (e) { } }
  if (!opened) { const cur = store('current'); const id = cur && localList.some(m => m.id === cur) ? cur : (localList.sort((a, b) => b.updated - a.updated)[0] || {}).id; if (id) { const o = await Local.load(id); if (o) { openDoc(deserializeDoc(o)); opened = true; } } }
  if (!opened) { openDoc(sampleDoc(), true); scheduleSave(); }
  buildOptions(); syncSliders(); syncColorUI();
  // capabilities light up when the viewer answers
  if (window.claude && window.claude.use) {
    window.claude.use('downloads').then(d => { downloads = d; }).catch(() => { });
    Promise.all([window.claude.use('db'), window.claude.use('user')]).then(async ([db, user]) => {
      if (!db || !user) return; const id = await user.id(); if (!id) return;
      Cloud.db = db; Cloud.uid = id; Cloud.ok = true;
      try {
        const list = await Cloud.list(); for (const m of list) Cloud.parts[m.id] = m.parts;
        if (freshDevice && list.length) { const m = list.sort((a, b) => b.updated - a.updated)[0]; const o = await Cloud.load(m.id); if (o) { openDoc(deserializeDoc(o)); toast('Opened ' + m.name + ' from your account'); return; } }
        lastCloud = ''; scheduleSave();
      } catch (e) { if (e && (e.code === 'invalid_argument' || e.code === 'not_granted' || e.code === 'revoked')) Cloud.ok = false; }
    }).catch(() => { });
  }
  try { window.claude?.hot?.snapshot?.(() => ({ doc: serializeDoc() })); } catch (e) { }
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot(window.claude?.hot?.data ?? {});
