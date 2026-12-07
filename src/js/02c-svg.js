// ---------- layer groups, guides, textures and SVG export ----------
// This file and 01–02b only need plain JavaScript (no DOM), so tools/render.mjs can run them in Node.

// A clip group starts with a normal layer. A clipped layer paints only inside everything below it in the
// group; a joined layer adds itself to that base, so a clipped layer can sit inside several layers at once.
function layerGroups(layers = doc.layers) { const gs = []; for (const l of layers) { if ((l.clip || l.join) && gs.length) gs[gs.length - 1].push(l); else gs.push([l]); } return gs; }

function traceGuide(tr, kind, w, h) {
  const mn = Math.min(w, h), m = mn * 0.04;
  if (kind === 'card') { const i = mn * 0.06, r = mn * 0.05, x0 = i, y0 = i, x1 = w - i, y1 = h - i; tr.moveTo(x0 + r, y0); tr.lineTo(x1 - r, y0); tr.quadraticCurveTo(x1, y0, x1, y0 + r); tr.lineTo(x1, y1 - r); tr.quadraticCurveTo(x1, y1, x1 - r, y1); tr.lineTo(x0 + r, y1); tr.quadraticCurveTo(x0, y1, x0, y1 - r); tr.lineTo(x0, y0 + r); tr.quadraticCurveTo(x0, y0, x0 + r, y0); tr.closePath(); }
  else if (kind === 'hex') { tr.moveTo(w / 2, m); tr.lineTo(w - m, h * 0.24); tr.lineTo(w - m, h * 0.76); tr.lineTo(w / 2, h - m); tr.lineTo(m, h * 0.76); tr.lineTo(m, h * 0.24); tr.closePath(); }
  else if (kind === 'circle') traceSub(tr, ellipseSub(w / 2, h / 2, w / 2 - m, h / 2 - m));
  else if (kind === 'diamond') { tr.moveTo(w / 2, m); tr.lineTo(w - m, h / 2); tr.lineTo(w / 2, h - m); tr.lineTo(m, h / 2); tr.closePath(); }
  else if (kind === 'shield') { tr.moveTo(m, m); tr.lineTo(w - m, m); tr.lineTo(w - m, h * 0.42); tr.quadraticCurveTo(w - m, h * 0.8, w / 2, h - m); tr.quadraticCurveTo(m, h * 0.8, m, h * 0.42); tr.closePath(); }
}

// ---------- textures: one 128px tile each, shared by the canvas renderer and SVG export ----------
const TEXTURES = [['none', 'None'], ['dots', 'Halftone'], ['lines', 'Hatch'], ['cross', 'Crosshatch'], ['grain', 'Grain'], ['stipple', 'Stipple']];
const TILE = 128;
let stippleCache = null;
function stippleDots() { if (stippleCache) return stippleCache; const rnd = seeded(7), out = []; for (let i = 0; i < 46; i++) out.push([rnd() * TILE, rnd() * TILE, 1.6 + rnd() * 3.4]); return stippleCache = out; }
let grainCache = null;
function grainAlpha() { if (grainCache) return grainCache; const rnd = seeded(11), a = new Uint8Array(TILE * TILE); for (let i = 0; i < a.length; i++) { const v = rnd(); a[i] = v > 0.55 ? Math.min(255, Math.round((v - 0.55) * 560)) : 0; } return grainCache = a; }
const grainURLs = {};
function grainTileURL(tone) {
  if (grainURLs[tone]) return grainURLs[tone];
  const a = grainAlpha(), px = new Uint8Array(a.length * 2), g = tone === 'light' ? 255 : 0;
  for (let i = 0; i < a.length; i++) { px[i * 2] = g; px[i * 2 + 1] = a[i]; }
  return grainURLs[tone] = pngDataURL(TILE, TILE, px, 2);
}

// ---------- SVG export ----------
function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
function svgPaint(f, D) {
  if (!isGrad(f)) return f; const id = 'd' + (D.n++);
  const stops = f.s.map(st => `<stop offset="${r4(st[0])}" stop-color="${st[1]}"${(st[2] ?? 1) < 1 ? ` stop-opacity="${st[2]}"` : ''}/>`).join('');
  if (f.g === 'rad') D.defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${r2(f.a[0])}" cy="${r2(f.a[1])}" r="${r2(Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]))}">${stops}</radialGradient>`);
  else D.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${r2(f.a[0])}" y1="${r2(f.a[1])}" x2="${r2(f.b[0])}" y2="${r2(f.b[1])}">${stops}</linearGradient>`);
  return `url(#${id})`;
}
function svgTex(t, D) {
  const id = 'd' + (D.n++), s = r2(t.s), k = t.s / TILE, col = t.t === 'light' ? '#fff' : '#000'; let inner;
  if (t.k === 'dots') inner = [[s / 2, s / 2], [0, 0], [s, 0], [0, s], [s, s]].map(([x, y]) => `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(s * 0.3)}"/>`).join('');
  else if (t.k === 'lines') inner = `<rect y="${r2(s * 0.33)}" width="${s}" height="${r2(s * 0.34)}"/>`;
  else if (t.k === 'cross') inner = `<rect y="${r2(s * 0.4)}" width="${s}" height="${r2(s * 0.2)}"/><rect x="${r2(s * 0.4)}" width="${r2(s * 0.2)}" height="${s}"/>`;
  else if (t.k === 'stipple') {
    inner = '';
    for (const [x, y, r] of stippleDots()) for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) {
      const X = x + ox, Y = y + oy; if (X + r < 0 || X - r > TILE || Y + r < 0 || Y - r > TILE) continue;
      inner += `<circle cx="${r2(X * k)}" cy="${r2(Y * k)}" r="${r2(r * k)}"/>`;
    }
  } else {
    const tid = 'tile-grain-' + (t.t === 'light' ? 'light' : 'dark');
    if (!D.tiles[tid]) { D.tiles[tid] = 1; D.defs.push(`<image id="${tid}" width="${TILE}" height="${TILE}" href="${grainTileURL(t.t === 'light' ? 'light' : 'dark')}"/>`); }
    inner = `<use href="#${tid}" transform="scale(${r4(k)})"/>`;
  }
  const rot = (t.k === 'lines' || t.k === 'cross') ? ' patternTransform="rotate(45)"' : '';
  D.defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${s}" height="${s}"${rot}><g fill="${col}">${inner}</g></pattern>`);
  return `url(#${id})`;
}
function svgItem(it, white, D) {
  const op = it.op ?? 1; const opA = op < 1 ? ` opacity="${r2(op)}"` : '';
  if (it.t === 'image') { if (white) return `<rect x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="#fff"${it.m ? ` transform="matrix(${it.m.map(r2).join(' ')})"` : ''}/>`; return `<image href="${esc(it.src)}" x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}"${opA}${it.m ? ` transform="matrix(${it.m.map(r2).join(' ')})"` : ''} preserveAspectRatio="none"/>`; }
  const w = new DWriter();
  if (it.t === 'stroke') traceStroke(w, it.pts, true); else for (const s of it.sub) traceSub(w, s);
  const fill = it.fill ? (white ? '#fff' : svgPaint(absPaint(it.fill, itemBBox(it)), D)) : 'none'; const fr = it.fr ? ` fill-rule="${it.fr}"` : '';
  let a = `<path d="${w}" fill="${fill}"${fr}${opA}`;
  if (it.t === 'path' && it.stroke && it.sw > 0) a += ` stroke="${white ? '#fff' : it.stroke}" stroke-width="${r2(it.sw)}" stroke-linecap="round" stroke-linejoin="round"`;
  a += '/>';
  if (it.fill && !white) for (const t of texList(it.tex)) a += `<path d="${w}" fill="${svgTex(t, D)}"${fr} opacity="${r2(t.o * op)}"/>`;
  return a;
}
// opts: {bg, mask, width, height}. width/height set the file's display size; the drawing keeps its own units.
function buildSVG(opts = {}) {
  const D = { defs: [], n: 0, tiles: {} }, defs = D.defs, W = doc.w, H = doc.h;
  const region = (pad) => `filterUnits="userSpaceOnUse" x="${r2(-pad)}" y="${r2(-pad)}" width="${r2(W + pad * 2)}" height="${r2(H + pad * 2)}"`;
  const layerBody = (L, white) => {
    let acc = '';
    for (const it of L.items) {
      if (it.er) { const id = 'e' + (D.n++); const w = new DWriter(); traceStroke(w, it.pts, true); defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><path d="${w}" fill="#000"${(it.op ?? 1) < 1 ? ` fill-opacity="${r2(it.op)}"` : ''}/></mask>`); acc = `<g mask="url(#${id})">${acc}</g>`; }
      else acc += svgItem(it, white, D);
    }
    return acc;
  };
  const blurWrap = (L, s) => { const b = L.fx && L.fx.blur; if (!(b > 0)) return s; const id = 'f' + (D.n++); defs.push(`<filter id="${id}" ${region(b * 3)}><feGaussianBlur stdDeviation="${r2(b)}"/></filter>`); return `<g filter="url(#${id})">${s}</g>`; };
  const texWrap = (L, s) => {
    const ts = texList(L.fx && L.fx.tex); if (!ts.length) return s;
    const mid = 'm' + (D.n++); defs.push(`<mask id="${mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${layerBody(L, true)}</mask>`);
    return s + `<g mask="url(#${mid})">${ts.map(t => `<rect width="${W}" height="${H}" fill="${svgTex(t, D)}" opacity="${r2(t.o)}"/>`).join('')}</g>`;
  };
  const halo = (L, s, op) => {
    const f = L.fx; if (!f || (!f.glow && !f.shadow)) return '';
    const id = 'h' + (D.n++); let prim = '', outs = [], pad = 0;
    for (const [h, dx, dy] of [[f.shadow, f.shadow && f.shadow.x, f.shadow && f.shadow.y], [f.glow, 0, 0]]) {
      if (!h || !(h.o > 0)) continue; const r = D.n++; pad = Math.max(pad, h.r * 3 + Math.abs(dx || 0) + Math.abs(dy || 0));
      prim += `<feGaussianBlur in="SourceAlpha" stdDeviation="${r2(h.r)}" result="b${r}"/><feOffset in="b${r}" dx="${r2(dx || 0)}" dy="${r2(dy || 0)}" result="o${r}"/><feFlood flood-color="${h.c}" flood-opacity="${r2(clamp(h.o, 0, 1))}"/><feComposite in2="o${r}" operator="in" result="h${r}"/>`; outs.push('h' + r);
    }
    if (!outs.length) return '';
    defs.push(`<filter id="${id}" ${region(pad)}>${prim}<feMerge>${outs.map(o => `<feMergeNode in="${o}"/>`).join('')}</feMerge></filter>`);
    return `<g filter="url(#${id})"${op}>${s}</g>`;
  };
  let body = '';
  for (const g of layerGroups()) {
    let halos = '', content = '', silh = '';
    g.forEach((L, i) => {
      if (!L.visible || L.ref) return;
      const isClip = i > 0 && L.clip; if (isClip && !silh) return;
      const op = L.opacity < 1 ? ` opacity="${r2(L.opacity)}"` : '';
      const own = blurWrap(L, texWrap(L, layerBody(L, false)));
      if (!isClip) {
        halos += halo(L, own, op); content += `<g${op}>${own}</g>`;
        silh += `<g${op}>${blurWrap(L, layerBody(L, true))}</g>`;
      } else {
        const id = 'c' + (D.n++); defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${silh}</mask>`);
        content += `<g mask="url(#${id})"${op}>${halo(L, own, '')}${own}</g>`;
      }
    });
    if (content) body += `<g id="${esc(g[0].name.replace(/\s+/g, '-'))}">${halos}${content}</g>`;
  }
  let clip = '';
  if (opts.mask && doc.guide !== 'none') { const w = new DWriter(); traceGuide(w, doc.guide, W, H); defs.push(`<clipPath id="frame"><path d="${w}"/></clipPath>`); clip = ' clip-path="url(#frame)"'; }
  const bg = opts.bg && doc.bg ? `<rect width="${W}" height="${H}" fill="${doc.bg}"/>` : '';
  const ow = opts.width || W, oh = opts.height || H;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ow}" height="${oh}" viewBox="0 0 ${W} ${H}"><title>${esc(doc.name)}</title><defs>${defs.join('')}</defs><g${clip}>${bg}${body}</g></svg>`;
}
