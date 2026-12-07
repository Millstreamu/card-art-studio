// ---------- SVG import: turns an SVG file into editable shapes ----------
// Handles path, rect, circle, ellipse, line, polyline, polygon, image and <use>, with fill, stroke, opacity,
// transforms, simple CSS (class, id and element rules) and linear/radial gradients. Curves stay curves.
// Text, filters, masks, clip paths and patterns are skipped. Top-level groups become layers.
// Browser only (uses DOMParser and a canvas to read CSS colours).
function parseSVGShapes(text) {
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = xml.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== 'svg' || xml.getElementsByTagName('parsererror').length) throw new Error('Not an SVG file');
  const num = (v, ref = 0) => { if (v == null || v === '') return null; const m = /^\s*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in|%)?/i.exec(String(v)); if (!m) return null; const n = +m[1], u = (m[2] || '').toLowerCase(); return u === '%' ? n / 100 * ref : u === 'pt' ? n * 4 / 3 : u === 'pc' ? n * 16 : u === 'mm' ? n * 3.7795 : u === 'cm' ? n * 37.795 : u === 'in' ? n * 96 : n; };
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasVB = vb.length === 4 && vb.every(isFinite) && vb[2] > 0 && vb[3] > 0;
  let W = num(svg.getAttribute('width')), H = num(svg.getAttribute('height'));
  if (hasVB) { if (!W && !H) { W = vb[2]; H = vb[3]; } else if (!W) W = H * vb[2] / vb[3]; else if (!H) H = W * vb[3] / vb[2]; }
  W = W || 512; H = H || 512;
  let root = I;
  if (hasVB) { const s = Math.min(W / vb[2], H / vb[3]); root = [s, 0, 0, s, (W - vb[2] * s) / 2 - vb[0] * s, (H - vb[3] * s) / 2 - vb[1] * s]; }
  const VW = hasVB ? vb[2] : W, VH = hasVB ? vb[3] : H;

  // CSS rules from <style>: class, id and element selectors (later rules win)
  const css = [];
  for (const st of Array.from(xml.getElementsByTagName('style'))) {
    const src = (st.textContent || '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) { const decl = parseDecl(m[2]); for (const sel of m[1].split(',')) { const q = sel.trim(); if (/^[.#]?[\w-]+$/.test(q)) css.push([q, decl]); } }
  }
  function parseDecl(s) { const o = {}; for (const part of s.split(';')) { const i = part.indexOf(':'); if (i > 0) o[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim(); } return o; }
  const PROPS = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'opacity', 'display', 'visibility', 'color', 'stop-color', 'stop-opacity'];
  const INHERIT = ['fill', 'stroke', 'stroke-width', 'fill-rule', 'fill-opacity', 'stroke-opacity', 'visibility', 'color'];
  function styleOf(e, parent) {
    const o = {}; for (const k of INHERIT) if (parent && parent[k] != null) o[k] = parent[k];
    for (const k of PROPS) { const v = e.getAttribute(k); if (v != null) o[k] = v.trim(); }
    const tag = e.nodeName.replace(/^.*:/, ''), cls = (e.getAttribute('class') || '').split(/\s+/).filter(Boolean), id = e.getAttribute('id');
    for (const [q, d] of css) if (q === tag || (q[0] === '.' && cls.includes(q.slice(1))) || (q[0] === '#' && q.slice(1) === id)) Object.assign(o, d);
    const st = e.getAttribute('style'); if (st) Object.assign(o, parseDecl(st));
    return o;
  }

  // colours via the browser's own CSS parser
  const cc = document.createElement('canvas').getContext('2d');
  function colour(v, st) {
    if (!v) return null; v = v.trim(); if (v === 'none' || v === 'transparent') return null;
    if (v === 'currentColor') v = st && st.color ? st.color : '#000';
    cc.fillStyle = '#000'; cc.fillStyle = v; const c = cc.fillStyle;
    if (c[0] === '#') return [c, 1];
    const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return ['#000000', 1];
    const p = m[1].split(',').map(Number); return [rgbToHex(p[0], p[1], p[2]), p.length > 3 ? p[3] : 1];
  }
  function byId(id) { return id ? xml.getElementById(id) || xml.querySelector(`[id="${CSS.escape(id)}"]`) : null; }
  const href = (e) => (e.getAttribute('href') || e.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '').trim();

  // gradients: {g, a, b, s, units, m} in the gradient's own space; mapped onto each shape later
  function gradient(id) {
    let e = byId(id); if (!e) return null; const tag = e.nodeName.replace(/^.*:/, ''); if (tag !== 'linearGradient' && tag !== 'radialGradient') return null;
    const chain = []; for (let x = e, n = 0; x && n < 8; n++) { chain.push(x); const h = href(x); x = h.startsWith('#') ? byId(h.slice(1)) : null; }
    const attr = (k) => { for (const x of chain) { const v = x.getAttribute(k); if (v != null) return v; } return null; };
    const stopsEl = chain.map(x => Array.from(x.children).filter(c => c.nodeName.replace(/^.*:/, '') === 'stop')).find(a => a.length) || [];
    const s = stopsEl.map(st => { const o = styleOf(st), off = o.offset ?? st.getAttribute('offset'); let t = String(off ?? '0').trim(); t = t.endsWith('%') ? parseFloat(t) / 100 : parseFloat(t) || 0; const c = colour(o['stop-color'] || 'black', o) || ['#000000', 0]; const a = c[1] * (o['stop-opacity'] != null ? +o['stop-opacity'] : 1); return a < 1 ? [clamp(t, 0, 1), c[0], r2(a)] : [clamp(t, 0, 1), c[0]]; });
    if (!s.length) return null;
    const box = (attr('gradientUnits') || 'objectBoundingBox') !== 'userSpaceOnUse';
    const L = (v, def, ref) => { if (v == null) return def; const t = String(v).trim(); return t.endsWith('%') ? parseFloat(t) / 100 * (box ? 1 : ref) : num(t, ref); };
    const m = attr('gradientTransform') ? parseTransform(attr('gradientTransform')) : I;
    if (tag === 'linearGradient') return { g: 'lin', a: [L(attr('x1'), 0, VW), L(attr('y1'), 0, VH)], b: [L(attr('x2'), box ? 1 : VW, VW), L(attr('y2'), 0, VH)], s, box, m };
    const cx = L(attr('cx'), box ? 0.5 : VW / 2, VW), cy = L(attr('cy'), box ? 0.5 : VH / 2, VH), r = L(attr('r'), box ? 0.5 : Math.hypot(VW, VH) / Math.SQRT2 / 2, Math.hypot(VW, VH) / Math.SQRT2);
    return { g: 'rad', a: [cx, cy], b: [cx + r, cy], s, box, m };
  }
  // map a gradient onto a shape: local points -> doc space, then shape-relative
  function paintOf(v, st, localBB, ctm) {
    if (!v) return [null, 1];
    const u = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec(v.trim());
    if (u) {
      const g = gradient(u[1]); if (!g) { const fb = colour(v.replace(/^url\([^)]*\)\s*/, ''), st); return fb ? fb : [null, 1]; }
      const toLocal = (q) => { const [x, y] = mApply(g.m, q[0], q[1]); return g.box ? [localBB.x0 + x * (localBB.x1 - localBB.x0), localBB.y0 + y * (localBB.y1 - localBB.y0)] : [x, y]; };
      const a = mApply(ctm, ...toLocal(g.a)), b = mApply(ctm, ...toLocal(g.b));
      return [{ g: g.g, a: a.map(r2), b: b.map(r2), s: g.s }, 1];
    }
    return colour(v, st) || [null, 1];
  }

  const groups = []; let skipped = 0, cur = null;
  const startGroup = (name) => { cur = { name, items: [] }; groups.push(cur); };
  function walk(e, ctm, parentSt, opacity, top) {
    const tag = e.nodeName.replace(/^.*:/, '');
    if (['defs', 'clipPath', 'mask', 'pattern', 'symbol', 'marker', 'linearGradient', 'radialGradient', 'style', 'title', 'desc', 'metadata', 'filter', 'script'].includes(tag)) return;
    const st = styleOf(e, parentSt); if (st.display === 'none') return;
    const op = opacity * (st.opacity != null ? clamp(+st.opacity || 0, 0, 1) : 1);
    const tf = e.getAttribute('transform'); let m = tf ? mMul(ctm, parseTransform(tf)) : ctm;
    if (tag === 'svg' || tag === 'g' || tag === 'a' || tag === 'switch') {
      if (top && tag === 'g') startGroup(e.getAttribute('inkscape:label') || e.getAttribute('data-name') || e.getAttribute('id') || 'Group ' + (groups.length + 1));
      for (const c of Array.from(e.children)) walk(c, m, st, op, false);
      if (top && tag === 'g') cur = null;
      return;
    }
    if (tag === 'use') {
      const ref = byId(href(e).replace(/^#/, '')); if (!ref) return;
      m = mMul(m, [1, 0, 0, 1, num(e.getAttribute('x')) || 0, num(e.getAttribute('y')) || 0]);
      if (ref.nodeName.replace(/^.*:/, '') === 'symbol') { for (const c of Array.from(ref.children)) walk(c, m, st, op, false); }
      else walk(ref, m, st, op, false);
      return;
    }
    if (tag === 'text' || tag === 'foreignObject') { skipped++; return; }
    if (st.visibility === 'hidden') return;
    if (!cur) startGroup('Shapes');
    if (tag === 'image') {
      const src = href(e); if (!src) return; const x = num(e.getAttribute('x')) || 0, y = num(e.getAttribute('y')) || 0, w = num(e.getAttribute('width'), VW), h = num(e.getAttribute('height'), VH); if (!w || !h) return;
      cur.items.push({ id: uid(), t: 'image', src, x, y, w, h, m: m.map(r4), op: r2(op) }); return;
    }
    const subs = shapeSubs(e, tag); if (!subs || !subs.length) return;
    // local bounding box (for objectBoundingBox gradients), then into doc space
    let bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }; for (const s of subs) for (let i = 0; i < s.p.length; i += 2) { bb.x0 = Math.min(bb.x0, s.p[i]); bb.x1 = Math.max(bb.x1, s.p[i]); bb.y0 = Math.min(bb.y0, s.p[i + 1]); bb.y1 = Math.max(bb.y1, s.p[i + 1]); }
    const docSubs = subs.map(s => { const p = s.p.slice(); for (let i = 0; i < p.length; i += 2) { const [x, y] = mApply(m, p[i], p[i + 1]); p[i] = r2(x); p[i + 1] = r2(y); } return { p, c: s.c, s: false, k: s.k }; });
    const isLine = tag === 'line';
    const [fill, fa] = isLine ? [null, 1] : paintOf(st.fill ?? 'black', st, bb, m);
    const [stroke, sa] = paintOf(st.stroke ?? 'none', st, bb, m);
    const fo = fa * (st['fill-opacity'] != null ? +st['fill-opacity'] : 1), so = sa * (st['stroke-opacity'] != null ? +st['stroke-opacity'] : 1);
    const sw = stroke ? (num(st['stroke-width'] ?? '1', Math.hypot(VW, VH) / Math.SQRT2) ?? 1) * mScale(m) : 0;
    const fr = st['fill-rule'] === 'evenodd' ? 'evenodd' : undefined;
    const strokeCol = isGrad(stroke) ? stroke.s[0][1] : stroke;
    const mk = (f, sCol, w, o, closeAll) => { const it = { id: uid(), t: 'path', sub: docSubs.map(s => ({ ...s, c: closeAll ? true : s.c })), fill: f, stroke: sCol || null, sw: sCol ? r2(w) : 0, op: r2(clamp(o, 0, 1)) }; if (fr) it.fr = fr; if (isGrad(f)) it.fill = boxPaint(f, itemBBox(it)); return it; };
    if (fill && strokeCol && sw > 0 && Math.abs(fo - so) < 0.01) cur.items.push(mk(fill, strokeCol, sw, op * fo, false));
    else {
      if (fill && fo > 0) cur.items.push(mk(fill, null, 0, op * fo, true));
      if (strokeCol && sw > 0 && so > 0) cur.items.push(mk(null, strokeCol, sw, op * so, false));
    }
  }
  function shapeSubs(e, tag) {
    const A = (k, ref) => num(e.getAttribute(k), ref) || 0;
    if (tag === 'path') return parsePathData(e.getAttribute('d') || '');
    if (tag === 'rect') {
      const x = A('x', VW), y = A('y', VH), w = A('width', VW), h = A('height', VH); if (w <= 0 || h <= 0) return null;
      let rx = num(e.getAttribute('rx'), VW), ry = num(e.getAttribute('ry'), VH); if (rx == null) rx = ry; if (ry == null) ry = rx; rx = Math.min(rx || 0, w / 2); ry = Math.min(ry || 0, h / 2);
      if (!rx || !ry) return [{ p: [x, y, x + w, y, x + w, y + h, x, y + h], c: true, k: 'nnnn' }];
      const kx = rx * (1 - KAPPA), ky = ry * (1 - KAPPA), X1 = x + w, Y1 = y + h;
      return [{ p: [x + rx, y, X1 - rx, y, X1 - kx, y, X1, y + ky, X1, y + ry, X1, Y1 - ry, X1, Y1 - ky, X1 - kx, Y1, X1 - rx, Y1, x + rx, Y1, x + kx, Y1, x, Y1 - ky, x, Y1 - ry, x, y + ry, x, y + ky, x + kx, y], c: true, k: 'nncc'.repeat(4) }];
    }
    if (tag === 'circle') { const r = num(e.getAttribute('r'), Math.hypot(VW, VH) / Math.SQRT2); if (!(r > 0)) return null; return [ellipseSub(A('cx', VW), A('cy', VH), r, r)]; }
    if (tag === 'ellipse') { const rx = A('rx', VW), ry = A('ry', VH); if (!(rx > 0 && ry > 0)) return null; return [ellipseSub(A('cx', VW), A('cy', VH), rx, ry)]; }
    if (tag === 'line') return [{ p: [A('x1', VW), A('y1', VH), A('x2', VW), A('y2', VH)], c: false, k: 'nn' }];
    if (tag === 'polyline' || tag === 'polygon') {
      const p = (e.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number).filter(isFinite); if (p.length % 2) p.pop(); if (p.length < 4) return null;
      return [{ p, c: tag === 'polygon', k: 'n'.repeat(p.length / 2) }];
    }
    return null;
  }
  for (const c of Array.from(svg.children)) walk(c, root, styleOf(svg, null), 1, true);
  return { w: Math.round(W), h: Math.round(H), groups: groups.filter(g => g.items.length), skipped };
}

function parseTransform(s) {
  let m = I;
  for (const t of String(s).matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const a = t[2].trim().split(/[\s,]+/).filter(Boolean).map(Number); let n = I;
    if (t[1] === 'matrix' && a.length >= 6) n = a.slice(0, 6);
    else if (t[1] === 'translate') n = [1, 0, 0, 1, a[0] || 0, a[1] || 0];
    else if (t[1] === 'scale') n = [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0];
    else if (t[1] === 'rotate') { const r = (a[0] || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r); n = a.length >= 3 ? mAbout(c, sn, -sn, c, a[1], a[2]) : [c, sn, -sn, c, 0, 0]; }
    else if (t[1] === 'skewX') n = [1, 0, Math.tan((a[0] || 0) * Math.PI / 180), 1, 0, 0];
    else if (t[1] === 'skewY') n = [1, Math.tan((a[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
    m = mMul(m, n);
  }
  return m;
}

// SVG path data -> sub-paths {p, c, k}. Cubic and quadratic curves keep their control points; arcs become cubics.
function parsePathData(d) {
  const subs = []; let i = 0; const n = d.length;
  let x = 0, y = 0, sx = 0, sy = 0, cur = null, cmd = '', prevC = null, prevQ = null;
  const ws = () => { while (i < n && /[\s,]/.test(d[i])) i++; };
  const isNum = () => { ws(); return i < n && /[-+.\d]/.test(d[i]); };
  const num = () => { ws(); const m = /^[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/.exec(d.slice(i, i + 64)); if (!m) throw new Error('bad path'); i += m[0].length; return +m[0]; };
  const flag = () => { ws(); const ch = d[i]; if (ch !== '0' && ch !== '1') throw new Error('bad flag'); i++; return ch === '1'; };
  const start = (px, py) => { cur = { p: [px, py], k: 'n', c: false }; subs.push(cur); sx = px; sy = py; };
  const ensure = () => { if (!cur) start(x, y); };
  const pt = (px, py, kind) => { cur.p.push(px, py); cur.k += kind; };
  while (true) {
    ws(); if (i >= n) break;
    if (/[a-zA-Z]/.test(d[i])) cmd = d[i++]; else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    if (C === 'Z') { if (cur) { cur.c = true; const k = cur.p.length; if (k >= 4 && Math.abs(cur.p[k - 2] - cur.p[0]) < 1e-6 && Math.abs(cur.p[k - 1] - cur.p[1]) < 1e-6 && cur.k[cur.k.length - 1] === 'n') { cur.p.length -= 2; cur.k = cur.k.slice(0, -1); } } x = sx; y = sy; cur = null; prevC = prevQ = null; cmd = ''; continue; }
    do {
      if (C === 'M') { const px = num() + (rel ? x : 0), py = num() + (rel ? y : 0); start(px, py); x = px; y = py; cmd = rel ? 'l' : 'L'; prevC = prevQ = null; break; }
      ensure();
      if (C === 'L') { x = num() + (rel ? x : 0); y = num() + (rel ? y : 0); pt(x, y, 'n'); prevC = prevQ = null; }
      else if (C === 'H') { x = num() + (rel ? x : 0); pt(x, y, 'n'); prevC = prevQ = null; }
      else if (C === 'V') { y = num() + (rel ? y : 0); pt(x, y, 'n'); prevC = prevQ = null; }
      else if (C === 'C' || C === 'S') {
        let c1; if (C === 'C') { c1 = [num() + (rel ? x : 0), num() + (rel ? y : 0)]; } else c1 = prevC ? [2 * x - prevC[0], 2 * y - prevC[1]] : [x, y];
        const c2 = [num() + (rel ? x : 0), num() + (rel ? y : 0)], e = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
        pt(c1[0], c1[1], 'c'); pt(c2[0], c2[1], 'c'); pt(e[0], e[1], 'n'); prevC = c2; prevQ = null; x = e[0]; y = e[1];
      } else if (C === 'Q' || C === 'T') {
        let q; if (C === 'Q') q = [num() + (rel ? x : 0), num() + (rel ? y : 0)]; else q = prevQ ? [2 * x - prevQ[0], 2 * y - prevQ[1]] : [x, y];
        const e = [num() + (rel ? x : 0), num() + (rel ? y : 0)]; pt(q[0], q[1], 'q'); pt(e[0], e[1], 'n'); prevQ = q; prevC = null; x = e[0]; y = e[1];
      } else if (C === 'A') {
        const rx = num(), ry = num(), rot = num(), fa = flag(), fs = flag(), ex = num() + (rel ? x : 0), ey = num() + (rel ? y : 0);
        for (const s of arcToCubics(x, y, rx, ry, rot * Math.PI / 180, fa, fs, ex, ey)) { pt(s[0], s[1], 'c'); pt(s[2], s[3], 'c'); pt(s[4], s[5], 'n'); }
        x = ex; y = ey; prevC = prevQ = null;
      } else { i = n; break; }
    } while (isNum());
  }
  return subs.filter(s => s.p.length >= 4).map(s => ({ p: s.p.map(r2), c: s.c, k: s.k }));
}
function arcToCubics(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  if (x1 === x2 && y1 === y2) return [];
  rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const cp = Math.cos(phi), sp = Math.sin(phi), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cp * dx + sp * dy, y1p = -sp * dx + cp * dy;
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry); if (lam > 1) { const s = Math.sqrt(lam); rx *= s; ry *= s; }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num / (den || 1e-12))); if (fa === fs) co = -co;
  const cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
  const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), d = dt / segs, kk = 4 / 3 * Math.tan(d / 4), out = [];
  const P = (ex, ey) => [cp * rx * ex - sp * ry * ey + cx, sp * rx * ex + cp * ry * ey + cy];
  let a = t1;
  for (let s = 0; s < segs; s++) {
    const c1 = Math.cos(a), s1 = Math.sin(a), c2 = Math.cos(a + d), s2 = Math.sin(a + d);
    out.push([...P(c1 - kk * s1, s1 + kk * c1), ...P(c2 + kk * s2, s2 - kk * c2), ...P(c2, s2)]); a += d;
  }
  return out;
}
