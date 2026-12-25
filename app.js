const $ = document.getElementById('app'), CACHE_LIVRES = 'histoires-livres-v1', CACHE_OUTILS = 'histoires-outils-v1';
let catalogue = [], miens = [], filtre = false, urls = [], perimees = [], verrou = null, jeton = 0;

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
const retour = () => { history.state?.h ? history.back() : location.replace('#/'); };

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
async function accueil(j) {
  miens = (await db.livres().catch(() => [])).sort((a, b) => b.date - a.date);
  if (j !== jeton) return;
  const fav = store.lit('favoris', []), ou = store.lit('avance', {});
  const carte = l => {
    const im = E('img', { alt: '', loading: 'lazy', src: l.vignette ? url(l.vignette) : l.couverture ? `livres/${l.id}/${l.couverture}` : null });
    return E('li', {}, E('button', { class: 'livre', onclick: () => aller((l.nb === 0 ? '#/modifier/' : '#/lire/') + l.id) },
      E('span', { class: 'couv' }, im.src && im, ou[l.id] > 0 && E('i', { class: 'av', style: `width:${ou[l.id] * 100}%` })), E('b', {}, l.titre || 'Livre sans titre'), E('small', {}, l.minutes ? `${l.minutes} min` : 'À compléter')));
  };
  const liste = [...miens, ...catalogue].filter(l => !filtre || fav.includes(l.id));
  const actu = E('span', { id: 'horsligne' }, etatHL);
  vider(E('div', { class: 'accueil' },
    E('header', { class: 'tete' }, E('h1', {}, 'Histoires'),
      ico('coeur', 'Favoris seulement', () => { filtre = !filtre; rendre(); }, String(filtre)), btnSoir(), ico('plus', 'Ajouter un livre', () => aller('#/modifier/nouveau'))),
    liste.length ? E('ul', { class: 'grille' }, liste.map(carte)) : E('p', { class: 'vide' }, 'Touchez le cœur pendant une histoire pour la retrouver ici.'),
    E('footer', { class: 'pied' }, actu,
      miens.length > 0 && E('button', { onclick: sauvegarder }, 'Sauvegarder mes livres'),
      E('label', {}, 'Restaurer', E('input', { type: 'file', hidden: true, onchange: e => restaurer(e.target.files[0]) })))));
}

/* --- lecture --- */
async function lire(id, j) {
  const libre = catalogue.find(l => l.id === id), l = libre || await db.livre(id).catch(() => null);
  if (!l) return location.replace('#/');
  const pages = libre ? l.pages.map(p => ({ src: `livres/${id}/${p.i}`, t: p.t })) : (await db.pages(id)).map(p => ({ src: p.image && url(p.image), t: p.texte })).filter(p => p.src || p.t);
  if (j !== jeton) return;
  const fav = store.lit('favoris', []);
  const piste = E('div', { class: 'piste', tabindex: 0, 'aria-label': l.titre });
  // La première page porte déjà la couverture dans les livres photographiés
  if (libre) pages.unshift({ src: `livres/${id}/${l.couverture}`, titre: true, t: l.titre });
  pages.forEach((p, i) => piste.append(E('section', { class: 'page' + (p.src && p.t ? '' : ' seule'), 'aria-label': `Page ${i + 1} sur ${pages.length}` },
    p.src && E('div', { class: 'im' }, E('img', { src: p.src, alt: '', draggable: 'false', loading: i < 3 ? 'eager' : 'lazy' })),
    p.t && E('div', { class: 'tx' }, E('p', { style: p.titre ? 'font-weight:700;text-align:center' : null }, p.t)))));
  const credits = libre ? E('p', { class: 'note' }, `Texte : ${l.texte}. Illustrations : ${l.images}. Traduction : ${l.traduction}. `, E('a', { href: 'https://www.africanstorybook.org/', target: '_blank', rel: 'noopener' }, 'African Storybook'), ', licence ',
    E('a', { href: `https://creativecommons.org/licenses/${l.licence.includes('NC') ? 'by-nc' : 'by'}/4.0/deed.fr`, target: '_blank', rel: 'noopener' }, l.licence), '. ' + (l.corrige ? 'Coquilles corrigées. ' : '') + (l.omis ? 'Une page sans illustration disponible a été retirée.' : '')) : null;
  piste.append(E('section', { class: 'fin' }, E('div', {}, E('h1', {}, 'Fin'),
    E('button', { class: 'bouton fort', onclick: () => location.replace('#/') }, 'Une autre histoire'),
    E('button', { class: 'bouton', onclick: () => piste.scrollTo({ left: 0 }) }, 'Relire'),
    !libre && E('button', { class: 'bouton', onclick: () => location.replace('#/modifier/' + id) }, 'Modifier ce livre'), credits)));
  const jauge = E('i'), n = pages.length;
  const coeur = ico('coeur', 'Favori', e => { const f = store.lit('favoris', []), a = f.includes(id); store.ecrit('favoris', a ? f.filter(x => x !== id) : [...f, id]); e.currentTarget.setAttribute('aria-pressed', !a); }, String(fav.includes(id)));
  vider(E('div', { class: 'lecteur' }, piste, E('div', { class: 'barre' }, ico('croix', 'Fermer', retour), E('div', { class: 'jauge' }, jauge), btnSoir(), coeur)));

  let page = 0, large = piste.clientWidth;
  const note = () => { jauge.style.width = Math.min(1, page / Math.max(1, n - 1)) * 100 + '%'; const a = store.lit('avance', {}); if (page >= n || page === 0) delete a[id]; else a[id] = page / n; store.ecrit('avance', a); };
  const ajuste = () => piste.querySelectorAll('.tx').forEach(b => { // plus grande taille qui tient dans la moitié
    const p = b.firstChild; let a = 17, z = 34;
    while (z - a > .5) { const m = (a + z) / 2; p.style.fontSize = m + 'px'; b.scrollHeight <= b.clientHeight && p.scrollWidth <= b.clientWidth ? a = m : z = m; }
    p.style.fontSize = a + 'px';
  });
  ajuste(); document.fonts.ready.then(() => { if (piste.isConnected) ajuste(); });
  page = Math.round((store.lit('avance', {})[id] || 0) * n); piste.scrollLeft = page * large; note();
  piste.addEventListener('scroll', () => { if (piste.clientWidth !== large) return; const p = Math.round(piste.scrollLeft / large); if (p !== page) { page = p; note(); } }, { passive: true });
  const obs = new ResizeObserver(() => { if (!piste.isConnected) return obs.disconnect(); large = piste.clientWidth; piste.scrollLeft = page * large; ajuste(); });
  obs.observe(piste);
  const doux = matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth';
  const va = d => piste.scrollTo({ left: Math.max(0, Math.min(n, page + d)) * large, behavior: doux });
  piste.addEventListener('click', e => { if (!e.target.closest('.fin')) va(e.clientX < innerWidth * .3 ? -1 : 1); });
  piste.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); va(d); } });
  piste.focus({ preventScroll: true });
  veille(true);
}
async function veille(on) { try { if (on && !verrou) { verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', () => { verrou = null; }); } else if (!on) await verrou?.release(); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && location.hash.startsWith('#/lire/')) veille(true); });

/* --- ajout et modification d'un livre --- */
const scan = () => import('./scan.js');
let travail = false; const file = [];
async function modifier(id, j) {
  if (id === 'nouveau') { id = uid(); await db.met('livres', { id, titre: '', date: Date.now(), nb: 0, minutes: 0 }); navigator.storage?.persist?.(); return location.replace('#/modifier/' + id); }
  const l = await db.livre(id); if (!l) return location.replace('#/');
  const pages = await db.pages(id); if (j !== jeton) return;
  const titre = E('input', { value: l.titre, placeholder: 'Titre du livre', autocomplete: 'off', onchange: async e => { const f = await db.livre(id); f.titre = e.target.value.trim(); await db.met('livres', f); } });
  const etat = E('p', { class: 'etat', role: 'status', id: 'etat' }, travail ? 'Traitement en cours…' : ''), liste = E('ol', { class: 'pages' });
  pages.forEach((p, i) => liste.append(ligne(p, i)));
  const ajoute = e => { const f = [...e.target.files]; e.target.value = ''; if (f.length) empiler(id, f); };
  vider(E('div', { class: 'feuille pile' },
    E('header', { class: 'tete' }, E('h1', {}, l.nb ? 'Modifier' : 'Ajouter un livre'), ico('croix', 'Fermer', () => quitter(id))),
    E('label', { class: 'champ' }, E('span', {}, 'Titre'), titre),
    !pages.length && E('p', { class: 'note' }, 'Commencez par la couverture, puis les pages dans l’ordre. Posez le livre bien à plat sur une surface sombre et unie, sans flash. Une double page peut tenir sur une seule photo.'),
    E('div', { class: 'duo' },
      E('label', { class: 'bouton' + (pages.length ? '' : ' fort') }, 'Prendre une photo', E('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: ajoute })),
      E('label', { class: 'bouton' }, 'Choisir des photos', E('input', { type: 'file', accept: 'image/*', multiple: true, onchange: ajoute }))),
    etat, liste,
    E('button', { class: 'bouton fort', id: 'finir', hidden: !pages.length, onclick: () => location.replace('#/lire/' + id) }, 'Lire ce livre'),
    E('button', { class: 'bouton', onclick: async () => { if (confirm('Supprimer ce livre et toutes ses pages ?')) { for (let i = file.length; i--;) if (file[i].id === id) file.splice(i, 1); await db.oteLivre(id); location.replace('#/'); } } }, 'Supprimer ce livre')));
}
const ligne = (p, i) => E('li', {}, E('button', { onclick: () => aller('#/page/' + p.id) },
  p.image ? E('img', { class: 'vig', alt: '', src: url(p.image) }) : E('span', { class: 'vig' }),
  E('span', {}, E('span', { class: 'note' }, i ? `Page ${i}` : 'Couverture'), !p.sur && E('span', { class: 'avert' }, ' Cadrage à vérifier'), E('span', { class: 'ex' }, p.texte || (i ? 'Pas de texte trouvé' : '')))));
async function quitter(id) { const l = await db.livre(id); if (l && !l.nb && !l.titre && !file.some(f => f.id === id)) await db.oteLivre(id); location.replace('#/'); }

async function bilan(id) { // vignette, durée, nombre de pages
  const l = await db.livre(id); if (!l) return; const p = await db.pages(id);
  l.nb = p.length; l.vignette = p.find(x => x.image)?.image || null;
  l.minutes = p.length ? Math.max(1, Math.round(p.reduce((s, x) => s + x.texte.split(/\s+/).filter(Boolean).length, 0) / 110 + p.length * 7 / 60)) : 0;
  await db.met('livres', l);
}
async function empiler(id, fichiers) {
  fichiers.sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  fichiers.forEach(f => file.push({ id, f }));
  if (travail) return; travail = true;
  const dit = t => { const e = document.getElementById('etat'); if (e) e.textContent = t; };
  let faits = 0, rates = 0, s;
  try {
    dit('Préparation de la lecture des pages…'); s = await scan(); await s.opencv();
    while (file.length) {
      const { id, f } = file.shift(); dit(`Traitement de la page ${faits + 1} sur ${faits + file.length + 1}…`);
      try {
        const c = await s.charger(f), { coins, sur } = await s.detecter(c), avant = await db.pages(id);
        const p = { id: uid(), livre: id, ordre: avant.length ? avant.at(-1).ordre + 1 : 0, coins, sur, source: await s.enBlob(c, .85) };
        await analyser(s, p, c, !avant.length);
        const l = await db.livre(id); if (!l) continue;
        if (p.titreLu) { if (!l.titre) { l.titre = p.titreLu; await db.met('livres', l); } delete p.titreLu; }
        await db.met('pages', p); await bilan(id);
        if (location.hash === '#/modifier/' + id) {
          document.querySelector('.pages')?.append(ligne(p, avant.length)); document.getElementById('finir').hidden = false;
          const t = document.querySelector('.champ input'); if (t && !t.value) t.value = (await db.livre(id)).titre;
        }
      } catch (e) { console.error(e); rates++; }
      faits++;
    }
    dit(rates ? `${rates} photo(s) illisible(s). Reprenez-les en photo.` : 'Pages prêtes. Touchez-en une pour corriger le cadrage ou le texte.');
  } catch (e) { console.error(e); file.length = 0; dit('Les outils de lecture n’ont pas pu se charger. Connectez-vous à internet une première fois, puis réessayez.'); }
  finally { travail = false; s?.fermer(); }
}
async function analyser(s, p, c, couverture) {
  const plat = await s.redresser(c, p.coins), { boites, texte } = await s.lire(plat);
  if (couverture) { p.texte = ''; p.zone = [0, 0, 1, 1]; p.titreLu = texte.split('\n').sort((a, b) => b.length - a.length)[0]?.slice(0, 80) || ''; }
  else { p.texte = texte; p.zone = s.illustration(plat, boites); }
  p.image = p.zone && await s.enBlob(s.decouper(plat, p.zone));
}

async function editer(pid, j) {
  const p = await db.page(pid); if (!p) return location.replace('#/');
  const [s, voisines] = await Promise.all([scan(), db.pages(p.livre)]), rang = voisines.findIndex(x => x.id === pid);
  let c = await s.charger(p.source); if (j !== jeton) return;
  let coins = p.coins.map(a => [...a]), zone = p.zone && [...p.zone], plat = null, etape = 'image', tourne = false;
  const boite = E('div'), etat = E('p', { class: 'etat', role: 'status' }), txt = E('textarea', {}, ''); txt.value = p.texte;
  const ongl = E('div', { class: 'duo' });
  const montrer = async () => {
    ongl.replaceChildren(...[['image', 'Illustration'], ['page', 'Bords de la page']].map(([k, n]) => E('button', { class: 'bouton' + (k === etape ? ' fort' : ''), 'aria-pressed': String(k === etape), onclick: () => { etape = k; montrer(); } }, n)));
    if (etape === 'page') return boite.replaceChildren(poignees(c, coins, false), E('div', { class: 'duo' },
      E('button', { class: 'bouton', onclick: () => { c = s.pivoter(c); coins = coins.map(([x, y]) => [1 - y, x]); coins = [coins[3], coins[0], coins[1], coins[2]]; tourne = true; plat = null; montrer(); } }, 'Pivoter'),
      E('button', { class: 'bouton', onclick: relire }, 'Relire la page')));
    try { etat.textContent = plat ? '' : 'Redressement…'; plat ??= await s.redresser(c, coins); etat.textContent = ''; } catch { etat.textContent = 'Les outils n’ont pas pu se charger. Réessayez avec internet.'; return; }
    if (etape !== 'image') return;
    boite.replaceChildren(zone ? poignees(plat, zone, true) : E('p', { class: 'note' }, 'Page de texte seul.'), E('button', { class: 'bouton', onclick: () => { zone = zone ? null : [0, 0, 1, 1]; montrer(); } }, zone ? 'Page sans illustration' : 'Ajouter l’illustration'));
  };
  const relire = async () => {
    etat.textContent = 'Lecture de la page…';
    try { plat = await s.redresser(c, coins); const r = await s.lire(plat); if (rang) { txt.value = r.texte; zone = s.illustration(plat, r.boites); } etape = 'image'; await montrer(); } catch (e) { console.error(e); etat.textContent = 'La lecture a échoué. Réessayez.'; } finally { if (!travail) s.fermer(); }
  };
  const garder = async () => {
    try {
      plat = etape === 'page' || !plat ? await s.redresser(c, coins) : plat;
      Object.assign(p, { coins, zone, texte: txt.value.trim(), sur: true, image: zone && await s.enBlob(s.decouper(plat, zone)) }); if (tourne) p.source = await s.enBlob(c, .85);
      await db.met('pages', p); await bilan(p.livre); retour();
    } catch (e) { console.error(e); etat.textContent = 'Enregistrement impossible. Vérifiez l’espace libre du téléphone.'; }
  };
  const bouge = async d => { const v = voisines[rang + d]; if (!v) return; const f = await db.page(pid), o = f.ordre; f.ordre = v.ordre; v.ordre = o; p.ordre = f.ordre; await db.met('pages', f); await db.met('pages', v); await bilan(p.livre); annonce(d < 0 ? 'Page avancée d’un rang.' : 'Page reculée d’un rang.'); retour(); };
  vider(E('div', { class: 'feuille pile' }, E('header', { class: 'tete' }, E('h1', {}, rang ? `Page ${rang}` : 'Couverture'), ico('croix', 'Fermer sans enregistrer', retour)),
    ongl, boite, etat, E('label', { class: 'champ' }, E('span', {}, 'Texte à lire'), txt), E('button', { class: 'bouton fort', onclick: garder }, 'Enregistrer'),
    E('div', { class: 'duo' }, rang > 0 && E('button', { class: 'bouton', onclick: () => bouge(-1) }, 'Placer avant'), rang < voisines.length - 1 && E('button', { class: 'bouton', onclick: () => bouge(1) }, 'Placer après')),
    E('button', { class: 'bouton', onclick: async () => { if (confirm('Supprimer cette page ?')) { await db.otePage(pid); await bilan(p.livre); retour(); } } }, 'Supprimer la page')));
  montrer();
}
// Quatre poignées : quadrilatère libre (coins) ou rectangle (zone)
function poignees(c, v, rect) {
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
  const blobs = []; let o = 0; const met = b => { if (!b) return null; const r = [o, b.size]; blobs.push(b); o += b.size; return r; }, livres = [], pages = [];
  for (const l of await db.livres()) { livres.push({ ...l, vignette: null }); for (const p of await db.pages(l.id)) pages.push({ ...p, image: met(p.image), source: met(p.source) }); }
  const t = new TextEncoder().encode(JSON.stringify({ format: 'histoires-1', livres, pages })), f = new File([new Uint32Array([t.length]), t, ...blobs], 'mes-histoires.livres', { type: 'application/octet-stream' });
  const a = E('a', { href: URL.createObjectURL(f), download: f.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function restaurer(f) {
  if (!f) return;
  try {
    const n = new Uint32Array(await f.slice(0, 4).arrayBuffer())[0]; if (!n || n > f.size) throw 0;
    const d = JSON.parse(await f.slice(4, 4 + n).text()); if (d.format !== 'histoires-1') throw 0;
    const im = async r => r && new Blob([await f.slice(4 + n + r[0], 4 + n + r[0] + r[1]).arrayBuffer()], { type: 'image/jpeg' });
    for (const l of d.livres) await db.met('livres', l);
    for (const p of d.pages) await db.met('pages', { ...p, image: await im(p.image), source: await im(p.source) });
    for (const l of d.livres) await bilan(l.id);
    annonce('Livres restaurés.'); rendre();
  } catch { annonce('Ce fichier n’est pas une sauvegarde de Histoires.'); }
}

/* --- hors ligne --- */
let etatHL = '';
async function horsLigne() {
  if (!('serviceWorker' in navigator) || !window.caches) return;
  await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  const dit = t => { etatHL = t; const e = document.getElementById('horsligne'); if (e) e.textContent = t; };
  try {
    const c = await caches.open(CACHE_LIVRES), eus = new Set((await c.keys()).map(r => r.url)); let i = 0;
    if (navigator.connection?.saveData) return dit('Économie de données active : ouvrez une histoire pour la garder hors ligne.');
    for (const l of catalogue) {
      const m = [...new Set([l.couverture, ...l.pages.map(p => p.i)])].map(n => new URL(`livres/${l.id}/${n}`, document.baseURI).href).filter(u => !eus.has(u));
      if (m.length) { dit(`Mise hors ligne : ${i} sur ${catalogue.length}`); await c.addAll(m); } i++;
    }
    const o = await caches.open(CACHE_OUTILS), eu = new Set((await o.keys()).map(r => r.url));
    const m = ['opencv.js', 'tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'fra.traineddata.gz'].map(n => new URL('outils/' + n, document.baseURI).href).filter(u => !eu.has(u));
    if (m.length) { dit('Mise hors ligne : lecture des photos'); await o.addAll(m); }
    dit('Disponible hors ligne');
  } catch { dit('Mise hors ligne interrompue, elle reprendra à la prochaine ouverture.'); }
}

/* --- navigation --- */
async function rendre() {
  perimees.push(...urls); urls = [];
  const j = ++jeton, [, vue, id] = location.hash.split('/');
  if (vue !== 'lire') veille(false);
  if (vue && !history.state?.h && avant) history.replaceState({ h: 1 }, '');
  avant = true; scrollTo(0, 0);
  try { await ({ lire, modifier, page: editer }[vue] ? { lire, modifier, page: editer }[vue](id, j) : accueil(j)); }
  catch (e) { console.error(e); if (j === jeton && vue) { annonce('Impossible d’ouvrir cette page.'); location.replace('#/'); } }
}
let avant = false;
addEventListener('hashchange', rendre);
try { catalogue = await (await fetch('livres/livres.json')).json(); } catch { annonce('Les albums n’ont pas pu se charger.'); }
rendre(); horsLigne();
