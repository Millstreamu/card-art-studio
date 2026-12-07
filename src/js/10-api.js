// ---------- scripting hook ----------
// window.cardStudio lets scripts, tests and other tools drive the studio with its own renderer:
//   cardStudio.current()                      the open drawing as a project object
//   cardStudio.open(project)                  open a project (object or JSON text) as a new drawing; returns its id
//   cardStudio.svg(project?, {bg, mask, width, height})            SVG text (project defaults to the open drawing)
//   await cardStudio.png(project?, {scale | width, height, crop, bg, mask})   PNG Blob
//   await cardStudio.pngDataURL(project?, opts)
//   await cardStudio.list() / await cardStudio.load(id)              saved drawings
//   cardStudio.importSVG(svgText, {name, newDrawing})                SVG as editable shapes
//   cardStudio.shapes.ellipse(cx, cy, rx, ry) … sub-paths for hand-written projects
// See FORMAT.md for the project format.
function withDoc(project, fn) {
  if (project == null) return fn();
  const o = typeof project === 'string' ? JSON.parse(project) : project, prev = doc;
  doc = deserializeDoc(o);
  try { return fn(); } finally { doc = prev; }
}
window.cardStudio = Object.freeze({
  version: 2,
  current: () => serializeDoc(),
  open(project) { const o = typeof project === 'string' ? JSON.parse(project) : project; const d = deserializeDoc(o); if (!o.id) d.id = uid(); openDoc(d, true); return d.id; },
  svg: (project, opts = {}) => withDoc(project, () => buildSVG(opts)),
  png: (project, opts = {}) => withDoc(project, () => renderPNGBlob(opts.scale || 1, opts)).then(r => r.blob),
  async pngDataURL(project, opts = {}) { const b = await this.png(project, opts); return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }); },
  async list() { return (await listAll()).map(({ thumb, ...m }) => m); },
  load: (id) => loadById(id),
  importSVG(text, opts = {}) { if (opts.newDrawing) { const d = docFromSVG(text, opts.name || 'Imported'); openDoc(d, true); return d.id; } return importSVGInto(text, opts.name || 'Imported'); },
  parseSVG: (text) => parseSVGShapes(text),
  shapes: Object.freeze({ ellipse: ellipseSub, rect: rectSub, rrect: rrectSub, ngon: ngonSub, star: starSub }),
});
