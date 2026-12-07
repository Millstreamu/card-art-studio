# Card Art Studio: things that were hard while drawing the Rogue art

Written while drawing a full card illustration plus five icons and handing them to BoosterPack. Listed roughly by how much time each cost.

## Workflow / automation

1. **No entry point from outside the app.** All the code is inside one `(() => { … })()`, so a drawing can't be loaded or exported by a script. To render with the studio's own `serializeDoc` / `buildSVG` / `renderPNGBlob`, I built a test copy of the page with one line added at the end of the wrapper, `window.__studio = { … }`. Shipping that hook, or a `tools/render.mjs` that turns a project `.json` into SVG/PNG, would allow batch export and checks.
2. **SVG import only brings in a picture.** "Reference" turns images, SVGs included, into a locked raster layer. Importing SVG paths as editable shapes would let art come in from Figma, Illustrator or a generator and still be editable.
3. **No handoff to BoosterPack.** Export, save, upload in BoosterPack, then reassign on the card. Exporting at a target pixel size would help: scale is fixed at 1×, 2× or 4×, and BoosterPack's art box is 688 × 528 design px. A preset canvas matching BoosterPack's art windows would help too.

## Drawing model

4. **Smoothing applies to the whole shape.** The `s` flag turns every point into a quadratic control point. A closed smooth shape with few points comes out lumpy: the leaves turned into blobs, so I went back to sharp polygons. Per-point corner/smooth flags, or cubic handles, would allow a leaf with sharp tips and curved sides.
5. **No true circle or arc in the saved data.** The moon and the badge discs are stored as 64–96-point polygons. That's fine visually but makes the file bigger and the shapes hard to edit.
6. **Gradients use absolute canvas coordinates.** Moving a shape by hand recomputes them, but anything editing the JSON has to move the gradient points too.
7. **Only one texture (grain etc.) per shape, and no blur, glow or shadow.** The reference has soft painted edges and haze around the moon. I faked the halo with a radial gradient fading to transparent. A layer blur or glow would get closer.

## Small things

* The UI fonts (Barlow) load from fonts.googleapis.com, so a first offline launch, or a sandbox, falls back to system fonts. Bundling them would match "works without a connection".
* Clip layers clip to the single layer below. That works well for the cape pattern, but to clip to several layers they have to be merged first.

## Status (7 Dec 2026)

| Note | What changed |
| --- | --- |
| 1. No entry point | `window.cardStudio` (open, current, svg, png, list, load, importSVG, shapes) and `node tools/render.mjs` for SVG/PNG from project or backup files. See FORMAT.md |
| 2. SVG import | SVGs import as editable shapes, either into the open drawing or as a new drawing. Curves stay curves, gradients and transforms carry over, and top-level groups become layers |
| 3. BoosterPack handoff | Export → PNG → Exact size, with 688 × 528 and icon presets and an optional crop-to-fill. There's also a new **BoosterPack art** 688 × 528 canvas preset. A direct handoff without a file still needs BoosterPack to read from somewhere |
| 4. Whole-shape smoothing | Per-point kinds (`k`: corner / curve / cubic handle). The polygon tool places either kind, and double-tapping a shape edits its points |
| 5. No true circles | Ellipses and rounded corners are stored as cubic arcs (12 points per circle), and imported arcs become cubics |
| 6. Absolute gradients | New gradients are shape-relative (`u: "box"`). Old absolute ones still work |
| 7. One texture, no blur or glow | Shapes take a list of textures. Layers gained effects: blur, glow, drop shadow and a texture overlay, in both the canvas and SVG export |
| Fonts | Barlow is bundled into the page (latin subset, about 90 KB, SIL OFL licence in `assets/fonts`), so nothing loads from Google Fonts |
| Clip to one layer | **Join** adds a layer to the clipping base below, so clipped layers paint inside several layers without merging them |
