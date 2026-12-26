const $ = document.getElementById('app'), CACHE_OUTILS = 'histoires-outils-v2';
let miens = [], filtre = false, urls = [], perimees = [], verrou = null, jeton = 0;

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
    const im = E('img', { alt: '', loading: 'lazy', src: l.vignette ? url(l.vignette) : null });
    return E('li', {}, E('button', { class: 'livre', onclick: () => aller((l.nb === 0 ? '#/modifier/' : '#/lire/') + l.id) },
      E('span', { class: 'couv' }, im.src && im, ou[l.id] > 0 && E('i', { class: 'av', style: `width:${ou[l.id] * 100}%` })), E('b', {}, l.titre || 'Livre sans titre'), E('small', {}, l.minutes ? `${l.minutes} min` : 'À compléter')));
  };
  const liste = miens.filter(l => !filtre || fav.includes(l.id));
  const actu = E('span', { id: 'horsligne' }, etatHL);
  vider(E('div', { class: 'accueil' },
    E('header', { class: 'tete' }, E('h1', {}, 'Histoires'),
      ico('coeur', 'Favoris seulement', () => { filtre = !filtre; rendre(); }, String(filtre)), btnSoir(), ico('plus', 'Ajouter un livre', () => aller('#/modifier/nouveau'))),
    liste.length ? E('ul', { class: 'grille' }, liste.map(carte)) : filtre ? E('p', { class: 'vide' }, 'Touchez le cœur pendant une histoire pour la retrouver ici.') : E('div', { class: 'vide pile' }, E('p', {}, 'Photographiez les pages d’un livre : il sera remis en forme pour la lecture et restera sur ce téléphone.'), E('button', { class: 'bouton fort', onclick: () => aller('#/modifier/nouveau') }, 'Ajouter un livre')),
    E('footer', { class: 'pied' }, actu,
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
  const v = vuesDe(p); if (v.length < 2) return v[0] || p.texte ? [{ image: v[0]?.image, t: p.texte }] : [];
  const t = p.texte ? couper(p.texte) : ['', '']; return v.map((x, i) => ({ image: x.image, t: t[i] }));
}
async function lire(id, j) {
  const l = await db.livre(id).catch(() => null);
  if (!l) return location.replace('#/');
  const pages = (await db.pages(id)).flatMap(ecrans).map(e => ({ src: e.image && url(e.image), t: e.t }));
  if (j !== jeton) return;
  const fav = store.lit('favoris', []);
  const piste = E('div', { class: 'piste', tabindex: 0, 'aria-label': l.titre });
  pages.forEach((p, i) => piste.append(E('section', { class: 'page' + (p.src && p.t ? '' : ' seule'), 'aria-label': `Page ${i + 1} sur ${pages.length}` },
    p.src && E('div', { class: 'im', style: `--fd:url(${p.src})` }, E('img', { src: p.src, alt: '', draggable: 'false', loading: i < 3 ? 'eager' : 'lazy', onload: e => cale(e.target) })),
    p.t && E('div', { class: 'tx' }, E('p', {}, p.t)))));
  piste.append(E('section', { class: 'fin' }, E('div', {}, E('h1', {}, 'Fin'),
    E('button', { class: 'bouton fort', onclick: () => location.replace('#/') }, 'Une autre histoire'),
    E('button', { class: 'bouton', onclick: () => piste.scrollTo({ left: 0 }) }, 'Relire'),
    E('button', { class: 'bouton', onclick: () => location.replace('#/modifier/' + id) }, 'Modifier ce livre'))));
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
  const obs = new ResizeObserver(() => { if (!piste.isConnected) return obs.disconnect(); large = piste.clientWidth; piste.scrollLeft = page * large; ajuste(); piste.querySelectorAll('.im img').forEach(cale); });
  obs.observe(piste);
  const doux = matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth';
  const va = d => piste.scrollTo({ left: Math.max(0, Math.min(n, page + d)) * large, behavior: doux });
  piste.addEventListener('click', e => { if (!e.target.closest('.fin')) va(e.clientX < innerWidth * .3 ? -1 : 1); });
  piste.addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); va(d); } });
  piste.focus({ preventScroll: true });
  veille(true);
}
// L'image remplit sa moitié d'écran si son format s'en approche, sinon elle reste entière sur fond flou
const cale = i => { const b = i.parentNode; if (!i.naturalWidth || !b?.clientHeight) return; const r = i.naturalWidth / i.naturalHeight / (b.clientWidth / b.clientHeight); i.classList.toggle('plein', r > .84 && r < 1.19 && !b.parentNode.classList.contains('seule')); };
async function veille(on) { try { if (on && !verrou) { verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', () => { verrou = null; }); } else if (!on) await verrou?.release(); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && location.hash.startsWith('#/lire/')) veille(true); });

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
    !pages.length && E('p', { class: 'note' }, 'Commencez par la couverture, puis les pages dans l’ordre. Cadrez le livre en entier avec un peu de table autour, dans n’importe quel sens. Une double page tient sur une seule photo.'),
    E('div', { class: 'duo' },
      E('label', { class: 'bouton' + (pages.length ? '' : ' fort') }, 'Choisir des photos', E('input', { type: 'file', accept: 'image/*', multiple: true, onchange: ajoute })),
      E('label', { class: 'bouton' }, 'Prendre une photo', E('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: ajoute }))),
    etat, liste,
    E('button', { class: 'bouton fort', id: 'finir', hidden: !pages.length, onclick: () => location.replace('#/lire/' + id) }, 'Lire ce livre'),
    pages.length > 0 && E('button', { class: 'bouton', onclick: () => refaire(id) }, 'Refaire la mise en forme'),
    E('button', { class: 'bouton', onclick: async () => { if (confirm('Supprimer ce livre et toutes ses pages ?')) { for (let i = file.length; i--;) if (file[i].id === id) file.splice(i, 1); await db.oteLivre(id); location.replace('#/'); } } }, 'Supprimer ce livre')));
}
const ligne = (p, i) => E('li', {}, E('button', { onclick: () => aller('#/page/' + p.id) },
  vuesDe(p)[0] ? E('img', { class: 'vig', alt: '', src: url(vuesDe(p)[0].image) }) : E('span', { class: 'vig' }),
  E('span', {}, E('span', { class: 'note' }, i ? `Page ${i}` : 'Couverture'), !p.sur && E('span', { class: 'avert' }, ' Cadrage à vérifier'), E('span', { class: 'ex' }, p.texte || (i ? 'Pas de texte trouvé' : '')))));
async function quitter(id) { const l = await db.livre(id); if (l && !l.nb && !l.titre && !file.some(f => f.id === id)) await db.oteLivre(id); location.replace('#/'); }

async function bilan(id) { // vignette, durée, nombre de pages
  const l = await db.livre(id); if (!l) return; const p = await db.pages(id);
  l.nb = p.length; l.vignette = p.flatMap(vuesDe)[0]?.image || null;
  l.minutes = p.length ? Math.max(1, Math.round(p.reduce((s, x) => s + x.texte.split(/\s+/).filter(Boolean).length, 0) / 110 + p.length * 7 / 60)) : 0;
  await db.met('livres', l);
}
async function empiler(id, fichiers) {
  fichiers.sort((a, b) => a.lastModified - b.lastModified || a.name.localeCompare(b.name, 'fr', { numeric: true }));
  fichiers.forEach(f => file.push({ id, f }));
  traiter();
}
async function refaire(id) {
  if (file.some(f => f.id === id)) return annonce('La mise en forme est déjà en cours.');
  if (!confirm('Recalculer toutes les pages à partir des photos ? Vos corrections de texte et de cadrage seront remplacées.')) return;
  (await db.pages(id)).forEach(p => file.push({ id, pid: p.id })); scrollTo(0, 0); traiter();
}
async function traiter() {
  if (travail) return; travail = true;
  const dit = t => { const e = document.getElementById('etat'); if (e) e.textContent = t; };
  let faits = 0, rates = 0;
  try {
    dit('Préparation…'); await moteur('pret');
    while (file.length) {
      const { id, f, pid } = file.shift(); dit(`Mise en forme de la page ${faits + 1} sur ${faits + file.length + 1}…`);
      try {
        const avant = await db.pages(id), rang = pid ? avant.findIndex(x => x.id === pid) : avant.length; if (rang < 0) continue;
        const p = pid ? avant[rang] : { id: uid(), livre: id, ordre: avant.length ? avant.at(-1).ordre + 1 : 0 };
        await analyser(p, f || p.source, rang);
        if (!await db.livre(id) || (pid && !await db.page(pid))) continue;
        await db.met('pages', p); await bilan(id);
        if (location.hash === '#/modifier/' + id) {
          const l = document.querySelector('.pages'), n = ligne(p, rang); l?.children[rang] ? l.children[rang].replaceWith(n) : l?.append(n);
          document.getElementById('finir').hidden = false;
        }
      } catch (e) { console.error(e); rates++; }
      faits++;
    }
    dit(rates ? `${rates} photo(s) illisible(s). Reprenez-les en photo.` : 'Pages prêtes. Touchez-en une pour corriger l’image ou le texte.');
  } catch (e) { console.error(e); file.length = 0; dit('Les outils de lecture n’ont pas pu se charger. Connectez-vous à internet une première fois, puis réessayez.'); }
  finally { travail = false; }
}
let dernierSens = 0; // les pages d'un livre sont souvent photographiées dans le même sens
async function analyser(p, photo, rang) {
  const r = await moteur('page', { photo, rang, indice: dernierSens }); if (r.sens % 2) dernierSens = r.sens;
  Object.assign(p, { texte: r.texte, vues: r.vues, coins: r.coins, courbe: r.courbe, sur: r.sur, source: r.source }); delete p.image; delete p.zone;
}

async function editer(pid, j) {
  const p = await db.page(pid); if (!p) return location.replace('#/');
  const voisines = await db.pages(p.livre), rang = voisines.findIndex(x => x.id === pid);
  let photo = p.source, c = await toile(photo); if (j !== jeton) return;
  let courbe = p.courbe || null, coins = p.coins.map(a => [...a]), zones = vuesDe(p).map(v => [...v.zone]), plat = null, etape = 0;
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
      Object.assign(p, { coins, courbe, vues, source: photo, texte: txt.value.trim(), sur: true }); delete p.image; delete p.zone;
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
  const blobs = []; let o = 0; const met = b => { if (!b) return null; const r = [o, b.size]; blobs.push(b); o += b.size; return r; }, livres = [], pages = [];
  for (const l of await db.livres()) { livres.push({ ...l, vignette: null }); for (const p of await db.pages(l.id)) pages.push({ ...p, image: met(p.image), source: met(p.source), vues: p.vues?.map(v => ({ ...v, image: met(v.image) })) }); }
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
    for (const p of d.pages) { const q = { ...p, image: await im(p.image), source: await im(p.source) }; if (p.vues) q.vues = await Promise.all(p.vues.map(async v => ({ ...v, image: await im(v.image) }))); else delete q.vues; await db.met('pages', q); }
    for (const l of d.livres) await bilan(l.id);
    annonce('Livres restaurés.'); rendre();
  } catch { annonce('Ce fichier n’est pas une sauvegarde de Histoires.'); }
}

/* --- hors ligne --- */
const OUTILS = [['opencv.js', 13], ['ort.wasm.min.js', .1], ['ort-wasm-simd-threaded.mjs', .1], ['ort-wasm-simd-threaded.wasm', 15], ['texte-zones.onnx', 2.5], ['texte-lecture.onnx', 4], ['personnages.onnx', 18], ['sujet.onnx', 2.3], ['lettres.txt', .1], ['mots.txt.gz', .8]]; // poids en Mo
let etatHL = '';
async function horsLigne() {
  if (!('serviceWorker' in navigator) || !window.caches) return;
  await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  const dit = t => { etatHL = t; const e = document.getElementById('horsligne'); if (e) e.textContent = t; };
  try {
    if (navigator.connection?.saveData) return dit('Économie de données active : la lecture des photos demandera internet.');
    const o = await caches.open(CACHE_OUTILS), eu = new Set((await o.keys()).map(r => r.url)), m = OUTILS.map(([n, mo]) => [new URL('outils/' + n, document.baseURI).href, mo]), total = m.reduce((s, x) => s + x[1], 0); let fait = 0;
    for (const [u, mo] of m) { if (!eu.has(u)) { dit(`Installation des outils de lecture : ${Math.round(fait / total * 100)} %`); await o.add(u); } fait += mo; }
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
rendre(); horsLigne();
