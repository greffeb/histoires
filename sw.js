const APP = 'histoires-app-v7', OUTILS = 'histoires-outils-v2';
const BASE = ['./', 'app.js', 'moteur.js', 'style.css', 'manifest.webmanifest', 'icones/192.png', 'polices/andika-latin-400-normal.woff2', 'polices/andika-latin-700-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(BASE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(n => n.startsWith('histoires-') && ![APP, OUTILS].includes(n)).map(n => caches.delete(n))))
  .then(() => self.clients.claim())));
// Page isolée : autorise le calcul sur plusieurs cœurs, impossible à demander à GitHub Pages
const isole = r => { const h = new Headers(r.headers); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h }); };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(self.registration.scope)) return;
  const outil = /\/outils\//.test(u.pathname);
  e.respondWith((async () => {
    const c = await caches.open(outil ? OUTILS : APP), cle = e.request.mode === 'navigate' ? './' : e.request, vu = await c.match(cle);
    if (vu && outil) return isole(vu);
    const net = fetch(e.request).then(async r => { if (r.ok) await c.put(cle, r.clone()); return r; });
    if (!vu) return isole(await net);
    e.waitUntil(net.catch(() => {})); // sert le cache, rafraîchit pour la prochaine ouverture
    return isole(vu);
  })());
});
