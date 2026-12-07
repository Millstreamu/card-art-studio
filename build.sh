#!/bin/sh
# Assembles the studio into self-contained files.
#   dist/card-art-studio.html  page content for publishing as a claude.ai artifact
#   dist/site/                 installable web app (PWA) for GitHub Pages or any static host
set -e
cd "$(dirname "$0")"
export LC_ALL=C   # src/js/*.js must join in plain byte order: 01, 02, 02b, ... 10
VERSION=$(date +%Y%m%d%H%M%S)
mkdir -p dist/site

# UI fonts (Barlow, SIL Open Font License: assets/fonts/OFL-*.txt) are embedded so the page looks right offline
# and wherever outside fonts are blocked. Latin subset only.
RANGE='U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'
fontface() { # family weight file
  printf "@font-face{font-family:'%s';font-style:normal;font-weight:%s;font-display:swap;src:url(data:font/woff2;base64," "$1" "$2"
  base64 < "assets/fonts/$3" | tr -d '\n'
  printf ") format('woff2');unicode-range:%s}\n" "$RANGE"
}

# 1. app body (shared by both outputs)
{
  cat src/head.html
  printf '<style>\n'
  fontface Barlow 400 Barlow-400.woff2
  fontface Barlow 500 Barlow-500.woff2
  fontface Barlow 600 Barlow-600.woff2
  fontface 'Barlow Condensed' 500 BarlowCondensed-500.woff2
  fontface 'Barlow Condensed' 600 BarlowCondensed-600.woff2
  fontface 'Barlow Condensed' 700 BarlowCondensed-700.woff2
  printf '</style>\n'
  cat src/body.html
  printf '<script>\n(() => {\n"use strict";\n'
  cat src/js/*.js
  printf '\n})();\n</script>\n'
} > dist/card-art-studio.html

# 2. installable site
{
  cat <<'HEAD'
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Quercus Card Art Studio</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Card Studio">
<meta name="theme-color" content="#1a1e25">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<style>html{box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,-apple-system,sans-serif}[hidden]{display:none!important}</style>
</head>
<body>
HEAD
  cat dist/card-art-studio.html
  cat <<'TAIL'
<script>
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Offline installation unavailable:', err));
}
</script>
</body>
</html>
TAIL
} > dist/site/index.html

cp assets/icon-180.png assets/icon-192.png assets/icon-512.png assets/icon.svg dist/site/

cat > dist/site/manifest.webmanifest <<'JSON'
{
  "name": "Quercus Card Art Studio",
  "short_name": "Card Studio",
  "description": "Flat, clean vector card art with Apple Pencil.",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "orientation": "any",
  "background_color": "#101318",
  "theme_color": "#1a1e25",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" },
    { "src": "icon.svg", "sizes": "any", "type": "image/svg+xml" }
  ]
}
JSON

# Offline support: the page is fetched fresh when online (so updates arrive), everything else is cached.
sed "s/__VERSION__/$VERSION/" > dist/site/sw.js <<'SW'
const CACHE = 'quercus-studio-__VERSION__';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('quercus-studio-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate' || (url.origin === location.origin && url.pathname.endsWith('/index.html'))) {
    e.respondWith(fetch(req).then(async (r) => { if (!r.ok) throw new Error('Studio unavailable'); const c = await caches.open(CACHE); await c.put('./index.html', r.clone()); return r; }).catch(async () => (await caches.match('./index.html')) || new Response('Card Studio is offline. Open it online once to install.', {status: 503})));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return r; })));
});
SW

rm -f dist/standalone.html
echo "built dist/card-art-studio.html and dist/site/ (version $VERSION)"
