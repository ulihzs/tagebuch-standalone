// Service Worker: App offline verfügbar machen (nur für die Browser-/PWA-Variante).
// Strategie: Netzwerk zuerst (für Updates) – antwortet der Server nicht innerhalb von 2,5 s,
// startet die App aus dem Cache; die neue Version wird im Hintergrund trotzdem geholt.
const CACHE = 'tagebuch-standalone-v1';
const SHELL = ['./', 'index.html', 'app.js', 'style.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const TIMEOUT = 2500;
let slowUntil = 0; // nach einem Timeout kurz alles direkt aus dem Cache liefern

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const isPage = req.mode === 'navigate';
  const fromCache = () => caches.match(req, { ignoreSearch: true }).then(r => r || (isPage ? caches.match('index.html') : undefined));
  const network = fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(isPage ? 'index.html' : req, copy)); }
    return res;
  });
  e.waitUntil(network.catch(() => {})); // Update im Hintergrund zu Ende laden
  if (!isPage && Date.now() < slowUntil) {
    e.respondWith(fromCache().then(r => r || network));
    return;
  }
  e.respondWith(new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => { slowUntil = Date.now() + 15000; return fromCache().then(r => r ? finish(r) : network.then(finish, () => finish(Response.error()))); }, TIMEOUT);
    network.then(r => { clearTimeout(timer); finish(r); },
      () => { clearTimeout(timer); slowUntil = Date.now() + 15000; fromCache().then(r => finish(r || Response.error())); });
  }));
});
