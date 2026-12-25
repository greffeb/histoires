// Traitement des pages photographiées. Tout s'exécute sur l'appareil.
const OUTILS = new URL('outils/', document.baseURI).href;
let cvP, ocrP;

const script = src => new Promise((ok, ko) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => { s.remove(); ko(new Error('Chargement impossible : ' + src)); };
  document.head.append(s);
});

export function opencv() {
  return cvP ??= (async () => {
    await script(OUTILS + 'opencv.js');
    let m = window.cv;
    if (m instanceof Promise) m = await m;
    else if (!m.Mat) await new Promise(r => { m.onRuntimeInitialized = r; });
    window.cv = m;
    return { m }; // emballé : certains builds exposent then()
  })().catch(e => { cvP = null; throw e; });
}

function ocr() {
  return ocrP ??= (async () => {
    await script(OUTILS + 'tesseract.min.js');
    return Tesseract.createWorker('fra', 1, {
      workerPath: OUTILS + 'worker.min.js', corePath: OUTILS.replace(/\/$/, ''),
      langPath: OUTILS.replace(/\/$/, ''), workerBlobURL: false, gzip: true,
    });
  })().catch(e => { ocrP = null; throw e; });
}
export async function fermer() {
  const p = ocrP; ocrP = null;
  if (p) (await p.catch(() => null))?.terminate();
}

export const toile = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
export const enBlob = (c, q = .88) => new Promise((ok, ko) => c.toBlob(b => b ? ok(b) : ko(new Error('Image trop grande')), 'image/jpeg', q));
export async function charger(blob, max = 2200) {
  const b = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(b.width, b.height));
  const c = toile(b.width * k, b.height * k), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); b.close();
  return c;
}
export function pivoter(c) {
  const r = toile(c.height, c.width), x = r.getContext('2d', { willReadFrequently: true });
  x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
  return r;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const aire = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
function ordonner(p) { // haut-gauche, haut-droite, bas-droite, bas-gauche
  const cx = p.reduce((s, q) => s + q[0], 0) / 4, cy = p.reduce((s, q) => s + q[1], 0) / 4;
  p = [...p].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  const i = p.reduce((m, q, k) => q[0] + q[1] < p[m][0] + p[m][1] ? k : m, 0);
  return [...p.slice(i), ...p.slice(0, i)];
}

// Coins de la page, en coordonnées 0..1
export async function detecter(c) {
  const { m: cv } = await opencv(), libere = [], M = o => (libere.push(o), o);
  const k = 700 / Math.max(c.width, c.height), p = toile(c.width * k, c.height * k);
  p.getContext('2d').drawImage(c, 0, 0, p.width, p.height);
  const W = p.width, H = p.height;
  let mieux = null;
  try {
    const src = M(cv.imread(p)), rgb = M(new cv.Mat()), lab = M(new cv.Mat()), plans = M(new cv.MatVector());
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB); cv.medianBlur(rgb, rgb, 7);
    cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab); cv.split(lab, plans);
    const masques = [], noyau = M(cv.Mat.ones(5, 5, cv.CV_8U)), gros = M(cv.Mat.ones(11, 11, cv.CV_8U));
    // Distance de couleur au fond, estimé sur le pourtour de la photo
    const d = lab.data, bord = [[], [], []];
    const e = Math.max(4, Math.round(Math.min(W, H) * .02));
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2)
      if (x < e || y < e || x >= W - e || y >= H - e) for (let q = 0; q < 3; q++) bord[q].push(d[(y * W + x) * 3 + q]);
    const med = bord.map(a => a.sort((u, v) => u - v)[a.length >> 1]);
    const ecart = M(new cv.Mat(H, W, cv.CV_8U));
    for (let i = 0; i < W * H; i++) ecart.data[i] = Math.min(255, Math.hypot((d[i * 3] - med[0]) * .8, (d[i * 3 + 1] - med[1]) * 2, (d[i * 3 + 2] - med[2]) * 2));
    for (const f of [1, .65]) {
      const m = M(new cv.Mat()), s = cv.threshold(ecart, m, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
      if (f !== 1) cv.threshold(ecart, m, s * f, 255, cv.THRESH_BINARY);
      masques.push(m);
    }
    const clair = M(new cv.Mat()); cv.threshold(plans.get(0), clair, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU); masques.push(clair);
    for (const [a, b] of [[30, 90], [60, 160]]) {
      const t = M(new cv.Mat()); cv.Canny(plans.get(0), t, a, b); cv.dilate(t, t, noyau); masques.push(t);
    }
    for (const m of masques) {
      cv.morphologyEx(m, m, cv.MORPH_CLOSE, gros);
      const cs = M(new cv.MatVector()), hi = M(new cv.Mat());
      cv.findContours(m, cs, hi, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < cs.size(); i++) {
        const ct = M(cs.get(i)); if (cv.contourArea(ct) < W * H * .15) continue;
        const hull = M(new cv.Mat()); cv.convexHull(ct, hull);
        const ah = cv.contourArea(hull), per = cv.arcLength(hull, true);
        let q = null;
        for (let t = .01; t < .12 && !q; t += .01) {
          const ap = M(new cv.Mat()); cv.approxPolyDP(hull, ap, t * per, true);
          if (ap.rows === 4) q = [0, 1, 2, 3].map(j => [ap.data32S[j * 2], ap.data32S[j * 2 + 1]]);
        }
        if (!q) continue;
        q = ordonner(q);
        const aq = aire(q), part = aq / (W * H), forme = Math.min(ah, aq) / Math.max(ah, aq);
        const cotes = q.map((a, j) => dist(a, q[(j + 1) % 4]));
        const para = Math.min(cotes[0] / cotes[2], cotes[2] / cotes[0]) * Math.min(cotes[1] / cotes[3], cotes[3] / cotes[1]);
        const bords = q.filter(([x, y]) => x < 3 || y < 3 || x > W - 4 || y > H - 4).length;
        const plein = Math.min(1, cv.contourArea(ct) / ah);
        const note = forme * forme * para * (.6 + .4 * plein) * Math.min(1, .5 + part) * (bords > 2 ? .55 : 1);
        if (forme > .9 && para > .45 && (!mieux || note > mieux.note)) mieux = { note, q };
      }
    }
  } finally { libere.forEach(o => { try { o.delete(); } catch {} }); }
  if (!mieux || mieux.note < .5) return { sur: false, coins: [[.03, .03], [.97, .03], [.97, .97], [.03, .97]] };
  // Rentre d'un cheveu pour ne pas embarquer la table
  const cx = mieux.q.reduce((s, a) => s + a[0], 0) / 4, cy = mieux.q.reduce((s, a) => s + a[1], 0) / 4;
  return { sur: mieux.note >= .65, coins: mieux.q.map(([x, y]) => [(x + (cx - x) * .008) / W, (y + (cy - y) * .008) / H]) };
}

export async function redresser(c, coins) {
  const { m: cv } = await opencv();
  const q = coins.map(([x, y]) => [x * c.width, y * c.height]);
  let w = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, h = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
  const k = Math.min(1, 1900 / Math.max(w, h)); w = Math.max(20, Math.round(w * k)); h = Math.max(20, Math.round(h * k));
  const s = cv.imread(c), d = new cv.Mat(), a = cv.matFromArray(4, 1, cv.CV_32FC2, q.flat()),
    b = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]), P = cv.getPerspectiveTransform(a, b);
  const r = toile(w, h);
  try { cv.warpPerspective(s, d, P, new cv.Size(w, h), cv.INTER_AREA, cv.BORDER_REPLICATE); cv.imshow(r, d); }
  finally { [s, d, a, b, P].forEach(o => o.delete()); }
  return nettoyer(r);
}

// Balance des blancs, ombres, contraste. Aucun pixel inventé.
function nettoyer(c) {
  const x = c.getContext('2d', { willReadFrequently: true }), I = x.getImageData(0, 0, c.width, c.height), d = I.data, W = c.width, H = c.height;
  const G = 24, cases = [];
  const hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0;
  for (let y = 0; y < H; y += 3) for (let q = 0; q < W; q += 3) { const i = (y * W + q) * 4; for (let j = 0; j < 3; j++) hist[j][d[i + j]]++; n++; }
  const pc = (h, f) => { let s = 0; for (let v = 0; v < 256; v++) if ((s += h[v]) >= n * f) return v; return 255; };
  const blanc = hist.map(h => Math.max(pc(h, .97), 120)), noir = hist.map(h => Math.min(pc(h, .005), 60));
  // Cases de papier nu : claires, uniformes, de la teinte du blanc
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
    const v = [[], [], []];
    for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) {
      const i = (Math.floor((gy + (a + .5) / 8) * H / G) * W + Math.floor((gx + (b + .5) / 8) * W / G)) * 4;
      for (let j = 0; j < 3; j++) v[j].push(d[i + j]);
    }
    v.forEach(a => a.sort((p, q) => p - q));
    const m = v.map(a => a[40]), r = m.map((z, j) => z / blanc[j]);
    if (Math.min(...r) > .6 && Math.max(...r) - Math.min(...r) < .07 && v.every(a => a[56] - a[16] < 12)) cases.push([(gx + .5) / G * 2 - 1, (gy + .5) / G * 2 - 1, (r[0] + r[1] + r[2]) / 3]);
  }
  // Champ d'éclairage a+bx+cy, seulement si assez de papier visible
  let f = [1, 0, 0];
  const etale = k => cases.length && Math.max(...cases.map(v => v[k])) - Math.min(...cases.map(v => v[k])) > 1;
  if (cases.length > G * G * .1 && etale(0) && etale(1)) {
    let pts = cases;
    for (let t = 0; t < 3; t++) {
      const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      for (const [u, v, z] of pts) { const l = [1, u, v, z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) A[i][j] += l[i] * l[j]; }
      for (let i = 0; i < 3; i++) { const p = A[i][i] || 1e-9; for (let j = i; j < 4; j++) A[i][j] /= p; for (let k = 0; k < 3; k++) if (k !== i) { const g = A[k][i]; for (let j = i; j < 4; j++) A[k][j] -= g * A[i][j]; } }
      f = A.map(l => l[3]);
      pts = cases.filter(([u, v, z]) => Math.abs(f[0] + f[1] * u + f[2] * v - z) < .06);
      if (pts.length < 20) break;
    }
  }
  for (let y = 0; y < H; y++) {
    const fy = f[0] + f[2] * (y / H * 2 - 1);
    for (let q = 0; q < W; q++) {
      const i = (y * W + q) * 4, e = Math.min(1.15, Math.max(.55, fy + f[1] * (q / W * 2 - 1)));
      for (let j = 0; j < 3; j++) d[i + j] = (d[i + j] / e - noir[j] * .8) * 250 / (blanc[j] - noir[j] * .8);
    }
  }
  x.putImageData(I, 0, 0);
  return c;
}

const lettres = s => (s.match(/\p{L}/gu) || []).length;
export async function lire(c) {
  const w = await ocr();
  const passe = async (mode, img = c) => {
    await w.setParameters({ tessedit_pageseg_mode: mode, user_defined_dpi: '200' });
    const { data } = await w.recognize(img, {}, { blocks: true, text: false });
    const L = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) {
      const mots = l.words.filter(m => m.confidence > 55 && /[\p{L}\d«»!?…]/u.test(m.text));
      const nl = mots.reduce((s, m) => s + lettres(m.text), 0);
      if (!mots.length || nl < 2) continue;
      const conf = mots.reduce((s, m) => s + m.confidence * m.text.length, 0) / mots.reduce((s, m) => s + m.text.length, 0);
      if (conf < 72 || (nl < 4 && conf < 88) || mots.length < l.words.length * .5) continue;
      const x0 = Math.min(...mots.map(m => m.bbox.x0)), x1 = Math.max(...mots.map(m => m.bbox.x1)), y0 = Math.min(...mots.map(m => m.bbox.y0)), y1 = Math.max(...mots.map(m => m.bbox.y1));
      if ((y1 - y0) > c.height * .2) continue;
      // Ligne fiable : on récupère aussi ses petits mots incertains (« Il », « à »…)
      const t = l.words.filter(m => mots.includes(m) || (m.confidence > 15 && /^[\p{L}«»’'.,!?…-]+$/u.test(m.text) && m.bbox.x0 >= x0 - (y1 - y0) * 3 && m.bbox.x1 <= x1 + (y1 - y0) * 3));
      L.push({ t: t.map(m => m.text).join(' '), x0, y0, x1, y1 });
    }
    return L;
  };
  let L = await passe('3');
  const taille = l => l.reduce((s, a) => s + lettres(a.t), 0);
  if (taille(L) < 25) { const B = await passe('11'); if (taille(B) > taille(L)) L = B; }
  if (taille(L) < 25) for (const sombre of [true, false]) { // texte imprimé sur l'illustration
    const B = await passe('11', await isoler(c, sombre)); if (taille(B) > Math.max(12, taille(L) * 1.3)) L = B;
    if (taille(L) >= 25) break;
  }
  return grouper(L);
}

// Ne garde que les traits fins plus sombres (ou plus clairs) que leur voisinage
async function isoler(c, sombre) {
  const { m: cv } = await opencv(), s = cv.imread(c), g = new cv.Mat(), n = Math.round(Math.max(c.width, c.height) / 75) | 1,
    k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(n, n)), r = toile(c.width, c.height);
  try {
    cv.cvtColor(s, g, cv.COLOR_RGBA2GRAY); cv.morphologyEx(g, g, sombre ? cv.MORPH_BLACKHAT : cv.MORPH_TOPHAT, k);
    for (let i = 0; i < g.data.length; i++) g.data[i] = 255 - Math.min(255, Math.max(0, g.data[i] - 45) * 3);
    cv.imshow(r, g);
  } finally { [s, g, k].forEach(o => o.delete()); }
  return r;
}

function grouper(L) {
  const blocs = [];
  for (const l of [...L].sort((a, b) => a.y0 - b.y0)) {
    const h = l.y1 - l.y0;
    const b = blocs.find(b => l.y0 - b.y1 < h * 1.4 && l.y0 > b.y0 - h && l.x0 < b.x1 + h && l.x1 > b.x0 - h);
    if (b) { b.l.push(l); b.x0 = Math.min(b.x0, l.x0); b.x1 = Math.max(b.x1, l.x1); b.y1 = Math.max(b.y1, l.y1); }
    else blocs.push({ x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, l: [l] });
  }
  // Double page : colonne de gauche d'abord
  blocs.sort((a, b) => (a.x1 <= b.x0 && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0)) ? -1 : (b.x1 <= a.x0 && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0)) ? 1 : a.y0 - b.y0);
  return { boites: blocs.map(({ x0, y0, x1, y1 }) => ({ x0, y0, x1, y1 })), texte: blocs.map(b => typo(b.l.map(l => l.t).join('\n'))).join('\n') };
}
export function typo(s) {
  const n = '\u00a0';
  return s.replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim()
    .replace(/'/g, '’').replace(/\.{3}/g, '…').replace(/<<|“/g, '«').replace(/>>|”/g, '»')
    .replace(/« ?/g, '«' + n).replace(/ ?»/g, n + '»').replace(/ ?([?!;:])/g, n + '$1').replace(/([?!])\u00a0([?!])/g, '$1$2');
}

// Zone de l'illustration (0..1), ou null si la page n'a que du texte
export function illustration(c, boites) {
  const k = 240 / Math.max(c.width, c.height), W = Math.round(c.width * k), H = Math.round(c.height * k), p = toile(W, H);
  const x = p.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  // Fond = couleur dominante du pourtour des textes, sinon blanc
  const fond = [250, 250, 250];
  if (boites.length) {
    const v = [[], [], []];
    for (const b of boites) for (let y = Math.floor(b.y0 * k); y < b.y1 * k && y < H; y++) for (let q = Math.floor(b.x0 * k); q < b.x1 * k && q < W; q++) for (let j = 0; j < 3; j++) v[j].push(d[(y * W + q) * 4 + j]);
    v.forEach((a, j) => { a.sort((r, s) => r - s); const z = a[Math.floor(a.length * .8)]; if (z !== undefined) fond[j] = z; });
  }
  const M = 3; // liseré ignoré : bord de page, reliure
  for (let y = M; y < H - M; y++) for (let q = M; q < W - M; q++) { const i = (y * W + q) * 4; m[y * W + q] = Math.max(Math.abs(d[i] - fond[0]), Math.abs(d[i + 1] - fond[1]), Math.abs(d[i + 2] - fond[2])) > 26 ? 1 : 0; }
  const pad = 4, B = boites.map(b => [Math.max(0, Math.floor(b.x0 * k) - pad), Math.max(0, Math.floor(b.y0 * k) - pad), Math.min(W, Math.ceil(b.x1 * k) + pad), Math.min(H, Math.ceil(b.y1 * k) + pad)]);
  for (const [a, b, e, f] of B) for (let y = b; y < f; y++) m.fill(0, y * W + a, y * W + e);
  const S = new Uint32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) { let l = 0; for (let q = 0; q < W; q++) { l += m[y * W + q]; S[(y + 1) * (W + 1) + q + 1] = S[y * (W + 1) + q + 1] + l; } }
  const som = (a, b, e, f) => S[f * (W + 1) + e] - S[b * (W + 1) + e] - S[f * (W + 1) + a] + S[b * (W + 1) + a];
  const total = som(0, 0, W, H);
  if (total < W * H * .025) return null;
  const xs = [...new Set([0, W, ...B.flatMap(b => [b[0], b[2]])])].sort((a, b) => a - b), ys = [...new Set([0, H, ...B.flatMap(b => [b[1], b[3]])])].sort((a, b) => a - b);
  let mieux = [0, 0, W, H], note = -1;
  for (const a of xs) for (const e of xs) if (e > a) for (const b of ys) for (const f of ys) {
    if (f <= b || B.some(t => t[0] < e && t[2] > a && t[1] < f && t[3] > b)) continue;
    const s = som(a, b, e, f); if (s > note) { note = s; mieux = [a, b, e, f]; }
  }
  if (note < total * .72) mieux = [0, 0, W, H]; // texte posé sur l'image : on garde tout
  // Rogne les marges vides
  let [a, b, e, f] = mieux; const vide = (n, t) => n <= t * .012;
  while (e - a > 10 && vide(som(a, b, a + 1, f), f - b)) a++; while (e - a > 10 && vide(som(e - 1, b, e, f), f - b)) e--;
  while (f - b > 10 && vide(som(a, b, e, b + 1), e - a)) b++; while (f - b > 10 && vide(som(a, f - 1, e, f), e - a)) f--;
  const g = v => Math.min(1, Math.max(0, v));
  a = a <= M ? 0 : a - 1; b = b <= M ? 0 : b - 1; e = e >= W - M ? W : e + 1; f = f >= H - M ? H : f + 1;
  return [g(a / W), g(b / H), g(e / W), g(f / H)];
}
export function decouper(c, z, max = 1400) {
  const w = (z[2] - z[0]) * c.width, h = (z[3] - z[1]) * c.height, k = Math.min(1, max / Math.max(w, h)), r = toile(Math.max(1, w * k), Math.max(1, h * k));
  const x = r.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(c, z[0] * c.width, z[1] * c.height, w, h, 0, 0, r.width, r.height);
  return r;
}
