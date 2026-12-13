// ---------- document model ----------
// doc.layers[0] is the bottom layer. Items are treated as immutable: edits replace the object,
// so undo snapshots only need shallow copies of the layer arrays.
// Item kinds:
//   {t:'stroke', pts:[x,y,r,...], fill, op, er?, tex?}   ink (er:1 = eraser stroke, cuts through its layer)
//   {t:'path', sub:[{p,c,s,k?}], fill, stroke, sw, fr, op, tex?}   shapes, fills, polygons (k: see traceSub)
//   {t:'image', src, x, y, w, h, op}   reference / placed image
// tex is one texture {k,s,o,t} or a list of them. Layers may carry join (adds the layer to the clipping base
// of the layer below) and fx {blur, glow:{c,r,o}, shadow:{c,x,y,r,o}, tex}. See FORMAT.md.
const PRESETS = [
  { id: 'card', name: 'Card art', w: 750, h: 1050, note: '5 : 7 portrait' },
  { id: 'cardw', name: 'Wide art', w: 1050, h: 750, note: '7 : 5 landscape' },
  { id: 'square', name: 'Square', w: 1024, h: 1024, note: 'tokens, portraits' },
  { id: 'badge', name: 'Badge', w: 600, h: 900, note: 'hex faction badge', guide: 'hex' },
  { id: 'gem', name: 'Icon', w: 512, h: 512, note: 'cost gems, stat icons', guide: 'circle' },
  { id: 'banner', name: 'Banner', w: 1600, h: 900, note: '16 : 9 key art' },
  { id: 'bpart', name: 'BoosterPack art', w: 688, h: 528, note: 'card art window' },
];
const GUIDES = [
  { id: 'none', name: 'None' }, { id: 'card', name: 'Card window' }, { id: 'hex', name: 'Hex badge' },
  { id: 'circle', name: 'Circle' }, { id: 'diamond', name: 'Diamond' }, { id: 'shield', name: 'Shield' },
];

function newLayer(name) { return { id: uid(), name, visible: true, locked: false, opacity: 1, clip: false, join: false, ref: false, fx: null, items: [] }; }
const texList = (t) => !t ? [] : Array.isArray(t) ? t : [t];
const hasFx = (L) => { const f = L.fx; return !!f && (f.blur > 0 || !!f.glow || !!f.shadow || texList(f.tex).length > 0); };
function newDoc(preset = PRESETS[0], opts = {}) {
  const w = opts.w || preset.w, h = opts.h || preset.h;
  const d = {
    id: uid(), name: opts.name || 'Untitled', w, h, bg: opts.bg === undefined ? '#ffffff' : opts.bg,
    guide: preset.guide || 'none', guideShade: 0.55,
    sym: { mode: 'off', n: 6, cx: w / 2, cy: h / 2 },
    grid: { show: false, size: 32, snap: false, type: 'square', points: false },
    layers: [newLayer('Colour'), newLayer('Lines')], created: Date.now(), updated: Date.now(),
  };
  return d;
}

let doc = null;
let activeLayerId = null;
const activeLayer = () => doc.layers.find(l => l.id === activeLayerId) || doc.layers[doc.layers.length - 1];
const layerIndex = (id) => doc.layers.findIndex(l => l.id === id);
function layerOfItem(it) { return doc.layers.find(l => l.items.includes(it)); }

// ---------- undo ----------
const undoStack = [], redoStack = [];
function snapshot() { return { layers: doc.layers.map(l => ({ ...l, items: l.items.slice() })), active: activeLayerId, bg: doc.bg, artDirection: doc.artDirection ? {...doc.artDirection} : undefined }; }
function restore(s) { doc.layers = s.layers.map(l => ({ ...l, items: l.items.slice() })); activeLayerId = s.active; doc.bg = s.bg; if(s.artDirection) doc.artDirection={...s.artDirection}; else delete doc.artDirection; }
function pushUndo() { undoStack.push(snapshot()); if (undoStack.length > 120) undoStack.shift(); redoStack.length = 0; }
function undo() { if (!undoStack.length) return toast('Nothing to undo'); redoStack.push(snapshot()); restore(undoStack.pop()); clearSelection(); changed(); toast('Undo'); }
function redo() { if (!redoStack.length) return toast('Nothing to redo'); undoStack.push(snapshot()); restore(redoStack.pop()); clearSelection(); changed(); toast('Redo'); }

// ---------- item helpers ----------
const pathCache = new WeakMap();
function itemPath(it) {
  let p = pathCache.get(it); if (p) return p;
  p = new Path2D();
  if (it.t === 'stroke') traceStroke(p, it.pts);
  else if (it.t === 'path') for (const s of it.sub) traceSub(p, s);
  pathCache.set(it, p); return p;
}
const bboxCache = new WeakMap();
function itemBBox(it) {
  let b = bboxCache.get(it); if (b) return b;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  if (it.t === 'stroke') { for (let i = 0; i < it.pts.length; i += 3) { const r = it.pts[i + 2]; x0 = Math.min(x0, it.pts[i] - r); y0 = Math.min(y0, it.pts[i + 1] - r); x1 = Math.max(x1, it.pts[i] + r); y1 = Math.max(y1, it.pts[i + 1] + r); } }
  else if (it.t === 'path') { const pad = it.stroke ? it.sw / 2 : 0; for (const s of it.sub) for (let i = 0; i < s.p.length; i += 2) { x0 = Math.min(x0, s.p[i] - pad); y0 = Math.min(y0, s.p[i + 1] - pad); x1 = Math.max(x1, s.p[i] + pad); y1 = Math.max(y1, s.p[i + 1] + pad); } }
  else if (it.t === 'image') { const c = [[it.x, it.y], [it.x + it.w, it.y], [it.x, it.y + it.h], [it.x + it.w, it.y + it.h]].map(([x, y]) => mApply(it.m || I, x, y)); x0 = Math.min(...c.map(v => v[0])); x1 = Math.max(...c.map(v => v[0])); y0 = Math.min(...c.map(v => v[1])); y1 = Math.max(...c.map(v => v[1])); }
  b = { x0, y0, x1, y1 }; bboxCache.set(it, b); return b;
}
// A paint is either '#rrggbb' or a gradient {g:'lin'|'rad', a:[x0,y0], b:[x1,y1], s:[[0,'#..',alpha?],[1,'#..']], u?}.
// With u:'box', a and b are fractions of the shape's bounding box (0..1, like SVG objectBoundingBox), so the
// gradient travels and stretches with the shape. Without u they're absolute doc units.
const isGrad = (f) => f && typeof f === 'object';
function absPaint(f, bb) {
  if (!isGrad(f) || f.u !== 'box') return f;
  const w = (bb.x1 - bb.x0) || 1, h = (bb.y1 - bb.y0) || 1, P = (q) => [bb.x0 + q[0] * w, bb.y0 + q[1] * h];
  return { g: f.g, a: P(f.a), b: P(f.b), s: f.s };
}
function boxPaint(f, bb) {
  if (!isGrad(f) || f.u === 'box' || !bb || !isFinite(bb.x0)) return f;
  const w = (bb.x1 - bb.x0) || 1, h = (bb.y1 - bb.y0) || 1, R = (q) => [r4((q[0] - bb.x0) / w), r4((q[1] - bb.y0) / h)];
  return { g: f.g, a: R(f.a), b: R(f.b), s: f.s, u: 'box' };
}
function transformPaint(f, m, bb0, bb1) {
  if (!isGrad(f)) return f;
  if (f.u === 'box') { const A = absPaint(f, bb0); return boxPaint({ ...A, a: mApply(m, ...A.a), b: mApply(m, ...A.b) }, bb1); }
  return { ...f, a: mApply(m, ...f.a).map(r2), b: mApply(m, ...f.b).map(r2) };
}
function transformItem(it, m) {
  const k = mScale(m); let n;
  if (it.t === 'stroke') { const pts = it.pts.slice(); for (let i = 0; i < pts.length; i += 3) { const [x, y] = mApply(m, pts[i], pts[i + 1]); pts[i] = x; pts[i + 1] = y; pts[i + 2] *= k; } n = { ...it, id: uid(), pts }; }
  else if (it.t === 'path') {
    const sub = it.sub.map(s => { const p = s.p.slice(); for (let i = 0; i < p.length; i += 2) { const [x, y] = mApply(m, p[i], p[i + 1]); p[i] = x; p[i + 1] = y; } return { ...s, p }; });
    n = { ...it, id: uid(), sub, sw: (it.sw || 0) * k };
  }
  else if (it.t === 'image') return { ...it, id: uid(), m: mMul(m, it.m || I) };
  else return it;
  if (isGrad(it.fill)) n.fill = transformPaint(it.fill, m, itemBBox(it), itemBBox(n));
  return n;
}
// New geometry for an item (point editing). A shape-relative gradient follows the new outline.
function withSubs(it, sub) { return { ...it, id: uid(), sub }; }
// paint: a colour string, or a function (bbox) => paint, so gradients fit each shape
function recolorItem(it, paint, tex) {
  if (it.t === 'image' || it.er) return it;
  const p = typeof paint === 'function' ? paint(itemBBox(it)) : paint;
  if (it.t === 'path' && !it.fill && it.stroke) return { ...it, stroke: isGrad(p) ? p.s[0][1] : p };
  const n = { ...it, fill: p }; if (tex !== undefined) { if (tex) n.tex = tex; else delete n.tex; } return n;
}

// ---------- symmetry ----------
function symMatrices(sym = doc.sym) {
  const cx = sym.cx, cy = sym.cy; const mats = [I];
  if (sym.mode === 'x') mats.push(mAbout(-1, 0, 0, 1, cx, cy));
  else if (sym.mode === 'y') mats.push(mAbout(1, 0, 0, -1, cx, cy));
  else if (sym.mode === 'xy') mats.push(mAbout(-1, 0, 0, 1, cx, cy), mAbout(1, 0, 0, -1, cx, cy), mAbout(-1, 0, 0, -1, cx, cy));
  else if (sym.mode === 'radial' || sym.mode === 'kaleido') {
    const n = sym.n;
    for (let k = 0; k < n; k++) {
      const a = (Math.PI * 2 * k) / n, c = Math.cos(a), s = Math.sin(a);
      if (k) mats.push(mAbout(c, s, -s, c, cx, cy));
      if (sym.mode === 'kaleido') mats.push(mAbout(-c, -s, -s, c, cx, cy));
    }
  }
  return mats;
}
// Commit one drawn item through the symmetry engine into the active layer.
function addWithSymmetry(it, layer = activeLayer(), at = null) {
  const mats = symMatrices(); const gid = mats.length > 1 ? uid() : undefined; const made = [];
  for (const m of mats) { const x = isIdentity(m) ? { ...it, id: uid() } : transformItem(it, m); if (gid) x.gid = gid; made.push(x); }
  if (at == null) layer.items.push(...made); else layer.items.splice(at, 0, ...made);
  return made;
}

// ---------- serialisation ----------
function serializeItem(it) {
  const o = { t: it.t, op: it.op ?? 1 };
  if (it.gid) o.g = it.gid; if (it.finMode) o.finMode = it.finMode; if (it.finScope) o.finScope = it.finScope; if (it.adOwner) o.adOwner = it.adOwner; if (it.adKey) o.adKey = it.adKey;
  if (it.tex) o.x = it.tex;
  if (it.t === 'stroke') { o.f = it.fill; o.P = encNums(it.pts, 3, 10); if (it.er) o.er = 1; }
  else if (it.t === 'path') { o.f = it.fill; o.s = it.stroke; o.w = r2(it.sw || 0); if (it.fr) o.fr = it.fr; o.S = it.sub.map(s => { const q = { P: encNums(s.p, 2, 10), c: s.c ? 1 : 0, s: s.s ? 1 : 0 }; if (s.k && s.k.length === s.p.length / 2) q.k = s.k; return q; }); }
  else if (it.t === 'image') { o.src = it.src; o.x = it.x; o.y = it.y; o.w = it.w; o.h = it.h; if (it.m) o.m = it.m.map(r2); }
  return o;
}
function deserializeItem(o) {
  const it = { id: uid(), t: o.t, op: o.op ?? 1 };
  if (o.g) it.gid = o.g; if (o.finMode) it.finMode = o.finMode; if (o.finScope) it.finScope = o.finScope; if (o.adOwner) it.adOwner = o.adOwner; if (o.adKey) it.adKey = o.adKey;
  if (o.x) it.tex = o.x;
  if (o.t === 'stroke') { it.fill = o.f; it.pts = Array.isArray(o.pts) ? o.pts.slice() : decNums(o.P, 3, 10); if (o.er) it.er = 1; }
  else if (o.t === 'path') { it.fill = o.f ?? null; it.stroke = o.s ?? null; it.sw = o.w || 0; if (o.fr) it.fr = o.fr; it.sub = (o.S || o.sub || []).map(s => { const q = { p: Array.isArray(s.p) ? s.p.slice() : decNums(s.P, 2, 10), c: !!s.c, s: !!s.s }; if (typeof s.k === 'string' && s.k.length === q.p.length / 2) q.k = s.k; return q; }); }
  else if (o.t === 'image') { Object.assign(it, { src: o.src, x: o.x, y: o.y, w: o.w, h: o.h }); if (o.m) it.m = o.m; }
  return it;
}
function serializeDoc(d = doc) {
  return {
    v: 1, id: d.id, name: d.name, w: d.w, h: d.h, bg: d.bg, guide: d.guide, guideShade: d.guideShade, sym: d.sym, grid: d.grid,
    created: d.created, updated: d.updated, ...(d.artDirection ? {artDirection:d.artDirection} : {}),
    layers: d.layers.map(l => { const o = { id: l.id, name: l.name, visible: l.visible, locked: l.locked, opacity: l.opacity, clip: l.clip, ref: l.ref, items: l.items.map(serializeItem) }; if (l.join) o.join = true; if (hasFx(l)) o.fx = l.fx; return o; }),
  };
}
function deserializeDoc(o) {
  const d = {
    id: o.id || uid(), name: o.name || 'Untitled', w: o.w, h: o.h, bg: o.bg === undefined ? '#ffffff' : o.bg, guide: o.guide || 'none', guideShade: o.guideShade ?? 0.55,
    sym: Object.assign({ mode: 'off', n: 6, cx: o.w / 2, cy: o.h / 2 }, o.sym || {}), grid: Object.assign({ show: false, size: 32, snap: false, type: 'square', points: false }, o.grid || {}),
    created: o.created || Date.now(), updated: o.updated || Date.now(), ...(o.artDirection && typeof o.artDirection==='object' ? {artDirection:o.artDirection} : {}),
    layers: (o.layers || []).map(l => ({ id: l.id || uid(), name: l.name || 'Layer', visible: l.visible !== false, locked: !!l.locked, opacity: l.opacity ?? 1, clip: !!l.clip, join: !!l.join, ref: !!l.ref, fx: l.fx && typeof l.fx === 'object' ? l.fx : null, items: (l.items || []).map(deserializeItem) })),
  };
  if (!d.layers.length) d.layers.push(newLayer('Layer 1'));
  return d;
}
