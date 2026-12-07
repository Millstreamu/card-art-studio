// ---------- view + rendering ----------
const stage = $('#stage'), cv = $('#view'), ctx = cv.getContext('2d');
let dpr = Math.min(2, window.devicePixelRatio || 1);
let vw = 0, vh = 0; // stage size in CSS px
const view = { zoom: 1, x: 0, y: 0 };
const toDoc = (sx, sy) => [(sx - view.x) / view.zoom, (sy - view.y) / view.zoom];
const toScr = (x, y) => [x * view.zoom + view.x, y * view.zoom + view.y];

// live state the renderer reads
let live = null;        // { layerId, items:[...], symmetric:bool }
let selXf = null;       // { ids:Set, m } transform preview of the selection
let gestureSnap = null; // { canvas, view } bitmap used while pinching

const imgCache = new Map();
function getImg(src) {
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.onload = () => requestRender(true); im.src = src; imgCache.set(src, im); }
  return im;
}

function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h); return c; }
const pool = {};
function scratch(i, w, h) { const k = i + ':' + w + 'x' + h; let c = pool[k]; if (!c) { c = pool[k] = mkCanvas(w, h); } const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, w, h); return c; }
let belowC = mkCanvas(1, 1), aboveC = mkCanvas(1, 1);

function resize() {
  const r = stage.getBoundingClientRect(); vw = r.width; vh = r.height;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
  belowC = mkCanvas(cv.width, cv.height); aboveC = mkCanvas(cv.width, cv.height);
  for (const k in pool) delete pool[k];
  requestRender(true);
}
function fitView() {
  if (!doc || !vw) return; const pad = 36;
  view.zoom = Math.min((vw - pad * 2) / doc.w, (vh - pad * 2) / doc.h);
  view.x = (vw - doc.w * view.zoom) / 2; view.y = (vh - doc.h * view.zoom) / 2;
  requestRender(true); updateHud();
}
function updateHud() { $('#hud').textContent = Math.round(view.zoom * 100) + '%  ·  ' + doc.w + ' × ' + doc.h; }


// ---------- paints & textures ----------
const stopColor = (st) => (st[2] ?? 1) < 1 ? `rgba(${hexToRgb(st[1]).join(',')},${st[2]})` : st[1];
function paintStyle(c, f, bb) {
  if (!isGrad(f)) return f; f = absPaint(f, bb);
  const g = f.g === 'rad' ? c.createRadialGradient(f.a[0], f.a[1], 0, f.a[0], f.a[1], Math.max(0.5, Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]))) : c.createLinearGradient(f.a[0], f.a[1], f.b[0], f.b[1]);
  for (const st of f.s) g.addColorStop(clamp(st[0], 0, 1), stopColor(st));
  return g;
}
const texTiles = {};
function texTile(kind, tone) {
  const key = kind + tone; if (texTiles[key]) return texTiles[key];
  const N = TILE, c = mkCanvas(N, N), x = c.getContext('2d'); const col = tone === 'light' ? '#ffffff' : '#000000'; x.fillStyle = col;
  const dot = (px, py, r) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { x.beginPath(); x.arc(px + ox, py + oy, r, 0, Math.PI * 2); x.fill(); } };
  if (kind === 'dots') { dot(N / 2, N / 2, N * 0.3); dot(0, 0, N * 0.3); }
  else if (kind === 'lines') x.fillRect(0, N * 0.33, N, N * 0.34);
  else if (kind === 'cross') { x.fillRect(0, N * 0.4, N, N * 0.2); x.fillRect(N * 0.4, 0, N * 0.2, N); }
  else if (kind === 'stipple') { for (const [px, py, r] of stippleDots()) dot(px, py, r); }
  else if (kind === 'grain') { const d = x.createImageData(N, N), a = grainAlpha(), [r, g, b] = hexToRgb(col); for (let i = 0; i < N * N; i++) { d.data[i * 4] = r; d.data[i * 4 + 1] = g; d.data[i * 4 + 2] = b; d.data[i * 4 + 3] = a[i]; } x.putImageData(d, 0, 0); }
  return texTiles[key] = c;
}
function texPattern(c, t) {
  const p = c.createPattern(texTile(t.k, t.t), 'repeat'); const m = new DOMMatrix();
  if (t.k === 'lines' || t.k === 'cross') m.rotateSelf(45);
  m.scaleSelf(t.s / TILE); p.setTransform(m); return p;
}

function drawItem(c, it) {
  const ga = c.globalAlpha, op = it.op ?? 1;
  if (it.t === 'image') { const im = getImg(it.src); if (!im.complete || !im.naturalWidth) return; c.save(); if (it.m) c.transform(...it.m); c.globalAlpha = ga * op; c.drawImage(im, it.x, it.y, it.w, it.h); c.restore(); return; }
  const P = itemPath(it); c.globalAlpha = ga * op;
  if (it.er) { c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.fill(P); c.globalCompositeOperation = 'source-over'; }
  else {
    if (it.fill) {
      c.fillStyle = paintStyle(c, it.fill, isGrad(it.fill) ? itemBBox(it) : null); c.fill(P, it.fr || 'nonzero');
      for (const t of texList(it.tex)) { c.globalAlpha = ga * op * t.o; c.fillStyle = texPattern(c, t); c.fill(P, it.fr || 'nonzero'); c.globalAlpha = ga * op; }
    }
    if (it.stroke && it.sw > 0) { c.lineWidth = it.sw; c.lineJoin = 'round'; c.lineCap = 'round'; c.strokeStyle = it.stroke; c.stroke(P); }
  }
  c.globalAlpha = ga;
}
// Draw a layer's items (plus the live preview when it belongs to this layer) with the doc->pixel transform t.
function drawLayerItems(c, layer, t, withLive) {
  c.setTransform(...t);
  for (const it of layer.items) {
    if (selXf && selXf.ids.has(it.id)) { c.save(); c.transform(...selXf.m); drawItem(c, it); c.restore(); }
    else drawItem(c, it);
  }
  if (withLive && live && live.layerId === layer.id) {
    for (const m of live.mats || [I]) { c.save(); c.transform(...m); for (const it of live.items) drawItem(c, it); c.restore(); }
  }
}
function groupNeedsIsolation(g, withLive) {
  if (g.length > 1 || g[0].opacity < 1 || hasFx(g[0])) return true;
  if (g[0].items.some(i => i.er)) return true;
  if (withLive && live && live.layerId === g[0].id && live.items.some(i => i.er)) return true;
  return false;
}
// ---------- layer effects: texture overlay, blur, glow and drop shadow ----------
const canFilter = typeof ctx.filter === 'string';
function blurCanvas(src, sigma, W, H, key) {
  const F = scratch(key, W, H), fx = F.getContext('2d');
  if (canFilter) { fx.filter = `blur(${r2(sigma)}px)`; fx.drawImage(src, 0, 0); fx.filter = 'none'; return F; }
  // older Safari: shrink and enlarge again, a soft approximation of a blur
  const k = Math.max(1, Math.round(sigma / 1.2 * 2) / 2), w = Math.max(1, Math.round(W / k)), h = Math.max(1, Math.round(H / k));
  const S = scratch(key + 's', w, h), sx = S.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(src, 0, 0, w, h);
  fx.imageSmoothingQuality = 'high'; fx.drawImage(S, 0, 0, W, H); return F;
}
function layerFx(B, L, t, W, H) { // texture and blur on the layer's own pixels; returns the canvas to composite
  const f = L.fx; if (!f) return B; const bx = B.getContext('2d');
  for (const tx of texList(f.tex)) { bx.save(); bx.setTransform(...t); bx.globalCompositeOperation = 'source-atop'; bx.globalAlpha = tx.o; bx.fillStyle = texPattern(bx, tx); bx.fillRect(-t[4] / t[0], -t[5] / t[3], W / t[0], H / t[3]); bx.restore(); }
  if (f.blur > 0 && f.blur * t[0] >= 0.3) return blurCanvas(B, f.blur * t[0], W, H, 'f');
  return B;
}
function drawHalo(x, S, f, t, op, W, H) { // glow and shadow: a tinted, blurred copy of the layer's shape
  for (const [h, dx, dy] of [[f.shadow, f.shadow && f.shadow.x, f.shadow && f.shadow.y], [f.glow, 0, 0]]) {
    if (!h || !(h.o > 0)) continue;
    const G = scratch('g', W, H), gx = G.getContext('2d'); gx.drawImage(S, 0, 0); gx.globalCompositeOperation = 'source-in'; gx.fillStyle = h.c; gx.fillRect(0, 0, W, H);
    const B = h.r * t[0] >= 0.3 ? blurCanvas(G, h.r * t[0], W, H, 'k') : G;
    x.globalAlpha = clamp(h.o, 0, 1) * op; x.drawImage(B, (dx || 0) * t[0], (dy || 0) * t[3]); x.globalAlpha = 1;
  }
}
function renderGroup(c, g, t, W, H, opts = {}) {
  const withLive = !opts.noLive, skip = (L) => !L.visible || (opts.noRef && L.ref);
  if (!groupNeedsIsolation(g, withLive)) { if (!skip(g[0])) { drawLayerItems(c, g[0], t, withLive); c.setTransform(1, 0, 0, 1, 0, 0); } return; }
  const A = scratch('a', W, H), ax = A.getContext('2d'); let Hc = null, empty = true;
  for (let i = 0; i < g.length; i++) {
    const L = g[i]; if (skip(L)) continue;
    const isClip = i > 0 && L.clip; if (isClip && empty) continue;
    if (empty && !hasFx(L)) { // first layer, no effects: draw straight in and fade by its opacity
      drawLayerItems(ax, L, t, withLive); ax.setTransform(1, 0, 0, 1, 0, 0);
      if (L.opacity < 1) { ax.globalCompositeOperation = 'destination-in'; ax.globalAlpha = L.opacity; ax.fillRect(0, 0, W, H); ax.globalCompositeOperation = 'source-over'; ax.globalAlpha = 1; }
      empty = false; continue;
    }
    const B = scratch('b', W, H), bx = B.getContext('2d');
    drawLayerItems(bx, L, t, withLive); bx.setTransform(1, 0, 0, 1, 0, 0);
    const S = layerFx(B, L, t, W, H), f = L.fx;
    if (f && (f.glow || f.shadow)) {
      if (isClip) { ax.globalCompositeOperation = 'source-atop'; drawHalo(ax, S, f, t, L.opacity, W, H); ax.globalCompositeOperation = 'source-over'; }
      else { if (!Hc) Hc = scratch('h', W, H); drawHalo(Hc.getContext('2d'), S, f, t, L.opacity, W, H); }
    }
    ax.globalAlpha = L.opacity; ax.globalCompositeOperation = isClip ? 'source-atop' : 'source-over'; ax.drawImage(S, 0, 0);
    ax.globalAlpha = 1; ax.globalCompositeOperation = 'source-over'; empty = false;
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (Hc) c.drawImage(Hc, 0, 0);
  if (!empty) c.drawImage(A, 0, 0);
}

let full = true, rafId = 0;
function requestRender(fullRedraw) { if (fullRedraw) full = true; if (!rafId) rafId = requestAnimationFrame(render); }
function docT() { return [view.zoom * dpr, 0, 0, view.zoom * dpr, view.x * dpr, view.y * dpr]; }

function render() {
  rafId = 0; if (!doc) return;
  const W = cv.width, H = cv.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  if (gestureSnap) { // fast path while pinching: scale the last frame
    const s = view.zoom / gestureSnap.view.zoom;
    ctx.setTransform(s, 0, 0, s, (view.x - gestureSnap.view.x * s) * dpr, (view.y - gestureSnap.view.y * s) * dpr);
    ctx.drawImage(gestureSnap.canvas, 0, 0); ctx.setTransform(1, 0, 0, 1, 0, 0); return;
  }
  const t = docT();
  const groups = layerGroups(); const al = activeLayer();
  const ai = groups.findIndex(g => g.includes(al));
  if (full) {
    for (const [C, from, to] of [[belowC, 0, ai], [aboveC, ai + 1, groups.length]]) {
      const x = C.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H);
      for (let i = from; i < to; i++) renderGroup(x, groups[i], t, W, H);
    }
    full = false;
  }
  // artboard
  const [ax0, ay0] = toScr(0, 0); const bw = doc.w * view.zoom, bh = doc.h * view.zoom;
  ctx.save(); ctx.scale(dpr, dpr);
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 24; ctx.fillStyle = doc.bg || '#ffffff'; ctx.fillRect(ax0, ay0, bw, bh); ctx.shadowColor = 'transparent';
  if (!doc.bg) { ctx.save(); ctx.beginPath(); ctx.rect(ax0, ay0, bw, bh); ctx.clip(); ctx.fillStyle = '#d9dce2'; const s = 12; for (let y = 0; y * s < bh; y++) for (let x = (y % 2); x * s < bw; x += 2) ctx.fillRect(ax0 + x * s, ay0 + y * s, s, s); ctx.restore(); }
  ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(ax0 * dpr, ay0 * dpr, bw * dpr, bh * dpr); ctx.clip();
  ctx.drawImage(belowC, 0, 0);
  if (ai >= 0) renderGroup(ctx, groups[ai], t, W, H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(aboveC, 0, 0);
  ctx.restore();
  drawOverlays();
}

// ---------- overlays (screen space) ----------
function guidePath2D(kind = doc.guide) { const p = new Path2D(); traceGuide(p, kind, doc.w, doc.h); return p; }

function drawOverlays() {
  const c = ctx; c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const z = view.zoom;
  // grid
  if (doc.grid.show) {
    const g = doc.grid.size; if (g * z >= 5) {
      c.save(); const [x0, y0] = toScr(0, 0); c.beginPath(); c.rect(x0, y0, doc.w * z, doc.h * z); c.clip(); c.beginPath();
      if (doc.grid.type === 'iso') {
        const w = g * Math.sqrt(3) / 2, t = 1 / Math.sqrt(3), seg = (ax, ay, bx, by) => { const [p, q] = toScr(ax, ay), [r, s] = toScr(bx, by); c.moveTo(p, q); c.lineTo(r, s); };
        for (let x = w; x < doc.w; x += w) seg(x, 0, x, doc.h);
        const k0 = Math.floor(-doc.w * t / g) - 1, k1 = Math.ceil((doc.h + doc.w * t) / g) + 1;
        for (let k = k0; k <= k1; k++) { seg(0, k * g, doc.w, k * g + doc.w * t); seg(0, k * g, doc.w, k * g - doc.w * t); }
      } else {
        for (let x = g; x < doc.w; x += g) { const sx = Math.round(x0 + x * z) + .5; c.moveTo(sx, y0); c.lineTo(sx, y0 + doc.h * z); }
        for (let y = g; y < doc.h; y += g) { const sy = Math.round(y0 + y * z) + .5; c.moveTo(x0, sy); c.lineTo(x0 + doc.w * z, sy); }
      }
      c.strokeStyle = doc.grid.snap ? 'rgba(99,212,232,.4)' : 'rgba(99,212,232,.26)'; c.lineWidth = 1; c.stroke(); c.restore();
    }
  }
  // frame guide: shade outside, dashed outline
  if (doc.guide !== 'none') {
    c.save(); c.translate(view.x, view.y); c.scale(z, z);
    const gp = guidePath2D();
    if (doc.guideShade > 0) { const outer = new Path2D(); outer.rect(0, 0, doc.w, doc.h); outer.addPath(gp); c.fillStyle = `rgba(12,14,18,${doc.guideShade})`; c.fill(outer, 'evenodd'); }
    c.setLineDash([8 / z, 6 / z]); c.lineWidth = 1.5 / z; c.strokeStyle = 'rgba(99,212,232,.9)'; c.stroke(gp); c.restore();
  }
  // symmetry guides
  if (doc.sym.mode !== 'off') {
    const [cx, cy] = toScr(doc.sym.cx, doc.sym.cy); const R = Math.hypot(vw, vh);
    c.save(); c.strokeStyle = 'rgba(232,185,79,.85)'; c.lineWidth = 1.25; c.setLineDash([6, 5]); c.beginPath();
    const m = doc.sym.mode;
    if (m === 'x' || m === 'xy') { c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); }
    if (m === 'y' || m === 'xy') { c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); }
    if (m === 'radial' || m === 'kaleido') { const n = doc.sym.n; for (let k = 0; k < n; k++) { const a = -Math.PI / 2 + (Math.PI * 2 * k) / n; c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); } }
    c.stroke(); c.setLineDash([]);
    c.fillStyle = symCenterDrag ? '#e8b94f' : 'rgba(16,19,24,.85)'; c.strokeStyle = '#e8b94f'; c.lineWidth = 2;
    c.beginPath(); c.arc(cx, cy, symCenterMode ? 11 : 5, 0, Math.PI * 2); c.fill(); c.stroke(); c.restore();
  }
  // tool overlay (selection box, polygon points, cursor...)
  const tl = TOOLS[currentTool]; if (tl && tl.overlay) tl.overlay(c);
  if (snapMark && (activePointer != null || currentTool === 'poly')) {
    const [sx, sy] = toScr(snapMark[0], snapMark[1]); c.save(); c.translate(sx, sy); c.rotate(Math.PI / 4);
    c.fillStyle = snapMark[2] ? '#e8b94f' : '#63d4e8'; c.strokeStyle = '#101318'; c.lineWidth = 1.5; c.fillRect(-5, -5, 10, 10); c.strokeRect(-5, -5, 10, 10); c.restore();
  }
  if (hover && !activePointer && (currentTool === 'pen' || currentTool === 'eraser')) {
    const r = (currentTool === 'pen' ? settings.pen.size : settings.eraser.size) / 2 * z;
    c.beginPath(); c.arc(hover[0], hover[1], Math.max(r, 1.5), 0, Math.PI * 2); c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.5; c.stroke(); c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = .75; c.stroke();
  }
  c.restore();
}

// ---------- offscreen renderers used by export, fill and thumbnails ----------
function renderDocTo(c, scale, opts = {}) {
  const W = c.canvas.width, H = c.canvas.height; const t = [scale, 0, 0, opts.sy || scale, (opts.ox || 0), (opts.oy || 0)];
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (opts.bg && doc.bg) { c.fillStyle = doc.bg; c.fillRect(0, 0, W, H); }
  const layers = opts.layers || doc.layers;
  for (const g of layerGroups(layers)) renderGroup(c, g, t, W, H, { noLive: true, noRef: opts.noRef });
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (opts.mask && doc.guide !== 'none') { c.save(); c.setTransform(...t); c.globalCompositeOperation = 'destination-in'; c.fillStyle = '#000'; c.fill(guidePath2D()); c.restore(); }
}
// opts.width / opts.height give an exact pixel size; otherwise the drawing is scaled by `scale`.
// With opts.crop the drawing covers width × height and is centred (edges trimmed), like CSS object-fit: cover.
function renderPNGBlob(scale, opts = {}) {
  let w, h, sx, sy, ox = 0, oy = 0;
  if (opts.crop && opts.width && opts.height) { w = Math.round(opts.width); h = Math.round(opts.height); sx = sy = Math.max(w / doc.w, h / doc.h); ox = (w - doc.w * sx) / 2; oy = (h - doc.h * sy) / 2; }
  else { w = Math.max(1, Math.round(opts.width || doc.w * scale)); h = Math.max(1, Math.round(opts.height || doc.h * w / doc.w)); sx = w / doc.w; sy = h / doc.h; }
  const c = mkCanvas(w, h); const x = c.getContext('2d');
  renderDocTo(x, sx, { sy, ox, oy, bg: opts.bg, noRef: true, mask: opts.mask });
  return new Promise(res => c.toBlob(b => res({ blob: b, canvas: c }), 'image/png'));
}
function thumbDataURL(max = 320) {
  const s = Math.min(max / doc.w, max / doc.h); const c = mkCanvas(Math.round(doc.w * s), Math.round(doc.h * s)); const x = c.getContext('2d');
  x.fillStyle = doc.bg || '#ffffff'; x.fillRect(0, 0, c.width, c.height);
  renderDocTo(x, s, { noRef: false });
  return c.toDataURL('image/jpeg', 0.82);
}
