#!/bin/sh
# Assembles the studio into self-contained files.
#   dist/card-art-studio.html  page content for publishing as a claude.ai artifact
#   dist/site/                 installable web app (PWA) for GitHub Pages or any static host
set -e
cd "$(dirname "$0")"
VERSION=$(date +%Y%m%d%H%M%S)
mkdir -p dist/site

# 1. app body (shared by both outputs)
{
  cat src/head.html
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
  navigator.serviceWorker.register('sw.js').catch(() => {});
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
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate' || (url.origin === location.origin && url.pathname.endsWith('/index.html'))) {
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); return r; }).catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return r; })));
});
SW

rm -f dist/standalone.html
echo "built dist/card-art-studio.html and dist/site/ (version $VERSION)"
