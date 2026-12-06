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

function layerGroups(layers = doc.layers) { const gs = []; for (const l of layers) { if (l.clip && gs.length) gs[gs.length - 1].push(l); else gs.push([l]); } return gs; }

// ---------- paints & textures ----------
const stopColor = (st) => (st[2] ?? 1) < 1 ? `rgba(${hexToRgb(st[1]).join(',')},${st[2]})` : st[1];
function paintStyle(c, f) {
  if (!isGrad(f)) return f;
  const g = f.g === 'rad' ? c.createRadialGradient(f.a[0], f.a[1], 0, f.a[0], f.a[1], Math.max(0.5, Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]))) : c.createLinearGradient(f.a[0], f.a[1], f.b[0], f.b[1]);
  for (const st of f.s) g.addColorStop(clamp(st[0], 0, 1), stopColor(st));
  return g;
}
const TEXTURES = [['none', 'None'], ['dots', 'Halftone'], ['lines', 'Hatch'], ['cross', 'Crosshatch'], ['grain', 'Grain'], ['stipple', 'Stipple']];
const texTiles = {};
function seeded(n) { let s = n; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
function texTile(kind, tone) {
  const key = kind + tone; if (texTiles[key]) return texTiles[key];
  const N = 128, c = mkCanvas(N, N), x = c.getContext('2d'); const col = tone === 'light' ? '#ffffff' : '#000000'; x.fillStyle = col;
  const dot = (px, py, r) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { x.beginPath(); x.arc(px + ox, py + oy, r, 0, Math.PI * 2); x.fill(); } };
  if (kind === 'dots') { dot(N / 2, N / 2, N * 0.3); dot(0, 0, N * 0.3); }
  else if (kind === 'lines') x.fillRect(0, N * 0.33, N, N * 0.34);
  else if (kind === 'cross') { x.fillRect(0, N * 0.4, N, N * 0.2); x.fillRect(N * 0.4, 0, N * 0.2, N); }
  else if (kind === 'stipple') { const rnd = seeded(7); for (let i = 0; i < 46; i++) dot(rnd() * N, rnd() * N, 1.6 + rnd() * 3.4); }
  else if (kind === 'grain') { const d = x.createImageData(N, N), rnd = seeded(11), [r, g, b] = hexToRgb(col); for (let i = 0; i < N * N; i++) { const v = rnd(); d.data[i * 4] = r; d.data[i * 4 + 1] = g; d.data[i * 4 + 2] = b; d.data[i * 4 + 3] = v > 0.55 ? (v - 0.55) * 560 : 0; } x.putImageData(d, 0, 0); }
  return texTiles[key] = c;
}
function texPattern(c, t) {
  const p = c.createPattern(texTile(t.k, t.t), 'repeat'); const m = new DOMMatrix();
  if (t.k === 'lines' || t.k === 'cross') m.rotateSelf(45);
  m.scaleSelf(t.s / 128); p.setTransform(m); return p;
}

function drawItem(c, it) {
  const ga = c.globalAlpha, op = it.op ?? 1;
  if (it.t === 'image') { const im = getImg(it.src); if (!im.complete || !im.naturalWidth) return; c.save(); if (it.m) c.transform(...it.m); c.globalAlpha = ga * op; c.drawImage(im, it.x, it.y, it.w, it.h); c.restore(); return; }
  const P = itemPath(it); c.globalAlpha = ga * op;
  if (it.er) { c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.fill(P); c.globalCompositeOperation = 'source-over'; }
  else {
    if (it.fill) {
      c.fillStyle = paintStyle(c, it.fill); c.fill(P, it.fr || 'nonzero');
      if (it.tex) { c.globalAlpha = ga * op * it.tex.o; c.fillStyle = texPattern(c, it.tex); c.fill(P, it.fr || 'nonzero'); c.globalAlpha = ga * op; }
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
  if (g.length > 1 || g[0].opacity < 1) return true;
  if (g[0].items.some(i => i.er)) return true;
  if (withLive && live && live.layerId === g[0].id && live.items.some(i => i.er)) return true;
  return false;
}
function renderGroup(c, g, t, W, H, opts = {}) {
  const base = g[0]; if (!base.visible || (opts.noRef && base.ref)) return;
  const withLive = !opts.noLive;
  if (!groupNeedsIsolation(g, withLive)) { drawLayerItems(c, base, t, withLive); c.setTransform(1, 0, 0, 1, 0, 0); return; }
  const A = scratch('a', W, H), ax = A.getContext('2d');
  drawLayerItems(ax, base, t, withLive);
  for (let i = 1; i < g.length; i++) {
    const L = g[i]; if (!L.visible || (opts.noRef && L.ref)) continue;
    const B = scratch('b', W, H), bx = B.getContext('2d');
    drawLayerItems(bx, L, t, withLive); bx.setTransform(1, 0, 0, 1, 0, 0);
    ax.setTransform(1, 0, 0, 1, 0, 0); ax.globalCompositeOperation = 'source-atop'; ax.globalAlpha = L.opacity; ax.drawImage(B, 0, 0); ax.globalCompositeOperation = 'source-over'; ax.globalAlpha = 1;
  }
  ax.setTransform(1, 0, 0, 1, 0, 0);
  c.setTransform(1, 0, 0, 1, 0, 0); const ga = c.globalAlpha; c.globalAlpha = ga * base.opacity; c.drawImage(A, 0, 0); c.globalAlpha = ga;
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
function traceGuide(tr, kind, w, h) {
  const mn = Math.min(w, h), m = mn * 0.04;
  if (kind === 'card') { const i = mn * 0.06, r = mn * 0.05, x0 = i, y0 = i, x1 = w - i, y1 = h - i; tr.moveTo(x0 + r, y0); tr.lineTo(x1 - r, y0); tr.quadraticCurveTo(x1, y0, x1, y0 + r); tr.lineTo(x1, y1 - r); tr.quadraticCurveTo(x1, y1, x1 - r, y1); tr.lineTo(x0 + r, y1); tr.quadraticCurveTo(x0, y1, x0, y1 - r); tr.lineTo(x0, y0 + r); tr.quadraticCurveTo(x0, y0, x0 + r, y0); tr.closePath(); }
  else if (kind === 'hex') { tr.moveTo(w / 2, m); tr.lineTo(w - m, h * 0.24); tr.lineTo(w - m, h * 0.76); tr.lineTo(w / 2, h - m); tr.lineTo(m, h * 0.76); tr.lineTo(m, h * 0.24); tr.closePath(); }
  else if (kind === 'circle') traceSub(tr, ellipseSub(w / 2, h / 2, w / 2 - m, h / 2 - m));
  else if (kind === 'diamond') { tr.moveTo(w / 2, m); tr.lineTo(w - m, h / 2); tr.lineTo(w / 2, h - m); tr.lineTo(m, h / 2); tr.closePath(); }
  else if (kind === 'shield') { tr.moveTo(m, m); tr.lineTo(w - m, m); tr.lineTo(w - m, h * 0.42); tr.quadraticCurveTo(w - m, h * 0.8, w / 2, h - m); tr.quadraticCurveTo(m, h * 0.8, m, h * 0.42); tr.closePath(); }
}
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
  const W = c.canvas.width, H = c.canvas.height; const t = [scale, 0, 0, scale, (opts.ox || 0), (opts.oy || 0)];
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (opts.bg && doc.bg) { c.fillStyle = doc.bg; c.fillRect(0, 0, W, H); }
  const layers = opts.layers || doc.layers;
  for (const g of layerGroups(layers)) renderGroup(c, g, t, W, H, { noLive: true, noRef: opts.noRef });
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (opts.mask && doc.guide !== 'none') { c.save(); c.setTransform(...t); c.globalCompositeOperation = 'destination-in'; c.fillStyle = '#000'; c.fill(guidePath2D()); c.restore(); }
}
function renderPNGBlob(scale, opts) {
  const c = mkCanvas(Math.round(doc.w * scale), Math.round(doc.h * scale)); const x = c.getContext('2d');
  renderDocTo(x, scale, { bg: opts.bg, noRef: true, mask: opts.mask });
  return new Promise(res => c.toBlob(b => res({ blob: b, canvas: c }), 'image/png'));
}
function thumbDataURL(max = 320) {
  const s = Math.min(max / doc.w, max / doc.h); const c = mkCanvas(Math.round(doc.w * s), Math.round(doc.h * s)); const x = c.getContext('2d');
  x.fillStyle = doc.bg || '#ffffff'; x.fillRect(0, 0, c.width, c.height);
  renderDocTo(x, s, { noRef: false });
  return c.toDataURL('image/jpeg', 0.82);
}

// ---------- SVG export ----------
function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
function svgPaint(f, D) {
  if (!isGrad(f)) return f; const id = 'd' + (D.n++);
  const stops = f.s.map(st => `<stop offset="${r2(st[0])}" stop-color="${st[1]}"${(st[2] ?? 1) < 1 ? ` stop-opacity="${st[2]}"` : ''}/>`).join('');
  if (f.g === 'rad') D.defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f.a[0]}" cy="${f.a[1]}" r="${r2(Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]))}">${stops}</radialGradient>`);
  else D.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f.a[0]}" y1="${f.a[1]}" x2="${f.b[0]}" y2="${f.b[1]}">${stops}</linearGradient>`);
  return `url(#${id})`;
}
const texURL = {};
function svgTex(t, D) {
  const id = 'd' + (D.n++), s = r2(t.s), col = t.t === 'light' ? '#fff' : '#000'; let inner;
  if (t.k === 'dots') inner = [[s / 2, s / 2], [0, 0], [s, 0], [0, s], [s, s]].map(([x, y]) => `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(s * 0.3)}"/>`).join('');
  else if (t.k === 'lines') inner = `<rect y="${r2(s * 0.33)}" width="${s}" height="${r2(s * 0.34)}"/>`;
  else if (t.k === 'cross') inner = `<rect y="${r2(s * 0.4)}" width="${s}" height="${r2(s * 0.2)}"/><rect x="${r2(s * 0.4)}" width="${r2(s * 0.2)}" height="${s}"/>`;
  else { const k = t.k + t.t; texURL[k] ||= texTile(t.k, t.t).toDataURL(); inner = `<image href="${texURL[k]}" width="${s}" height="${s}"/>`; }
  const rot = (t.k === 'lines' || t.k === 'cross') ? ' patternTransform="rotate(45)"' : '';
  D.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${s}" height="${s}"${rot}><g fill="${col}">${inner}</g></pattern>`);
  return `url(#${id})`;
}
function svgItem(it, white, D) {
  const op = it.op ?? 1; const opA = op < 1 ? ` opacity="${r2(op)}"` : '';
  if (it.t === 'image') { if (white) return `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="#fff"${it.m ? ` transform="matrix(${it.m.map(r2).join(' ')})"` : ''}/>`; return `<image href="${esc(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}"${opA}${it.m ? ` transform="matrix(${it.m.map(r2).join(' ')})"` : ''} preserveAspectRatio="none"/>`; }
  const w = new DWriter();
  if (it.t === 'stroke') traceStroke(w, it.pts, true); else for (const s of it.sub) traceSub(w, s);
  const fill = it.fill ? (white ? '#fff' : svgPaint(it.fill, D)) : 'none'; const fr = it.fr ? ` fill-rule="${it.fr}"` : '';
  let a = `<path d="${w}" fill="${fill}"${fr}${opA}`;
  if (it.t === 'path' && it.stroke && it.sw > 0) a += ` stroke="${white ? '#fff' : it.stroke}" stroke-width="${r2(it.sw)}" stroke-linecap="round" stroke-linejoin="round"`;
  a += '/>';
  if (it.tex && it.fill && !white) a += `<path d="${w}" fill="${svgTex(it.tex, D)}"${fr} opacity="${r2(it.tex.o * op)}"/>`;
  return a;
}
function buildSVG(opts = {}) {
  const D = { defs: [], n: 0 }, defs = D.defs; let n = 0;
  const layerBody = (L, white) => {
    let acc = '';
    for (const it of L.items) {
      if (it.er) { const id = 'e' + (n++); const w = new DWriter(); traceStroke(w, it.pts, true); defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${doc.w}" height="${doc.h}"><rect width="${doc.w}" height="${doc.h}" fill="#fff"/><path d="${w}" fill="#000"${(it.op ?? 1) < 1 ? ` fill-opacity="${r2(it.op)}"` : ''}/></mask>`); acc = `<g mask="url(#${id})">${acc}</g>`; }
      else acc += svgItem(it, white, D);
    }
    return acc;
  };
  let body = '';
  for (const g of layerGroups()) {
    const base = g[0]; if (!base.visible || base.ref) continue;
    let content = layerBody(base, false);
    for (let i = 1; i < g.length; i++) {
      const L = g[i]; if (!L.visible || L.ref) continue; const id = 'c' + (n++);
      defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${doc.w}" height="${doc.h}">${layerBody(base, true)}</mask>`);
      content += `<g mask="url(#${id})"${L.opacity < 1 ? ` opacity="${r2(L.opacity)}"` : ''}>${layerBody(L, false)}</g>`;
    }
    body += `<g id="${esc(base.name.replace(/\s+/g, '-'))}"${base.opacity < 1 ? ` opacity="${r2(base.opacity)}"` : ''}>${content}</g>`;
  }
  let clip = '';
  if (opts.mask && doc.guide !== 'none') { const w = new DWriter(); traceGuide(w, doc.guide, doc.w, doc.h); defs.push(`<clipPath id="frame"><path d="${w}"/></clipPath>`); clip = ' clip-path="url(#frame)"'; }
  const bg = opts.bg && doc.bg ? `<rect width="${doc.w}" height="${doc.h}" fill="${doc.bg}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.w}" height="${doc.h}" viewBox="0 0 ${doc.w} ${doc.h}"><title>${esc(doc.name)}</title><defs>${defs.join('')}</defs><g${clip}>${bg}${body}</g></svg>`;
}
