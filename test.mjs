// Calculs sans navigateur : node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Tout ce qui touche à la page devient inerte, seules les fonctions de calcul restent
const rien = new Proxy(function () {}, { get: (_, k) => k === Symbol.toPrimitive ? () => '' : rien, set: () => true, apply: () => rien, construct: () => rien });
const charge = f => {
  const c = vm.createContext({ URL, setTimeout, clearTimeout, console, self: { location: 'http://essai/' }, ...Object.fromEntries(['document', 'location', 'history', 'localStorage', 'sessionStorage', 'indexedDB', 'navigator', 'matchMedia', 'addEventListener', 'scrollTo', 'fetch'].map(n => [n, rien])) });
  vm.runInContext(readFileSync(new URL(process.env.DOSSIER ? `${process.env.DOSSIER}/${f}` : f, import.meta.url), 'utf8'), c);
  return e => vm.runInContext(e, c);
};
const moteur = charge('moteur.js'), app = charge('app.js');

const corriger = moteur('corriger'), typo = moteur('typo');
const mots = new Set(['coeur', 'siffle', 'fille', 'quelle', 'deux', 'il']);

test('« cœur » est rétabli quelle que soit la façon dont la ligature a été lue', () => {
  for (const lu of ['coeur', 'ceur', 'cæur', 'cœur']) assert.equal(corriger(lu, mots), 'cœur');
  assert.equal(corriger('Coeur,', mots), 'Cœur,');
});
test('une ligature ff lue comme une seule lettre est rétablie', () => assert.equal(corriger('sifle', mots), 'siffle'));
test('un mot du dictionnaire n’est jamais modifié', () => { for (const m of ['deux', 'fille', 'il']) assert.equal(corriger(m, mots), m); });
test('une apostrophe lue deux fois n’en donne qu’une', () => assert.equal(typo("l''étang et l’'école"), 'l’étang et l’école'));

const couper = app('couper');
test('un texte long est coupé entre deux phrases, sans perdre un mot', () => {
  const t = 'Le renard dormait au pied du grand chêne. Il faisait nuit. Il rêvait de neige. Puis le vent s’est levé.', [a, b] = couper(t);
  assert.equal(`${a} ${b}`, t); assert.match(a, /\.$/); assert.match(b, /^Il/);
});

// Déplacement de l'illustration : pages, cadrages et écrans tirés de vrais livres
const trajet = (...a) => ({ ...app('trajet')(...a) });
const PAGES = [[[.03, .34, .46, .98], 2140, 1456], [[.48, .04, .97, .75], 2140, 1456], [[.52, .3, .97, .8], 2033, 1440], [[.05, .1, .33, .6], 2137, 1481], [[0, 0, 1, 1], 1478, 1990], [[.6, .05, .98, .97], 2155, 1511]], ECRANS = [[412, 406], [434, 380], [360, 290], [800, 560]];
const vue = (t, f) => ({ x: t.x + t.dx * (1 - f), y: t.y + t.dy * (1 - f), l: t.w * (t.k + (1 - t.k) * f), h: t.h * (t.k + (1 - t.k) * f) }); // place de la page à l'écran : 0 au départ, 1 à l'arrivée
const COURBE = readFileSync(new URL('app.js', import.meta.url), 'utf8').match(/cubic-bezier\(([^)]+)\)', fill/)[1].split(',').map(Number); // la courbe de vitesse de l'appli
const partout = (f, mots = 40) => { for (const [z, W, H] of PAGES) for (const [w, h] of ECRANS) f(trajet(z, W, H, w, h, mots), z, W, H, w, h, `cadrage ${z} écran ${w}×${h}`); };

test('au départ, toute la page est visible et centrée', () => partout((t, z, W, H, w, h, m) => {
  const v = vue(t, 0); assert.ok(v.l <= w + .01 && v.h <= h + .01 && (Math.abs(v.l - w) < .01 || Math.abs(v.h - h) < .01), m); assert.ok(Math.abs(v.x * 2 + v.l - w) < .01 && Math.abs(v.y * 2 + v.h - h) < .01, m);
}));
test('à l’arrivée, le cadrage choisi est visible, au plus 16 % rogné pour remplir l’écran', () => partout((t, z, W, H, w, h, m) => {
  const v = vue(t, 1), a = [Math.max(0, v.x + z[0] * v.l), Math.max(0, v.y + z[1] * v.h), Math.min(w, v.x + z[2] * v.l), Math.min(h, v.y + z[3] * v.h)];
  assert.ok((a[2] - a[0]) * (a[3] - a[1]) / ((z[2] - z[0]) * v.l * (z[3] - z[1]) * v.h) > .839, m);
}));
test('la caméra ne sort jamais de la page tant que la page remplit l’écran', () => partout((t, z, W, H, w, h, m) => {
  const v = vue(t, 1); if (v.l >= w) assert.ok(v.x <= .01 && v.x + v.l >= w - .01, m); if (v.h >= h) assert.ok(v.y <= .01 && v.y + v.h >= h - .01, m);
}));
test('le déplacement est super lent : ce qui reste à l’écran avance d’au plus 9 pixels par seconde en moyenne', () => { for (const mots of [0, 5, 40, 90]) partout((t, z, W, H, w, h, m) => {
  const a = vue(t, 0), b = vue(t, 1); if (t.k === 1) return;
  for (const [u, v] of [[0, 0], [w, 0], [w, h], [0, h], [w / 2, h / 2]]) { const p = (u - b.x) / b.l, q = (v - b.y) / b.h; assert.ok(Math.hypot(a.x + p * a.l - u, a.y + q * a.h - v) / t.duree < 9.01, `${m} : ${t.duree} s`); }
  assert.ok(t.duree >= 20, m);
}, mots); });
test('à tout instant, rien de visible ne dépasse 22 pixels par seconde, même au bord qui sort de l’écran', () => { for (const mots of [0, 5, 40, 90]) partout((t, z, W, H, w, h, m) => {
  const a = vue(t, 0), b = vue(t, 1), pente = (s, c, d) => 3 * (1 - s) ** 2 * c + 6 * (1 - s) * s * (d - c) + 3 * s * s * (1 - d);
  for (let s = .01; s < 1; s += .01) {
    const v = vue(t, 3 * (1 - s) ** 2 * s * COURBE[1] + 3 * (1 - s) * s * s * COURBE[3] + s ** 3), rythme = pente(s, COURBE[1], COURBE[3]) / pente(s, COURBE[0], COURBE[2]) / t.duree;
    const plus = (x, l, e, dx, dl) => Math.max(...[Math.max(0, -x / l), Math.min(1, (e - x) / l)].map(u => Math.abs(dx + u * dl))); // les bords visibles sont les points les plus rapides
    const px = Math.hypot(plus(v.x, v.l, w, b.x - a.x, b.l - a.l), plus(v.y, v.h, h, b.y - a.y, b.h - a.h)) * rythme; assert.ok(px < 22, `${m}, ${mots} mots : ${px.toFixed(1)} px/s`);
  }
}, mots); });
test('l’illustration arrive avec la fin d’une lecture calme (75 mots par minute), et prend son temps si le texte est long', () => {
  partout((t, z, W, H, w, h, m) => { if (t.k < 1 && w < 500) assert.ok(t.duree <= 40, `${m} : ${t.duree} s pour 40 mots`); });
  const d = mots => trajet([.03, .34, .46, .98], 2140, 1456, 412, 406, mots).duree; assert.ok(d(5) < d(45) && d(45) < d(65), `${d(5)} ${d(45)} ${d(65)}`);
});
test('une couverture montrée en entier ne bouge pas', () => { const t = trajet([0, 0, 1, 1], 1478, 1990, 412, 800, 0); assert.equal(t.k, 1); assert.equal(t.dx + t.dy, 0); });
