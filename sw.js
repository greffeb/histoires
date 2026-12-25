const APP = 'histoires-app-v1', LIVRES = 'histoires-livres-v1', OUTILS = 'histoires-outils-v1';
const BASE = ['./', 'app.js', 'scan.js', 'style.css', 'manifest.webmanifest', 'livres/livres.json', 'icones/192.png', 'polices/andika-latin-400-normal.woff2', 'polices/andika-latin-700-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('histoires-') && ![APP, LIVRES, OUTILS].includes(n)).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(self.registration.scope)) return;
  const fixe = /\/outils\//.test(u.pathname) ? OUTILS : /\/livres\/.+\.jpg$/.test(u.pathname) ? LIVRES : null;
  e.respondWith((async () => {
    const c = await caches.open(fixe || APP), cle = e.request.mode === 'navigate' ? './' : e.request, vu = await c.match(cle);
    if (vu && fixe) return vu;
    const net = fetch(e.request).then(async r => { if (r.ok) await c.put(cle, r.clone()); return r; });
    if (!vu) return net;
    e.waitUntil(net.catch(() => {})); // sert le cache, rafraîchit pour la prochaine ouverture
    return vu;
  })());
});
