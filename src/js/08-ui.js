// ---------- general UI ----------
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1600); }
const saveSettings = debounce(() => store('settings', { ...settings }), 400);

function changed(light) {
  doc.updated = Date.now(); requestRender(true);
  $('#btnUndo').disabled = !undoStack.length; $('#btnRedo').disabled = !redoStack.length;
  if (!light) renderLayers(); refreshThumbs(); scheduleSave();
  if (currentTool === 'select') buildOptions();
}

let lastTool = 'select';
function setTool(name) {
  if (name === currentTool) return;
  const t = TOOLS[currentTool]; if (t.cancel) t.cancel(); if (currentTool === 'poly') TOOLS.poly.reset();
  if (name === 'picker') prevTool = currentTool; else lastTool = currentTool === 'picker' ? lastTool : currentTool;
  snapMark = null;
  if (currentTool === 'select' && name !== 'select') { sel.clear(); selXf = null; pe = null; }
  currentTool = name; $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === name));
  buildOptions(); syncSliders(); requestRender(true);
}
// tap the active tool again to jump back to the one before it
$$('.tool').forEach(b => b.addEventListener('click', () => { if (b.dataset.tool === currentTool && lastTool !== currentTool) { setTool(lastTool); toast('Back to ' + $(`.tool[data-tool=${currentTool}]`).title.split(' (')[0]); } else setTool(b.dataset.tool); }));

// ---------- vertical size / opacity sliders ----------
function toolSettings() { return settings[currentTool] || {}; }
const SIZE_MAX = 240;
const sizeToT = (s) => Math.log(s) / Math.log(SIZE_MAX), tToSize = (t) => Math.max(1, Math.round(Math.pow(SIZE_MAX, t) * 10) / 10);
function syncSliders() {
  const s = toolSettings(); const hasSize = 'size' in s, hasOp = 'op' in s;
  setVS($('#sizeSlider'), hasSize ? sizeToT(s.size) : 0, hasSize); $('#sizeLabel').textContent = hasSize ? (s.size < 10 ? s.size.toFixed(1) : Math.round(s.size)) : '–';
  setVS($('#opSlider'), hasOp ? s.op : 0, hasOp); $('#opLabel').textContent = hasOp ? Math.round(s.op * 100) + '%' : '–';
}
function setVS(elm, t, enabled) { const H = elm.clientHeight || 130; elm.style.opacity = enabled ? 1 : 0.35; elm.querySelector('.fillbar').style.height = (t * 100) + '%'; elm.querySelector('.knob').style.top = ((1 - t) * (H - 24)) + 'px'; }
function bindVS(elm, onT) {
  const set = (e) => { const r = elm.getBoundingClientRect(); onT(clamp(1 - (e.clientY - r.top - 12) / (r.height - 24), 0, 1)); };
  elm.addEventListener('pointerdown', (e) => { e.preventDefault(); elm.setPointerCapture(e.pointerId); set(e); const mv = (ev) => set(ev); const up = () => { elm.removeEventListener('pointermove', mv); elm.removeEventListener('pointerup', up); saveSettings(); }; elm.addEventListener('pointermove', mv); elm.addEventListener('pointerup', up); });
}
bindVS($('#sizeSlider'), (t) => { const s = toolSettings(); if (!('size' in s)) return; s.size = tToSize(t); syncSliders(); hover && requestRender(); });
bindVS($('#opSlider'), (t) => { const s = toolSettings(); if (!('op' in s)) return; s.op = Math.max(0.05, Math.round(t * 100) / 100); syncSliders(); });
function nudgeSize(dir) { const s = toolSettings(); if (!('size' in s)) return; s.size = clamp(Math.round(s.size * (dir > 0 ? 1.15 : 0.87) * 10) / 10, 1, SIZE_MAX); syncSliders(); saveSettings(); requestRender(); }

// ---------- options bar ----------
const ob = $('#optbar');
function oSeg(label, opts, val, on) { const w = el('div', { class: 'opt' }); if (label) w.append(el('span', { class: 'k', text: label })); const s = el('div', { class: 'seg' }); for (const [v, txt, ic] of opts) { const b = el('button', { class: v === val ? 'on' : '', title: txt, html: ic ? icon(ic) : esc(txt) }); if (ic) b.setAttribute('aria-label', txt); b.onclick = () => { on(v); saveSettings(); }; s.append(b); } w.append(s); return w; }
function oRange(label, min, max, step, val, fmt, on) { const w = el('label', { class: 'opt' }); const v = el('span', { class: 'v', text: fmt(val) }); const r = el('input', { type: 'range', min, max, step, value: val }); r.oninput = () => { on(+r.value); v.textContent = fmt(+r.value); }; r.onchange = saveSettings; w.append(el('span', { class: 'k', text: label }), r, v); return w; }
function oChk(label, val, on) { const b = el('button', { class: 'chk' + (val ? ' on' : ''), html: (val ? icon('check') : '') + '<span>' + label + '</span>' }); b.querySelector('svg')?.setAttribute('style', 'width:16px;height:16px'); b.onclick = () => { on(!val); saveSettings(); buildOptions(); }; return b; }
function oBtn(label, ic, on, cls = '') { const b = el('button', { class: 'btn ' + cls, html: (ic ? icon(ic) : '') + '<span>' + label + '</span>' }); b.onclick = on; return b; }
const pct = (v) => Math.round(v * 100) + '%';

$('#btnArtDirection').addEventListener('click',adPanel);
function buildOptions() {
  ob.innerHTML = ''; const add = (...x) => ob.append(...x); const re = () => buildOptions();
  if (currentTool === 'pen') {
    const s = settings.pen;
    add(oSeg('Brush', Object.entries(BRUSHES).map(([k, b]) => [k, b.name]), s.brush, (v) => { Object.assign(s, BRUSHES[v], { brush: v }); re(); }));
    add(oRange('Stabilise', 0, 1, 0.01, s.stab, pct, (v) => { s.stab = v; }));
    add(oRange('Pressure', 0, 1, 0.01, s.pressAmt, pct, (v) => { s.pressAmt = v; }));
    add(oRange('Taper in', 0, 1, 0.01, s.taperS, pct, (v) => { s.taperS = v; }));
    add(oRange('Taper out', 0, 1, 0.01, s.taperE, pct, (v) => { s.taperE = v; }));
    add(el('span', { class: 'hint', text: 'Hold still at the end of a stroke to snap it to a line or ellipse' }));
  } else if (currentTool === 'smart') {
    const s=settings.smart;
    add(oSeg('Construct',SC_TYPES,s.type,scSwitch));
    const variant=el('select',{'aria-label':'Construction profile'});for(const [k,n] of SC_VARIANTS[s.type])variant.append(el('option',{value:k,text:n}));variant.value=s.variant;variant.onchange=()=>{s.variant=variant.value;if(s.type==='grip')s.material=s.variant==='wood'?'wood':'leather';if(s.type==='ribbon')s.material=s.variant==='magic'?'ember':'fabric';saveSettings();re();};add(variant);
    const material=el('select',{'aria-label':'Construction material'});for(const [k,v] of Object.entries(AD_MATERIALS))material.append(el('option',{value:k,text:v.name}));material.value=s.material;material.onchange=()=>{s.material=material.value;saveSettings();};add(material);
    add(oRange('Width',2,240,1,s.size,v=>Math.round(v)+' px',v=>{s.size=v;syncSliders();}));
    add(oChk('Ornament',s.ornament,v=>s.ornament=v),oChk('Surface detail',s.finish,v=>s.finish=v),oBtn('Art direction','',adPanel));
    add(el('span',{class:'hint',text:['blade','grip'].includes(s.type)?'Drag from base to tip. Width is controlled by brush size.':'shield'===s.type?'Drag from top to bottom. Width sets the silhouette.':'Draw a flowing curve. Pressure changes the width.'}));
  } else if (currentTool === 'art') {
    const s=settings.art;
    add(oSeg('Artistic paint β',ART_PRESETS,s.preset,v=>{s.preset=v;saveSettings();re();}));
    add(oBtn('Import illustrated tip','image',artImportTip));
    const tips=el('select',{'aria-label':'Artist brush library'});tips.append(el('option',{value:'',text:'Artist brush library'}));for(const a of artAllTips())tips.append(el('option',{value:a.id,text:a.name}));tips.value=s.preset==='library'?s.tip||'':'';tips.onchange=()=>{if(tips.value)artChooseTip(tips.value);};add(tips);
    if(s.preset==='library'){const a=artAllTips().find(x=>x.id===s.tip);if(a){const preview=el('img',{src:a.src,alt:a.name,style:'width:46px;height:46px;object-fit:contain;background:#eee;border-radius:4px'});add(preview,el('span',{class:'hint',text:a.colour?'Original colour artwork':'David Revoy · CC BY 4.0 · tinted to current colour'}));if(a.colour)add(oBtn('Remove tip','trash',()=>{artCustom=artCustom.filter(x=>x.id!==a.id);try{localStorage.setItem('quercus-art-tips-v1',JSON.stringify(artCustom));}catch{}artLibraryCache.delete(a.id);s.preset='gouache';s.tip='';saveSettings();re();}));}}

    if(s.preset==='image')add(el('span',{class:'hint',text:artTipName||'Choose a transparent PNG to paint with its original colours'}));
    add(oRange('Pigment flow',.05,1,.01,s.flow,pct,v=>{s.flow=v;}));
    add(oRange('Grain',0,1,.01,s.grain,pct,v=>{s.grain=v;}));
    add(oRange('Spacing',.03,.9,.01,s.spacing,pct,v=>{s.spacing=v;}));
    add(oRange('Pressure',0,1,.01,s.pressure,pct,v=>{s.pressure=v;}));
    add(oRange('Rotation variation',0,1,.01,s.rotation,pct,v=>{s.rotation=v;}));
    add(el('span',{class:'hint',text:'Raster pigment on existing layers. Size and opacity use left sliders. Use a clipped layer for shading inside a silhouette.'}));
  } else if (currentTool === 'beta') {
    const s = settings.beta;
    const pick=el('select',{'aria-label':'Beta brush'}); for(const [key,name] of BETA_BRUSHES){const o=el('option',{value:key,text:name});pick.append(o);}pick.value=s.preset;pick.onchange=()=>{s.preset=pick.value;saveSettings();re();};add(pick);
    add(oBtn('Insert saved asset','plus',()=>betaInsertAsset()),betaAssetPicker(),oBtn('Simplify reference','image',()=>betaReference()),oRange('Reference colours',3,12,1,s.colors||6,v=>String(v),v=>{s.colors=v;saveSettings();}));
    add(oRange('Detail density', 0, 1, .01, s.density, pct, v => { s.density = v; saveSettings(); }));
    add(oRange('Variation', 0, 1, .01, s.variation, pct, v => { s.variation = v; saveSettings(); }));
    add(oRange('Grain', 0, .6, .01, s.texture, pct, v => { s.texture = v; saveSettings(); }));
    add(oRange('Pressure', 0, 1, .01, s.pressure, pct, v => { s.pressure = v; saveSettings(); }));
    add(el('span', {class:'hint', text:'BETA · Pick a colour and draw a long, smooth stroke. Size and opacity use the left sliders. Each stroke is a group of editable vector shapes.'}));
  } else if (currentTool === 'eraser') {
    add(oSeg('Erase', [['brush', 'Brush'], ['stroke', 'Whole shapes']], settings.eraser.mode, (v) => { settings.eraser.mode = v; re(); }));
    add(el('span', { class: 'hint', text: settings.eraser.mode === 'brush' ? 'Cuts through the active layer only' : 'Removes any shape or stroke you touch' }));
  } else if (currentTool === 'lasso') {
    add(oRange('Smoothing', 0, 1, 0.01, settings.lasso.stab, pct, (v) => { settings.lasso.stab = v; }));
    add(oChk('Behind lines', settings.lasso.behind, (v) => { settings.lasso.behind = v; }));
    add(el('span', { class: 'hint', text: 'Draw an outline and it fills with the current colour' }));
  } else if (currentTool === 'poly') {
    const s = settings.poly, n = TOOLS.poly.pts.length / 2;
    add(oSeg('Make', [['fill', 'Filled shape'], ['line', 'Line path']], s.mode, (v) => { s.mode = v; TOOLS.poly.update(); re(); }));
    add(oSeg('Next point', [[false, 'Corner'], [true, 'Curve']], s.curve, (v) => { s.curve = v; TOOLS.poly.update(); re(); }));
    if (n) { add(oBtn('Undo point', 'undo', () => TOOLS.poly.removeLast()), oBtn('Finish', 'check', () => TOOLS.poly.commit(false), 'primary'), oBtn('Cancel', 'close', () => { TOOLS.poly.reset(); re(); })); }
    add(el('span', { class: 'hint', text: n ? `${n} point${n > 1 ? 's' : ''} · tap a point to switch corner/curve · tap the first point to close` : 'Tap to place points · corners for tips, curves for smooth sides' }));
  } else if (currentTool === 'shape') {
    const s = settings.shape;
    add(oSeg('', [['rect', 'Rectangle', 'rect'], ['rrect', 'Rounded', 'rrect'], ['ellipse', 'Ellipse', 'circle'], ['ngon', 'Polygon', 'ngon'], ['star', 'Star', 'star'], ['gem', 'Gem', 'gem'], ['line', 'Line', 'line']], s.kind, (v) => { s.kind = v; re(); }));
    if (s.kind !== 'line') add(oSeg('', [['fill', 'Fill'], ['outline', 'Outline'], ['both', 'Fill + outline']], s.style, (v) => { s.style = v; re(); }));
    if (s.kind === 'ngon' || s.kind === 'star') add(oRange(s.kind === 'star' ? 'Points' : 'Sides', 3, 16, 1, s.sides, (v) => v, (v) => { s.sides = v; }));
    if (s.kind === 'star') add(oRange('Inner', 0.1, 0.9, 0.01, s.inner, pct, (v) => { s.inner = v; }));
    if (s.kind === 'rrect') add(oRange('Corners', 0, 1, 0.01, s.radius, pct, (v) => { s.radius = v; }));
    if (s.kind !== 'line') add(oChk('From centre', s.center, (v) => { s.center = v; }));
    add(oChk(s.kind === 'line' ? 'Snap 15°' : 'Equal sides', s.equal, (v) => { s.equal = v; }));
  } else if (currentTool === 'fill') {
    const s = settings.fill;
    add(oSeg('', [['area', 'Fill area'], ['recolor', 'Recolour shape']], s.mode, (v) => { s.mode = v; re(); }));
    if (s.mode === 'area') {
      add(oRange('Tolerance', 0, 100, 1, s.tol, (v) => v + '%', (v) => { s.tol = v; }));
      add(oRange('Close gaps', 0, 12, 1, s.gap, (v) => v + 'px', (v) => { s.gap = v; }));
      add(oRange('Grow', 0, 4, 0.5, s.expand, (v) => v + 'px', (v) => { s.expand = v; }));
      add(oSeg('Sample', [[true, 'All layers'], [false, 'This layer']], s.all, (v) => { s.all = v; re(); }));
      add(oChk('Behind lines', s.behind, (v) => { s.behind = v; }));
    } else add(oChk('All layers', s.all, (v) => { s.all = v; }));
    add(el('span', { class: 'hint', text: settings.paint.mode !== 'solid' ? 'Drag to aim the gradient' : 'Drag across several areas to fill them all' }));
  } else if (currentTool === 'select' && pe) {
    const k = peKind();
    add(el('span', { class: 'hint', text: k ? 'Point' : 'Editing points' }));
    if (k) add(oSeg('', [['n', 'Corner'], ['q', 'Curve'], ...(k === 'c' ? [['c', 'Handle']] : [])], k, (v) => { peSetKind(v); re(); }), oBtn('Delete point', 'trash', peDelete, 'danger'));
    add(oBtn('Done', 'check', () => { exitPointEdit(); }, 'primary'));
    add(el('span', { class: 'hint', text: 'Drag a point to move it · tap the outline to add one · tap a selected point again to switch corner/curve' }));
  } else if (currentTool === 'select') {
    const s = settings.select;
    add(oBtn('Finishing β','fx',finPanel),oBtn('Art polish β','gem',polishPanel));
    if (sel.size) {
      add(el('span', { class: 'hint', text: sel.size + ' selected' }));
      const smart=el('select',{'aria-label':'Smart material'});for(const [k,v] of Object.entries(AD_MATERIALS))smart.append(el('option',{value:k,text:v.name}));smart.value=adState().material;smart.onchange=()=>adApply(smart.value);add(oBtn('Auto finish','fx',()=>finRun('finish','selection')),smart,oBtn('Style selected β','',()=>adApply(smart.value)),oBtn('Art direction','',adPanel),oBtn('Finish artwork','',polishFinish));
      add(oBtn('Save asset / brush','plus',betaSaveAsset),oBtn('Paint treatment β','paint',artShapeFill));
      const m=el('select',{'aria-label':'Material preset'});for(const key of Object.keys(BETA_MATERIALS))m.append(el('option',{value:key,text:key}));m.value=settings.beta.material||'steel';m.onchange=()=>{settings.beta.material=m.value;saveSettings();};add(m,oBtn('Apply material β','',betaMaterial),oBtn('Bevel β','',betaBevel),oBtn('Facet β','',()=>betaShapeOp('facet')),oBtn('Union β','',()=>betaShapeOp('union')),oBtn('Subtract β','',()=>betaShapeOp('subtract')),oBtn('Intersect β','',()=>betaShapeOp('intersect')),oBtn('Divide β','',()=>betaShapeOp('divide')));
      if (editTarget()) add(oBtn('Edit points', 'poly', () => { const t = editTarget(); if (t) enterPointEdit(t[0], t[1]); }));
      add(oBtn('Duplicate', 'dup', selActions.dup), oBtn('Repeat', 'repeat', selActions.again), oBtn('Flip', 'flipx', selActions.flipX), oBtn('Flip', 'flipy', selActions.flipY), oBtn('Apply paint', 'paint', selActions.paint), oBtn('Outline', 'outline', selActions.outline), oBtn('Front', 'front', selActions.front), oBtn('Back', 'back', selActions.back), oBtn('To active layer', 'layers', selActions.toLayer), oBtn('Delete', 'trash', selActions.del, 'danger'));
    } else add(el('span', { class: 'hint', text: 'Tap a shape to select it · double-tap to edit its points · drag on empty space to box-select' }));
    add(oChk('Keep ratio', s.ratio, (v) => { s.ratio = v; }), oChk('All layers', s.all, (v) => { s.all = v; }));
  } else if (currentTool === 'picker') {
    add(el('span', { class: 'hint', text: 'Tap or drag on the canvas to pick a colour. With the Pencil active, touch and hold with a finger anywhere.' }));
  }
}

// ---------- colour panel ----------
const PALETTES = {
  frost: { name: 'Frost', c: ['#0b1622', '#14273a', '#1f3a55', '#2d5274', '#3f6f95', '#5591b8', '#76b7d8', '#a3dbef', '#d4f2fa', '#ffffff', '#2a2f45', '#4a4f73', '#7d82b0', '#e8b94f', '#e46a5a', '#121418'] },
  ember: { name: 'Ember', c: ['#1c0d0d', '#3d1414', '#66201c', '#922f24', '#c0432d', '#e0653a', '#f08f4a', '#f7b866', '#fbdd9c', '#fff4dd', '#3a2a24', '#6e4b3a', '#a87a5c', '#d9b08c', '#2b2b2b', '#f5f0e8'] },
  grove: { name: 'Grove', c: ['#1f1612', '#3b2a20', '#5e4030', '#8a5c3c', '#b5834f', '#d9b17a', '#f1dcae', '#243320', '#38502c', '#4f7139', '#6f9a45', '#9cc35a', '#cde58a', '#5b3a6b', '#c05a4a', '#fbf7ea'] },
  gilded: { name: 'Gilded', c: ['#140f1f', '#261a3b', '#3b2760', '#57388c', '#7a52b8', '#a27ddf', '#d3b8f5', '#3d2a0c', '#6b4a14', '#9c6d1f', '#c99a33', '#e8c25a', '#f6e3a1', '#1e4d4a', '#3aa39a', '#fff8e6'] },
  stone: { name: 'Stone', c: ['#0e0f12', '#1d2026', '#2d3139', '#40454f', '#575d69', '#717885', '#8f96a2', '#aeb4be', '#cdd1d8', '#e8eaee', '#ffffff', '#3a332c', '#5c5247', '#857868', '#b3a593', '#ded3c4'] },
  mine: { name: 'My colours', c: [] },
};
let paletteId = 'frost';
let hsv = [210, 0.5, 0.33];
const svC = $('#sv canvas'), hueC = $('#hue canvas');
function drawSV() {
  const x = svC.getContext('2d'), w = svC.width, h = svC.height;
  x.fillStyle = rgbToHex(...hsvToRgb(hsv[0], 1, 1)); x.fillRect(0, 0, w, h);
  let g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = $('#svRing'); r.style.left = (hsv[1] * 100) + '%'; r.style.top = ((1 - hsv[2]) * 100) + '%';
  $('#hueRing').style.left = (hsv[0] / 360 * 100) + '%';
}
(function drawHue() { const x = hueC.getContext('2d'), w = hueC.width; const g = x.createLinearGradient(0, 0, w, 0); for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, rgbToHex(...hsvToRgb(i * 60 % 360, 1, 1))); x.fillStyle = g; x.fillRect(0, 0, w, hueC.height); })();
function syncColorUI(fromPicker) {
  const c = settings.color;
  if (!fromPicker) { const n = rgbToHsv(...hexToRgb(c)); if (n[1] > 0.001 && n[2] > 0.001) hsv = n; else hsv = [hsv[0], n[1], n[2]]; }
  drawSV(); $('#curSw').style.background = c; $('#colorChip').style.background = c; $('#secSw').style.background = settings.color2;
  if (document.activeElement !== $('#hexIn')) $('#hexIn').value = c.toUpperCase();
  $$('#swatches .sw').forEach(s => s.classList.toggle('on', s.dataset.c === c));
  if (!fromPicker || !rampBase) rampBase = c;
  renderRamp(); paintPreview();
}
// tone ramp: three shadows, the colour, three highlights. Tap to use, hold to make it the outline colour.
let rampBase = null;
function renderRamp() {
  const r = $('#ramp'); r.innerHTML = ''; const base = settings.color;
  for (const k of [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42]) {
    const c = k ? shadeColor(base, k) : base; const s = el('button', { class: 'sw' + (k ? '' : ' mid'), title: c.toUpperCase(), style: `background:${c}` });
    holdTap(s, () => setColor(c), () => { settings.color2 = c; syncColorUI(); saveSettings(); toast('Outline colour set'); }); r.append(s);
  }
}
function holdTap(elm, onTap, onHold) {
  let t = null, held = false;
  elm.addEventListener('pointerdown', () => { held = false; t = setTimeout(() => { held = true; onHold(); }, 550); });
  elm.addEventListener('pointerup', () => { clearTimeout(t); if (!held) onTap(); });
  elm.addEventListener('pointerleave', () => clearTimeout(t)); elm.addEventListener('pointercancel', () => clearTimeout(t));
}

// ---------- paint & texture panel ----------
function paintCSS(base = settings.color) {
  const P = settings.paint; if (P.mode === 'solid') return base;
  const f = paintFor(base, { x0: 0, y0: 0, x1: 100, y1: 100 }); const stops = f.s.map(st => `${stopColor(st)} ${st[0] * 100}%`).join(',');
  return P.mode === 'radial' ? `radial-gradient(circle at ${f.a[0] * 100}% ${f.a[1] * 100}%, ${stops})` : `linear-gradient(${P.angle + 90}deg, ${stops})`;
}
function texCSS(kind, tone, scale = 14) {
  const c = mkCanvas(48, 48), x = c.getContext('2d'); x.fillStyle = '#58606e'; x.fillRect(0, 0, 48, 48);
  if (kind !== 'none') { x.globalAlpha = 0.55; x.fillStyle = texPattern(x, { k: kind, s: scale, t: tone }); x.fillRect(0, 0, 48, 48); }
  return `url(${c.toDataURL()})`;
}
function paintPreview() {
  const p = $('#paintPrev'); const P = settings.paint; const t = texNow();
  const layers = [paintCSS().startsWith('#') ? `linear-gradient(${settings.color},${settings.color})` : paintCSS()];
  if (t) { const c = mkCanvas(46, 18), x = c.getContext('2d'); x.globalAlpha = t.o; x.fillStyle = texPattern(x, { ...t, s: Math.min(t.s, 12) }); x.fillRect(0, 0, 46, 18); layers.unshift(`url(${c.toDataURL()})`); }
  p.style.background = layers.join(','); p.title = (P.mode === 'solid' ? 'Solid' : P.mode === 'linear' ? 'Linear gradient' : 'Radial gradient') + (t ? ' + texture' : '') + (P.auto !== 'off' ? ' · auto ' + (P.auto === 'shade' ? 'shade' : 'highlight') : '');
}
function pRange(label, min, max, step, val, fmt, on) { const w = el('label', { class: 'prow' }); const v = el('span', { class: 'v', text: fmt(val) }); const r = el('input', { type: 'range', min, max, step, value: val }); r.oninput = () => { on(+r.value); v.textContent = fmt(+r.value); paintPreview(); }; r.onchange = saveSettings; w.append(el('span', { text: label }), r, v); return w; }
function pSeg(opts, val, on) { const s = el('div', { class: 'seg' }); for (const [v, txt, tip] of opts) { const b = el('button', { class: v === val ? 'on' : '', text: txt, title: tip || txt }); b.onclick = () => { on(v); saveSettings(); renderPaint(); paintPreview(); if (currentTool === 'fill') buildOptions(); }; s.append(b); } return s; }
function renderPaint() {
  const box = $('#paintBox'); box.innerHTML = ''; const P = settings.paint;
  box.append(pSeg([['solid', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial']], P.mode, (v) => { P.mode = v; }));
  if (P.mode !== 'solid') {
    box.append(el('span', { class: 'lab', text: 'Fades to' }), pSeg([['darker', 'Shadow'], ['lighter', 'Light'], ['secondary', 'Outline col.', 'The outline colour (swatch beside the hex field)'], ['clear', 'Clear']], P.to, (v) => { P.to = v; }));
    box.append(el('span', { class: 'lab', text: P.mode === 'radial' ? 'Light comes from' : 'Direction' }), pSeg([[90, '↓', 'Top to bottom'], [270, '↑', 'Bottom to top'], [0, '→', 'Left to right'], [180, '←', 'Right to left'], [45, '↘', 'Diagonal'], [135, '↙', 'Diagonal']], P.angle, (v) => { P.angle = v; }));
  }
  box.append(el('span', { class: 'lab', text: 'Texture' }));
  const row = el('div', { class: 'texrow' });
  for (const [k, name] of TEXTURES) { const b = el('button', { class: 'texbtn' + (P.tex === k ? ' on' : ''), title: name, text: k === 'none' ? 'None' : '', style: `background-image:${texCSS(k, P.texTone)}` }); b.onclick = () => { P.tex = k; saveSettings(); renderPaint(); paintPreview(); }; row.append(b); }
  box.append(row);
  if (P.tex !== 'none') {
    box.append(pRange('Size', 4, 64, 1, P.texScale, (v) => v + 'px', (v) => { P.texScale = v; }), pRange('Strength', 0.05, 1, 0.05, P.texOp, pct, (v) => { P.texOp = v; }));
    box.append(pSeg([['dark', 'Dark ink'], ['light', 'Light ink']], P.texTone, (v) => { P.texTone = v; }));
  }
  box.append(el('span', { class: 'lab', text: 'Colour source' }), pSeg([['off', 'Picked'], ['shade', 'Auto shadow', 'Uses a darker tone of whatever you start drawing on'], ['highlight', 'Auto light', 'Uses a lighter tone of whatever you start drawing on']], P.auto, (v) => { P.auto = v; }));
  if (P.auto !== 'off') box.append(pRange('Amount', 0.05, 0.6, 0.01, P.autoAmt, pct, (v) => { P.autoAmt = v; }));
}
$('#paintHead').addEventListener('click', () => { const s = $('#paintSec'); s.classList.toggle('collapsed'); store('paintClosed', s.classList.contains('collapsed')); });
function pickFromHSV() { settings.color = rgbToHex(...hsvToRgb(...hsv)); syncColorUI(true); saveSettings(); }
function bindDrag(elm, fn) { elm.addEventListener('pointerdown', (e) => { e.preventDefault(); elm.setPointerCapture(e.pointerId); fn(e); const mv = (ev) => fn(ev); const up = () => { elm.removeEventListener('pointermove', mv); elm.removeEventListener('pointerup', up); }; elm.addEventListener('pointermove', mv); elm.addEventListener('pointerup', up); }); }
bindDrag($('#sv'), (e) => { const r = $('#sv').getBoundingClientRect(); hsv[1] = clamp((e.clientX - r.left) / r.width, 0, 1); hsv[2] = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); pickFromHSV(); });
bindDrag($('#hue'), (e) => { const r = $('#hue').getBoundingClientRect(); hsv[0] = clamp((e.clientX - r.left) / r.width, 0, 0.9999) * 360; pickFromHSV(); });
$('#hexIn').addEventListener('change', (e) => { if (validHex(e.target.value)) setColor(normHex(e.target.value)); else { toast('Use a hex colour like #3F6F95'); e.target.value = settings.color.toUpperCase(); } });
$('#btnSecondary').addEventListener('click', () => { const t = settings.color; settings.color = settings.color2; settings.color2 = t; syncColorUI(); saveSettings(); toast('Swapped fill and outline colours'); });
function renderPalette() {
  const sel = $('#paletteSel'); sel.innerHTML = ''; for (const k in PALETTES) sel.append(el('option', { value: k, text: PALETTES[k].name, selected: k === paletteId }));
  const box = $('#swatches'); box.innerHTML = ''; const P = PALETTES[paletteId];
  P.c.forEach((c, i) => {
    const s = el('button', { class: 'sw', 'data-c': c, title: c.toUpperCase() + (paletteId === 'mine' ? ' · hold to remove' : ' · hold to make it the outline colour'), style: `background:${c}` });
    let hold; s.addEventListener('pointerdown', () => { hold = setTimeout(() => { hold = 'done'; if (paletteId === 'mine') { PALETTES.mine.c.splice(i, 1); saveCustom(); renderPalette(); toast('Removed from My colours'); } else { settings.color2 = c; syncColorUI(); saveSettings(); toast('Outline colour set'); } }, 550); });
    s.addEventListener('pointerup', () => { if (hold === 'done') return; clearTimeout(hold); setColor(c); });
    s.addEventListener('pointerleave', () => { if (hold !== 'done') clearTimeout(hold); });
    box.append(s);
  });
  if (paletteId === 'mine') { const a = el('button', { class: 'sw add', title: 'Add the current colour', html: icon('plus') }); a.onclick = () => { if (!PALETTES.mine.c.includes(settings.color)) { PALETTES.mine.c.push(settings.color); saveCustom(); renderPalette(); } }; box.append(a); }
  syncColorUI();
}
function saveCustom() { store('mine', PALETTES.mine.c); }
$('#paletteSel').addEventListener('change', (e) => { paletteId = e.target.value; store('palette', paletteId); renderPalette(); });
function renderRecent() { const r = $('#recent'); r.innerHTML = ''; for (const c of settings.recent) { const s = el('button', { class: 'sw', title: c.toUpperCase(), style: `background:${c}` }); s.onclick = () => setColor(c, true); r.append(s); } }
$('#colorChip').addEventListener('click', () => { if (window.matchMedia('(max-width: 760px)').matches) $('#app').classList.toggle('showside'); else if ($('#app').classList.contains('noside')) toggleSide(); });

// ---------- layers panel ----------
const thumbMap = new Map();
function renderLayers() {
  const list = $('#layerList'); list.innerHTML = '';
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const L = doc.layers[i];
    const row = el('div', { class: 'layer' + (L.id === activeLayerId ? ' on' : '') + (L.clip && i > 0 ? ' clipped' : '') + (L.join && !L.clip && i > 0 ? ' joined' : '') + (L.visible ? '' : ' hidden-l') });
    const eye = el('button', { title: L.visible ? 'Hide layer' : 'Show layer', html: icon(L.visible ? 'eye' : 'eyeoff') });
    eye.onclick = (e) => { e.stopPropagation(); pushUndo(); L.visible = !L.visible; changed(); };
    let th = thumbMap.get(L.id); if (!th) { th = el('canvas', { class: 'lthumb', width: 92, height: 72 }); thumbMap.set(L.id, th); }
    const meta = [L.clip && i > 0 ? 'Clipped' : '', L.join && !L.clip && i > 0 ? 'Joined' : '', hasFx(L) ? 'Effects' : '', L.ref ? 'Reference' : '', L.opacity < 1 ? Math.round(L.opacity * 100) + '%' : ''].filter(Boolean).join(' · ') || (L.items.length + (L.items.length === 1 ? ' shape' : ' shapes'));
    const nm = el('div', { class: 'lname' }, el('span', { text: L.name }), el('small', { text: meta }));
    let lastTap = 0; nm.addEventListener('pointerup', () => { const now = Date.now(); if (now - lastTap < 380 && L.id === activeLayerId) renameLayer(L, nm); lastTap = now; });
    const lk = el('button', { title: L.locked ? 'Unlock' : 'Lock', html: L.locked ? icon('lock') : '' });
    lk.onclick = (e) => { e.stopPropagation(); if (L.locked) { pushUndo(); L.locked = false; changed(); } };
    row.append(eye, th, nm, lk);
    row.addEventListener('click', () => { if (activeLayerId !== L.id) { activeLayerId = L.id; renderLayers(); requestRender(true); } });
    list.append(row);
  }
  const A = activeLayer(); $('#layerOp').value = Math.round(A.opacity * 100); $('#layerOpV').textContent = Math.round(A.opacity * 100) + '%';
  $('#lClip').classList.toggle('on', A.clip); $('#lJoin').classList.toggle('on', !!A.join && !A.clip); $('#lFx').classList.toggle('on', hasFx(A)); $('#lLock').classList.toggle('on', A.locked);
  $('#lLock').innerHTML = icon(A.locked ? 'lock' : 'unlock');
  drawThumbs();
}
function renameLayer(L, nm) {
  const inp = el('input', { type: 'text', value: L.name }); nm.innerHTML = ''; nm.append(inp); inp.focus(); inp.select();
  const done = () => { const v = inp.value.trim(); if (v && v !== L.name) { pushUndo(); L.name = v.slice(0, 40); changed(); } else renderLayers(); };
  inp.addEventListener('blur', done); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
}
function drawThumbs() {
  for (const L of doc.layers) {
    const c = thumbMap.get(L.id); if (!c) continue; const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
    const s = Math.min(c.width / doc.w, c.height / doc.h); renderDocTo(x, s, { layers: [{ ...L, visible: true, clip: false, join: false, opacity: 1 }], ox: (c.width - doc.w * s) / 2, oy: (c.height - doc.h * s) / 2 });
  }
}
const refreshThumbs = debounce(drawThumbs, 300);
function layerOp(fn) { return () => { fn(activeLayer(), layerIndex(activeLayerId)); }; }
$('#lAdd').onclick = layerOp((A, i) => { pushUndo(); const L = newLayer('Layer ' + (doc.layers.length + 1)); doc.layers.splice(i + 1, 0, L); activeLayerId = L.id; changed(); });
$('#lDup').onclick = layerOp((A, i) => { pushUndo(); const gm = {}; const L = { ...A, id: uid(), name: A.name + ' copy', items: A.items.map(it => { const n = { ...it, id: uid() }; if (it.gid) n.gid = (gm[it.gid] ||= uid()); return n; }) }; doc.layers.splice(i + 1, 0, L); activeLayerId = L.id; changed(); });
$('#lUp').onclick = layerOp((A, i) => { if (i >= doc.layers.length - 1) return; pushUndo(); [doc.layers[i], doc.layers[i + 1]] = [doc.layers[i + 1], doc.layers[i]]; changed(); });
$('#lDown').onclick = layerOp((A, i) => { if (i <= 0) return; pushUndo(); [doc.layers[i], doc.layers[i - 1]] = [doc.layers[i - 1], doc.layers[i]]; changed(); });
$('#lMerge').onclick = layerOp((A, i) => {
  if (i <= 0) return toast('There is no layer below to merge into');
  if (A.clip) return toast('Unclip this layer before merging'); if (A.items.some(it => it.er)) return toast('This layer has eraser strokes, so it can’t merge cleanly');
  const B = doc.layers[i - 1]; if (B.locked) return toast('The layer below is locked');
  pushUndo(); B.items = [...B.items, ...A.items.map(it => ({ ...it, id: uid(), op: (it.op ?? 1) * A.opacity }))]; doc.layers.splice(i, 1); activeLayerId = B.id; changed(); toast('Merged into ' + B.name);
});
$('#lClip').onclick = layerOp((A, i) => { if (i === 0 && !A.clip) return toast('Clipping needs a layer below'); pushUndo(); A.clip = !A.clip; if (A.clip) A.join = false; changed(); toast(A.clip ? 'Clipped: paints only inside the layers below it' : 'Unclipped'); });
// Join: this layer becomes part of the clipping base below, so clipped layers above paint inside both
$('#lJoin').onclick = layerOp((A, i) => {
  if (i === 0) return toast('Joining needs a layer below'); pushUndo(); A.join = !A.join; if (A.join) A.clip = false; changed();
  toast(A.join ? 'Joined: clipped layers above now paint inside this layer and the ones below' : 'Separated from the layer below');
});
$('#lFx').onclick = () => openFx();
$('#lLock').onclick = layerOp((A) => { pushUndo(); A.locked = !A.locked; changed(); });
// one tap shading setup: clipped layer above, shape-fill tool, auto shadow colours
$('#lShade').onclick = layerOp((A, i) => {
  pushUndo(); const L = newLayer('Shading'); L.clip = true; doc.layers.splice(i + 1, 0, L); activeLayerId = L.id;
  settings.paint.auto = 'shade'; renderPaint(); paintPreview(); saveSettings(); setTool('lasso'); changed();
  toast('Shading layer ready: draw shadow shapes, colours pick themselves');
});
$('#lDel').onclick = layerOp((A, i) => { if (doc.layers.length < 2) return toast('A drawing needs at least one layer'); pushUndo(); doc.layers.splice(i, 1); activeLayerId = doc.layers[Math.max(0, i - 1)].id; sel.clear(); changed(); toast('Layer deleted · two-finger tap to undo'); });
let opUndo = false;
$('#layerOp').addEventListener('pointerdown', () => { if (!opUndo) { pushUndo(); opUndo = true; } });
$('#layerOp').addEventListener('input', (e) => { if (!opUndo) { pushUndo(); opUndo = true; } activeLayer().opacity = +e.target.value / 100; $('#layerOpV').textContent = e.target.value + '%'; requestRender(true); });
$('#layerOp').addEventListener('change', () => { opUndo = false; changed(); });

// ---------- popovers ----------
function closePops() { $$('.pop').forEach(p => p.remove()); }
function openPop(anchor, build) {
  const was = $('.pop'); closePops(); if (was && was.dataset.for === anchor.id) return;
  const p = el('div', { class: 'pop', 'data-for': anchor.id }); build(p); document.body.append(p);
  // below the button if it fits, otherwise above; kept on screen as the contents grow
  const place = () => {
    const r = anchor.getBoundingClientRect(), w = p.offsetWidth; p.style.maxHeight = (window.innerHeight - 24) + 'px';
    const h = p.offsetHeight, below = r.bottom + 8 + h <= window.innerHeight - 12;
    p.style.top = clamp(below ? r.bottom + 8 : r.top - 8 - h, 12, Math.max(12, window.innerHeight - 12 - h)) + 'px'; p.style.left = clamp(r.right - w, 12, window.innerWidth - w - 12) + 'px';
  };
  place(); if (window.ResizeObserver) new ResizeObserver(place).observe(p);
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!p.contains(e.target) && !anchor.contains(e.target)) { p.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
}
const SYM = [['off', 'Off', 'close'], ['x', 'Mirror', 'flipx'], ['y', 'Flip', 'flipy'], ['xy', 'Quad', 'grid'], ['radial', 'Radial', 'star'], ['kaleido', 'Kaleido', 'gem']];
function setSym(m) { doc.sym.mode = m; $('#symLabel').textContent = SYM.find(s => s[0] === m)[1]; $('#btnSym').classList.toggle('on', m !== 'off'); requestRender(true); scheduleSave(); }
$('#btnSym').onclick = () => openPop($('#btnSym'), (p) => {
  const build = () => {
    p.innerHTML = '<h4>Symmetry</h4>'; const g = el('div', { class: 'symgrid' });
    for (const [m, n, ic] of SYM) { const b = el('button', { class: doc.sym.mode === m ? 'on' : '', html: icon(ic) + n }); b.onclick = () => { setSym(m); build(); }; g.append(b); }
    p.append(g);
    if (doc.sym.mode === 'radial' || doc.sym.mode === 'kaleido') { const r = oRange('Segments', 2, 16, 1, doc.sym.n, (v) => v, (v) => { doc.sym.n = v; requestRender(true); scheduleSave(); }); r.classList.add('row'); p.append(r); }
    const row = el('div', { class: 'row' }); row.append(oBtn('Move centre', 'fit', () => { symCenterMode = true; closePops(); toast('Drag on the canvas to place the centre'); requestRender(); }), oBtn('Reset centre', 'undo', () => { doc.sym.cx = doc.w / 2; doc.sym.cy = doc.h / 2; requestRender(true); scheduleSave(); }));
    p.append(row, el('p', { class: 'note', style: 'margin-top:10px', text: 'Everything you draw, fill or place is mirrored live. Mirrored copies select together.' }));
  };
  build();
});
$('#btnView').onclick = () => openPop($('#btnView'), (p) => {
  const build = () => {
    p.innerHTML = '<h4>Frame guide</h4>';
    const g = el('div', { class: 'seg', style: 'flex-wrap:wrap' }); for (const G of GUIDES) { const b = el('button', { class: doc.guide === G.id ? 'on' : '', text: G.name }); b.onclick = () => { doc.guide = G.id; requestRender(true); scheduleSave(); build(); }; g.append(b); } p.append(g);
    if (doc.guide !== 'none') { const r = oRange('Shade outside', 0, 0.9, 0.05, doc.guideShade, pct, (v) => { doc.guideShade = v; requestRender(); scheduleSave(); }); r.classList.add('row'); p.append(r); }
    p.append(el('h4', { style: 'margin-top:16px', text: 'Grid & snapping' }));
    const gr = el('div', { class: 'row', style: 'margin-top:0' }); gr.append(oChkP('Show grid', doc.grid.show, (v) => { doc.grid.show = v; build(); }), oChkP('Snap to grid', doc.grid.snap, (v) => { doc.grid.snap = v; syncSnapBtn(); build(); }), oChkP('Snap to corners', doc.grid.points, (v) => { doc.grid.points = v; syncSnapBtn(); build(); })); p.append(gr);
    const gt = el('div', { class: 'seg' }); for (const [v, n] of [['square', 'Square'], ['iso', 'Isometric']]) { const b = el('button', { class: doc.grid.type === v ? 'on' : '', text: n }); b.onclick = () => { doc.grid.type = v; requestRender(true); scheduleSave(); build(); }; gt.append(b); } const gtr = el('div', { class: 'row' }); gtr.append(gt); p.append(gtr);
    const rs = oRange('Spacing', 8, 128, 4, doc.grid.size, (v) => v + 'px', (v) => { doc.grid.size = v; requestRender(); scheduleSave(); }); rs.classList.add('row'); p.append(rs);
    p.append(el('h4', { style: 'margin-top:16px', text: 'Background' }));
    const bg = el('div', { class: 'row', style: 'margin-top:0' });
    for (const [c, n] of [['#ffffff', 'White'], ['#f4efe4', 'Parchment'], ['#1a2230', 'Slate'], [null, 'None']]) { const b = el('button', { class: 'chk' + (doc.bg === c ? ' on' : ''), html: `<span class="cur-sw" style="width:16px;height:16px;border-radius:4px;background:${c || 'transparent'};${c ? '' : 'border:1px dashed #8d95a5'}"></span>${n}` }); b.onclick = () => { pushUndo(); doc.bg = c; changed(); build(); }; bg.append(b); }
    const cur = el('button', { class: 'chk', html: `<span class="cur-sw" style="width:16px;height:16px;border-radius:4px;background:${settings.color}"></span>Current colour` }); cur.onclick = () => { pushUndo(); doc.bg = settings.color; changed(); build(); }; bg.append(cur); p.append(bg);
    p.append(el('h4', { style: 'margin-top:16px', text: 'Finger drawing' }));
    const fd = el('div', { class: 'seg' }); for (const [v, n] of [['auto', 'Off once Pencil is used'], ['on', 'Always on'], ['off', 'Never']]) { const b = el('button', { class: settings.touchDraw === v ? 'on' : '', text: n }); b.onclick = () => { settings.touchDraw = v; if (v === 'off') penSeen = true; saveSettings(); build(); }; fd.append(b); } p.append(fd);
    p.append(el('p', { class: 'note', style: 'margin-top:12px', text: 'Two-finger tap undoes, three-finger tap redoes, pinch zooms. With the Pencil active, drag one finger to pan and hold a finger to pick a colour.' }));
  };
  build();
});
// ---------- layer effects: blur, glow, drop shadow, texture overlay ----------
const FX_DEFAULT = { glow: { c: '#ffe7a6', r: 16, o: 0.8 }, shadow: { c: '#000000', x: 6, y: 10, r: 8, o: 0.45 }, tex: { k: 'grain', s: 48, o: 0.25, t: 'dark' } };
function openFx() {
  const lid = activeLayer().id, layer = () => doc.layers.find(l => l.id === lid) || activeLayer(); // looked up each time: undo replaces layer objects
  openPop($('#lFx'), (p) => {
    p.classList.add('fxpop'); let held = false;
    const fx = () => layer().fx || {};
    const set = (patch, live) => {
      if (!held) { pushUndo(); held = true; }
      const f = { ...fx(), ...patch }; for (const k in f) if (f[k] == null || (k === 'blur' && !(f[k] > 0))) delete f[k];
      layer().fx = Object.keys(f).length ? f : null;
      if (live) requestRender(); else { held = false; changed(); }
    };
    const range = (label, min, max, step, val, fmt, on) => {
      const w = el('label', { class: 'prow' }), v = el('span', { class: 'v', text: fmt(val) }), r = el('input', { type: 'range', min, max, step, value: val });
      r.oninput = () => { on(+r.value, true); v.textContent = fmt(+r.value); }; r.onchange = () => { on(+r.value, false); };
      w.append(el('span', { text: label }), r, v); return w;
    };
    const colourRow = (key) => {
      const h = fx()[key], row = el('div', { class: 'fxcol' });
      row.append(el('span', { class: 'cur-sw', style: `background:${h.c}` }));
      for (const [lab, c] of [['Current colour', settings.color], ['Outline colour', settings.color2], ['White', '#ffffff'], ['Black', '#000000']]) { const b = el('button', { class: 'chk', html: `<span class="cur-sw" style="width:14px;height:14px;border-radius:4px;background:${c}"></span>${lab}` }); b.onclick = () => { set({ [key]: { ...fx()[key], c } }); build(); }; row.append(b); }
      return row;
    };
    const build = () => {
      p.innerHTML = ''; const f = fx();
      p.append(el('h4', { text: 'Layer effects · ' + layer().name }));
      p.append(range('Blur', 0, 40, 0.5, f.blur || 0, (v) => v ? v + 'px' : 'Off', (v, live) => set({ blur: v }, live)));
      const sec = (title, key, body) => {
        const on = !!f[key], head = el('div', { class: 'fxhead' }), t = el('button', { class: 'chk' + (on ? ' on' : ''), html: (on ? icon('check') : '') + '<span>' + title + '</span>' });
        t.querySelector('svg')?.setAttribute('style', 'width:16px;height:16px');
        t.onclick = () => { set({ [key]: on ? null : { ...FX_DEFAULT[key] } }); build(); };
        head.append(t); p.append(head); if (on) body(f[key]);
      };
      sec('Glow', 'glow', (g) => {
        p.append(colourRow('glow'), range('Size', 1, 120, 1, g.r, (v) => v + 'px', (v, live) => set({ glow: { ...fx().glow, r: v } }, live)), range('Strength', 0.05, 1, 0.05, g.o, pct, (v, live) => set({ glow: { ...fx().glow, o: v } }, live)));
      });
      sec('Shadow', 'shadow', (g) => {
        p.append(colourRow('shadow'), range('Across', -80, 80, 1, g.x, (v) => v + 'px', (v, live) => set({ shadow: { ...fx().shadow, x: v } }, live)), range('Down', -80, 80, 1, g.y, (v) => v + 'px', (v, live) => set({ shadow: { ...fx().shadow, y: v } }, live)),
          range('Softness', 0, 60, 1, g.r, (v) => v + 'px', (v, live) => set({ shadow: { ...fx().shadow, r: v } }, live)), range('Strength', 0.05, 1, 0.05, g.o, pct, (v, live) => set({ shadow: { ...fx().shadow, o: v } }, live)));
      });
      p.append(el('div', { class: 'fxhead' }, el('span', { class: 'lab', text: 'Texture over the whole layer' })));
      const tx = texList(f.tex)[0], row = el('div', { class: 'texrow' });
      for (const [k, name] of TEXTURES) { const b = el('button', { class: 'texbtn' + ((tx ? tx.k : 'none') === k ? ' on' : ''), title: name, text: k === 'none' ? 'None' : '', style: `background-image:${texCSS(k, tx ? tx.t : 'dark')}` }); b.onclick = () => { set({ tex: k === 'none' ? null : { ...(tx || FX_DEFAULT.tex), k } }); build(); }; row.append(b); }
      p.append(row);
      if (tx) {
        p.append(range('Size', 4, 160, 1, tx.s, (v) => v + 'px', (v, live) => set({ tex: { ...texList(fx().tex)[0], s: v } }, live)), range('Strength', 0.05, 1, 0.05, tx.o, pct, (v, live) => set({ tex: { ...texList(fx().tex)[0], o: v } }, live)));
        const seg = el('div', { class: 'seg' }); for (const [v, n] of [['dark', 'Dark ink'], ['light', 'Light ink']]) { const b = el('button', { class: tx.t === v ? 'on' : '', text: n }); b.onclick = () => { set({ tex: { ...texList(fx().tex)[0], t: v } }); build(); }; seg.append(b); } p.append(seg);
      }
      p.append(el('p', { class: 'note', text: 'Effects apply to everything on this layer. Glow and shadow sit behind it; blur softens its edges, good for haze and painted light.' }));
    };
    build();
  });
}
function oChkP(label, val, on) { const b = el('button', { class: 'chk' + (val ? ' on' : ''), text: label }); b.onclick = () => { on(!val); requestRender(true); scheduleSave(); }; return b; }
function toggleSide() { if (window.matchMedia('(max-width: 760px)').matches) $('#app').classList.toggle('showside'); else $('#app').classList.toggle('noside'); setTimeout(resize, 0); store('noside', $('#app').classList.contains('noside')); }
$('#btnSide').onclick = toggleSide;
function syncSnapBtn() { const on = doc.grid.snap || doc.grid.points; $('#btnSnap').classList.toggle('on', on); $('#btnSnap').title = on ? 'Snapping on (S)' : 'Snap to grid (S)'; }
function toggleSnap() {
  const on = !(doc.grid.snap || doc.grid.points);
  doc.grid.snap = on; if (!on) doc.grid.points = false; if (on && !doc.grid.show) doc.grid.show = true;
  syncSnapBtn(); requestRender(true); scheduleSave(); toast(on ? `Snapping to a ${doc.grid.size}px ${doc.grid.type === 'iso' ? 'isometric ' : ''}grid` : 'Snapping off');
}
$('#btnSnap').onclick = toggleSnap;
function toggleFocus() { $('#app').classList.toggle('focus'); setTimeout(resize, 0); toast($('#app').classList.contains('focus') ? 'Focus mode · four-finger tap to bring panels back' : 'Panels back'); }
$('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo; $('#fitBtn').onclick = fitView;
$('#docName').addEventListener('change', (e) => { doc.name = e.target.value.trim().slice(0, 60) || 'Untitled'; e.target.value = doc.name; doc.updated = Date.now(); scheduleSave(); });
$('#docName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });

// ---------- dialogs ----------
function dialog(title, cls = '') {
  const scrim = el('div', { class: 'scrim' }); const d = el('div', { class: 'dlg ' + cls, role: 'dialog', 'aria-label': title });
  const close = () => scrim.remove();
  const x = el('button', { class: 'tb', title: 'Close', html: icon('close') }); x.onclick = close;
  const body = el('div', { class: 'body' }), foot = el('footer');
  d.append(el('header', {}, el('h2', { text: title }), x), body, foot); scrim.append(d); document.body.append(scrim);
  scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(); });
  return { body, foot, close, d };
}
function confirmDlg(title, text, okLabel, onOk) {
  const D = dialog(title, 'small'); D.body.append(el('p', { class: 'note', text }));
  D.foot.append(oBtn('Cancel', null, D.close), oBtn(okLabel, null, () => { D.close(); onOk(); }, 'primary danger'));
}

function betaAssetPicker(){const p=el('select',{'aria-label':'Saved vector asset'});p.append(el('option',{value:'',text:'Choose saved asset'}));for(const a of betaLibrary())p.append(el('option',{value:a.id,text:a.name}));p.value=settings.beta.asset||'';p.onchange=()=>{settings.beta.asset=p.value;saveSettings();buildOptions();};return p;}
