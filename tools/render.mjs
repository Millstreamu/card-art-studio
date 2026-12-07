#!/usr/bin/env node
// Render Card Art Studio projects from the command line, with the studio's own model and SVG exporter
// (src/js/01–02c run unchanged in Node), so the output matches Export → SVG in the app.
//
//   node tools/render.mjs drawing.json [more.json | backup.json ...] [options]
//
//   --out DIR          where to write files (default: next to each input)
//   --png              also write a PNG (needs Google Chrome or Chromium; set CHROME=/path/to/chrome if it isn't found)
//   --no-svg           PNG only
//   --scale N          PNG scale (default 1)
//   --width W --height H   exact output size; add --crop to fill it exactly and trim the edges
//   --bg               include the drawing's background colour
//   --mask             crop to the frame guide
//
// A backup file (Gallery → Back up all drawings) renders every drawing in it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, '..', 'src', 'js');
const code = '"use strict";\n' + ['01-util.js', '02-doc.js', '02b-geom.js', '02c-svg.js'].map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n')
  + '\nreturn { setDoc: (d) => { doc = d; }, deserializeDoc, buildSVG };';
const studio = new Function('document', code)(undefined);

const args = process.argv.slice(2), inputs = [], opt = { scale: 1, svg: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out') opt.out = args[++i];
  else if (a === '--png') opt.png = true;
  else if (a === '--no-svg') opt.svg = false;
  else if (a === '--scale') opt.scale = +args[++i];
  else if (a === '--width') opt.width = +args[++i];
  else if (a === '--height') opt.height = +args[++i];
  else if (a === '--crop') opt.crop = true;
  else if (a === '--bg') opt.bg = true;
  else if (a === '--mask') opt.mask = true;
  else if (a === '-h' || a === '--help') { console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 16).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
  else inputs.push(a);
}
if (!inputs.length) { console.error('Usage: node tools/render.mjs drawing.json [--png] [--out dir]   (--help for more)'); process.exit(1); }
if (!opt.svg) opt.png = true;

function findChrome() {
  const c = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
  for (const p of c) if (p && fs.existsSync(p)) return p;
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) { try { return execFileSync('which', [name]).toString().trim(); } catch { } }
  return null;
}
const slug = (s) => (s || 'card-art').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card-art';
let chrome = null, failed = 0;

for (const file of inputs) {
  let o; try { o = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.error(`${file}: not a readable project file (${e.message})`); failed++; continue; }
  const drawings = o.kind === 'quercus-studio-backup' && Array.isArray(o.drawings) ? o.drawings : [o];
  const dir = opt.out || path.dirname(file); fs.mkdirSync(dir, { recursive: true });
  for (const d of drawings) {
    if (!d || !d.layers || !d.w) { console.error(`${file}: skipped an entry that isn't a drawing`); continue; }
    const doc = studio.deserializeDoc(d); studio.setDoc(doc);
    const base = path.join(dir, drawings.length > 1 || !opt.out ? slug(doc.name) : path.basename(file).replace(/\.json$/i, ''));
    let W = doc.w, H = doc.h;
    if (opt.width || opt.height) { W = opt.width || Math.round(opt.height * doc.w / doc.h); H = opt.height || Math.round(W * doc.h / doc.w); }
    let svg = studio.buildSVG({ bg: opt.bg, mask: opt.mask, width: W, height: H });
    if (opt.crop) svg = svg.replace('<svg ', '<svg preserveAspectRatio="xMidYMid slice" ');
    if (opt.svg) { fs.writeFileSync(base + '.svg', svg); console.log('wrote', base + '.svg'); }
    if (opt.png) {
      chrome ||= findChrome();
      if (!chrome) { console.error('PNG needs Google Chrome or Chromium. Set CHROME=/path/to/chrome, or open the SVG in the app.'); failed++; continue; }
      const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'card-studio-')), 'in.svg'); fs.writeFileSync(tmp, svg);
      const out = path.resolve(base + (opt.width || opt.height ? `-${W}x${H}` : opt.scale !== 1 ? `@${opt.scale}x` : '') + '.png');
      try {
        execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${path.dirname(tmp)}`,
          opt.bg ? '--default-background-color=ffffffff' : '--default-background-color=00000000', `--force-device-scale-factor=${opt.width || opt.height ? 1 : opt.scale}`,
          `--window-size=${W},${H}`, `--screenshot=${out}`, pathToFileURL(tmp).href], { stdio: 'pipe', timeout: 60000 });
        console.log('wrote', out);
      } catch (e) { console.error(`${doc.name}: PNG failed (${(e.stderr || e.message || '').toString().split('\n')[0]})`); failed++; }
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  }
}
process.exit(failed ? 1 : 0);
