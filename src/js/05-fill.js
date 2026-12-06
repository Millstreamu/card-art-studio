// ---------- fill bucket: raster flood fill, traced back into a clean vector shape ----------
function dilate(mask, W, H, r) {
  if (r <= 0) return mask;
  const N = W * H, d = new Float32Array(N), INF = 1e9, D = Math.SQRT2;
  for (let i = 0; i < N; i++) d[i] = mask[i] ? 0 : INF;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; let v = d[i]; if (!v) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) { v = Math.min(v, d[i - W] + 1); if (x > 0) v = Math.min(v, d[i - W - 1] + D); if (x < W - 1) v = Math.min(v, d[i - W + 1] + D); }
    d[i] = v;
  }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
    const i = y * W + x; let v = d[i]; if (!v) continue;
    if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < H - 1) { v = Math.min(v, d[i + W] + 1); if (x < W - 1) v = Math.min(v, d[i + W + 1] + D); if (x > 0) v = Math.min(v, d[i + W - 1] + D); }
    d[i] = v;
  }
  const out = new Uint8Array(N); for (let i = 0; i < N; i++) out[i] = d[i] <= r ? 1 : 0; return out;
}
function floodRegion(bar, W, H, seed) {
  const reg = new Uint8Array(W * H); const stack = [seed];
  while (stack.length) {
    const i0 = stack.pop(); if (reg[i0] || bar[i0]) continue;
    const y = (i0 / W) | 0, row = y * W; let xl = i0 - row, xr = xl;
    while (xl > 0 && !reg[row + xl - 1] && !bar[row + xl - 1]) xl--;
    while (xr < W - 1 && !reg[row + xr + 1] && !bar[row + xr + 1]) xr++;
    for (let x = xl; x <= xr; x++) reg[row + x] = 1;
    for (const ny of [y - 1, y + 1]) {
      if (ny < 0 || ny >= H) continue; const nr = ny * W; let inSpan = false;
      for (let x = xl; x <= xr; x++) { const j = nr + x; const ok = !reg[j] && !bar[j]; if (ok && !inSpan) { stack.push(j); inSpan = true; } else if (!ok) inSpan = false; }
    }
  }
  return reg;
}
// Marching squares with directed edges (inside on the left), chained into closed loops.
function traceContours(mask, W, H) {
  const KW = 2 * W + 6; const nxt = new Map();
  const key = (X2, Y2) => (Y2 + 2) * KW + (X2 + 2);
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? 0 : mask[y * W + x];
  const seg = (a, b) => nxt.set(a, b);
  for (let y = -1; y < H; y++) {
    for (let x = -1; x < W; x++) {
      const cs = at(x, y) * 8 + at(x + 1, y) * 4 + at(x + 1, y + 1) * 2 + at(x, y + 1); if (cs === 0 || cs === 15) continue;
      const T = key(2 * x + 1, 2 * y), R = key(2 * x + 2, 2 * y + 1), B = key(2 * x + 1, 2 * y + 2), L = key(2 * x, 2 * y + 1);
      switch (cs) {
        case 8: seg(L, T); break; case 4: seg(T, R); break; case 2: seg(R, B); break; case 1: seg(B, L); break;
        case 7: seg(T, L); break; case 11: seg(R, T); break; case 13: seg(B, R); break; case 14: seg(L, B); break;
        case 12: seg(L, R); break; case 3: seg(R, L); break; case 6: seg(T, B); break; case 9: seg(B, T); break;
        case 10: seg(L, T); seg(R, B); break; case 5: seg(T, R); seg(B, L); break;
      }
    }
  }
  const loops = []; const seen = new Set();
  for (const start of nxt.keys()) {
    if (seen.has(start)) continue; const pts = []; let k = start, guard = 0;
    while (!seen.has(k) && guard++ < 5e6) { seen.add(k); pts.push((k % KW) - 2, Math.floor(k / KW) - 2); k = nxt.get(k); if (k === undefined) break; }
    if (pts.length >= 8) loops.push(pts);
  }
  return loops; // doubled coordinates
}
function colorDist(d, i, c) { return Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2]), Math.abs(d[i + 3] - c[3])); }

function fillRegions(seeds, o) {
  const s = Math.min(1, Math.sqrt(2.6e6 / (doc.w * doc.h)));
  const W = Math.ceil(doc.w * s), H = Math.ceil(doc.h * s);
  const c = mkCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true });
  if (doc.bg) { x.fillStyle = doc.bg; x.fillRect(0, 0, W, H); }
  const layers = o.all ? doc.layers.filter(l => !l.ref) : layerGroups().find(g => g.includes(activeLayer()));
  renderDocTo(x, s, { layers, noRef: true });
  const data = x.getImageData(0, 0, W, H).data; const thr = (o.tol / 100) * 255 + 1;
  const total = new Uint8Array(W * H); let any = false;
  const gap = Math.round(o.gap * s); const bars = new Map();
  for (const [dx, dy] of seeds) {
    const sx = Math.floor(dx * s), sy = Math.floor(dy * s); if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
    const seed = sy * W + sx; if (total[seed]) continue;
    const sc = [data[seed * 4], data[seed * 4 + 1], data[seed * 4 + 2], data[seed * 4 + 3]]; const key = sc.join(',');
    let bb = bars.get(key);
    if (!bb) { const bar = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) bar[i] = colorDist(data, i * 4, sc) > thr ? 1 : 0; bb = { bar, dil: gap > 0 ? dilate(bar, W, H, gap) : bar }; bars.set(key, bb); }
    const bar = bb.bar; let b2 = bb.dil; if (b2[seed]) b2 = bar;
    let reg = floodRegion(b2, W, H, seed);
    if (b2 !== bar) { reg = dilate(reg, W, H, gap); for (let i = 0; i < reg.length; i++) if (bar[i]) reg[i] = 0; }
    for (let i = 0; i < reg.length; i++) if (reg[i]) { total[i] = 1; any = true; }
  }
  if (!any) return [];
  const grown = dilate(total, W, H, Math.max(0, o.expand * s));
  const loops = traceContours(grown, W, H); const subs = [];
  for (const L of loops) {
    let p = rdp(L, 1.1, true); if (p.length < 6) continue;
    if (Math.abs(polyArea(p)) < 12) continue; // doubled units: area*4
    const q = new Array(p.length); for (let i = 0; i < p.length; i++) q[i] = r2((p[i] / 2 + 0.5) / s);
    subs.push({ p: q, c: true, s: true });
  }
  return subs;
}
