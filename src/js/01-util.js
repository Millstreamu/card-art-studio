// ---------- small helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const r2 = (v) => Math.round(v * 100) / 100;
const icon = (name) => `<svg class="i"><use href="#i-${name}"/></svg>`;
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs) {
    const v = attrs[k];
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c != null) e.append(c);
  return e;
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function store(key, val) { try { if (val === undefined) { const s = localStorage.getItem('qcs:' + key); return s ? JSON.parse(s) : null; } localStorage.setItem('qcs:' + key, JSON.stringify(val)); } catch (e) { return null; } }

// ---------- colour ----------
function hexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHex(r, g, b) { return '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join(''); }
function hsvToRgb(h, s, v) { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; }
function rgbToHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; }
function hexToHsl(hex) { let [r, g, b] = hexToRgb(hex).map(v => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0, s = 0; if (d) { s = d / (1 - Math.abs(2 * l - 1)); if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, s, l]; }
function hslToHex(h, s, l) { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; let r, g, b; if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x]; return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255); }
// Painterly shading: darker tones drift toward blue-violet, lighter ones toward warm yellow.
function shadeColor(hex, amt) {
  let [h, s, l] = hexToHsl(hex); const target = amt < 0 ? 235 : 48; let dh = ((target - h + 540) % 360) - 180;
  h = (h + dh * Math.min(1, Math.abs(amt)) * 0.35 + 360) % 360;
  if (amt < 0) { l = l * (1 + amt * 1.15); s = Math.min(1, s * (1 - amt * 0.35) + 0.04); } else { l = l + (1 - l) * amt * 1.1; s = s * (1 - amt * 0.25); }
  return hslToHex(h, clamp(s, 0, 1), clamp(l, 0, 1));
}
function validHex(s) { return /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim()); }
function normHex(s) { s = s.trim(); if (s[0] !== '#') s = '#' + s; if (s.length === 4) s = '#' + s.slice(1).split('').map(c => c + c).join(''); return s.toLowerCase(); }

// ---------- affine matrices [a,b,c,d,e,f]: x' = a x + c y + e, y' = b x + d y + f ----------
const I = [1, 0, 0, 1, 0, 0];
function mMul(m, n) { // m after n
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}
function mInv(m) { const det = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det]; }
function mApply(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
function mAbout(a, b, c, d, cx, cy) { return [a, b, c, d, cx - a * cx - c * cy, cy - b * cx - d * cy]; }
function mScale(m) { return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); }
const isIdentity = (m) => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;

// ---------- geometry ----------
function rdp(pts, eps, closed) { // pts: flat [x,y,...]; returns flat
  const n = pts.length / 2; if (n < 3) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]]; const e2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop(); const ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[b * 2], by = pts[b * 2 + 1];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * 2] - ax, py = pts[i * 2 + 1] - ay; let d;
      if (L === 0) d = px * px + py * py; else { const t = clamp((px * dx + py * dy) / L, 0, 1); const qx = px - t * dx, qy = py - t * dy; d = qx * qx + qy * qy; }
      if (d > md) { md = d; mi = i; }
    }
    if (md > e2) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  if (closed && out.length > 4 && Math.hypot(out[0] - out[out.length - 2], out[1] - out[out.length - 1]) < eps) out.length -= 2;
  return out;
}
function polyArea(p) { let a = 0; const n = p.length / 2; for (let i = 0, j = n - 1; i < n; j = i++) a += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1]; return a / 2; }

// Sub-path {p, c (closed), s (smooth), k?}. k is an optional string with one letter per point:
//   n  corner: the outline passes through it
//   q  curve point: pulls the outline like a quadratic control. Between two curve points the outline
//      passes through their midpoint, so a run of q's makes a smooth curve.
//   c  cubic handle: two c's between corners make one cubic Bézier segment (as in SVG/Figma paths).
// Without k, s:true means every point is 'q' and s:false means every point is 'n'.
function subKinds(s) { const n = s.p.length / 2; return s.k && s.k.length === n ? s.k : (s.s && n >= 3 ? 'q' : 'n').repeat(n); }
// Trace a sub-path onto anything with moveTo/lineTo/quadraticCurveTo/bezierCurveTo/closePath
function traceSub(t, s) {
  const p = s.p, n = p.length / 2; if (n < 2) return;
  if (s.k && s.k.length === n) return traceKinds(t, p, s.k, s.c);
  if (!s.s || n < 3) { t.moveTo(p[0], p[1]); for (let i = 1; i < n; i++) t.lineTo(p[i * 2], p[i * 2 + 1]); if (s.c) t.closePath(); return; }
  if (s.c) {
    let mx = (p[(n - 1) * 2] + p[0]) / 2, my = (p[(n - 1) * 2 + 1] + p[1]) / 2; t.moveTo(mx, my);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.quadraticCurveTo(p[i * 2], p[i * 2 + 1], (p[i * 2] + p[j * 2]) / 2, (p[i * 2 + 1] + p[j * 2 + 1]) / 2); }
    t.closePath();
  } else {
    t.moveTo(p[0], p[1]);
    for (let i = 1; i < n - 1; i++) t.quadraticCurveTo(p[i * 2], p[i * 2 + 1], (p[i * 2] + p[i * 2 + 2]) / 2, (p[i * 2 + 1] + p[i * 2 + 3]) / 2);
    t.lineTo(p[(n - 1) * 2], p[(n - 1) * 2 + 1]);
  }
}
// The walk shared by drawing, hit testing and point editing. Lists each segment of the outline:
//   {t:'L'|'Q'|'C', c:[control point indices], s:start, e:end}, where start/end are {i} for a real point
//   or {m:[i,j]} for the implied midpoint between two curve points.
function subSegments(p, k, closed) {
  const n = p.length / 2, segs = []; if (n < 2) return segs;
  let kind, ix, end, cur;
  if (closed) {
    const st = k.indexOf('n');
    if (st < 0) { for (let i = 0; i < n; i++) segs.push({ t: 'Q', c: [i], s: { m: [(i + n - 1) % n, i] }, e: { m: [i, (i + 1) % n] } }); return segs; }
    kind = (j) => k[(st + j) % n]; ix = (j) => (st + j) % n; end = n; cur = { i: st };
  } else { kind = (j) => (j === 0 || j === n - 1 ? 'n' : k[j]); ix = (j) => j; end = n - 1; cur = { i: 0 }; }
  let j = 1;
  while (j <= end) {
    const ka = kind(j);
    if (ka === 'n') { const e = { i: ix(j) }; segs.push({ t: 'L', c: [], s: cur, e }); cur = e; j++; continue; }
    if (ka === 'c' && j + 1 < end && kind(j + 1) === 'c') { const e = { i: ix(j + 2) }; segs.push({ t: 'C', c: [ix(j), ix(j + 1)], s: cur, e }); cur = e; j += 3; continue; }
    if (kind(j + 1) === 'n') { const e = { i: ix(j + 1) }; segs.push({ t: 'Q', c: [ix(j)], s: cur, e }); cur = e; j += 2; }
    else { const e = { m: [ix(j), ix(j + 1)] }; segs.push({ t: 'Q', c: [ix(j)], s: cur, e }); cur = e; j++; }
  }
  return segs;
}
function segEnd(p, q) { return q.m ? [(p[q.m[0] * 2] + p[q.m[1] * 2]) / 2, (p[q.m[0] * 2 + 1] + p[q.m[1] * 2 + 1]) / 2] : [p[q.i * 2], p[q.i * 2 + 1]]; }
function traceKinds(t, p, k, closed) {
  const segs = subSegments(p, k, closed); if (!segs.length) return;
  const s0 = segEnd(p, segs[0].s); t.moveTo(s0[0], s0[1]);
  const last = closed ? segs.length - (segs[segs.length - 1].t === 'L' ? 1 : 0) : segs.length; // the closing line comes from closePath
  for (let i = 0; i < last; i++) {
    const g = segs[i], e = segEnd(p, g.e), c = g.c;
    if (g.t === 'L') t.lineTo(e[0], e[1]);
    else if (g.t === 'Q') t.quadraticCurveTo(p[c[0] * 2], p[c[0] * 2 + 1], e[0], e[1]);
    else t.bezierCurveTo(p[c[0] * 2], p[c[0] * 2 + 1], p[c[1] * 2], p[c[1] * 2 + 1], e[0], e[1]);
  }
  if (closed) t.closePath();
}
// Point on a segment at parameter u (0..1)
function segPoint(p, g, u) {
  const a = segEnd(p, g.s), e = segEnd(p, g.e), v = 1 - u;
  if (g.t === 'L') return [a[0] * v + e[0] * u, a[1] * v + e[1] * u];
  const c0 = [p[g.c[0] * 2], p[g.c[0] * 2 + 1]];
  if (g.t === 'Q') return [v * v * a[0] + 2 * v * u * c0[0] + u * u * e[0], v * v * a[1] + 2 * v * u * c0[1] + u * u * e[1]];
  const c1 = [p[g.c[1] * 2], p[g.c[1] * 2 + 1]];
  return [v * v * v * a[0] + 3 * v * v * u * c0[0] + 3 * v * u * u * c1[0] + u * u * u * e[0], v * v * v * a[1] + 3 * v * v * u * c0[1] + 3 * v * u * u * c1[1] + u * u * u * e[1]];
}
// SVG path-data writer with the same interface
class DWriter {
  constructor() { this.d = []; }
  moveTo(x, y) { this.d.push('M' + r2(x) + ' ' + r2(y)); }
  lineTo(x, y) { this.d.push('L' + r2(x) + ' ' + r2(y)); }
  quadraticCurveTo(a, b, x, y) { this.d.push('Q' + r2(a) + ' ' + r2(b) + ' ' + r2(x) + ' ' + r2(y)); }
  bezierCurveTo(a, b, c, d, x, y) { this.d.push('C' + [a, b, c, d, x, y].map(r2).join(' ')); }
  closePath() { this.d.push('Z'); }
  circle(x, y, r) { this.d.push(`M${r2(x + r)} ${r2(y)}A${r2(r)} ${r2(r)} 0 1 1 ${r2(x - r)} ${r2(y)}A${r2(r)} ${r2(r)} 0 1 1 ${r2(x + r)} ${r2(y)}Z`); }
  toString() { return this.d.join(''); }
}

// Variable-width ink stroke as a union of round "capsules": robust at sharp turns, filled with nonzero.
// pts flat [x, y, radius, ...]
function traceStroke(t, pts, isSvg) {
  const n = pts.length / 3; if (!n) return;
  const circ = (x, y, r) => { if (isSvg) t.circle(x, y, r); else { t.moveTo(x + r, y); t.arc(x, y, r, 0, Math.PI * 2); t.closePath(); } };
  for (let i = 0; i < n; i++) {
    const x = pts[i * 3], y = pts[i * 3 + 1], r = pts[i * 3 + 2];
    let need = i === 0 || i === n - 1;
    if (!need) {
      const px = pts[i * 3 - 3], py = pts[i * 3 - 2], pr = pts[i * 3 - 1], nx = pts[i * 3 + 3], ny = pts[i * 3 + 4], nr = pts[i * 3 + 5];
      const a1 = Math.atan2(y - py, x - px), a2 = Math.atan2(ny - y, nx - x); let da = Math.abs(a2 - a1); if (da > Math.PI) da = 2 * Math.PI - da;
      const d1 = Math.hypot(x - px, y - py) || 1e-6, d2 = Math.hypot(nx - x, ny - y) || 1e-6;
      need = da > 0.14 || Math.abs(r - pr) / d1 > 0.05 || Math.abs(nr - r) / d2 > 0.05;
    }
    if (need && r > 0.05) circ(x, y, r);
  }
  for (let i = 0; i < n - 1; i++) {
    const x1 = pts[i * 3], y1 = pts[i * 3 + 1], ra = pts[i * 3 + 2], x2 = pts[i * 3 + 3], y2 = pts[i * 3 + 4], rb = pts[i * 3 + 5];
    const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
    if (d < 1e-6 || d <= Math.abs(ra - rb)) continue;
    const a = Math.atan2(dy, dx), off = Math.acos(clamp((ra - rb) / d, -1, 1));
    const c1 = Math.cos(a + off), s1 = Math.sin(a + off), c2 = Math.cos(a - off), s2 = Math.sin(a - off);
    const q = [x1 + ra * c1, y1 + ra * s1, x2 + rb * c1, y2 + rb * s1, x2 + rb * c2, y2 + rb * s2, x1 + ra * c2, y1 + ra * s2];
    if (polyArea(q) < 0) { t.moveTo(q[6], q[7]); t.lineTo(q[4], q[5]); t.lineTo(q[2], q[3]); t.lineTo(q[0], q[1]); }
    else { t.moveTo(q[0], q[1]); t.lineTo(q[2], q[3]); t.lineTo(q[4], q[5]); t.lineTo(q[6], q[7]); }
    t.closePath();
  }
}

// ---------- compact number encoding for storage (zigzag delta varints, base64) ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function encNums(arr, stride, scale = 10) {
  const prev = new Array(stride).fill(0); let out = '';
  const bytes = [];
  for (let i = 0; i < arr.length; i++) {
    const k = i % stride; const v = Math.round(arr[i] * scale); let d = v - prev[k]; prev[k] = v;
    let z = d < 0 ? (-d * 2 - 1) : d * 2;
    while (z >= 32) { bytes.push((z & 31) | 32); z = Math.floor(z / 32); }
    bytes.push(z);
  }
  for (const b of bytes) out += B64[b];
  return out;
}
const r4 = (v) => Math.round(v * 10000) / 10000;
function seeded(n) { let s = n; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

// ---------- tiny PNG writer (stored, uncompressed deflate): works in browsers and in Node without a canvas ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
// px: one row-major byte array, ch bytes per pixel (2 = grey+alpha, 4 = RGBA)
function pngDataURL(w, h, px, ch) {
  const row = w * ch + 1, raw = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * ch, (y + 1) * w * ch), y * row + 1);
  const nb = Math.ceil(raw.length / 65535), z = new Uint8Array(2 + raw.length + nb * 5 + 4); let o = 0;
  z[o++] = 0x78; z[o++] = 0x01;
  for (let i = 0; i < nb; i++) { const s = i * 65535, len = Math.min(65535, raw.length - s); z[o++] = i === nb - 1 ? 1 : 0; z[o++] = len & 255; z[o++] = len >> 8; z[o++] = ~len & 255; z[o++] = (~len >> 8) & 255; z.set(raw.subarray(s, s + len), o); o += len; }
  let a = 1, b = 0; for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; b = (b + a) % 65521; }
  z[o++] = b >> 8; z[o++] = b & 255; z[o++] = a >> 8; z[o++] = a & 255;
  const chunk = (type, data) => { const c = new Uint8Array(12 + data.length), dv = new DataView(c.buffer); dv.setUint32(0, data.length); for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i); c.set(data, 8); dv.setUint32(8 + data.length, crc32(c.subarray(4, 8 + data.length))); return c; };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer); hv.setUint32(0, w); hv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = ch === 2 ? 4 : 6;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array(0))];
  let s = ''; for (const part of parts) for (let i = 0; i < part.length; i += 8192) s += String.fromCharCode.apply(null, part.subarray(i, i + 8192));
  return 'data:image/png;base64,' + btoa(s);
}
function decNums(str, stride, scale = 10) {
  const prev = new Array(stride).fill(0); const out = []; let z = 0, mul = 1, i = 0;
  for (let c = 0; c < str.length; c++) {
    const b = B64.indexOf(str[c]); z += (b & 31) * mul;
    if (b & 32) { mul *= 32; continue; }
    const d = z & 1 ? -(z + 1) / 2 : z / 2; const k = i % stride; prev[k] += d; out.push(prev[k] / scale); i++; z = 0; mul = 1;
  }
  return out;
}
