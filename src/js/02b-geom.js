// ---------- shape generators (sub-paths) ----------
// Circles and rounded corners are stored as true curves: four cubic arcs make an ellipse (12 numbers pairs),
// accurate to 0.03% of the radius.
const KAPPA = 0.5522847498;
function rectSub(x0, y0, x1, y1) { return { p: [x0, y0, x1, y0, x1, y1, x0, y1], c: true, s: false }; }
function rrectSub(x0, y0, x1, y1, rad) {
  const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0); const X0 = Math.min(x0, x1), Y0 = Math.min(y0, y1), X1 = X0 + w, Y1 = Y0 + h;
  const r = Math.min(rad, w / 2, h / 2); if (r <= 0.5) return rectSub(X0, Y0, X1, Y1);
  const k = r * (1 - KAPPA);
  const p = [X0 + r, Y0, X1 - r, Y0, X1 - k, Y0, X1, Y0 + k, X1, Y0 + r, X1, Y1 - r, X1, Y1 - k, X1 - k, Y1, X1 - r, Y1, X0 + r, Y1, X0 + k, Y1, X0, Y1 - k, X0, Y1 - r, X0, Y0 + r, X0, Y0 + k, X0 + k, Y0];
  return { p: p.map(r2), c: true, s: false, k: 'nncc'.repeat(4) };
}
function ellipseSub(cx, cy, rx, ry) {
  const kx = rx * KAPPA, ky = ry * KAPPA;
  const p = [cx + rx, cy, cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry, cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy, cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry, cx + kx, cy - ry, cx + rx, cy - ky];
  return { p: p.map(r2), c: true, s: false, k: 'ncc'.repeat(4) };
}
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

// ---------- point editing on sub-paths ----------
// An equivalent sub-path with an explicit kind string (old smooth open paths gain one point so they draw the same).
function explicitSub(s) {
  const n = s.p.length / 2;
  if (s.k && s.k.length === n) return { p: s.p.slice(), c: !!s.c, k: s.k };
  if (!s.s || n < 3) return { p: s.p.slice(), c: !!s.c, k: 'n'.repeat(n) };
  if (s.c) return { p: s.p.slice(), c: true, k: 'q'.repeat(n) };
  const p = s.p.slice(0, (n - 1) * 2); p.push((s.p[(n - 2) * 2] + s.p[(n - 1) * 2]) / 2, (s.p[(n - 2) * 2 + 1] + s.p[(n - 1) * 2 + 1]) / 2, s.p[(n - 1) * 2], s.p[(n - 1) * 2 + 1]);
  return { p, c: false, k: 'n' + 'q'.repeat(n - 2) + 'nn' };
}
// Nearest point on the outline: {seg, u, d2, x, y}
function nearestOnSub(s, x, y) {
  const e = explicitSub(s), segs = subSegments(e.p, e.k, e.c); let best = null;
  segs.forEach((g, gi) => {
    const N = g.t === 'L' ? 1 : 24;
    for (let i = 0; i <= N; i++) {
      let u = i / N; if (g.t === 'L') { const a = segEnd(e.p, g.s), b = segEnd(e.p, g.e), dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; u = L ? clamp(((x - a[0]) * dx + (y - a[1]) * dy) / L, 0, 1) : 0; }
      const [px, py] = segPoint(e.p, g, u), d2 = (px - x) ** 2 + (py - y) ** 2;
      if (!best || d2 < best.d2) best = { seg: gi, u, d2, x: px, y: py };
      if (g.t === 'L') break;
    }
  });
  return best ? { ...best, e, segs } : null;
}
// Split the outline at a point without changing its shape. Returns {sub, at} (index of the new corner point).
function insertPointInSub(s, x, y) {
  const hit = nearestOnSub(s, x, y); if (!hit) return null;
  const { e, segs } = hit, g = segs[hit.seg], u = clamp(hit.u, 0.02, 0.98), P = e.p, n = P.length / 2;
  const pt = (q) => segEnd(P, q), lp = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
  const add = []; // [x, y, kind] replacing the control points of the segment
  const S = pt(g.s), E = pt(g.e);
  if (g.s.m) add.push([...S, 'n']);
  if (g.t === 'L') add.push([...segPoint(P, g, u), 'n']);
  else if (g.t === 'Q') { const c = [P[g.c[0] * 2], P[g.c[0] * 2 + 1]], a = lp(S, c, u), b = lp(c, E, u), m = lp(a, b, u); add.push([...a, 'q'], [...m, 'n'], [...b, 'q']); }
  else { const c1 = [P[g.c[0] * 2], P[g.c[0] * 2 + 1]], c2 = [P[g.c[1] * 2], P[g.c[1] * 2 + 1]]; const a = lp(S, c1, u), b = lp(c1, c2, u), c = lp(c2, E, u), d = lp(a, b, u), f = lp(b, c, u), m = lp(d, f, u); add.push([...a, 'c'], [...d, 'c'], [...m, 'n'], [...f, 'c'], [...c, 'c']); }
  if (g.e.m) add.push([...E, 'n']);
  // where the new points go: replace the control points, or after the start point for a straight segment
  const outP = [], outK = []; let at = -1;
  const startIdx = g.c.length ? g.c[0] : g.s.i, skip = new Set(g.c); if (startIdx == null) return null;
  const put = () => { for (const [ax, ay, ak] of add) { outP.push(r2(ax), r2(ay)); outK.push(ak); } };
  for (let i = 0; i < n; i++) {
    if (g.c.length && i === startIdx) { put(); continue; }
    if (skip.has(i)) continue;
    outP.push(P[i * 2], P[i * 2 + 1]); outK.push(e.k[i]);
    if (!g.c.length && i === startIdx) put();
  }
  // the new on-curve point is the one closest to the tap
  let bd = Infinity; for (let i = 0; i < outK.length; i++) if (outK[i] === 'n') { const d = (outP[i * 2] - hit.x) ** 2 + (outP[i * 2 + 1] - hit.y) ** 2; if (d < bd) { bd = d; at = i; } }
  return { sub: { p: outP, c: e.c, s: false, k: outK.join('') }, at };
}
function removePointFromSub(s, i) {
  const e = explicitSub(s), n = e.p.length / 2; if (n <= (e.c ? 3 : 2)) return null;
  const p = e.p.slice(); p.splice(i * 2, 2); const k = e.k.slice(0, i) + e.k.slice(i + 1);
  return { p, c: e.c, s: false, k };
}
// Affine map that takes three spread-out points of a onto b (used to keep mirrored copies in step)
function fitAffine(a, b) {
  const n = a.length / 2; if (n < 3) return null;
  let i0 = 0, i1 = 0, i2 = 0, best = 0;
  for (let i = 1; i < n; i++) { const d = (a[i * 2] - a[0]) ** 2 + (a[i * 2 + 1] - a[1]) ** 2; if (d > best) { best = d; i1 = i; } }
  best = 0; for (let i = 0; i < n; i++) { const ar = Math.abs((a[i1 * 2] - a[0]) * (a[i * 2 + 1] - a[1]) - (a[i1 * 2 + 1] - a[1]) * (a[i * 2] - a[0])); if (ar > best) { best = ar; i2 = i; } }
  if (best < 1e-6) return null;
  const S = [a[i0 * 2], a[i0 * 2 + 1], a[i1 * 2], a[i1 * 2 + 1], a[i2 * 2], a[i2 * 2 + 1]], T = [b[i0 * 2], b[i0 * 2 + 1], b[i1 * 2], b[i1 * 2 + 1], b[i2 * 2], b[i2 * 2 + 1]];
  const Ms = [S[2] - S[0], S[3] - S[1], S[4] - S[0], S[5] - S[1], S[0], S[1]], Mt = [T[2] - T[0], T[3] - T[1], T[4] - T[0], T[5] - T[1], T[0], T[1]];
  const m = mMul(Mt, mInv(Ms));
  for (let i = 0; i < n; i++) { const [x, y] = mApply(m, a[i * 2], a[i * 2 + 1]); if (Math.abs(x - b[i * 2]) + Math.abs(y - b[i * 2 + 1]) > 0.6) return null; }
  return m;
}
