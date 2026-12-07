// ---------- pointer input: Apple Pencil draws, fingers pan / pinch / tap-to-undo ----------
let activePointer = null, activeIsTouch = false, activeT0 = 0;
let penSeen = !!store('penSeen');
let hover = null;
const touches = new Map();
let gesture = null, tapInfo = null, longPress = null, panDrag = null, spaceDown = false;
let cvRect = cv.getBoundingClientRect();

function mkPt(e) {
  const sx = e.clientX - cvRect.left, sy = e.clientY - cvRect.top; const [x, y] = toDoc(sx, sy);
  const pen = e.pointerType === 'pen';
  return { sx, sy, x, y, pen, p: pen ? (e.pressure || 0.5) : 1 };
}
const fingersDraw = () => settings.touchDraw === 'on' || (settings.touchDraw === 'auto' && !penSeen);
function tool() { return TOOLS[currentTool]; }

function startAction(e, pt) {
  if (symCenterMode) { symCenterDrag = true; activePointer = e.pointerId; moveSymCenter(pt); return; }
  activePointer = e.pointerId; activeIsTouch = e.pointerType === 'touch'; activeT0 = performance.now();
  const r = tool().down(pt); if (r === false) activePointer = null;
}
function moveSymCenter(pt) {
  let x = pt.x, y = pt.y; const tol = 12 / view.zoom;
  for (const gx of [doc.w / 2, doc.w / 4, doc.w * 3 / 4]) if (Math.abs(x - gx) < tol) x = gx;
  for (const gy of [doc.h / 2, doc.h / 4, doc.h * 3 / 4]) if (Math.abs(y - gy) < tol) y = gy;
  [x, y] = doc.grid.snap ? snapPoint(x, y) : [x, y];
  doc.sym.cx = r2(x); doc.sym.cy = r2(y); requestRender();
}
function endAction(e, pt, cancelled) {
  if (symCenterDrag) { symCenterDrag = false; symCenterMode = false; activePointer = null; toast('Symmetry centre set'); changed(); return; }
  activePointer = null; cancelled ? tool().cancel() : tool().up(pt);
}

function beginGesture() {
  const [a, b] = [...touches.values()];
  gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, v: { ...view } };
  const snap = mkCanvas(cv.width, cv.height); snap.getContext('2d').drawImage(cv, 0, 0); gestureSnap = { canvas: snap, view: { ...view } };
}
function updateGesture() {
  const [a, b] = [...touches.values()]; const g = gesture;
  const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const z = clamp(g.v.zoom * d / g.d0, 0.05, 40); const dx = (g.mx - g.v.x) / g.v.zoom, dy = (g.my - g.v.y) / g.v.zoom;
  view.zoom = z; view.x = mx - dx * z; view.y = my - dy * z; requestRender(); updateHud();
}
function endGesture() { gesture = null; gestureSnap = null; requestRender(true); }
function cancelLongPress() { if (longPress) { clearTimeout(longPress.t); longPress = null; } }

cv.addEventListener('pointerdown', (e) => {
  e.preventDefault(); cvRect = cv.getBoundingClientRect();
  try { cv.setPointerCapture(e.pointerId); } catch (_) { }
  const pt = mkPt(e);
  if (e.pointerType === 'pen' && !penSeen) { penSeen = true; store('penSeen', true); toast('Pencil detected: fingers now pan, pinch and undo'); }
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: pt.sx, y: pt.sy, x0: pt.sx, y0: pt.sy });
    if (touches.size === 1) {
      tapInfo = { max: 1, t0: performance.now(), moved: false };
      if (fingersDraw() && activePointer == null) startAction(e, pt);
      else if (!fingersDraw()) longPress = { id: e.pointerId, t: setTimeout(() => { if (!longPress || touches.size !== 1) return; const c = sampleColorAt(pt.x, pt.y); if (c) { setColor(c); toast('Picked ' + c.toUpperCase()); } longPress = null; if (tapInfo) tapInfo.moved = true; }, 520) };
    } else {
      if (tapInfo) tapInfo.max = Math.max(tapInfo.max, touches.size);
      cancelLongPress();
      if (activePointer != null && activeIsTouch) { activePointer = null; tool().cancel(); symCenterDrag = false; }
      if (touches.size === 2) beginGesture();
    }
    return;
  }
  if (e.pointerType === 'mouse' && (e.button === 1 || e.button === 2 || spaceDown)) { panDrag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; return; }
  if (e.button > 0) return;
  if (activePointer != null) return;
  hover = null; startAction(e, pt);
});

cv.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
    const t = touches.get(e.pointerId); t.x = e.clientX - cvRect.left; t.y = e.clientY - cvRect.top;
    if (Math.hypot(t.x - t.x0, t.y - t.y0) > 10) { if (tapInfo) tapInfo.moved = true; cancelLongPress(); }
    if (gesture && touches.size >= 2) { updateGesture(); return; }
    if (activePointer === e.pointerId) { if (symCenterDrag) return moveSymCenter(mkPt(e)); tool().move(mkPt(e)); }
    else if (!fingersDraw() && touches.size === 1 && tapInfo && tapInfo.moved && !longPress) { // one-finger pan when the Pencil owns drawing
      if (!panDrag) panDrag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, touch: true };
      view.x = panDrag.vx + (e.clientX - panDrag.x); view.y = panDrag.vy + (e.clientY - panDrag.y); requestRender(true);
    }
    return;
  }
  if (panDrag) { view.x = panDrag.vx + (e.clientX - panDrag.x); view.y = panDrag.vy + (e.clientY - panDrag.y); requestRender(true); return; }
  if (e.pointerId === activePointer) {
    if (symCenterDrag) return moveSymCenter(mkPt(e));
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
    if (evs && evs.length > 1) for (const ev of evs) tool().move(mkPt(ev)); else tool().move(mkPt(e));
    return;
  }
  if (activePointer == null && (e.pointerType === 'pen' || e.pointerType === 'mouse')) {
    const pt = mkPt(e); hover = [pt.sx, pt.sy]; if (tool().hover) tool().hover(pt); requestRender();
  }
});

function onUp(e) {
  const cancelled = e.type === 'pointercancel';
  if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
    touches.delete(e.pointerId); cancelLongPress();
    if (gesture && touches.size < 2) endGesture();
    if (panDrag && panDrag.touch && !touches.size) { panDrag = null; requestRender(true); }
    if (activePointer === e.pointerId) endAction(e, mkPt(e), cancelled);
    if (!touches.size && tapInfo) {
      const quick = performance.now() - tapInfo.t0 < 380;
      if (quick && !tapInfo.moved && !cancelled) { if (tapInfo.max === 2) undo(); else if (tapInfo.max === 3) redo(); else if (tapInfo.max >= 4) toggleFocus(); }
      tapInfo = null;
    }
    return;
  }
  if (panDrag) { panDrag = null; requestRender(true); return; }
  if (e.pointerId === activePointer) endAction(e, mkPt(e), cancelled);
}
cv.addEventListener('pointerup', onUp);
cv.addEventListener('pointercancel', onUp);
cv.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && activePointer == null) { hover = null; requestRender(); } });
cv.addEventListener('contextmenu', (e) => e.preventDefault());
// keep iOS Safari from treating strokes as page gestures
for (const t of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange']) cv.addEventListener(t, (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

cv.addEventListener('wheel', (e) => {
  e.preventDefault(); cvRect = cv.getBoundingClientRect();
  const sx = e.clientX - cvRect.left, sy = e.clientY - cvRect.top;
  if (e.ctrlKey || e.metaKey) { const z = clamp(view.zoom * Math.exp(-e.deltaY * 0.01), 0.05, 40); const [dx, dy] = toDoc(sx, sy); view.zoom = z; view.x = sx - dx * z; view.y = sy - dy * z; }
  else { view.x -= e.deltaX; view.y -= e.deltaY; }
  requestRender(true); updateHud();
}, { passive: false });

function zoomBy(k) { const sx = vw / 2, sy = vh / 2; const [dx, dy] = toDoc(sx, sy); view.zoom = clamp(view.zoom * k, 0.05, 40); view.x = sx - dx * view.zoom; view.y = sy - dy * view.zoom; requestRender(true); updateHud(); }

window.addEventListener('keydown', (e) => {
  const tag = (document.activeElement && document.activeElement.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') { if (e.key === 'Escape') document.activeElement.blur(); return; }
  const mod = e.metaKey || e.ctrlKey; const k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && k === 'd') { e.preventDefault(); selActions.dup(); return; }
  if (mod) return;
  if (e.key === ' ') { spaceDown = true; e.preventDefault(); return; }
  if (e.key === 'Escape') { if (pe) { exitPointEdit(); return; } if (currentTool === 'poly') TOOLS.poly.reset(); clearSelection(); closePops(); requestRender(true); return; }
  if (e.key === 'Enter' && currentTool === 'poly') { TOOLS.poly.commit(false); return; }
  if (e.key === 'Enter' && pe) { exitPointEdit(); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace')) { if (pe) peDelete(); else if (currentTool === 'poly' && TOOLS.poly.pts.length) TOOLS.poly.removeLast(); else selActions.del(); e.preventDefault(); return; }
  if (e.key.startsWith('Arrow') && sel.size) { const s = e.shiftKey ? 10 : 1; const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; applyToSelection([1, 0, 0, 1, d[0], d[1]]); e.preventDefault(); return; }
  const map = { v: 'select', b: 'pen', l: 'lasso', p: 'poly', u: 'shape', g: 'fill', e: 'eraser', i: 'picker' };
  if (map[k]) { setTool(map[k]); return; }
  if (k === '[' || k === ']') { nudgeSize(k === ']' ? 1 : -1); return; }
  if (k === '0') { fitView(); return; }
  if (k === '=' || k === '+') { zoomBy(1.25); return; }
  if (k === '-') { zoomBy(0.8); return; }
  if (k === 'm') { const order = ['off', 'x', 'y', 'xy', 'radial', 'kaleido']; setSym(order[(order.indexOf(doc.sym.mode) + 1) % order.length]); return; }
  if (k === 's') { toggleSnap(); return; }
  if (k === 'q') { setTool(lastTool); return; }
  if (k === 'f') { toggleFocus(); return; }
  if (k === 'r' && sel.size) { selActions.again(); return; }
  if (k === 'x') { const t = settings.color; settings.color = settings.color2; settings.color2 = t; syncColorUI(); return; }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });
