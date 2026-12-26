const $ = document.getElementById('app'), CACHE_OUTILS = 'histoires-outils-v2';
let miens = [], filtre = false, urls = [], perimees = [], verrou = null, jeton = 0, fermeture = () => {}; // fermeture : ce que l'écran doit couper en partant

/* --- petits outils --- */
const E = (t, a = {}, ...e) => {
  const n = document.createElement(t);
  for (const [k, v] of Object.entries(a)) k.startsWith('on') ? n.addEventListener(k.slice(2), v) : v === true ? n.setAttribute(k, '') : v !== false && v != null && n.setAttribute(k, v);
  n.append(...e.flat().filter(x => x != null && x !== false)); return n;
};
const ico = (id, nom, clic, etat) => { const b = E('button', { class: 'ico', type: 'button', 'aria-label': nom, 'aria-pressed': etat, onclick: clic }); b.innerHTML = `<svg aria-hidden="true"><use href="#${id}"/></svg>`; return b; };
const store = { lit(k, d) { try { return JSON.parse(localStorage['histoires.' + k]) ?? d; } catch { return d; } }, ecrit(k, v) { try { localStorage['histoires.' + k] = JSON.stringify(v); } catch {} } };
let minuteur; const annonce = t => { const a = document.getElementById('annonce'); a.textContent = t; a.classList.add('vu'); clearTimeout(minuteur); minuteur = setTimeout(() => a.classList.remove('vu'), 4500); };
const url = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
const vider = (...n) => { $.replaceChildren(...n); perimees.forEach(u => URL.revokeObjectURL(u)); perimees = []; };
const aller = h => { location.hash = h; };
const retour = (ou = '#/') => { history.state?.h ? history.back() : location.replace(ou); };
const pause = ms => new Promise(ok => setTimeout(ok, ms));
const nomPage = i => i ? `Page ${i}` : 'Couverture';

/* --- base locale --- */
const base = new Promise((ok, ko) => {
  const r = indexedDB.open('histoires', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('livres', { keyPath: 'id' }); r.result.createObjectStore('pages', { keyPath: 'id' }).createIndex('livre', 'livre'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
base.catch(() => {});
const tx = async (s, mode, f) => { const t = (await base).transaction(s, mode); const q = f(t); return new Promise((ok, ko) => { t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => ko(t.error); }); };
const db = {
  livres: () => tx('livres', 'readonly', t => t.objectStore('livres').getAll()),
  livre: id => tx('livres', 'readonly', t => t.objectStore('livres').get(id)),
  pages: async id => (await tx('pages', 'readonly', t => t.objectStore('pages').index('livre').getAll(id))).sort((a, b) => a.ordre - b.ordre),
  page: id => tx('pages', 'readonly', t => t.objectStore('pages').get(id)),
  met: (s, v) => tx(s, 'readwrite', t => t.objectStore(s).put(v)),
  change: (id, f) => tx('pages', 'readwrite', t => { const s = t.objectStore('pages'), q = s.get(id); q.onsuccess = () => q.result && s.put(f(q.result)); }), // relit et réécrit d'un seul tenant : texte et image ne s'écrasent pas
  otePage: id => tx('pages', 'readwrite', t => t.objectStore('pages').delete(id)),
  oteLivre: id => tx(['livres', 'pages'], 'readwrite', t => { t.objectStore('livres').delete(id); const c = t.objectStore('pages').index('livre').openKeyCursor(id); c.onsuccess = () => { if (c.result) { t.objectStore('pages').delete(c.result.primaryKey); c.result.continue(); } }; }),
};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* --- mode soir : automatique de 19 h à 7 h --- */
const soir = () => { let v; try { v = sessionStorage['histoires.soir']; } catch {} if (v) return v === '1'; const h = new Date().getHours(); return h >= 19 || h < 7; };
const teinte = () => { document.documentElement.classList.toggle('soir', soir()); document.querySelector('[name=theme-color]').content = soir() ? '#1b120c' : '#e6edea'; };
const btnSoir = () => ico('lune', 'Mode soir', e => { try { sessionStorage['histoires.soir'] = soir() ? '0' : '1'; } catch {} teinte(); e.currentTarget.setAttribute('aria-pressed', soir()); }, String(soir()));
teinte();

/* --- accueil --- */
const mouvement = a => `Animer les images : ${a ? 'oui' : 'non'}`;
async function accueil(j) {
  miens = (await db.livres().catch(() => [])).sort((a, b) => b.date - a.date);
  if (j !== jeton) return;
  const fav = store.lit('favoris', []), ou = store.lit('avance', {});
  const carte = l => {
    const im = E('img', { alt: '', loading: 'lazy', src: l.vignette ? url(l.vignette) : null });
    return E('li', {}, E('button', { class: 'livre', onclick: () => aller((l.nb === 0 || l.attente ? '#/modifier/' : '#/lire/') + l.id) },
      E('span', { class: 'couv' }, im.src && im, ou[l.id] > 0 && E('i', { class: 'av', style: `width:${ou[l.id] * 100}%` })), E('b', {}, l.titre || 'Livre sans titre'), E('small', {}, l.attente ? 'Mise en forme à finir' : l.minutes ? `${l.minutes} min` : 'À compléter')));
  };
  const liste = miens.filter(l => !filtre || fav.includes(l.id));
  const actu = E('span', { id: 'horsligne' }, etatHL);
  vider(E('div', { class: 'accueil' },
    E('header', { class: 'tete' }, E('h1', {}, 'Histoires'),
      ico('coeur', 'Favoris seulement', () => { filtre = !filtre; rendre(); }, String(filtre)), btnSoir(), ico('plus', 'Ajouter un livre', () => aller('#/modifier/nouveau'))),
    liste.length ? E('ul', { class: 'grille' }, liste.map(carte)) : filtre ? E('p', { class: 'vide' }, 'Touchez le cœur pendant une histoire pour la retrouver ici.') : E('div', { class: 'vide pile' }, E('p', {}, 'Photographiez les pages d’un livre : il sera remis en forme pour la lecture et restera sur ce téléphone.'), E('button', { class: 'bouton fort', onclick: () => aller('#/modifier/nouveau') }, 'Ajouter un livre')),
    E('footer', { class: 'pied' }, actu,
      E('button', { onclick: e => { const a = !store.lit('anime', false); store.ecrit('anime', a); e.target.textContent = mouvement(a); } }, mouvement(store.lit('anime', false))),
      miens.length > 0 && E('button', { onclick: sauvegarder }, 'Sauvegarder mes livres'),
      E('label', {}, 'Restaurer', E('input', { type: 'file', hidden: true, onchange: e => restaurer(e.target.files[0]) })))));
}

/* --- lecture --- */
const vuesDe = p => p.vues || (p.image ? [{ zone: p.zone, image: p.image }] : []); // anciens livres : une seule image
function couper(t) { // moitié de texte, de préférence entre deux paragraphes, sinon entre deux phrases
  let m = [1, 0]; for (const r of t.matchAll(/\n|[.!?…»] +(?=[\p{Lu}«–])/gu)) { const i = r.index + r[0].length, e = Math.abs(i / t.length - .5) + (r[0] === '\n' ? 0 : .06); if (e < m[0]) m = [e, i]; }
  return m[0] < .32 ? [t.slice(0, m[1]).trim(), t.slice(m[1]).trim()] : [t, ''];
}
function ecrans(p) { // une photo donne un ou deux écrans de lecture
  const v = vuesDe(p); if (v.length < 2) return v[0] || p.texte ? [{ p, ...v[0], t: p.texte }] : [];
  const t = p.texte ? couper(p.texte) : ['', '']; return v.map((x, i) => ({ p, ...x, t: t[i] }));
}
const proche = r => r > .84 && r < 1.19; // format assez voisin de l'écran pour le remplir
// Place de la page à l'arrivée (w, h, x, y) et recul au départ (dx, dy, k), en pixels d'écran : on part de la page entière et on approche du cadrage
function trajet([x0, y0, x1, y1], W, H, w, h, mots) {
  const zw = (x1 - x0) * W, zh = (y1 - y0) * H, pose = (s, v, V, c) => V * s <= v ? (v - V * s) / 2 : Math.min(0, Math.max(v - V * s, v / 2 - c * V * s));
  const a = Math.min(w / W, h / H), s = Math.max(a, Math[mots && proche(zw / zh / (w / h)) ? 'max' : 'min'](w / zw, h / zh)), k = a / s, x = pose(s, w, W, (x0 + x1) / 2), y = pose(s, h, H, (y0 + y1) / 2);
  const dx = (w - W * a) / 2 - x, dy = (h - H * a) / 2 - y, loin = (d, x, v) => Math.max(Math.abs(d + x * (1 - k)), Math.abs(d + (x - v) * (1 - k))); // plus long chemin d'un point visible
  const long = Math.hypot(loin(dx, x, w), loin(dy, y, h));
  return { w: W * s, h: H * s, x, y, dx, dy, k, duree: Math.max(20, long / 9, Math.min(long / 4.5, mots * .8)) }; // aussi lent que possible en arrivant avec la fin de la lecture ; ce qui reste à l'écran avance d'au plus 9 pixels par seconde en moyenne, un bord qui sort de 22 en pointe
}
async function lire(id, j) {
  const l = await db.livre(id).catch(() => null);
  if (!l) return location.replace('#/');
  const pages = (await db.pages(id)).flatMap(ecrans), doux = matchMedia('(prefers-reduced-motion:reduce)').matches, anime = store.lit('anime', false);
  if (j !== jeton) return;
  const fav = store.lit('favoris', []);
  const piste = E('div', { class: 'piste', tabindex: 0, 'aria-label': l.titre });
  const poser = (e, i) => { // images animées : la page entière si on l'a, sinon le cadrage seul
    if (!e.image) return; const film = e.p.plat && anime, src = film ? e.p.adresse ??= url(e.p.plat) : url(e.image);
    e.im.style.setProperty('--fd', `url(${src})`); e.im.replaceChildren(E('img', { src, alt: '', draggable: 'false', class: film && 'film', loading: i < 3 ? 'eager' : 'lazy', onload: () => caler(e) }));
  };
  pages.forEach((e, i) => { e.mots = e.t ? e.t.split(/\s+/).length : 0; e.im = e.image && E('div', { class: 'im' }); poser(e, i); piste.append(E('section', { class: 'page' + (e.image && e.t ? '' : ' seule'), 'aria-label': `Page ${i + 1} sur ${pages.length}` }, e.im, e.t && E('div', { class: 'tx' }, E('p', {}, e.t)))); });
  piste.append(E('section', { class: 'fin' }, E('div', {}, E('h1', {}, 'Fin'),
    E('button', { class: 'bouton fort', onclick: () => location.replace('#/') }, 'Une autre histoire'),
    E('button', { class: 'bouton', onclick: () => piste.scrollTo({ left: 0 }) }, 'Relire'),
    E('button', { class: 'bouton', onclick: () => location.replace('#/modifier/' + id) }, 'Modifier ce livre'))));
  const n = pages.length, jauge = E('input', { type: 'range', class: 'jauge', min: 0, max: Math.max(1, n - 1), value: 0, 'aria-label': 'Page', oninput: () => piste.scrollTo({ left: jauge.value * large, behavior: 'instant' }) }); // on la maintient et on glisse pour parcourir le livre
  const coeur = ico('coeur', 'Favori', e => { const f = store.lit('favoris', []), a = f.includes(id); store.ecrit('favoris', a ? f.filter(x => x !== id) : [...f, id]); e.currentTarget.setAttribute('aria-pressed', !a); }, String(fav.includes(id)));
  vider(E('div', { class: 'lecteur' }, piste, E('div', { class: 'barre' }, ico('croix', 'Fermer', () => retour()), jauge, btnSoir(), coeur)));

  let page = 0, large = piste.clientWidth, posee = -1, arret, film = null;
  const caler = e => {
    const n = e.im?.firstChild, { clientWidth: w, clientHeight: h } = e.im || {}; if (!n?.naturalWidth || !h) return; if (!n.classList.contains('film')) return cale(n);
    const g = trajet(e.zone, n.naturalWidth, n.naturalHeight, w, h, e.mots); n.duree = g.k < 1 && g.duree;
    n.style.cssText = `width:${g.w}px;height:${g.h}px;left:${g.x}px;top:${g.y}px;transform:translate(${g.dx}px,${g.dy}px) scale(${g.k})`; if (e === pages[posee]) partir(film?.currentTime);
  };
  const partir = (ou = 0) => { film?.cancel(); film = null; const n = pages[page]?.im?.firstChild; if (!n?.duree) return; film = n.animate({ transform: 'none' }, { duration: n.duree * 1000, delay: 3000, easing: 'cubic-bezier(.2,0,.8,1)', fill: 'forwards' }); film.currentTime = ou; };
  const poses = () => { if (posee !== page) { posee = page; partir(); } }; // page arrêtée sous les yeux : son illustration commence à glisser
  const note = () => { jauge.value = page; jauge.style.setProperty('--v', jauge.value / jauge.max); jauge.setAttribute('aria-valuetext', `${Math.min(n, page + 1)} sur ${n}`); const a = store.lit('avance', {}); if (page >= n || page === 0) delete a[id]; else a[id] = page / n; store.ecrit('avance', a); };
  const ajuste = () => piste.querySelectorAll('.tx').forEach(b => { // plus grande taille qui tient dans la moitié
    const p = b.firstChild; let a = 17, z = 34;
    while (z - a > .5) { const m = (a + z) / 2; p.style.fontSize = m + 'px'; b.scrollHeight <= b.clientHeight && p.scrollWidth <= b.clientWidth ? a = m : z = m; }
    p.style.fontSize = a + 'px';
  });
  ajuste(); document.fonts.ready.then(() => { if (piste.isConnected) ajuste(); });
  page = Math.round((store.lit('avance', {})[id] || 0) * n); piste.scrollLeft = page * large; note(); poses();
  piste.addEventListener('scroll', () => { if (piste.clientWidth !== large) return; const p = Math.round(piste.scrollLeft / large); if (p !== page) { page = p; note(); } clearTimeout(arret); arret = setTimeout(poses, 150); }, { passive: true });
  const obs = new ResizeObserver(() => { if (!piste.isConnected) return obs.disconnect(); large = piste.clientWidth; piste.scrollLeft = page * large; ajuste(); pages.forEach(caler); });
  obs.observe(piste);
  const va = d => piste.scrollTo({ left: Math.max(0, Math.min(n, page + d)) * large, behavior: doux ? 'auto' : 'smooth' });
  piste.addEventListener('click', e => { if (!e.target.closest('.fin')) va(e.clientX < innerWidth * .3 ? -1 : 1); });
  piste.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); va(d); } });
  piste.focus({ preventScroll: true });
  veille(true);
  if (anime) for (const p of new Set(pages.map(e => e.p))) { // livre d'avant ou restauré : la page entière est recalculée une fois, corrections comprises
    if (p.plat || !p.source || !p.coins || j !== jeton) continue;
    const plat = await moteur('plat', { photo: p.source, coins: p.coins, courbe: p.courbe }); if (j !== jeton) return;
    await db.change(p.id, q => ({ ...q, plat })); p.plat = plat; pages.forEach((e, i) => { if (e.p === p && i !== page) poser(e, i); });
  }
}
// L'image remplit sa moitié d'écran si son format s'en approche, sinon elle reste entière sur fond flou
const cale = i => { const b = i.parentNode; if (!i.naturalWidth || !b?.clientHeight) return; const r = i.naturalWidth / i.naturalHeight / (b.clientWidth / b.clientHeight); i.classList.toggle('plein', proche(r) && !b.parentNode.classList.contains('seule')); };
async function veille(on) { try { if (on && !verrou) { verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', () => { verrou = null; }); } else if (!on) await verrou?.release(); } catch {} }
const eveille = () => travail || /^#\/(lire|scanner)\//.test(location.hash);
document.addEventListener('visibilitychange', () => { if (!document.hidden && eveille()) veille(true); });

/* --- ajout et modification d'un livre --- */
let ouvrier, numero = 0, repos; const attente = new Map();
const congedier = () => { ouvrier?.terminate(); ouvrier = null; };
function moteur(action, o = {}) { // le calcul vit dans un worker, libéré après une minute sans travail
  clearTimeout(repos);
  if (!ouvrier) {
    ouvrier = new Worker('moteur.js');
    ouvrier.onmessage = ({ data }) => { const a = attente.get(data.n); attente.delete(data.n); data.erreur ? a?.ko(new Error(data.erreur)) : a?.ok(data.r); if (!attente.size) repos = setTimeout(congedier, 60000); };
    ouvrier.onerror = e => { for (const a of attente.values()) a.ko(new Error(e.message || 'moteur')); attente.clear(); congedier(); };
  }
  return new Promise((ok, ko) => { const n = ++numero; attente.set(n, { ok, ko }); ouvrier.postMessage({ n, action, ...o }); });
}
const toile = async (blob, max = 2600) => { const b = await createImageBitmap(blob, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(b.width, b.height)), c = Object.assign(document.createElement('canvas'), { width: b.width * k, height: b.height * k }); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); return c; };
const enBlob = (c, q = .9) => new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('image')), 'image/jpeg', q));
const pivoter = c => { const r = Object.assign(document.createElement('canvas'), { width: c.height, height: c.width }), x = r.getContext('2d'); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); return r; };
const decouper = (c, z) => { const w = (z[2] - z[0]) * c.width, h = (z[3] - z[1]) * c.height, k = Math.min(1, 1500 / Math.max(w, h)), r = Object.assign(document.createElement('canvas'), { width: Math.max(1, w * k), height: Math.max(1, h * k) }), x = r.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, z[0] * c.width, z[1] * c.height, w, h, 0, 0, r.width, r.height); return r; };
let travail = false; const file = []; // pages à mettre en forme : { id: livre, pid: page }
async function modifier(id, j) {
  if (id === 'nouveau') { id = uid(); await db.met('livres', { id, titre: '', date: Date.now(), nb: 0, minutes: 0 }); navigator.storage?.persist?.(); return location.replace('#/modifier/' + id); }
  const l = await db.livre(id); if (!l) return location.replace('#/');
  const pages = await db.pages(id); if (j !== jeton) return;
  const titre = E('input', { value: l.titre, placeholder: 'Titre du livre', autocomplete: 'off', onchange: async e => { const f = await db.livre(id); f.titre = e.target.value.trim(); await db.met('livres', f); } });
  const etat = E('p', { class: 'etat', role: 'status', id: 'etat' }, travail ? 'Traitement en cours…' : ''), liste = E('ol', { class: 'pages' });
  pages.forEach((p, i) => liste.append(ligne(p, i))); const pretes = pages.some(p => !p.brute);
  const ajoute = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) empiler(id, f); };
  vider(E('div', { class: 'feuille pile' },
    E('header', { class: 'tete' }, E('h1', {}, l.nb ? 'Modifier' : 'Ajouter un livre'), ico('croix', 'Fermer', () => quitter(id))),
    E('label', { class: 'champ' }, E('span', {}, 'Titre'), titre),
    !pages.length && E('p', { class: 'note' }, 'Commencez par la couverture, puis les pages dans l’ordre. Cadrez le livre en entier avec un peu de table autour, dans n’importe quel sens. Une double page tient sur une seule photo.'),
    E('div', { class: 'duo' },
      E('button', { class: 'bouton' + (pages.length ? '' : ' fort'), onclick: () => aller('#/scanner/' + id) }, 'Scanner les pages'),
      E('label', { class: 'bouton' }, 'Choisir des photos', E('input', { type: 'file', accept: 'image/*', multiple: true, onchange: ajoute }))),
    etat, liste,
    E('button', { class: 'bouton fort', id: 'finir', hidden: !pretes, onclick: () => location.replace('#/lire/' + id) }, 'Lire ce livre'),
    pages.length > 0 && E('button', { class: 'bouton', onclick: () => refaire(id) }, 'Refaire la mise en forme'),
    E('button', { class: 'bouton', onclick: async () => { if (confirm('Supprimer ce livre et toutes ses pages ?')) { for (let i = file.length; i--;) if (file[i].id === id) file.splice(i, 1); await db.oteLivre(id); location.replace('#/'); } } }, 'Supprimer ce livre')));
  reprendre(id);
}
const ligne = (p, i) => {
  const im = vuesDe(p)[0]?.image || p.vignette, rate = p.essais > 2, attend = p.brute && !rate;
  return E('li', { 'data-page': p.id }, E('button', { onclick: () => aller(attend ? `#/scanner/${p.livre}/${p.id}` : '#/page/' + p.id) },
    im ? E('img', { class: 'vig', alt: '', src: url(im) }) : E('span', { class: 'vig' }),
    E('span', {}, E('span', { class: 'note' }, nomPage(i)), !attend && !p.sur && E('span', { class: 'avert' }, rate ? ' Mise en forme impossible' : ' Cadrage à vérifier'), E('span', { class: 'ex' }, attend ? 'En attente de mise en forme' : p.texte || (i && !rate ? 'Pas de texte trouvé' : '')))));
};
async function quitter(id) { const l = await db.livre(id); if (l && !l.titre && !(await db.pages(id)).length) await db.oteLivre(id); location.replace('#/'); }

async function bilan(id) { // vignette, durée, pages prêtes et photos en attente
  const l = await db.livre(id); if (!l) return; const tout = await db.pages(id), p = tout.filter(x => !x.brute);
  l.nb = p.length; l.attente = tout.length - p.length; l.vignette = tout.map(x => vuesDe(x)[0]?.image || x.vignette).find(Boolean) || null;
  l.minutes = p.length ? Math.max(1, Math.round(p.reduce((s, x) => s + x.texte.split(/\s+/).filter(Boolean).length, 0) / 110 + p.length * 7 / 60)) : 0;
  await db.met('livres', l);
}
// Une photo est rangée dans la base dès qu'elle existe, la mise en forme vient ensuite : fermer l'appli ne perd rien
async function stocker(livre, photo, ancienne) { // ancienne : la page dont on refait la photo
  const vignette = await enBlob(await toile(photo, 480), .8), ordre = ancienne ? ancienne.ordre : ((await db.pages(livre)).at(-1)?.ordre ?? -1) + 1;
  const p = { id: uid(), livre, ordre, texte: '', vues: [], brute: true, source: photo, vignette };
  await tx('pages', 'readwrite', t => { const s = t.objectStore('pages'); if (ancienne) s.delete(ancienne.id); return s.put(p); });
  await bilan(livre); return p;
}
const dit = t => { const e = document.getElementById('etat'); if (e) e.textContent = t; };
async function empiler(id, fichiers) {
  fichiers.sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'fr', { numeric: true })); let rates = 0;
  for (const [i, f] of fichiers.entries()) { dit(`Import de la photo ${i + 1} sur ${fichiers.length}…`); await stocker(id, f).catch(e => { console.error(e); rates++; }); }
  if (rates) annonce(`${rates} photo(s) illisible(s). Reprenez-les en photo.`);
  location.hash === '#/modifier/' + id ? rendre() : reprendre(id);
}
async function refaire(id) {
  if (file.some(f => f.id === id)) return annonce('La mise en forme est déjà en cours.');
  if (!confirm('Recalculer toutes les pages à partir des photos ? Vos corrections de texte et de cadrage seront remplacées.')) return;
  (await db.pages(id)).forEach(p => file.push({ id, pid: p.id })); scrollTo(0, 0); traiter();
}
async function reprendre(id) { // photos en attente, y compris celles d'une fois précédente
  for (const p of await db.pages(id)) if (p.brute && !(p.essais > 2) && !file.some(f => f.pid === p.id)) file.push({ id, pid: p.id });
  if (file.length) traiter();
}
async function traiter() {
  if (travail) return; travail = true; veille(true);
  let faits = 0, rates = 0;
  try {
    dit('Préparation…'); await moteur('pret');
    while (file.length && !location.hash.startsWith('#/scanner/')) { // la caméra a besoin du moteur : on reprend en quittant le scanner
      const f = file[0]; dit(`Mise en forme de la page ${faits + 1} sur ${faits + file.length}…`);
      try { await formater(f); } catch (e) { console.error(e); rates++; await db.change(f.pid, q => q.brute ? { ...q, essais: 3 } : q); if (location.hash === '#/modifier/' + f.id) rendre(); }
      if (file.includes(f)) file.splice(file.indexOf(f), 1); faits++;
    }
    if (!file.length) dit(rates ? 'Une ou plusieurs pages n’ont pas pu être mises en forme. Touchez-les pour les corriger.' : 'Pages prêtes. Touchez-en une pour corriger l’image ou le texte.');
  } catch (e) { console.error(e); file.length = 0; dit('Les outils de lecture n’ont pas pu se charger. Connectez-vous à internet une première fois, puis réessayez.'); }
  finally { travail = false; if (!eveille()) veille(false); }
}
let dernierSens = 0; // les pages d'un livre sont souvent photographiées dans le même sens
async function formater({ id, pid }) {
  const toutes = await db.pages(id), rang = toutes.findIndex(x => x.id === pid), p = toutes[rang]; if (!p) return;
  if (p.brute) await db.change(pid, q => ({ ...q, essais: (q.essais || 0) + 1 })); // une page qui fait planter l'appli n'est pas retentée sans fin
  const { sens, texte, vues, coins, courbe, sur, source, plat } = await moteur('page', { photo: p.source, rang, indice: dernierSens }); if (sens % 2) dernierSens = sens;
  await db.change(pid, q => p.brute && !q.brute ? q : prete({ ...q, texte, vues, coins, courbe, sur, source, plat })); await bilan(id); // sauf si elle a été corrigée à la main entre-temps
  const q = await db.page(pid); if (!q) return; // supprimée ou reprise en photo
  document.querySelector(`[data-page="${pid}"]`)?.replaceWith(ligne(q, rang)); const fin = document.getElementById('finir'); if (fin) fin.hidden = false;
}
const prete = p => { for (const k of ['brute', 'vignette', 'essais', 'image', 'zone']) delete p[k]; return p; };

/* --- scanner : un seul bouton, chaque photo est rangée aussitôt et on passe à la page suivante --- */
async function scanner(id, j, pid) {
  if (!await db.livre(id)) return location.replace('#/');
  const pages = await db.pages(id), contours = new Map(), doux = matchMedia('(prefers-reduced-motion:reduce)').matches; if (j !== jeton) return;
  let r = pages.findIndex(p => p.id === pid), revoir = !!pages[r]?.brute, flux = null, occupe = false, bloque = false, silence = 0; // r : rang de la page à photographier
  const seule = r >= 0 && !revoir; if (r < 0) r = pages.length;
  const video = E('video', { playsinline: true, autoplay: true }), photo = E('img', { alt: 'Photo de la page' }), cadre = E('div', {}, video, photo), viseur = E('div', { class: 'viseur' }, cadre);
  const titre = E('h1'), etat = E('p', { class: 'etat', role: 'status' }), bande = E('ol', { class: 'bande' }), gestes = E('div', { class: 'gestes' }), fini = E('button', { class: 'bouton', onclick: () => retour('#/modifier/' + id) }, 'Terminé');
  let declic = E('button', { class: 'declic', type: 'button', 'aria-label': 'Prendre la photo', disabled: true, onclick: () => declencher() });
  video.muted = true; cadre.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path fill-rule="evenodd"/><path vector-effect="non-scaling-stroke"/></svg>');
  const calque = cadre.lastChild, format = () => { const [w, h] = revoir ? [photo.naturalWidth, photo.naturalHeight] : [video.videoWidth, video.videoHeight]; if (w && h) cadre.style.setProperty('--r', w / h); };
  video.addEventListener('resize', format); photo.addEventListener('load', format);
  const dire = (t, ms = 0) => { if (!ms && Date.now() < silence) return; silence = Date.now() + ms; if (etat.textContent !== t) etat.textContent = t; };
  const tracer = q => { // la table s'efface, seule la page gardée reste nette
    calque.classList.toggle('vu', !!q); if (!q) return;
    const d = 'M' + q.map(a => a.map(z => (z * 100).toFixed(2)).join(' ')).join('L') + 'Z'; calque.firstChild.setAttribute('d', 'M0 0H100V100H0Z' + d); calque.lastChild.setAttribute('d', d);
  };
  const contour = p => { if (!contours.has(p.id)) contours.set(p.id, p.brute ? moteur('contour', { photo: p.source }).catch(() => null) : Promise.resolve({ sur: true, coins: p.coins })); return contours.get(p.id); };
  const vignette = (p, i) => E('li', {}, E('button', { type: 'button', 'aria-label': 'Revoir la ' + nomPage(i).toLowerCase(), onclick: () => { if (!occupe) { r = i; revoir = true; peindre(); } } }, E('img', { alt: '', src: url(p.vignette || vuesDe(p)[0]?.image || p.source) }), E('span', {}, i || 'Couv.')));
  const peindre = () => {
    const p = revoir && pages[r]; titre.textContent = nomPage(r); video.hidden = !!p; photo.hidden = !p; tracer(null); silence = 0;
    [...bande.children].forEach((li, i) => li.firstChild.setAttribute('aria-current', i === r));
    gestes.replaceChildren(...(p ? [E('button', { class: 'bouton', onclick: () => { r = pages.length; revoir = false; peindre(); } }, 'Garder'), E('button', { class: 'bouton fort', onclick: () => { revoir = false; peindre(); } }, 'Refaire')] : [declic]));
    if (!p) { format(); return dire(bloque ? 'Prenez chaque page avec l’appareil photo du téléphone.' : r < pages.length ? 'Reprenez cette page en photo.' : 'Cadrez le livre en entier, avec un peu de table autour.', r < pages.length ? 2500 : 0); }
    photo.src = url(p.source); dire('Recherche des bords…');
    contour(p).then(c => { if (!revoir || pages[r] !== p) return; tracer(c?.coins); dire(c?.sur ? 'Voici ce qui sera gardé.' : 'Les bords du livre sont mal repérés. Refaites la photo avec un peu plus de table autour.'); });
  };
  const fermer = () => { flux?.getTracks().forEach(t => t.stop()); flux = null; declic.disabled = true; };
  const ouvrir = async () => {
    try {
      const f = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1440 } } });
      if (j !== jeton || document.hidden || flux) return f.getTracks().forEach(t => t.stop());
      flux = video.srcObject = f; declic.disabled = occupe;
    } catch (e) { // caméra absente ou refusée : l'appareil photo du téléphone prend le relais
      console.warn(e); if (j !== jeton) return; bloque = true;
      cadre.replaceChildren(E('p', {}, 'La caméra n’est pas accessible ici. Vous pouvez l’autoriser dans les réglages du site.'), photo, calque); cadre.classList.add('sans');
      declic = E('label', { class: 'bouton fort' }, 'Prendre une photo', E('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) declencher(f); } })); peindre();
    }
  };
  let brut = !window.ImageCapture; // pleine définition d'abord ; si l'appareil la refuse, l'image de la vidéo
  const prendre = async () => {
    if (!brut) try {
      const ic = new ImageCapture(flux.getVideoTracks()[0]), k = await ic.getPhotoCapabilities(), borne = (v, l) => Math.max(l.min, Math.min(l.max, v));
      return await Promise.race([ic.takePhoto({ imageWidth: borne(4000, k.imageWidth), imageHeight: borne(3000, k.imageHeight) }), pause(6000).then(() => { throw new Error('photo trop longue'); })]);
    } catch (e) { console.warn(e); brut = true; }
    return enBlob(await toile(video), .95);
  };
  const declencher = async fichier => {
    if (occupe) return; occupe = declic.disabled = fini.disabled = true; dire('Ne bougez plus…', 9000);
    if (!doux) video.animate([{ opacity: .1 }, { opacity: 1 }], 350);
    try {
      const b = fichier || await prendre(); if (j !== jeton) return;
      const i = r, p = pages[i] = await stocker(id, b, pages[i]), li = vignette(p, i); if (j !== jeton) return;
      navigator.vibrate?.(40); bande.children[i] ? bande.children[i].replaceWith(li) : bande.append(li); li.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (!doux) ranger(li);
      if (seule) return retour('#/modifier/' + id);
      r = pages.length; peindre(); dire(`${nomPage(i)} enregistrée. ${i ? 'Tournez la page.' : 'Ouvrez le livre.'}`, 3000);
      contour(p).then(c => { if (j !== jeton || pages[i] !== p || c?.sur) return; li.classList.add('doute'); if (!revoir) dire(`${nomPage(i)} : bords du livre mal repérés. Touchez sa photo pour la revoir.`, 6000); });
    } catch (e) { console.error(e); dire('Enregistrement impossible. Vérifiez l’espace libre du téléphone.', 6000); }
    finally { occupe = declic.disabled = fini.disabled = false; }
  };
  const ranger = li => { // la photo rejoint sa place dans la bande
    const a = cadre.getBoundingClientRect(), b = li.querySelector('img').getBoundingClientRect(), v = E('img', { class: 'vol', alt: '', src: li.querySelector('img').src, style: `left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px` });
    li.closest('.scanner').append(v); v.animate([{ transform: `translate(${a.x + a.width / 2 - b.x - b.width / 2}px,${a.y + a.height / 2 - b.y - b.height / 2}px) scale(${a.width / b.width},${a.height / b.height})`, opacity: .9 }, { transform: 'none', opacity: 1 }], { duration: 450, easing: 'cubic-bezier(.3,0,.2,1)' }).finished.finally(() => v.remove());
  };
  const suivre = async () => { // aperçu du découpage : rapide tant que ça bouge, précis dès que l'image est stable
    let avant = null, calme = false, perdus = 0;
    while (j === jeton && !bloque) {
      if (revoir || occupe || !flux || video.readyState < 2) { await pause(120); continue; }
      const im = await createImageBitmap(video, { resizeWidth: 640, resizeQuality: 'medium' }), attente = moteur('contour', { photo: im, cote: calme ? 480 : 320, tours: calme ? 2 : 1 }); im.close();
      const c = await attente.catch(() => null); if (j !== jeton) return; if (revoir || occupe) continue;
      if (c?.sur) {
        const bouge = avant ? Math.max(...c.coins.map((a, i) => Math.hypot(a[0] - avant[i][0], a[1] - avant[i][1]))) : +!calme, stable = bouge < .025;
        avant = stable === calme ? c.coins : null; calme = stable; perdus = 0; tracer(c.coins); dire(r < pages.length ? 'Livre repéré. Reprenez la photo.' : 'Livre repéré. Prenez la photo.');
      } else if (++perdus > 2) { avant = null; calme = false; tracer(null); dire('Cadrez le livre en entier, avec un peu de table autour.'); }
      await pause(calme ? 200 : 30);
    }
  };
  pages.forEach((p, i) => bande.append(vignette(p, i)));
  vider(E('div', { class: 'scanner' }, E('header', { class: 'tete' }, titre, fini), viseur, etat, bande, gestes)); bande.lastChild?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); peindre();
  const vue = () => document.hidden ? fermer() : flux || bloque || ouvrir(); document.addEventListener('visibilitychange', vue);
  fermeture = () => { document.removeEventListener('visibilitychange', vue); fermer(); };
  veille(true); await ouvrir(); suivre();
}

async function editer(pid, j) {
  const p = await db.page(pid); if (!p) return location.replace('#/');
  const voisines = await db.pages(p.livre), rang = voisines.findIndex(x => x.id === pid);
  let photo = p.source, c = await toile(photo); if (j !== jeton) return;
  let courbe = p.courbe || null, coins = (p.coins || [[.02, .02], [.98, .02], [.98, .98], [.02, .98]]).map(a => [...a]), zones = vuesDe(p).map(v => [...v.zone]), plat = null, etape = 0;
  const boite = E('div', { class: 'pile' }), etat = E('p', { class: 'etat', role: 'status' }), txt = E('textarea', {}, ''); txt.value = p.texte;
  const ongl = E('div', { class: 'duo onglets' });
  const aplatir = async () => plat ??= await toile(await moteur('plat', { photo, coins, courbe }));
  const montrer = async () => {
    if (etape !== 'page') etape = Math.min(etape, Math.max(0, zones.length - 1));
    const noms = zones.length > 1 ? [[0, 'Image 1'], [1, 'Image 2']] : [[0, 'Image']];
    ongl.replaceChildren(...[...noms, ['page', 'Bords']].map(([k, n]) => E('button', { class: 'bouton' + (k === etape ? ' fort' : ''), 'aria-pressed': String(k === etape), onclick: () => { etape = k; montrer(); } }, n)));
    if (etape === 'page') return boite.replaceChildren(poignees(c, coins, false, () => { courbe = null; plat = null; }), E('div', { class: 'duo' },
      E('button', { class: 'bouton', onclick: async () => { c = pivoter(c); coins = coins.map(([x, y]) => [1 - y, x]); coins = [coins[3], coins[0], coins[1], coins[2]]; courbe = null; plat = null; photo = await enBlob(c); montrer(); } }, 'Pivoter'),
      E('button', { class: 'bouton', onclick: relire }, 'Relire la page')));
    try { etat.textContent = plat ? '' : 'Redressement…'; await aplatir(); etat.textContent = ''; } catch (e) { console.error(e); etat.textContent = 'Les outils n’ont pas pu se charger. Réessayez avec internet.'; return; }
    if (etape === 'page') return;
    const z = zones[etape];
    boite.replaceChildren(z ? poignees(plat, z, true) : E('p', { class: 'note' }, 'Page de texte seul.'), E('div', { class: 'duo' },
      zones.length < 2 && E('button', { class: 'bouton', onclick: () => { zones.push(z ? [.25, .25, .75, .75] : [0, 0, 1, 1]); etape = zones.length - 1; montrer(); } }, z ? 'Ajouter une image' : 'Ajouter l’image'),
      z && E('button', { class: 'bouton', onclick: () => { zones.splice(etape, 1); montrer(); } }, 'Retirer l’image')),
      zones.length > 1 && E('p', { class: 'note' }, 'Deux images : le texte est réparti sur deux écrans.'));
  };
  const relire = async () => {
    etat.textContent = 'Lecture de la page…';
    try { const r = await moteur('relire', { photo, coins, courbe, rang }); if (rang) txt.value = r.texte; zones = r.vues.map(v => v.zone); etape = 0; await montrer(); } catch (e) { console.error(e); etat.textContent = 'La lecture a échoué. Réessayez.'; }
  };
  const garder = async () => {
    try {
      etat.textContent = 'Enregistrement…'; await aplatir();
      const vues = []; for (const zone of zones) vues.push({ zone, image: await enBlob(decouper(plat, zone)) });
      prete(Object.assign(p, { coins, courbe, vues, source: photo, plat: await enBlob(plat), texte: txt.value.trim(), sur: true }));
      await db.met('pages', p); await bilan(p.livre); retour();
    } catch (e) { console.error(e); etat.textContent = 'Enregistrement impossible. Vérifiez l’espace libre du téléphone.'; }
  };
  const bouge = async d => { const v = voisines[rang + d]; if (!v) return; await db.change(pid, q => ({ ...q, ordre: v.ordre })); await db.change(v.id, q => ({ ...q, ordre: p.ordre })); await bilan(p.livre); annonce(d < 0 ? 'Page avancée d’un rang.' : 'Page reculée d’un rang.'); retour(); };
  vider(E('div', { class: 'feuille pile' }, E('header', { class: 'tete' }, E('h1', {}, nomPage(rang)), ico('croix', 'Fermer sans enregistrer', () => retour())),
    ongl, boite, etat, E('label', { class: 'champ' }, E('span', {}, 'Texte à lire'), txt), E('button', { class: 'bouton fort', onclick: garder }, 'Enregistrer'),
    E('div', { class: 'duo' }, rang > 0 && E('button', { class: 'bouton', onclick: () => bouge(-1) }, 'Placer avant'), rang < voisines.length - 1 && E('button', { class: 'bouton', onclick: () => bouge(1) }, 'Placer après')),
    E('button', { class: 'bouton', onclick: () => location.replace(`#/scanner/${p.livre}/${pid}`) }, 'Refaire la photo'),
    E('button', { class: 'bouton', onclick: async () => { if (confirm('Supprimer cette page ?')) { await db.otePage(pid); await bilan(p.livre); retour(); } } }, 'Supprimer la page')));
  montrer();
}
// Quatre poignées : quadrilatère libre (coins) ou rectangle (zone)
function poignees(c, v, rect, change) {
  const vue = document.createElement('canvas'), k = Math.min(1, 1000 / Math.max(c.width, c.height)); vue.width = c.width * k; vue.height = c.height * k; vue.getContext('2d').drawImage(c, 0, 0, vue.width, vue.height);
  const n = E('div', { class: 'cadre' }, vue); n.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polygon vector-effect="non-scaling-stroke"/></svg>');
  const pts = () => rect ? [[v[0], v[1]], [v[2], v[1]], [v[2], v[3]], [v[0], v[3]]] : v;
  const h = [0, 1, 2, 3].map(i => {
    const b = E('div', { class: 'poignee' });
    b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); e.preventDefault(); });
    b.addEventListener('pointermove', e => {
      if (!b.hasPointerCapture(e.pointerId)) return;
      const r = vue.getBoundingClientRect(); let x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      if (rect) { const L = i === 0 || i === 3, T = i < 2; if (L) v[0] = Math.min(x, v[2] - .05); else v[2] = Math.max(x, v[0] + .05); if (T) v[1] = Math.min(y, v[3] - .05); else v[3] = Math.max(y, v[1] + .05); } else v[i] = [x, y];
      change?.();
      place();
    });
    return b;
  });
  const place = () => { const q = pts(); n.querySelector('polygon').setAttribute('points', q.map(a => a.map(z => z * 100).join(',')).join(' ')); h.forEach((b, i) => { b.style.left = q[i][0] * 100 + '%'; b.style.top = q[i][1] * 100 + '%'; }); };
  n.append(...h); place(); return n;
}

/* --- sauvegarde : [longueur][index JSON][images à la suite] --- */
async function sauvegarder() {
  annonce('Préparation de la sauvegarde…');
  const blobs = []; let o = 0; const met = b => { if (!b) return; const r = [o, b.size, b.type]; blobs.push(b); o += b.size; return r; }, livres = [], pages = [];
  for (const l of await db.livres()) { livres.push({ ...l, vignette: null }); for (const p of await db.pages(l.id)) pages.push({ ...p, image: met(p.image), source: met(p.source), vignette: met(p.vignette), plat: undefined, vues: p.vues?.map(v => ({ ...v, image: met(v.image) })) }); }
  const t = new TextEncoder().encode(JSON.stringify({ format: 'histoires-1', livres, pages })), f = new File([new Uint32Array([t.length]), t, ...blobs], 'mes-histoires.livres', { type: 'application/octet-stream' });
  const a = E('a', { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function restaurer(f) {
  if (!f) return;
  try {
    const n = new Uint32Array(await f.slice(0, 4).arrayBuffer())[0]; if (!n || n > f.size) throw 0;
    const d = JSON.parse(await f.slice(4, 4 + n).text()); if (d.format !== 'histoires-1') throw 0;
    const im = async r => r && new Blob([await f.slice(4 + n + r[0], 4 + n + r[0] + r[1]).arrayBuffer()], { type: r[2] || 'image/jpeg' });
    for (const l of d.livres) await db.met('livres', l);
    for (const p of d.pages) { for (const k of ['image', 'source', 'vignette']) if (p[k]) p[k] = await im(p[k]); for (const v of p.vues || []) v.image = await im(v.image); await db.met('pages', p); }
    for (const l of d.livres) await bilan(l.id);
    annonce('Livres restaurés.'); rendre();
  } catch { annonce('Ce fichier n’est pas une sauvegarde de Histoires.'); }
}

/* --- hors ligne --- */
const OUTILS = [['opencv.js', 13], ['ort.wasm.min.js', .1], ['ort-wasm-simd-threaded.mjs', .1], ['ort-wasm-simd-threaded.wasm', 15], ['texte-zones.onnx', 2.5], ['texte-lecture-v6.onnx', 6], ['personnages.onnx', 18], ['sujet.onnx', 2.3], ['lettres-v6.txt', .1], ['mots.txt.gz', .8]]; // poids en Mo
let etatHL = '';
async function horsLigne() {
  if (!('serviceWorker' in navigator) || !window.caches) return;
  await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  const dit = t => { etatHL = t; const e = document.getElementById('horsligne'); if (e) e.textContent = t; };
  try {
    if (navigator.connection?.saveData) return dit('Économie de données active : la lecture des photos demandera internet.');
    const o = await caches.open(CACHE_OUTILS), eu = new Set((await o.keys()).map(r => r.url)), m = OUTILS.map(([n, mo]) => [new URL('outils/' + n, document.baseURI).href, mo]), total = m.reduce((s, x) => s + x[1], 0); let fait = 0;
    for (const q of await o.keys()) if (!m.some(([u]) => u === q.url)) await o.delete(q); // modèles d'une ancienne version
    for (const [u, mo] of m) { if (!eu.has(u)) { dit(`Installation des outils de lecture : ${Math.round(fait / total * 100)} %`); await o.add(u); } fait += mo; }
    dit('Disponible hors ligne');
  } catch { dit('Mise hors ligne interrompue, elle reprendra à la prochaine ouverture.'); }
}

/* --- navigation --- */
async function rendre() {
  perimees.push(...urls); urls = [];
  const j = ++jeton, [, vue, id, page] = location.hash.split('/'); fermeture(); fermeture = () => {};
  if (!eveille()) veille(false);
  if (vue && !history.state?.h && avant) history.replaceState({ h: 1 }, '');
  avant = true; scrollTo(0, 0);
  const ecran = { lire, modifier, scanner, page: editer }[vue];
  if (vue !== 'scanner' && file.length) traiter();
  try { await (ecran ? ecran(id, j, page) : accueil(j)); }
  catch (e) { console.error(e); if (j === jeton && vue) { annonce('Impossible d’ouvrir cette page.'); location.replace('#/'); } }
}
let avant = false;
addEventListener('hashchange', rendre);
rendre(); horsLigne();
