// ---------- settings ----------
const BRUSHES = {
  ink: { name: 'Ink', pressAmt: 0.7, taperS: 0.2, taperE: 0.3, stab: 0.35 },
  mono: { name: 'Mono', pressAmt: 0, taperS: 0, taperE: 0, stab: 0.45 },
  flick: { name: 'Flick', pressAmt: 0.5, taperS: 0.55, taperE: 0.9, stab: 0.25 },
  brush: { name: 'Brush', pressAmt: 1, taperS: 0.08, taperE: 0.15, stab: 0.15 },
};
const settings = {
  color: '#243b55', color2: '#0f1a24', recent: [],
  pen: { size: 8, op: 1, brush: 'ink', ...BRUSHES.ink },
  eraser: { size: 36, op: 1, mode: 'brush' },
  lasso: { op: 1, stab: 0.3, behind: false },
  poly: { size: 6, op: 1, curve: false, mode: 'fill' },
  shape: { size: 6, op: 1, kind: 'rect', style: 'fill', sides: 6, inner: 0.45, radius: 0.35, center: false, equal: false },
  fill: { op: 1, mode: 'area', tol: 12, gap: 0, expand: 1.5, all: true, behind: true },
  select: { all: true, ratio: true },
  paint: { mode: 'solid', to: 'darker', angle: 90, tex: 'none', texScale: 14, texOp: 0.3, texTone: 'dark', auto: 'off', autoAmt: 0.25 },
  touchDraw: 'auto',
};

// ---------- paint: solid / gradient / texture, and auto-shading from the colour underneath ----------
function baseColorAt(x, y) {
  const a = settings.paint.auto; if (a === 'off') return settings.color;
  const c = sampleColorAt(x, y) || settings.color; return shadeColor(c, a === 'shade' ? -settings.paint.autoAmt : settings.paint.autoAmt);
}
function paintFor(base, bb, dir) {
  const P = settings.paint; if (P.mode === 'solid' || !bb || !isFinite(bb.x0)) return base;
  const end = P.to === 'secondary' ? [1, settings.color2] : P.to === 'clear' ? [1, base, 0] : [1, shadeColor(base, P.to === 'darker' ? -0.38 : 0.38)];
  const s = [[0, base], end]; let a, b;
  if (dir && Math.hypot(dir[2] - dir[0], dir[3] - dir[1]) > 1) { a = [dir[0], dir[1]]; b = [dir[2], dir[3]]; }
  else {
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2, an = P.angle * Math.PI / 180, dx = Math.cos(an), dy = Math.sin(an);
    const ext = Math.abs(dx) * (bb.x1 - bb.x0) / 2 + Math.abs(dy) * (bb.y1 - bb.y0) / 2 || 1;
    if (P.mode === 'radial') { a = [cx - dx * ext * 0.45, cy - dy * ext * 0.45]; b = [a[0] + ext * 1.45, a[1]]; }
    else { a = [cx - dx * ext, cy - dy * ext]; b = [cx + dx * ext, cy + dy * ext]; }
  }
  return boxPaint({ g: P.mode === 'radial' ? 'rad' : 'lin', a: a.map(r2), b: b.map(r2), s }, bb);
}
function texNow() { const P = settings.paint; return P.tex === 'none' ? null : { k: P.tex, s: P.texScale, o: P.texOp, t: P.texTone }; }
function finishPaint(it, base, dir) { if (!it.fill) return it; it.fill = paintFor(base, itemBBox(it), dir); const t = texNow(); if (t) it.tex = t; return it; }

// ---------- snapping: grid (square or isometric) and existing corners ----------
let snapMark = null, vertCache = { key: null, pts: [] };
function gridSnap(x, y) {
  const g = doc.grid.size;
  if (doc.grid.type === 'iso') { const w = g * Math.sqrt(3) / 2; let best = [x, y], bd = Infinity; const i0 = Math.round(x / w); for (let i = i0 - 1; i <= i0 + 1; i++) { const off = (i & 1) ? g / 2 : 0, j = Math.round((y - off) / g), px = i * w, py = j * g + off, d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = [r2(px), r2(py)]; } } return best; }
  return [Math.round(x / g) * g, Math.round(y / g) * g];
}
function snapVertices() {
  const key = doc.id + doc.updated + ':' + doc.layers.length; if (vertCache.key === key) return vertCache.pts;
  const pts = [0, 0, doc.w, 0, doc.w, doc.h, 0, doc.h, doc.w / 2, doc.h / 2, doc.w / 2, 0, doc.w / 2, doc.h, 0, doc.h / 2, doc.w, doc.h / 2];
  for (const L of doc.layers) { if (!L.visible || L.ref) continue; for (const it of L.items) { if (it.t === 'path') { for (const s of it.sub) { if (s.p.length > 800) continue; const k = subKinds(s); for (let i = 0; i < k.length; i++) if (k[i] === 'n') pts.push(s.p[i * 2], s.p[i * 2 + 1]); } } else if (it.t === 'stroke' && !it.er) { const n = it.pts.length; pts.push(it.pts[0], it.pts[1], it.pts[n - 3], it.pts[n - 2]); } } }
  vertCache = { key, pts }; return pts;
}
function snapPoint(x, y, extra) {
  snapMark = null;
  if (doc.grid.points) {
    const tol = 14 / view.zoom; let bd = tol * tol, best = null;
    const scan = (a) => { for (let i = 0; i < a.length; i += 2) { const d = (a[i] - x) ** 2 + (a[i + 1] - y) ** 2; if (d < bd) { bd = d; best = [a[i], a[i + 1]]; } } };
    scan(snapVertices()); if (extra) scan(extra);
    if (best) { snapMark = [best[0], best[1], 1]; return best; }
  }
  if (doc.grid.snap) { const p = gridSnap(x, y); snapMark = [p[0], p[1], 0]; return p; }
  return [x, y];
}
const snapOn = () => doc.grid.snap || doc.grid.points;
let currentTool = 'pen', prevTool = 'pen';
let sel = new Set();
let pe = null; // point editing: { lid, id, act:[sub, point] | null }
let symCenterMode = false, symCenterDrag = false;

function setColor(c, keepRecent) {
  settings.color = c; if (!keepRecent) { settings.recent = [c, ...settings.recent.filter(x => x !== c)].slice(0, 10); }
  syncColorUI(); saveSettings();
}
function noteColorUse() { const c = settings.color; if (settings.recent[0] !== c) { settings.recent = [c, ...settings.recent.filter(x => x !== c)].slice(0, 10); renderRecent(); saveSettings(); } }
function editableLayer() { const L = activeLayer(); if (!L.visible) { toast('This layer is hidden'); return null; } if (L.locked) { toast('This layer is locked'); return null; } return L; }
function behindIndex(L) { const i = L.items.findIndex(it => it.t === 'stroke' && !it.er); return i < 0 ? L.items.length : i; }

// ---------- hit testing ----------
const hitCtx = mkCanvas(1, 1).getContext('2d');
function hitItem(it, x, y, tol = 0) {
  const b = itemBBox(it); if (x < b.x0 - tol || x > b.x1 + tol || y < b.y0 - tol || y > b.y1 + tol) return false;
  if (it.t === 'image') { const [ix, iy] = mApply(mInv(it.m || I), x, y); return ix >= it.x && iy >= it.y && ix <= it.x + it.w && iy <= it.y + it.h; }
  const P = itemPath(it);
  if ((it.fill || it.t === 'stroke') && hitCtx.isPointInPath(P, x, y, it.fr || 'nonzero')) return true;
  const lw = (it.t === 'path' && it.stroke ? it.sw : 0) + tol * 2;
  if (lw > 0) { hitCtx.lineWidth = lw; hitCtx.lineJoin = hitCtx.lineCap = 'round'; if (hitCtx.isPointInStroke(P, x, y)) return true; }
  return false;
}
function topItemAt(x, y, allLayers) {
  const tol = 6 / view.zoom; const layers = allLayers ? doc.layers.slice().reverse() : [activeLayer()];
  for (const L of layers) { if (!L.visible || L.locked) continue; for (let i = L.items.length - 1; i >= 0; i--) { const it = L.items[i]; if (!it.er && hitItem(it, x, y, tol)) return [L, it]; } }
  return null;
}
function sampleColorAt(x, y) {
  const c = mkCanvas(1, 1), k = c.getContext('2d', { willReadFrequently: true });
  if (doc.bg) { k.fillStyle = doc.bg; k.fillRect(0, 0, 1, 1); }
  renderDocTo(k, 1, { ox: -Math.floor(x), oy: -Math.floor(y) });
  const d = k.getImageData(0, 0, 1, 1).data; if (d[3] < 8) return null; return rgbToHex(d[0], d[1], d[2]);
}

// ---------- selection ----------
function selItems() { const out = []; for (const L of doc.layers) for (const it of L.items) if (sel.has(it.id)) out.push([L, it]); return out; }
function selBBox() { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [, it] of selItems()) { const b = itemBBox(it); x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); } return x0 === Infinity ? null : { x0, y0, x1, y1 }; }
function clearSelection() { sel.clear(); selXf = null; dupChain = false; pe = null; if (currentTool === 'select') buildOptions(); }
function selectItem(L, it, add) { if (!add) { sel.clear(); dupChain = false; } if (it.gid) { for (const x of L.items) if (x.gid === it.gid) sel.add(x.id); } else sel.add(it.id); }
// Step-and-repeat: remembers duplicate + move/rotate/scale so "Repeat" can continue the series.
let repeatM = null, dupChain = false;
function applyToSelection(m, fromDrag) {
  if (!sel.size) return; pe = null; pushUndo(); const ns = new Set();
  for (const L of doc.layers) L.items = L.items.map(it => { if (!sel.has(it.id)) return it; const n = transformItem(it, m); ns.add(n.id); return n; });
  sel = ns; if (fromDrag) { repeatM = dupChain && repeatM ? mMul(m, repeatM) : m; } changed();
}
function dupSelection(m) {
  pe = null; pushUndo(); const ns = new Set(), gmap = {};
  for (const L of doc.layers) { const out = []; for (const it of L.items) { out.push(it); if (sel.has(it.id)) { const g = it.gid ? (gmap[it.gid] ||= uid()) : undefined; const n = transformItem(it, m); if (g) n.gid = g; out.push(n); ns.add(n.id); } } L.items = out; }
  sel = ns; changed();
}
const selActions = {
  dup() { if (!sel.size) return; repeatM = [1, 0, 0, 1, 14, 14]; dupSelection(repeatM); dupChain = true; toast('Duplicated · move it, then tap Repeat to continue the series'); },
  again() { if (!sel.size) return; if (!repeatM) return selActions.dup(); dupSelection(repeatM); dupChain = true; },
  outline() {
    if (!sel.size) return; pushUndo(); const w = Math.max(1, settings.pen.size / 2), col = settings.color2, gmap = {};
    for (const L of doc.layers) {
      const out = [];
      for (const it of L.items) {
        if (sel.has(it.id) && !it.er && it.t !== 'image') {
          let o; if (it.t === 'stroke') { const pts = it.pts.slice(); for (let i = 2; i < pts.length; i += 3) pts[i] += w; o = { ...it, id: uid(), pts, fill: col, op: 1 }; delete o.tex; }
          else o = { ...it, id: uid(), fill: it.fill ? col : null, stroke: col, sw: (it.stroke ? it.sw : 0) + w * 2, op: 1, tex: undefined };
          if (it.gid) o.gid = (gmap[it.gid] ||= uid()); out.push(o);
        }
        out.push(it);
      }
      L.items = out;
    }
    changed(); toast('Outlined in the outline colour · width follows the pen size');
  },
  del() { if (!sel.size) return; pushUndo(); for (const L of doc.layers) L.items = L.items.filter(it => !sel.has(it.id)); sel.clear(); changed(); },
  flipX() { const b = selBBox(); if (b) applyToSelection(mAbout(-1, 0, 0, 1, (b.x0 + b.x1) / 2, 0)); },
  flipY() { const b = selBBox(); if (b) applyToSelection(mAbout(1, 0, 0, -1, 0, (b.y0 + b.y1) / 2)); },
  front() { if (!sel.size) return; pushUndo(); for (const L of doc.layers) L.items = [...L.items.filter(i => !sel.has(i.id)), ...L.items.filter(i => sel.has(i.id))]; changed(); },
  back() { if (!sel.size) return; pushUndo(); for (const L of doc.layers) L.items = [...L.items.filter(i => sel.has(i.id)), ...L.items.filter(i => !sel.has(i.id))]; changed(); },
  paint() { if (!sel.size) return; pushUndo(); const ns = new Set(), base = settings.color; for (const L of doc.layers) L.items = L.items.map(it => { if (!sel.has(it.id)) return it; const n = { ...recolorItem(it, (bb) => paintFor(base, bb), texNow()), id: uid() }; ns.add(n.id); return n; }); sel = ns; noteColorUse(); changed(); },
  toLayer() { if (!sel.size) return; const T = activeLayer(); if (T.locked) return toast('This layer is locked'); pushUndo(); const moving = []; for (const L of doc.layers) { if (L === T) continue; moving.push(...L.items.filter(i => sel.has(i.id))); L.items = L.items.filter(i => !sel.has(i.id)); } T.items.push(...moving); changed(); toast('Moved to ' + T.name); },
};

// ---------- tools ----------
const TOOLS = {};
function liveSet(items, sym = true) { live = { layerId: activeLayer().id, items, mats: sym ? symMatrices() : [I] }; }

TOOLS.pen = {
  down(pt) {
    if (!editableLayer()) return false;
    const s = this.eraser ? settings.eraser : settings.pen;
    this.ink = new Ink({ size: s.size, pressAmt: this.eraser ? 0 : (pt.pen ? s.pressAmt : 0), taperS: this.eraser ? 0 : s.taperS, taperE: this.eraser ? 0 : s.taperE, stab: this.eraser ? 0.15 : s.stab, minStep: 0.5 / view.zoom });
    this.base = this.eraser ? '#000000' : baseColorAt(pt.x, pt.y);
    this.ink.add(pt.x, pt.y, pt.p); this.hold = [pt.sx, pt.sy]; this.armHold(pt);
    this.update();
  },
  item(pts) { return this.eraser ? { t: 'stroke', pts, fill: '#000', er: 1, op: settings.eraser.op } : finishPaint({ t: 'stroke', pts, fill: this.base, op: settings.pen.op }, this.base); },
  update() { liveSet([this.item(this.ink.build())]); requestRender(); },
  armHold(pt) {
    clearTimeout(this.ht); this.last = pt;
    this.ht = setTimeout(() => { if (!this.ink || this.ink.snap) return; const k = this.ink.trySnap(this.last.x, this.last.y); if (k) { toast(k + ' — keep holding to adjust'); this.update(); } }, 600);
  },
  move(pt) {
    if (!this.ink) return;
    if (this.ink.snap) { this.ink.moveSnap(pt.x, pt.y); this.update(); return; }
    this.ink.add(pt.x, pt.y, pt.p); this.last = pt;
    if (Math.hypot(pt.sx - this.hold[0], pt.sy - this.hold[1]) > 5) { this.hold = [pt.sx, pt.sy]; this.armHold(pt); }
    this.update();
  },
  up(pt) {
    clearTimeout(this.ht); if (!this.ink) return;
    if (!this.ink.snap) this.ink.finish(pt.x, pt.y, pt.p);
    const pts = this.ink.build(); this.ink = null; live = null;
    if (pts.length) { pushUndo(); addWithSymmetry(this.item(pts)); if (!this.eraser) noteColorUse(); changed(); } else requestRender();
  },
  cancel() { clearTimeout(this.ht); this.ink = null; live = null; requestRender(); },
};
TOOLS.eraser = {
  down(pt) { if (settings.eraser.mode === 'brush') { this.b = Object.assign(Object.create(TOOLS.pen), { eraser: true }); return this.b.down(pt); } const L = editableLayer(); if (!L) return false; this.L = L; this.undoPushed = false; this.pos = [pt.sx, pt.sy]; this.rub(pt); },
  rub(pt) {
    const L = this.L, r = settings.eraser.size / 2; const pts = symMatrices().map(m => mApply(m, pt.x, pt.y));
    const keep = L.items.filter(it => !pts.some(([x, y]) => hitItem(it, x, y, r)));
    if (keep.length !== L.items.length) { if (!this.undoPushed) { pushUndo(); this.undoPushed = true; } L.items = keep; changed(true); }
    requestRender();
  },
  move(pt) { if (this.b) return this.b.move(pt); if (this.L) { this.pos = [pt.sx, pt.sy]; this.rub(pt); } },
  up(pt) { if (this.b) { this.b.up(pt); this.b = null; return; } this.L = null; this.pos = null; requestRender(); },
  cancel() { if (this.b) { this.b.cancel(); this.b = null; } this.L = null; this.pos = null; },
  overlay(c) { if (this.pos) { c.beginPath(); c.arc(this.pos[0], this.pos[1], settings.eraser.size / 2 * view.zoom, 0, Math.PI * 2); c.strokeStyle = 'rgba(240,113,106,.9)'; c.lineWidth = 1.5; c.stroke(); } },
};
TOOLS.lasso = {
  down(pt) { if (!editableLayer()) return false; this.base = baseColorAt(pt.x, pt.y); this.p = [pt.x, pt.y]; this.s = [pt.x, pt.y]; this.update(); },
  move(pt) {
    if (!this.p) return; const k = 1 - settings.lasso.stab * 0.85; this.s = [lerp(this.s[0], pt.x, k), lerp(this.s[1], pt.y, k)];
    const n = this.p.length; if (Math.hypot(this.s[0] - this.p[n - 2], this.s[1] - this.p[n - 1]) > 1.2 / view.zoom) { this.p.push(this.s[0], this.s[1]); this.update(); }
  },
  item(p) { return finishPaint({ t: 'path', sub: [{ p, c: true, s: true }], fill: this.base, op: settings.lasso.op }, this.base); },
  update() { liveSet([this.item(this.p)]); requestRender(); },
  up(pt) {
    if (!this.p) return; this.p.push(pt.x, pt.y); const p = rdp(this.p, 0.45 / Math.max(view.zoom, 0.5), true).map(r2); this.p = null; live = null;
    if (p.length >= 6 && Math.abs(polyArea(p)) > 4) { pushUndo(); const L = activeLayer(); addWithSymmetry(this.item(p), L, settings.lasso.behind ? behindIndex(L) : null); noteColorUse(); changed(); } else requestRender();
  },
  cancel() { this.p = null; live = null; requestRender(); },
};
// Polygon / pen path: tap to place points. Corner points make sharp turns, curve points pull the outline
// into a smooth curve, so a leaf is corner, curve, corner, curve. Tap a placed point to switch its kind.
TOOLS.poly = {
  pts: [], kinds: [], cur: null,
  snap(pt) {
    let [x, y] = snapPoint(pt.x, pt.y, this.pts); const n = this.pts.length;
    if (n >= 2 && !snapMark) { const px = this.pts[n - 2], py = this.pts[n - 1]; const L = Math.hypot(x - px, y - py), a = Math.atan2(y - py, x - px), st = Math.PI / 12, sa = Math.round(a / st) * st; if (Math.abs(a - sa) < 0.05) { x = px + Math.cos(sa) * L; y = py + Math.sin(sa) * L; } }
    return [x, y];
  },
  nextKind() { return settings.poly.curve ? 'q' : 'n'; },
  nearFirst(pt) { if (this.pts.length < 6) return false; const [fx, fy] = toScr(this.pts[0], this.pts[1]); return Math.hypot(pt.sx - fx, pt.sy - fy) < 18; },
  pointAt(pt) { for (let i = this.pts.length / 2 - 1; i >= 1; i--) { const [x, y] = toScr(this.pts[i * 2], this.pts[i * 2 + 1]); if (Math.hypot(pt.sx - x, pt.sy - y) < 14) return i; } return -1; },
  down(pt) { if (!editableLayer()) return false; this.downAt = this.pointAt(pt); this.cur = this.downAt >= 1 ? null : this.snap(pt); this.update(); },
  move(pt) { this.cur = this.snap(pt); this.update(); },
  hover(pt) { if (this.pts.length) { this.cur = this.snap(pt); this.update(); } },
  up(pt) {
    if (this.nearFirst(pt)) return this.commit(true);
    const at = this.pointAt(pt);
    if (at >= 1 && at === this.downAt) { this.kinds[at] = this.kinds[at] === 'q' ? 'n' : 'q'; this.cur = null; this.update(); toast(this.kinds[at] === 'q' ? 'Curve point' : 'Corner point'); return; }
    const p = this.snap(pt); if (!this.pts.length) this.base = baseColorAt(p[0], p[1]);
    this.pts.push(...p); this.kinds.push(this.nextKind()); this.cur = null; this.update(); buildOptions();
  },
  item(p, k, closed) {
    const s = settings.poly, base = this.base || settings.color; const sub = { p: p.map(r2), c: closed, s: false, k };
    if (s.mode === 'fill' && closed) return finishPaint({ t: 'path', sub: [sub], fill: base, op: s.op }, base);
    return { t: 'path', sub: [sub], fill: null, stroke: base, sw: s.size, op: s.op };
  },
  update() {
    const p = this.cur ? [...this.pts, ...this.cur] : this.pts, k = this.kinds.join('') + (this.cur ? this.nextKind() : '');
    if (p.length >= 4) liveSet([this.item(p, k, settings.poly.mode === 'fill' && p.length >= 6)]); else live = null; requestRender();
  },
  commit(close) {
    const p = this.pts, k = this.kinds.join(''); this.pts = []; this.kinds = []; this.cur = null; live = null;
    const closed = close || settings.poly.mode === 'fill';
    if (p.length >= (closed ? 6 : 4)) { pushUndo(); addWithSymmetry(this.item(p, k, closed)); noteColorUse(); changed(); } else requestRender();
    buildOptions();
  },
  removeLast() { this.pts.length = Math.max(0, this.pts.length - 2); this.kinds.length = this.pts.length / 2; this.update(); buildOptions(); },
  cancel() { this.cur = null; this.update(); },
  reset() { this.pts = []; this.kinds = []; this.cur = null; live = null; requestRender(); },
  overlay(c) {
    const p = this.cur ? [...this.pts, ...this.cur] : this.pts; if (!p.length) return;
    c.save(); c.beginPath(); for (let i = 0; i < p.length; i += 2) { const [x, y] = toScr(p[i], p[i + 1]); i ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.strokeStyle = 'rgba(99,212,232,.75)'; c.lineWidth = 1; c.setLineDash([4, 4]); c.stroke(); c.setLineDash([]);
    for (let i = 0; i < this.pts.length; i += 2) {
      const [x, y] = toScr(this.pts[i], this.pts[i + 1]), first = i === 0 && this.pts.length >= 6, curve = this.kinds[i / 2] === 'q';
      c.beginPath(); if (curve) c.arc(x, y, 5.5, 0, Math.PI * 2); else { const r = first ? 7 : 5; c.rect(x - r, y - r, r * 2, r * 2); }
      c.fillStyle = first ? '#63d4e8' : '#fff'; c.fill(); c.strokeStyle = '#101318'; c.lineWidth = 1.5; c.stroke();
    }
    c.restore();
  },
};
TOOLS.shape = {
  down(pt) { if (!editableLayer()) return false; this.base = baseColorAt(pt.x, pt.y); this.a = snapPoint(pt.x, pt.y); this.b = this.a; this.update(); },
  geo() {
    const s = settings.shape; let [ax, ay] = this.a, [bx, by] = this.b;
    if (s.kind === 'line') { if (s.equal) { const L = Math.hypot(bx - ax, by - ay), st = Math.PI / 12, a = Math.round(Math.atan2(by - ay, bx - ax) / st) * st; bx = ax + Math.cos(a) * L; by = ay + Math.sin(a) * L; } return [ax, ay, bx, by]; }
    let dx = bx - ax, dy = by - ay; if (s.equal) { const m = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m; }
    return s.center ? [ax - dx, ay - dy, ax + dx, ay + dy] : [ax, ay, ax + dx, ay + dy];
  },
  item() { const s = settings.shape; return finishPaint(shapeItem(s.kind, ...this.geo(), { ...s, color: this.base, color2: settings.color2 }), this.base); },
  move(pt) { if (!this.a) return; this.b = snapPoint(pt.x, pt.y); this.update(); },
  update() { liveSet([this.item()]); requestRender(); },
  up() {
    if (!this.a) return; const [x0, y0, x1, y1] = this.geo(); const it = this.item(); this.a = null; live = null;
    if (Math.hypot(x1 - x0, y1 - y0) * view.zoom > 4) { pushUndo(); addWithSymmetry(it); noteColorUse(); changed(); } else requestRender();
  },
  cancel() { this.a = null; live = null; requestRender(); },
};
// Fill bucket: tap one area, drag across several areas to fill them all at once,
// or with a gradient paint, drag to aim the gradient.
TOOLS.fill = {
  down(pt) { this.path = [pt.x, pt.y]; this.s0 = [pt.sx, pt.sy]; this.moved = false; this.cur = [pt.x, pt.y]; },
  move(pt) {
    if (!this.path) return; if (Math.hypot(pt.sx - this.s0[0], pt.sy - this.s0[1]) > 10) this.moved = true;
    const n = this.path.length; if (Math.hypot(pt.x - this.path[n - 2], pt.y - this.path[n - 1]) * view.zoom > 6) this.path.push(pt.x, pt.y);
    this.cur = [pt.x, pt.y]; requestRender();
  },
  up(pt) {
    const s = settings.fill, path = this.path || [pt.x, pt.y], moved = this.moved; this.path = null; this.cur = null; requestRender();
    const grad = settings.paint.mode !== 'solid' && moved;
    const pts = []; if (grad) pts.push([path[0], path[1]]); else { for (let i = 0; i < path.length; i += 2) pts.push([path[i], path[i + 1]]); if (moved) pts.push([pt.x, pt.y]); }
    if (s.mode === 'recolor') {
      const hits = new Map(); for (const [x, y] of pts) { const h = topItemAt(x, y, s.all); if (h) hits.set(h[1], h[0]); }
      if (!hits.size) return toast('Tap a shape or stroke to recolour it');
      pushUndo(); const base = settings.color, tex = texNow();
      for (const [it, L] of hits) L.items = L.items.map(x => (x === it || (it.gid && x.gid === it.gid)) ? { ...recolorItem(x, (bb) => paintFor(base, bb, grad ? [path[0], path[1], pt.x, pt.y] : null), tex), id: uid() } : x);
      noteColorUse(); changed(); return;
    }
    const L = editableLayer(); if (!L) return;
    const inside = pts.filter(([x, y]) => x >= 0 && y >= 0 && x <= doc.w && y <= doc.h); if (!inside.length) return;
    const base = baseColorAt(inside[0][0], inside[0][1]);
    toast('Filling…');
    setTimeout(() => {
      const mats = symMatrices(); const seeds = []; for (const [x, y] of inside) for (const m of mats) seeds.push(mApply(m, x, y));
      const subs = fillRegions(seeds, s); if (!subs.length) return toast('Nothing to fill there');
      pushUndo(); const it = finishPaint({ id: uid(), t: 'path', sub: subs, fill: base, fr: 'evenodd', op: s.op }, base, grad ? [path[0], path[1], pt.x, pt.y] : null);
      L.items.splice(s.behind ? behindIndex(L) : L.items.length, 0, it); noteColorUse(); changed(); toast('Filled');
    }, 30);
  },
  cancel() { this.path = null; this.cur = null; requestRender(); },
  overlay(c) {
    if (!this.path || !this.moved) return; c.save(); c.lineWidth = 2; c.strokeStyle = '#63d4e8'; c.setLineDash([6, 5]); c.beginPath();
    if (settings.paint.mode !== 'solid') { const [a, b] = toScr(this.path[0], this.path[1]), [d, e] = toScr(...this.cur); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); c.setLineDash([]); for (const [x, y, col] of [[a, b, settings.color], [d, e, '#ffffff']]) { c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.fillStyle = col; c.fill(); c.stroke(); } }
    else { for (let i = 0; i < this.path.length; i += 2) { const [x, y] = toScr(this.path[i], this.path[i + 1]); i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
    c.restore();
  },
};
TOOLS.picker = {
  down(pt) { this.move(pt); }, move(pt) { const c = sampleColorAt(pt.x, pt.y); if (c) { settings.color = c; syncColorUI(); } },
  up(pt) { this.move(pt); setColor(settings.color); if (prevTool !== 'picker') setTool(prevTool); }, cancel() { },
};

// ---------- point editing (select tool) ----------
function peFind() { if (!pe) return null; const L = doc.layers.find(l => l.id === pe.lid); const it = L && L.items.find(i => i.id === pe.id); return it ? [L, it] : null; }
function editTarget() { const items = selItems().filter(([L, it]) => it.t === 'path'); return items.find(([L]) => L === activeLayer()) || items[0] || null; }
function enterPointEdit(L, it) {
  if (!it || it.t !== 'path') return toast('Point editing works on shapes, not ink strokes or images');
  if (L.locked) return toast('This layer is locked');
  pe = { lid: L.id, id: it.id, act: null }; sel = new Set([it.id]); selXf = null; buildOptions(); requestRender(true);
  toast('Drag points to reshape · tap the outline to add a point');
}
function exitPointEdit() { if (!pe) return; pe = null; snapMark = null; if (currentTool === 'select') buildOptions(); requestRender(true); }
// New outline for the edited shape. Mirrored copies (same group, same structure) follow along.
function peCommit(L, it, subs) {
  const n = withSubs(it, subs), old = it.sub.flatMap(s => s.p), maps = new Map();
  if (it.gid) for (const x of L.items) { if (x === it || x.gid !== it.gid || x.t !== 'path') continue; const xo = x.sub.flatMap(s => s.p); if (xo.length !== old.length) continue; const m = fitAffine(old, xo); if (m) maps.set(x, m); }
  L.items = L.items.map(x => { if (x === it) return n; const m = maps.get(x); if (!m) return x; return { ...x, sub: subs.map(s => { const p = s.p.slice(); for (let i = 0; i < p.length; i += 2) { const [a, b] = mApply(m, p[i], p[i + 1]); p[i] = r2(a); p[i + 1] = r2(b); } return { ...s, p }; }) }; });
  pe.id = n.id; sel = new Set([n.id]); return n;
}
function peHitPoint(it, pt) {
  let best = null, bd = 18;
  it.sub.forEach((s, si) => { const e = explicitSub(s); for (let i = 0; i < e.p.length / 2; i++) { const [x, y] = toScr(e.p[i * 2], e.p[i * 2 + 1]), d = Math.hypot(pt.sx - x, pt.sy - y); if (d < bd) { bd = d; best = [si, i]; } } });
  return best;
}
function peHitOutline(it, pt) {
  let best = null;
  it.sub.forEach((s, si) => { const h = nearestOnSub(s, pt.x, pt.y); if (h && Math.sqrt(h.d2) * view.zoom < 14 && (!best || h.d2 < best.d2)) best = { si, d2: h.d2 }; });
  if (!best) return null; const r = insertPointInSub(it.sub[best.si], pt.x, pt.y); return r ? { si: best.si, sub: r.sub, at: r.at } : null;
}
function peKind() { const f = peFind(); if (!f || !pe.act) return null; const s = f[1].sub[pe.act[0]]; return s ? explicitSub(s).k[pe.act[1]] : null; }
function peSetKind(kind) {
  const f = peFind(); if (!f || !pe.act) return; const [L, it] = f, [si, pi] = pe.act; if (!it.sub[si]) return;
  const e = explicitSub(it.sub[si]), cur = e.k[pi], nk = kind || (cur === 'n' ? 'q' : 'n'); if (nk === cur) return;
  pushUndo(); const subs = it.sub.slice(); subs[si] = { p: e.p, c: e.c, s: false, k: e.k.slice(0, pi) + nk + e.k.slice(pi + 1) }; peCommit(L, it, subs); changed();
  toast(nk === 'q' ? 'Curve point' : nk === 'n' ? 'Corner point' : 'Handle');
}
function peDelete() {
  const f = peFind(); if (!f || !pe.act) return toast('Tap a point first'); const [L, it] = f, [si, pi] = pe.act; if (!it.sub[si]) return;
  const ns = removePointFromSub(it.sub[si], pi); pushUndo();
  const subs = it.sub.slice(); if (ns) subs[si] = ns; else subs.splice(si, 1);
  if (!subs.length) { L.items = L.items.filter(x => x !== it); pe = null; sel.clear(); changed(); return; }
  peCommit(L, it, subs); pe.act = ns ? [si, Math.min(pi, ns.p.length / 2 - 1)] : null; changed();
}
function peOverlay(c) {
  const f = peFind(); if (!f) return; const it = f[1], z = view.zoom;
  c.save(); c.translate(view.x, view.y); c.scale(z, z); c.lineWidth = 1.5 / z; c.strokeStyle = '#63d4e8'; c.stroke(itemPath(it)); c.restore();
  c.save(); c.lineWidth = 1; c.strokeStyle = 'rgba(99,212,232,.8)';
  it.sub.forEach((s, si) => {
    const e = explicitSub(s), n = e.p.length / 2, P = (i) => toScr(e.p[i * 2], e.p[i * 2 + 1]);
    c.beginPath(); for (let i = 0; i < n; i++) { if (e.k[i] === 'n') continue; for (const j of [i - 1, i + 1]) { const jj = e.c ? (j + n) % n : j; if (jj < 0 || jj >= n) continue; const [ax, ay] = P(i), [bx, by] = P(jj); c.moveTo(ax, ay); c.lineTo(bx, by); } } c.stroke();
    for (let i = 0; i < n; i++) {
      const [x, y] = P(i), k = e.k[i], on = pe.act && pe.act[0] === si && pe.act[1] === i;
      c.beginPath(); if (k === 'n') c.rect(x - 5, y - 5, 10, 10); else c.arc(x, y, k === 'c' ? 4 : 5.5, 0, Math.PI * 2);
      c.fillStyle = on ? '#63d4e8' : k === 'c' ? '#cfeff6' : '#fff'; c.fill(); c.strokeStyle = '#0b5f6e'; c.lineWidth = on ? 2.5 : 1.5; c.stroke();
    }
  });
  c.restore();
}

const HANDLE = 9;
TOOLS.select = {
  corners(b, m) { return [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([x, y]) => mApply(m, x, y)); },
  handleAt(pt) {
    const b = selBBox(); if (!b) return null; const c = this.corners(b, I).map(([x, y]) => toScr(x, y));
    const mid = (a, d) => [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2];
    const top = mid(c[0], c[1]); const rot = [top[0], top[1] - 30];
    const hs = { rot, nw: c[0], ne: c[1], se: c[2], sw: c[3], n: top, e: mid(c[1], c[2]), s: mid(c[2], c[3]), w: mid(c[3], c[0]) };
    for (const k in hs) if (Math.hypot(pt.sx - hs[k][0], pt.sy - hs[k][1]) < 20) return k;
    if (pt.x >= b.x0 && pt.x <= b.x1 && pt.y >= b.y0 && pt.y <= b.y1) return 'move';
    return null;
  },
  down(pt) {
    if (pe) {
      const f = peFind();
      if (f) {
        const [L, it] = f, hp = peHitPoint(it, pt);
        if (hp) { const was = pe.act && pe.act[0] === hp[0] && pe.act[1] === hp[1]; pe.act = hp; this.pd = { si: hp[0], pi: hp[1], moved: false, undo: false, was, sx: pt.sx, sy: pt.sy }; buildOptions(); requestRender(); return; }
        const ho = peHitOutline(it, pt);
        if (ho) { pushUndo(); const subs = it.sub.slice(); subs[ho.si] = ho.sub; peCommit(L, it, subs); pe.act = [ho.si, ho.at]; this.pd = { si: ho.si, pi: ho.at, moved: true, undo: true, was: false, sx: pt.sx, sy: pt.sy }; buildOptions(); requestRender(true); return; }
      }
      exitPointEdit();
    }
    const h = sel.size ? this.handleAt(pt) : null;
    if (h && h !== 'move') { this.begin(h, pt); return; }
    const hit = topItemAt(pt.x, pt.y, settings.select.all), now = performance.now();
    // double-tap a selected shape to edit its points
    if (hit && sel.has(hit[1].id) && hit[1].t === 'path' && this.lastTap && this.lastTap.id === hit[1].id && now - this.lastTap.t < 380) { this.lastTap = null; enterPointEdit(hit[0], hit[1]); return; }
    this.lastTap = hit ? { id: hit[1].id, t: now } : null;
    if (h === 'move') { this.begin(h, pt); return; }
    if (hit) { const [L, it] = hit; if (L !== activeLayer()) { activeLayerId = L.id; renderLayers(); requestRender(true); } selectItem(L, it); buildOptions(); this.begin('move', pt); return; }
    sel.clear(); dupChain = false; buildOptions(); this.marq = [pt.x, pt.y, pt.x, pt.y]; requestRender(true);
  },
  begin(h, pt) { this.drag = { h, x: pt.x, y: pt.y, b: selBBox() }; selXf = { ids: new Set(sel), m: I }; },
  move(pt) {
    if (this.pd) {
      const d = this.pd; if (!d.moved && Math.hypot(pt.sx - d.sx, pt.sy - d.sy) < 4) return; d.moved = true;
      const f = peFind(); if (!f) return; const [L, it] = f; if (!it.sub[d.si]) return; if (!d.undo) { pushUndo(); d.undo = true; }
      const [x, y] = snapOn() ? snapPoint(pt.x, pt.y) : [pt.x, pt.y];
      const subs = it.sub.slice(), e = explicitSub(subs[d.si]); e.p[d.pi * 2] = r2(x); e.p[d.pi * 2 + 1] = r2(y); subs[d.si] = { p: e.p, c: e.c, s: false, k: e.k };
      peCommit(L, it, subs); requestRender(true); return;
    }
    if (this.marq) { this.marq[2] = pt.x; this.marq[3] = pt.y; requestRender(); return; }
    const d = this.drag; if (!d) return; const b = d.b; let m = I;
    if (d.h === 'move') { let dx = pt.x - d.x, dy = pt.y - d.y; if (snapOn()) { const ax = d.x - b.x0 < (b.x1 - b.x0) / 2 ? b.x0 : b.x1, ay = d.y - b.y0 < (b.y1 - b.y0) / 2 ? b.y0 : b.y1; const [sx, sy] = snapPoint(ax + dx, ay + dy); dx = sx - ax; dy = sy - ay; } m = [1, 0, 0, 1, dx, dy]; }
    else if (d.h === 'rot') { const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2; let a = Math.atan2(pt.y - cy, pt.x - cx) - Math.atan2(d.y - cy, d.x - cx); const st = Math.PI / 12, sa = Math.round(a / st) * st; if (Math.abs(a - sa) < 0.06) a = sa; const c = Math.cos(a), s = Math.sin(a); m = mAbout(c, s, -s, c, cx, cy); this.angle = a; }
    else {
      const h = d.h; const ax = h.includes('w') ? b.x1 : h.includes('e') ? b.x0 : (b.x0 + b.x1) / 2, ay = h.includes('n') ? b.y1 : h.includes('s') ? b.y0 : (b.y0 + b.y1) / 2;
      const hx = h.includes('w') ? b.x0 : b.x1, hy = h.includes('n') ? b.y0 : b.y1;
      let sx = h === 'n' || h === 's' ? 1 : (pt.x - ax) / ((hx - ax) || 1), sy = h === 'e' || h === 'w' ? 1 : (pt.y - ay) / ((hy - ay) || 1);
      if (h.length === 2 && settings.select.ratio) { const k = Math.abs(sx) > Math.abs(sy) ? sx : sy; sx = sy = k; }
      if (Math.abs(sx) < 0.01) sx = 0.01 * Math.sign(sx || 1); if (Math.abs(sy) < 0.01) sy = 0.01 * Math.sign(sy || 1);
      m = mAbout(sx, 0, 0, sy, ax, ay);
    }
    selXf.m = m; requestRender(true);
  },
  up() {
    if (this.pd) { const d = this.pd; this.pd = null; snapMark = null; if (!d.moved && d.was) peSetKind(); else if (d.undo) changed(); else { buildOptions(); requestRender(); } return; }
    if (this.marq) {
      const [a, b, c, d] = this.marq; this.marq = null; const x0 = Math.min(a, c), x1 = Math.max(a, c), y0 = Math.min(b, d), y1 = Math.max(b, d);
      if ((x1 - x0) * view.zoom > 4 || (y1 - y0) * view.zoom > 4) {
        const layers = settings.select.all ? doc.layers : [activeLayer()];
        for (const L of layers) { if (!L.visible || L.locked) continue; for (const it of L.items) { if (it.er) continue; const bb = itemBBox(it); if (bb.x1 >= x0 && bb.x0 <= x1 && bb.y1 >= y0 && bb.y0 <= y1) selectItem(L, it, true); } }
      }
      buildOptions(); requestRender(true); return;
    }
    if (!this.drag) return; const m = selXf.m; this.drag = null; selXf = null;
    snapMark = null; if (!isIdentity(m)) applyToSelection(m, true); else requestRender(true);
  },
  cancel() { if (this.pd && this.pd.undo) changed(); this.pd = null; this.drag = null; this.marq = null; selXf = null; requestRender(true); },
  overlay(c) {
    if (pe) return peOverlay(c);
    if (this.marq) { const [a, b] = toScr(this.marq[0], this.marq[1]), [d, e] = toScr(this.marq[2], this.marq[3]); c.save(); c.fillStyle = 'rgba(99,212,232,.12)'; c.strokeStyle = '#63d4e8'; c.setLineDash([5, 4]); c.fillRect(a, b, d - a, e - b); c.strokeRect(a, b, d - a, e - b); c.restore(); }
    const b = selBBox(); if (!b) return; const m = selXf ? selXf.m : I; const q = this.corners(b, m).map(([x, y]) => toScr(x, y));
    c.save(); c.strokeStyle = '#63d4e8'; c.lineWidth = 1.5; c.beginPath(); q.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); c.stroke();
    const mid = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; const top = mid(q[0], q[1]);
    const ang = Math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]); const rot = [top[0] + Math.sin(ang) * 30, top[1] - Math.cos(ang) * 30];
    c.beginPath(); c.moveTo(top[0], top[1]); c.lineTo(rot[0], rot[1]); c.stroke();
    const dot = ([x, y], r = HANDLE / 2 + 2, round) => { c.beginPath(); if (round) c.arc(x, y, r, 0, Math.PI * 2); else c.rect(x - r, y - r, r * 2, r * 2); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#0b8aa0'; c.lineWidth = 1.5; c.stroke(); };
    q.forEach(p => dot(p)); [mid(q[0], q[1]), mid(q[1], q[2]), mid(q[2], q[3]), mid(q[3], q[0])].forEach(p => dot(p, 4.5)); dot(rot, 7, true);
    c.restore();
  },
};
