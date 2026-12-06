// ---------- ink stroke builder ----------
// Stabilises raw pointer samples, resamples them evenly, smooths, then assigns a radius per point
// from pressure and start/end taper. Live preview and the committed stroke use the same build.
class Ink {
  constructor(o) { Object.assign(this, o); this.raw = []; this.sx = null; this.len = 0; this.snap = null; }
  add(x, y, p) {
    if (this.sx === null) { this.sx = x; this.sy = y; this.sp = p; this.raw.push(x, y, p); return; }
    const k = 1 - this.stab * 0.92; // stab 0..1
    this.sx = lerp(this.sx, x, k); this.sy = lerp(this.sy, y, k); this.sp = lerp(this.sp, p, Math.min(1, k * 1.6));
    const n = this.raw.length; const d = Math.hypot(this.sx - this.raw[n - 3], this.sy - this.raw[n - 2]);
    if (d >= this.minStep) { this.raw.push(this.sx, this.sy, this.sp); this.len += d; }
  }
  finish(x, y, p) { // let the stabiliser catch up to where the pen actually lifted
    if (this.sx === null) return; const steps = Math.ceil(this.stab * 12);
    for (let i = 0; i < steps; i++) this.add(x, y, p);
    const n = this.raw.length; if (Math.hypot(x - this.raw[n - 3], y - this.raw[n - 2]) > this.minStep) this.raw.push(x, y, this.sp);
  }
  rOf(p) { const e = 1 - (1 - clamp(p, 0, 1)) ** 2; return (this.size / 2) * (1 - this.pressAmt * (1 - e)); }
  build() {
    if (this.snap) return this.snapPts();
    const raw = this.raw, n = raw.length / 3; if (!n) return [];
    if (n === 1) return [raw[0], raw[1], Math.max(0.3, this.rOf(raw[2]))];
    // resample evenly along the polyline
    const sp = clamp(this.size * 0.12, 0.5, 2.5); const out = [raw[0], raw[1], raw[2]]; let carry = 0;
    for (let i = 1; i < n; i++) {
      const ax = raw[i * 3 - 3], ay = raw[i * 3 - 2], ap = raw[i * 3 - 1], bx = raw[i * 3], by = raw[i * 3 + 1], bp = raw[i * 3 + 2];
      const d = Math.hypot(bx - ax, by - ay); if (!d) continue; let t = sp - carry;
      while (t <= d) { const u = t / d; out.push(lerp(ax, bx, u), lerp(ay, by, u), lerp(ap, bp, u)); t += sp; }
      carry = d - (t - sp);
    }
    out.push(raw[n * 3 - 3], raw[n * 3 - 2], raw[n * 3 - 1]);
    // light smoothing (ends pinned)
    const m = out.length / 3; let sm = out.slice();
    for (let pass = 0; pass < 2; pass++) { const src = sm.slice(); for (let i = 1; i < m - 1; i++) for (let k = 0; k < 2; k++) sm[i * 3 + k] = (src[i * 3 - 3 + k] + 2 * src[i * 3 + k] + src[i * 3 + 3 + k]) / 4; }
    // distances for taper
    const dist = new Float32Array(m); for (let i = 1; i < m; i++) dist[i] = dist[i - 1] + Math.hypot(sm[i * 3] - sm[i * 3 - 3], sm[i * 3 + 1] - sm[i * 3 - 2]);
    const total = dist[m - 1]; const Ls = this.taperS * this.size * 5, Le = this.taperE * this.size * 5;
    const pts = new Array(m * 3);
    for (let i = 0; i < m; i++) {
      let r = this.rOf(sm[i * 3 + 2]);
      if (Ls > 0) r *= Math.sin(Math.min(1, Math.max(0.06, dist[i] / Math.min(Ls, total * 0.5 || 1))) * Math.PI / 2);
      if (Le > 0) r *= Math.sin(Math.min(1, Math.max(0.06, (total - dist[i]) / Math.min(Le, total * 0.5 || 1))) * Math.PI / 2);
      pts[i * 3] = r2(sm[i * 3]); pts[i * 3 + 1] = r2(sm[i * 3 + 1]); pts[i * 3 + 2] = r2(Math.max(0.25, r));
    }
    return pts;
  }
  avgR() { let s = 0, n = 0; for (let i = 2; i < this.raw.length; i += 3) { s += this.rOf(this.raw[i]); n++; } return n ? s / n : this.size / 2; }
  // QuickShape: hold still at the end of a stroke to snap it into a straight line or an ellipse
  trySnap(hx, hy) {
    const raw = this.raw, n = raw.length / 3; if (n < 4) return null;
    const x0 = raw[0], y0 = raw[1]; const chord = Math.hypot(hx - x0, hy - y0); const r = this.avgR();
    if (this.len > 40 / view.zoom && chord < this.len * 0.28) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let i = 0; i < n; i++) { a = Math.min(a, raw[i * 3]); b = Math.min(b, raw[i * 3 + 1]); c = Math.max(c, raw[i * 3]); d = Math.max(d, raw[i * 3 + 1]); }
      const cx = (a + c) / 2, cy = (b + d) / 2;
      this.snap = { kind: 'ellipse', cx, cy, rx: (c - a) / 2, ry: (d - b) / 2, r, ref: Math.hypot(hx - cx, hy - cy) || 1, k: 1 };
      return 'Ellipse';
    }
    if (chord > 12 / view.zoom) { const [sx, sy] = snapOn() ? snapPoint(x0, y0) : [x0, y0]; this.snap = { kind: 'line', x0: sx, y0: sy, x1: hx, y1: hy, r }; this.moveSnap(hx, hy); return 'Line'; }
    return null;
  }
  moveSnap(x, y) {
    const s = this.snap; if (!s) return;
    if (s.kind === 'line') {
      if (snapOn()) { [s.x1, s.y1] = snapPoint(x, y); return; }
      let dx = x - s.x0, dy = y - s.y0; const L = Math.hypot(dx, dy), a = Math.atan2(dy, dx), step = Math.PI / 12; const sa = Math.round(a / step) * step;
      if (Math.abs(sa - a) < 0.07) { dx = Math.cos(sa) * L; dy = Math.sin(sa) * L; }
      s.x1 = s.x0 + dx; s.y1 = s.y0 + dy;
    } else { s.k = Math.max(0.05, Math.hypot(x - s.cx, y - s.cy) / s.ref); }
  }
  snapPts() {
    const s = this.snap;
    if (s.kind === 'line') { const L = Math.hypot(s.x1 - s.x0, s.y1 - s.y0); const n = Math.max(2, Math.ceil(L / 6)); const out = []; for (let i = 0; i <= n; i++) out.push(r2(lerp(s.x0, s.x1, i / n)), r2(lerp(s.y0, s.y1, i / n)), r2(s.r)); return out; }
    const rx = s.rx * s.k, ry = s.ry * s.k; const circ = Math.PI * (rx + ry); const n = clamp(Math.ceil(circ / 3), 24, 720); const out = [];
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; out.push(r2(s.cx + Math.cos(a) * rx), r2(s.cy + Math.sin(a) * ry), r2(s.r)); }
    return out;
  }
}

// ---------- shape generators (sub-paths) ----------
function rectSub(x0, y0, x1, y1) { return { p: [x0, y0, x1, y0, x1, y1, x0, y1], c: true, s: false }; }
function rrectSub(x0, y0, x1, y1, rad) {
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0); const X0 = Math.min(x0, x1), Y0 = Math.min(y0, y1), X1 = X0 + w, Y1 = Y0 + h;
  const r = Math.min(rad, w / 2, h / 2); if (r <= 0.5) return rectSub(X0, Y0, X1, Y1);
  const p = []; const seg = 10;
  const corner = (cx, cy, a0) => { for (let i = 0; i <= seg; i++) { const a = a0 + (i / seg) * Math.PI / 2; p.push(r2(cx + Math.cos(a) * r), r2(cy + Math.sin(a) * r)); } };
  corner(X1 - r, Y0 + r, -Math.PI / 2); corner(X1 - r, Y1 - r, 0); corner(X0 + r, Y1 - r, Math.PI / 2); corner(X0 + r, Y0 + r, Math.PI);
  return { p, c: true, s: false };
}
function ellipseSub(cx, cy, rx, ry) { const N = 24, k = 1 / Math.cos(Math.PI / N); const p = []; for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; p.push(r2(cx + Math.cos(a) * rx * k), r2(cy + Math.sin(a) * ry * k)); } return { p, c: true, s: true }; }
function ngonSub(cx, cy, rx, ry, n) { const p = []; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI * 2; p.push(r2(cx + Math.cos(a) * rx), r2(cy + Math.sin(a) * ry)); } return { p, c: true, s: false }; }
function starSub(cx, cy, rx, ry, n, inner) { const p = []; for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + (i / (n * 2)) * Math.PI * 2; const k = i % 2 ? inner : 1; p.push(r2(cx + Math.cos(a) * rx * k), r2(cy + Math.sin(a) * ry * k)); } return { p, c: true, s: false }; }
function gemSub(x0, y0, x1, y1) { const X = (u) => r2(lerp(x0, x1, u)), Y = (v) => r2(lerp(y0, y1, v)); return { p: [X(0.22), Y(0), X(0.78), Y(0), X(1), Y(0.34), X(0.5), Y(1), X(0), Y(0.34)], c: true, s: false }; }

function shapeItem(kind, x0, y0, x1, y1, o) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2;
  const X0 = Math.min(x0, x1), Y0 = Math.min(y0, y1), X1 = Math.max(x0, x1), Y1 = Math.max(y0, y1);
  let sub;
  if (kind === 'line') return { t: 'path', sub: [{ p: [r2(x0), r2(y0), r2(x1), r2(y1)], c: false, s: false }], fill: null, stroke: o.color, sw: o.size, op: o.op };
  if (kind === 'rect') sub = rectSub(X0, Y0, X1, Y1);
  else if (kind === 'rrect') sub = rrectSub(X0, Y0, X1, Y1, o.radius * Math.min(rx, ry));
  else if (kind === 'ellipse') sub = ellipseSub(cx, cy, rx, ry);
  else if (kind === 'ngon') sub = ngonSub(cx, cy, rx, ry, o.sides);
  else if (kind === 'star') sub = starSub(cx, cy, rx, ry, o.sides, o.inner);
  else if (kind === 'gem') sub = gemSub(X0, Y0, X1, Y1);
  const it = { t: 'path', sub: [sub], op: o.op, fill: null, stroke: null, sw: 0 };
  if (o.style === 'fill' || o.style === 'both') it.fill = o.color;
  if (o.style === 'outline') { it.stroke = o.color; it.sw = o.size; }
  if (o.style === 'both') { it.stroke = o.color2; it.sw = o.size; }
  return it;
}
