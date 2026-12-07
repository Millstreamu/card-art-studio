# Project file format and scripting

How to write, read and render Card Art Studio drawings from code. A project file is what **Export → Project file** saves, and what **Gallery → Import file** opens.

## Rendering from the command line

```sh
node tools/render.mjs drawing.json                       # drawing.svg next to it
node tools/render.mjs backup.json --out renders          # every drawing in a backup
node tools/render.mjs drawing.json --png --scale 2       # also a PNG (needs Chrome or Chromium)
node tools/render.mjs art.json --png --no-svg --width 688 --height 528 --crop
```

The script runs the studio's own model and SVG exporter (`src/js/01–02c`), so the SVG matches the app's export. PNGs are made by headless Chrome from that SVG. Set `CHROME=/path/to/chrome` if it isn't found.

## Scripting the app

The page exposes `window.cardStudio`:

| Call | Does |
| --- | --- |
| `current()` | The open drawing as a project object |
| `open(project)` | Opens a project (object or JSON text) as a new drawing and returns its id |
| `svg(project?, {bg, mask, width, height})` | SVG text. Leave out `project` for the open drawing |
| `await png(project?, {scale} or {width, height, crop}, bg, mask)` | PNG `Blob` from the canvas renderer |
| `await pngDataURL(project?, opts)` | The same as a data URL |
| `await list()`, `await load(id)` | Saved drawings |
| `importSVG(text, {name, newDrawing})` | SVG as editable shapes, into the open drawing or a new one |
| `shapes.ellipse(cx, cy, rx, ry)`, `rect`, `rrect`, `ngon`, `star` | Sub-paths for hand-written projects |

## Drawing

```json
{ "v": 1, "name": "Rogue", "w": 688, "h": 528, "bg": "#c26d82", "guide": "none",
  "layers": [ { "name": "Sky", "opacity": 1, "items": [ … ] } ] }
```

`bg` may be `null` for transparent. `layers[0]` is the bottom layer.

## Layers

| Field | Meaning |
| --- | --- |
| `name`, `visible`, `locked`, `opacity` | As in the layers panel |
| `clip: true` | Paints only inside everything below it in its group: the nearest normal layer, plus any joined layers |
| `join: true` | Joins the group below, so clipped layers above paint inside this layer as well. This is how you clip to several layers without merging them |
| `ref: true` | Reference layer: left out of exports and fills |
| `fx` | Layer effects, see below |

### Effects

```json
"fx": {
  "blur": 6,
  "glow":   { "c": "#ffe7a6", "r": 18, "o": 0.8 },
  "shadow": { "c": "#000000", "x": 6, "y": 10, "r": 8, "o": 0.45 },
  "tex":    { "k": "grain", "s": 48, "o": 0.25, "t": "dark" }
}
```

- Every value is optional and measured in drawing units.
- `blur`, `r`, `x` and `y` are distances (for blur and the halo softness `r`, the Gaussian standard deviation).
- `o` is the strength (0–1).
- Glow and shadow sit behind the layer.
- `tex` covers the layer's own pixels. It can be a single texture or a list.

## Items

### Shapes: `t: "path"`

```json
{ "t": "path", "f": "#4f7139", "s": "#0f1a24", "w": 4, "op": 1, "fr": "evenodd",
  "S": [ { "p": [100, 300, 160, 200, 260, 160, 200, 260], "c": 1, "k": "nqnq" } ],
  "x": { "k": "grain", "s": 40, "o": 0.3, "t": "dark" } }
```

| Field | Meaning |
| --- | --- |
| `f` | Fill paint (colour or gradient), or `null` |
| `s` | Outline colour, or `null` |
| `w` | Outline width |
| `op` | Opacity |
| `fr` | Optional fill rule, `"evenodd"` for holes |
| `x` | Optional texture, or a list of textures |
| `S` | Sub-paths |

Each sub-path has:

- **`p`:** points as `[x, y, x, y, …]`. Saved files use `P`, a packed string, instead. You can write `p` and the app packs it.
- **`c`:** `1` if the sub-path is closed.
- **`k`:** one letter per point:
  - `n` is a **corner**. The outline passes through it.
  - `q` is a **curve point**. It pulls the outline like a quadratic control point. Between two curve points the outline passes through their midpoint, so a run of `q`s is one smooth curve.
  - `c` is a **cubic handle**. Two `c`s between corners make one cubic Bézier segment, as in SVG `C` commands.

  Without `k`, `"s": 1` means every point is a curve point and `"s": 0` means every point is a corner.

Some examples:

- A leaf with sharp tips and curved sides: `"k": "nqnq"`, with tip, side, tip, side.
- A circle as four cubic arcs (12 points): `cardStudio.shapes.ellipse(cx, cy, r, r)` produces it, with `k: "nccnccnccncc"`.
- A rounded rectangle is `"nncc"` repeated four times.

### Ink strokes: `t: "stroke"`

```json
{ "t": "stroke", "f": "#243b55", "op": 1, "pts": [x, y, radius, x, y, radius, …] }
```

The stroke is a run of round dots joined smoothly, each with its own radius. Saved files use `P` (packed) in place of `pts`. `"er": 1` makes it an eraser stroke that cuts through its layer.

### Images: `t: "image"`

```json
{ "t": "image", "src": "data:image/png;base64,…", "x": 0, "y": 0, "w": 200, "h": 100, "m": [a, b, c, d, e, f] }
```

`m` is an optional transform.

## Paints

A paint is a colour (`"#rrggbb"`) or a gradient:

```json
{ "g": "lin", "a": [0.5, 0], "b": [0.5, 1], "s": [[0, "#2a2f45"], [1, "#c26d82", 0.5]], "u": "box" }
```

| Field | Meaning |
| --- | --- |
| `g` | `lin` or `rad`. For radial gradients, `a` is the centre and the distance from `a` to `b` is the radius |
| `s` | Stops: `[offset, colour, alpha?]` |
| `u: "box"` | `a` and `b` are fractions of the shape's bounding box (0–1), like SVG `objectBoundingBox`. The gradient moves and stretches with the shape, so scripts never have to update it. The app makes new gradients this way |
| No `u` | `a` and `b` are absolute drawing coordinates |

## Textures

```json
{ "k": "grain", "s": 40, "o": 0.3, "t": "dark" }
```

| Field | Meaning |
| --- | --- |
| `k` | `dots`, `lines`, `cross`, `grain` or `stipple` |
| `s` | Tile size |
| `o` | Strength |
| `t` | `dark` or `light` ink |

Textures are anchored to the drawing, not the shape.
