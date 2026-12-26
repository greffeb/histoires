/* Moteur de mise en page, exécuté dans un Web Worker, entièrement sur l'appareil.
   photo -> silhouette du livre -> page à l'endroit -> redressement -> lecture du texte -> cadrage sur les personnages */
const OUTILS = new URL('outils/', self.location).href;
let cv, pret;
function preparer() {
  return pret ??= (async () => {
    importScripts(OUTILS + 'opencv.js', OUTILS + 'ort.wasm.min.js');
    let m = self.cv; if (m instanceof Promise) m = await m; else if (!m.Mat) await new Promise(r => { m.onRuntimeInitialized = r; });
    cv = m;
    ort.env.wasm.wasmPaths = OUTILS; ort.env.logLevel = 'error';
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  })().catch(e => { pret = null; throw e; });
}
const sessions = {};
const modele = nom => sessions[nom] ??= (async () => {
  await preparer();
  const r = await fetch(OUTILS + nom + '.onnx'); if (!r.ok) throw new Error('Modèle absent : ' + nom);
  return ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
})().catch(e => { delete sessions[nom]; throw e; });
const infere = async (nom, x, dims) => { const s = await modele(nom), r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, dims) }); return r[s.outputNames[0]]; };

/* ---------- images ---------- */
const toile = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
const ctx = c => c.getContext('2d', { willReadFrequently: true });
const pixels = c => ctx(c).getImageData(0, 0, c.width, c.height);
const enBlob = (c, q = .9) => c.convertToBlob({ type: 'image/jpeg', quality: q });
function reduit(c, w, h, z = [0, 0, 1, 1]) { // réduction par moitiés successives, sans crénelage
  let s = c, [a, b, e, f] = [z[0] * c.width, z[1] * c.height, (z[2] - z[0]) * c.width, (z[3] - z[1]) * c.height];
  while (e > w * 2 && f > h * 2) { const t = toile(e / 2, f / 2); ctx(t).drawImage(s, a, b, e, f, 0, 0, t.width, t.height); s = t; a = b = 0; e = t.width; f = t.height; }
  const r = toile(w, h), x = ctx(r); x.imageSmoothingQuality = 'high'; x.drawImage(s, a, b, e, f, 0, 0, r.width, r.height); return r;
}
async function charger(blob, max = 2600) {
  const b = await createImageBitmap(blob, { imageOrientation: 'from-image' }), k = Math.min(1, max / Math.max(b.width, b.height)), c = toile(b.width * k, b.height * k), x = ctx(c);
  x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height); b.close(); return c;
}
function pivoter(c, n = 1) { // quarts de tour horaires
  for (n = (n % 4 + 4) % 4; n--;) { const r = toile(c.height, c.width), x = ctx(r); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0); c = r; }
  return c;
}
const tournerCoins = (q, n = 1) => { while (n--) { q = q.map(([x, y]) => [1 - y, x]); q = [q[3], q[0], q[1], q[2]]; } return q; };
function tournerMasque(m, n = 1) { while (n--) { const { d, W, H } = m, r = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) r[x * H + H - 1 - y] = d[y * W + x]; m = { d: r, W: H, H: W }; } return m; }
const mat = c => cv.matFromImageData(pixels(c));

/* ---------- 1. trouver le livre ---------- */
function silhouette(c, cote = 480, tours = 6) { // GrabCut : couleurs du centre contre couleurs du pourtour
  const k = cote / Math.max(c.width, c.height), p = reduit(c, c.width * k, c.height * k), W = p.width, H = p.height, O = [], M = o => (O.push(o), o), k0 = cote / 480, trou = Math.round(3 * k0) * 2 + 1;
  try {
    cv.setRNGSeed(1); // même photo, même découpage
    const l = M(new cv.Mat()), m = M(new cv.Mat(H, W, cv.CV_8U)), a = M(new cv.Mat()), b = M(new cv.Mat());
    cv.cvtColor(M(mat(p)), l, cv.COLOR_RGBA2RGB); cv.GaussianBlur(l, l, new cv.Size(0, 0), 1.2 * k0); cv.cvtColor(l, l, cv.COLOR_RGB2Lab);
    const e = Math.round(Math.min(W, H) * .06);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m.data[y * W + x] = x > W / 4 && x < W * .75 && y > H / 4 && y < H * .75 ? 1 : x < e || y < e || x >= W - e || y >= H - e ? 2 : 3;
    cv.grabCut(l, m, new cv.Rect(0, 0, 1, 1), a, b, tours, cv.GC_INIT_WITH_MASK);
    for (let i = 0; i < W * H; i++) m.data[i] &= 1;
    cv.morphologyEx(m, m, cv.MORPH_OPEN, M(cv.Mat.ones(trou, trou, cv.CV_8U)));
    const d = new Uint8Array(W * H), pile = []; // le morceau relié au centre
    for (let y = H >> 2; y < H * .75; y += 4) for (let x = W >> 2; x < W * .75; x += 4) pile.push(y * W + x);
    while (pile.length) { const i = pile.pop(); if (d[i] || !m.data[i]) continue; d[i] = 1; const x = i % W; if (x) pile.push(i - 1); if (x < W - 1) pile.push(i + 1); if (i >= W) pile.push(i - W); if (i < W * H - W) pile.push(i + W); }
    return { d, W, H };
  } finally { O.forEach(o => { try { o.delete(); } catch {} }); }
}
function bords({ d, W, H }) { // premier point du livre vu de chaque côté : haut, droite, bas, gauche
  const h = [], b = [], g = [], r = [];
  for (let x = 0; x < W; x++) { let y = 0; while (y < H && !d[y * W + x]) y++; if (y === H) continue; h.push([x, y]); y = H - 1; while (!d[y * W + x]) y--; b.push([x, y + 1]); }
  for (let y = 0; y < H; y++) { let x = 0; while (x < W && !d[y * W + x]) x++; if (x === W) continue; g.push([x, y]); x = W - 1; while (!d[y * W + x]) x--; r.push([x + 1, y]); }
  return [h, r, b, g];
}
function droite(p, axe, tol) { // RANSAC : la droite la plus soutenue ignore doigts, chaussures et carreaux
  const n = p.length; let best = -1, res = [0, 0], graine = 7; const al = () => (graine = graine * 16807 % 2147483647) / 2147483647;
  for (let t = 0; t < 700; t++) {
    const u = p[Math.floor(al() * n)], v = p[Math.floor(al() * n)], dx = v[axe] - u[axe]; if (Math.abs(dx) < n * .25) continue;
    const a = (v[1 - axe] - u[1 - axe]) / dx, b = u[1 - axe] - a * u[axe]; if (Math.abs(a) > .45) continue;
    let s = 0; for (let i = 0; i < n; i += 2) { const e = Math.abs(p[i][1 - axe] - a * p[i][axe] - b); if (e < tol) s += 1 - e / tol * .5; }
    if (s > best) { best = s; res = [a, b]; }
  }
  return { l: res, part: best * 2 / n };
}
const croise = (h, v) => { const y = (h[0] * v[1] + h[1]) / (1 - h[0] * v[0]); return [v[0] * y + v[1], y]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const aire = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
function detecter(s) {
  const { W, H } = s, B = bords(s), plein = s.d.reduce((a, b) => a + b, 0) / (W * H), echec = { sur: false, coins: [[.02, .02], [.98, .02], [.98, .98], [.02, .98]] };
  if (plein < .15 || B.some(b => b.length < 60)) return echec;
  const [h, r, b, g] = B.map((p, i) => droite(p, i % 2, Math.max(W, H) * .009)), q = [croise(h.l, g.l), croise(h.l, r.l), croise(b.l, r.l), croise(b.l, g.l)], A = aire(q) / (W * H);
  if (!(A > .15 && A < 1.15)) return echec;
  const cx = q.reduce((t, a) => t + a[0], 0) / 4, cy = q.reduce((t, a) => t + a[1], 0) / 4, borne = v => Math.min(1, Math.max(0, v));
  return { sur: Math.min(h.part, r.part, b.part, g.part) > .3 && Math.min(A, plein) / Math.max(A, plein) > .85, coins: q.map(([x, y]) => [borne((x + (cx - x) * .012) / W), borne((y + (cy - y) * .012) / H)]) };
}

// Liseré de table resté sur un côté : on compare ses couleurs à celles de la table et du livre
function rogner(c, coins) {
  const k = 480 / Math.max(c.width, c.height), p = reduit(c, c.width * k, c.height * k), W = p.width, H = p.height, d = pixels(p).data, n = 12, F = new Float32Array(n ** 3), L = new Float32Array(n ** 3), inv = inverse(homographie(coins.map(([x, y]) => [x * W, y * H])));
  const met = (T, i) => { const q = [0, 1, 2].map(j => d[i + j] / 256 * n - .5), b = q.map(Math.floor); for (let m = 0; m < 8; m++) { let w = 1, o = 0; for (let j = 0; j < 3; j++) { const e = m >> j & 1, v = Math.min(n - 1, Math.max(0, b[j] + e)); w *= e ? q[j] - b[j] : 1 - q[j] + b[j]; o = o * n + v; } T[o] += w; } };
  let nf = 0, nl = 0; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const [u, v] = appl(inv, x, y); if (u < -.012 || u > 1.012 || v < -.012 || v > 1.012) { met(F, (y * W + x) * 4); nf++; } else if (u > .1 && u < .9 && v > .1 && v < .9) { met(L, (y * W + x) * 4); nl++; } }
  if (nf < 300 || nl < 300) return coins;
  const P = homographie(coins.map(([x, y]) => [x * W, y * H])), indice = i => { const o = [0, 1, 2].reduce((o, j) => o * n + Math.min(n - 1, d[i + j] * n >> 8), 0); return Math.max(-2, Math.min(2, Math.log((F[o] / nf + 1e-4) / (L[o] / nl + 1e-4)))); };
  const marge = cote => { // préfixe le plus « table », suivi d'une zone nettement « livre »
    const v = []; for (let q = 0; q < 40; q++) { const e = (q + .5) * .0025; let t = 0; for (let j = 4; j < 116; j++) { const a = j / 120, [x, y] = appl(P, ...[[a, e], [1 - e, a], [a, 1 - e], [e, a]][cote]); if (x >= 0 && y >= 0 && x < W && y < H) t += indice(((y | 0) * W + (x | 0)) * 4); } v.push(t / 112); }
    let s = 0, m = [0, 0]; for (let q = 0; q < 30; q++) { s += v[q] - .3; if (s > m[0]) m = [s, q + 1]; }
    const n = m[1], apres = v.slice(n + 1, n + 9).reduce((a, b) => a + b, 0) / 8, dedans = v.slice(0, n).reduce((a, b) => a + b, 0) / (n || 1);
    return n && m[0] > .8 && dedans - apres > .7 ? n * .0025 + .004 : 0;
  };
  const [h, r, b, g] = [0, 1, 2, 3].map(marge), at = (u, v) => { const [x, y] = appl(P, u, v); return [x / W, y / H]; };
  return h + r + b + g ? [at(g, h), at(1 - r, h), at(1 - r, 1 - b), at(g, 1 - b)] : coins;
}
function trouver(c, cote, tours) { const s = silhouette(c, cote, tours), { sur, coins } = detecter(s); return { s, sur, coins: sur ? rogner(c, coins) : coins }; }

/* ---------- 2. redresser ---------- */
const homographie = q => {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, a = x1 - x2, b = x3 - x2, c = y1 - y2, d = y3 - y2, D = a * d - b * c, g = (sx * d - b * sy) / D, h = (a * sy - sx * c) / D;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
};
const inverse = ([a, b, c, d, e, f, g, h, i]) => [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
const appl = (m, x, y) => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };
const mesure = (c, coins) => { const q = coins.map(([x, y]) => [x * c.width, y * c.height]); return [(dist(q[0], q[1]) + dist(q[3], q[2])) / 2, (dist(q[0], q[3]) + dist(q[1], q[2])) / 2]; };
function polynome(P, deg, tours = 4, garde = .8, plancher = 0) { // moindres carrés robustes ; P = [[u, v]…], u dans 0..1
  let f = null;
  for (let t = 0; t < tours && P.length > deg + 1; t++) {
    const n = deg + 1, S = Array.from({ length: n }, () => new Array(n + 1).fill(0));
    for (const [u, e] of P) { const l = [1]; for (let i = 1; i < n; i++) l.push(l[i - 1] * u); l.push(e); for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) S[i][j] += l[i] * l[j]; }
    for (let i = 0; i < n; i++) { S[i][i] += 1e-6; const q = S[i][i]; for (let j = i; j <= n; j++) S[i][j] /= q; for (let r = 0; r < n; r++) if (r !== i) { const m = S[r][i]; for (let j = i; j <= n; j++) S[r][j] -= m * S[i][j]; } }
    f = S.map(l => l[n]); const err = P.map(([u, e]) => Math.abs(val(f, u) - e)), s = Math.max(plancher, [...err].sort((x, y) => x - y)[Math.floor((err.length - 1) * garde)]);
    P = P.filter((_, i) => err[i] <= s);
  }
  return f;
}
const val = (f, u) => { let s = 0; for (let i = f.length; i--;) s = s * u + f[i]; return s; };
const N = 32;
function courbure(s, coins, taille) { // le papier bombe : écart des bords haut et bas à la droite, page par page
  const [h, , b] = bords(s), inv = inverse(homographie(coins.map(([x, y]) => [x * s.W, y * s.H]))), volets = taille[0] / taille[1] > 1.2 ? 2 : 1;
  return [[h, 0], [b, 1]].map(([pts, v0]) => {
    const p = pts.map(([x, y]) => appl(inv, x, y)).filter(([u, v]) => u > .01 && u < .99 && Math.abs(v - v0) < .075).map(([u, v]) => [u, v - v0]), out = new Array(N + 1).fill(0);
    for (let k = 0; k < volets; k++) {
      const P = p.filter(([u]) => u >= k / volets && u <= (k + 1) / volets).map(([u, e]) => [u * volets - k, e]); if (P.length < 40) continue;
      const f = polynome(P, 3, 5, .8, .004); for (let i = Math.ceil(k / volets * N); i <= (k + 1) / volets * N; i++) out[i] = Math.max(-.07, Math.min(.07, val(f, i / N * volets - k)));
    }
    return out.map(v => v + (v0 ? -.004 : .004));
  });
}
function redresser(c, coins, courbe) {
  let [w, h] = mesure(c, coins); const k = Math.min(1, 2200 / Math.max(w, h)); w = Math.max(20, Math.round(w * k)); h = Math.max(20, Math.round(h * k));
  const P = homographie(coins.map(([x, y]) => [x * c.width, y * c.height])), s = mat(c), d = new cv.Mat(), mx = new cv.Mat(h, w, cv.CV_32F), my = new cv.Mat(h, w, cv.CV_32F), r = toile(w, h);
  try {
    const X = mx.data32F, Y = my.data32F, lit = (t, u) => { const i = Math.min(N - 1, Math.floor(u * N)), f = u * N - i; return t[i] * (1 - f) + t[i + 1] * f; };
    for (let x = 0; x < w; x++) {
      const u = (x + .5) / w, a = courbe ? lit(courbe[0], u) : 0, b = 1 + (courbe ? lit(courbe[1], u) : 0);
      for (let y = 0; y < h; y++) { const [px, py] = appl(P, u, a + (b - a) * (y + .5) / h); X[y * w + x] = px - .5; Y[y * w + x] = py - .5; }
    }
    cv.remap(s, d, mx, my, cv.INTER_CUBIC, cv.BORDER_REPLICATE, new cv.Scalar());
    const I = new ImageData(new Uint8ClampedArray(d.data), w, h); nettoyer(I); ctx(r).putImageData(I, 0, 0);
  } finally { [s, d, mx, my].forEach(o => o.delete()); }
  return r;
}
function nettoyer({ data: d, width: W, height: H }) { // balance des blancs, ombre portée, contraste : aucun pixel inventé
  const G = 24, cases = [], hist = [0, 1, 2].map(() => new Uint32Array(256)); let n = 0;
  for (let y = 0; y < H; y += 3) for (let q = 0; q < W; q += 3) { const i = (y * W + q) * 4; for (let j = 0; j < 3; j++) hist[j][d[i + j]]++; n++; }
  const pc = (h, f) => { let s = 0; for (let v = 0; v < 256; v++) if ((s += h[v]) >= n * f) return v; return 255; };
  const blanc = hist.map(h => Math.max(pc(h, .985), 170)), noir = hist.map(h => Math.min(pc(h, .003), 30) * .5);
  for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) { // cases de papier nu
    const v = [[], [], []];
    for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) { const i = (Math.floor((gy + (a + .5) / 8) * H / G) * W + Math.floor((gx + (b + .5) / 8) * W / G)) * 4; for (let j = 0; j < 3; j++) v[j].push(d[i + j]); }
    v.forEach(a => a.sort((p, q) => p - q)); const r = v.map((a, j) => a[40] / blanc[j]);
    if (Math.min(...r) > .6 && Math.max(...r) - Math.min(...r) < .07 && v.every(a => a[56] - a[16] < 12)) cases.push([(gx + .5) / G * 2 - 1, (gy + .5) / G * 2 - 1, (r[0] + r[1] + r[2]) / 3]);
  }
  let f = [1, 0, 0]; const etale = k => Math.max(...cases.map(v => v[k])) - Math.min(...cases.map(v => v[k])) > 1;
  if (cases.length > G * G * .1 && etale(0) && etale(1)) { // champ d'éclairage a + bx + cy
    let pts = cases;
    for (let t = 0; t < 3 && pts.length >= 20; t++) {
      const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      for (const [u, v, z] of pts) { const l = [1, u, v, z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) A[i][j] += l[i] * l[j]; }
      for (let i = 0; i < 3; i++) { const p = A[i][i] || 1e-9; for (let j = i; j < 4; j++) A[i][j] /= p; for (let k = 0; k < 3; k++) if (k !== i) { const g = A[k][i]; for (let j = i; j < 4; j++) A[k][j] -= g * A[i][j]; } }
      f = A.map(l => l[3]); pts = cases.filter(([u, v, z]) => Math.abs(f[0] + f[1] * u + f[2] * v - z) < .06);
    }
  }
  const g = blanc.map((b, j) => 250 / (b - noir[j]));
  for (let y = 0; y < H; y++) { const fy = f[0] + f[2] * (y / H * 2 - 1); for (let q = 0; q < W; q++) { const i = (y * W + q) * 4, e = 1 / Math.min(1.15, Math.max(.55, fy + f[1] * (q / W * 2 - 1))); for (let j = 0; j < 3; j++) d[i + j] = (d[i + j] * e - noir[j]) * g[j]; } }
}

/* ---------- 3. lire (PP-OCR : lignes repérées par la v5, lues par la v6) ---------- */
let alphabet; const lettresP = () => alphabet ??= fetch(OUTILS + 'lettres-v6.txt').then(r => r.text()).then(t => ['', ...t.replace(/\r/g, '').replace(/\n+$/, '').split('\n'), ' ']);
const lettres = s => (s.match(/\p{L}/gu) || []).length;
async function zonesTexte(c, cote = 1280) { // lignes de texte, chacune avec sa courbe
  const k = cote / Math.max(c.width, c.height), W = Math.max(32, Math.round(c.width * k / 32) * 32), H = Math.max(32, Math.round(c.height * k / 32) * 32), d = pixels(reduit(c, W, H)).data, n = W * H, x = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { x[i] = (d[i * 4 + 2] / 255 - .485) / .229; x[n + i] = (d[i * 4 + 1] / 255 - .456) / .224; x[2 * n + i] = (d[i * 4] / 255 - .406) / .225; }
  const p = (await infere('texte-zones', x, [1, 3, H, W])).data, out = [], sx = c.width / W, sy = c.height / H;
  const ilots = (seuil, dans) => { // composantes connexes de la carte de texte
    const vu = new Uint8Array(n), R = [], garde = i => !vu[i] && p[i] > seuil;
    for (const i0 of dans || p.keys()) {
      if (!garde(i0)) continue; const pile = [i0], px = [], haut = new Map(), bas = new Map(); let s = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; vu[i0] = 1;
      while (pile.length) {
        const i = pile.pop(), X = i % W, Y = (i - X) / W; px.push(i); s += p[i]; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
        if (!(haut.get(X) <= Y)) haut.set(X, Y); if (!(bas.get(X) >= Y)) bas.set(X, Y);
        for (const j of [X ? i - 1 : -1, X < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && garde(j)) { vu[j] = 1; pile.push(j); }
      }
      if (px.length < 14 || s / px.length < .55) continue;
      const xs = [...haut.keys()].sort((u, v) => u - v).filter(X => bas.get(X) > haut.get(X)), e = xs.map(X => bas.get(X) - haut.get(X) + 1).sort((u, v) => u - v);
      R.push({ px, haut, bas, xs, ep: e[e.length >> 1] || 0, epMax: e[Math.floor(e.length * .9)] || 0, a: px.length, x0, x1, y0, y1, seuil });
    }
    return R;
  };
  let I = ilots(.3); const longs = I.filter(l => l.x1 - l.x0 > l.ep * 5).map(l => l.ep).sort((a, b) => a - b), ref = longs[Math.floor(longs.length * .35)] || 0;
  I = I.flatMap(l => { // deux lignes collées : on remonte le seuil jusqu'à les séparer
    if (!ref || l.epMax < ref * 1.5 || l.x1 - l.x0 < l.ep * 3) return [l];
    for (const t of [.5, .65, .8, .9]) { const r = ilots(t, l.px); if (r.length > 1 && r.every(q => q.epMax < ref * 1.5)) return r; }
    return [l];
  });
  // Morceaux d'une même ligne (mot isolé, « ! » détaché) : on les recolle
  const bout = (l, X) => { const q = l.xs.filter(x => Math.abs(x - X) < l.ep * 3); return q.length ? q.reduce((s, x) => s + (l.haut.get(x) + l.bas.get(x)) / 2, 0) / q.length : NaN; };
  I = I.filter(l => l.xs.length > 1).sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < I.length; i++) for (let j = i + 1; j < I.length; j++) {
    const a = I[i], b = I[j], e = Math.max(a.ep, b.ep), trou = b.x0 - a.x1;
    if (trou < -e || trou > e * 1.7 || Math.min(a.ep, b.ep) < e * .45 || Math.abs(bout(a, a.x1) - bout(b, b.x0)) > e * .55) continue;
    for (const x of b.xs) { a.haut.set(x, Math.min(b.haut.get(x), a.haut.get(x) ?? 1e9)); a.bas.set(x, Math.max(b.bas.get(x), a.bas.get(x) ?? -1)); }
    a.xs = [...new Set([...a.xs, ...b.xs])].sort((u, v) => u - v); if (b.a > a.a) { a.ep = b.ep; a.seuil = b.seuil; } a.a += b.a; a.x1 = Math.max(a.x1, b.x1); a.y0 = Math.min(a.y0, b.y0); a.y1 = Math.max(a.y1, b.y1); I.splice(j, 1); j = i;
  }
  I = I.filter(l => l.a >= 40);
  for (const { xs, haut, bas, ep, a, x0, x1, y0, y1, seuil } of I) {
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, l = { debout: bh > bw * 1.8, aire: a, boite: [x0 * sx, y0 * sy, (x1 + 1) * sx, (y1 + 1) * sy] };
    if (bh >= 4 && xs.length >= 4) {
      const A = xs[0] + .5, B = xs.at(-1) + .5;
      l.f = polynome(xs.map(X => [(X + .5 - A) / Math.max(1, B - A), (haut.get(X) + bas.get(X)) / 2 + .5]), bw > 12 * ep ? 3 : bw > 3 * ep ? 1 : 0, 3, .85, 1).map(v => v * sy);
      const e = ep * bw / (2 * (ep + bw)) * 1.6 + (seuil > .3 ? (ref - ep) / 2 : 0); // la carte du modèle est rétrécie : on la redilate
      Object.assign(l, { a: A * sx, b: B * sx, x0: (A - e) * sx, x1: (B + e) * sx, h: (ep + 2 * e) * sy }); l.y = val(l.f, .5);
    }
    out.push(l);
  }
  return out;
}
const axe = (l, X) => { const t = (X - l.a) / Math.max(1, l.b - l.a), c = Math.min(1, Math.max(0, t)), e = .02; return val(l.f, c) + (t === c ? 0 : (t - c) * (val(l.f, c < .5 ? e : 1) - val(l.f, c < .5 ? 0 : 1 - e)) / e); };
async function lireLigne(I, l, gauche, droite) { // déroule la ligne le long de sa courbe, puis la lit
  const K = await lettresP(), k = 48 / l.h, x0 = l.x0 - l.h * gauche, n = Math.max(48, Math.round((l.x1 + l.h * droite - x0) * k)), x = new Float32Array(n * 48 * 3), { data: d, width: W, height: H } = I;
  for (let i = 0; i < n; i++) {
    const X = x0 + (i + .5) / k, Y = axe(l, X), dy = (axe(l, X + 2) - axe(l, X - 2)) / 4, q = Math.hypot(1, dy);
    for (let j = 0; j < 48; j++) {
      const v = (j - 23.5) / k, fx = Math.min(W - 1.001, Math.max(0, X - v * dy / q - .5)), fy = Math.min(H - 1.001, Math.max(0, Y + v / q - .5)), ix = fx | 0, iy = fy | 0, u = fx - ix, w = fy - iy, o = (iy * W + ix) * 4, r = j * n + i;
      for (let ch = 0; ch < 3; ch++) { const g = 2 - ch; x[ch * n * 48 + r] = ((d[o + g] * (1 - u) + d[o + 4 + g] * u) * (1 - w) + (d[o + W * 4 + g] * (1 - u) + d[o + W * 4 + 4 + g] * u) * w) / 127.5 - 1; }
    }
  }
  const y = await infere('texte-lecture-v6', x, [1, 3, 48, n]), [, T, C] = y.dims, D = y.data; let t = '', s = 0, m = 0, av = 0;
  for (let i = 0; i < T; i++) { let b = 0, p = -1; for (let j = 0; j < C; j++) if (D[i * C + j] > p) { p = D[i * C + j]; b = j; } if (b && b !== av) { t += K[b] ?? ''; s += p; m++; } av = b; }
  t = t.trim().replace(/\s+[^\p{P}àyôÀÔ\d]$/u, ''); // lettre isolée en bout de ligne : du décor
  return { t, conf: m ? s / m : 0 };
}
// Deux lectures avec des marges différentes : un tiret ou un « ! » vu par l'une complète l'autre
function choisir(a, b, D) {
  if (a.t === b.t) return a;
  const A = a.t, B = b.t; let m = 0, ia = 0, ib = 0, av = new Uint16Array(B.length + 1); // plus long passage commun
  for (let i = 1; i <= A.length; i++) { const l = new Uint16Array(B.length + 1); for (let j = 1; j <= B.length; j++) if (A[i - 1] === B[j - 1] && (l[j] = av[j - 1] + 1) > m) { m = l[j]; ia = i; ib = j; } av = l; }
  const sur = a.conf >= b.conf ? a : b; if (m < Math.min(A.length, B.length) * .5 || m < 3) return sur;
  const bon = s => s.split(' ').every(w => !lettres(w) || /^[àyôÀ]$/.test(w) || D.has(nu(w))), pire = Math.min(a.conf, b.conf);
  const mieux = (x, y, coeur, avant) => { if (x === y) return x; const entier = v => { const w = avant ? v + coeur : coeur + v, t = w.split(' '); return (avant ? t.slice(0, v.split(' ').length) : t.slice(-v.split(' ').length)).join(' '); }, bx = bon(entier(x)), by = bon(entier(y)); return bx !== by ? (bx ? x : y) : pire > .8 && bx && x.length !== y.length ? (x.length > y.length ? x : y) : sur === a ? x : y; };
  const c = A.slice(ia - m, ia);
  return { t: (mieux(A.slice(0, ia - m), B.slice(0, ib - m), c, true) + c + mieux(A.slice(ia), B.slice(ib), c, false)).trim(), conf: sur.conf };
}
// Grandes lettres : on lit dans une version réduite pour éviter le crénelage
async function lireLignes(c, L, fin) { // fin : une ligne douteuse est relue avec d'autres marges
  const niveaux = {}, at = n => niveaux[n] ??= pixels(n ? reduit(c, c.width / 2 ** n, c.height / 2 ** n) : c), D = fin && await mots();
  const doute = a => a.conf < .985 || a.t.split(' ').some(m => lettres(m) > 1 && !D.has(nu(m)));
  for (const l of L) {
    const n = Math.max(0, Math.floor(Math.log2(l.h / 48))), k = 2 ** n, q = n ? { ...l, a: l.a / k, b: l.b / k, x0: l.x0 / k, x1: l.x1 / k, h: l.h / k, f: l.f.map(v => v / k) } : l, a = await lireLigne(at(n), q, .55, .85);
    Object.assign(l, fin && doute(a) ? choisir(a, await lireLigne(at(n), q, .35, .3), D) : a);
  }
  return L;
}
async function orienter(plat, indice) { // sens où le texte se lit ; renvoie des quarts de tour horaires
  const score = async (t, Z) => { const c = pivoter(plat, t), L = (Z || await zonesTexte(c, 960)).filter(l => l.f && !l.debout).sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)).slice(0, 4); await lireLignes(c, L); return L.reduce((s, l) => s + (l.conf > .75 ? lettres(l.t) * l.conf : 0), 0); };
  const Z = await zonesTexte(plat, 960), debout = Z.filter(l => l.debout).reduce((s, l) => s + l.aire, 0), couche = Z.filter(l => !l.debout && l.boite[2] - l.boite[0] > (l.boite[3] - l.boite[1]) * 1.8).reduce((s, l) => s + l.aire, 0);
  const travers = plat.width / plat.height < .72, cote = [1, 3].includes(indice) ? [indice, 4 - indice] : [3, 1], essais = debout > couche ? [...cote, 0, 2] : [0, 2, ...cote];
  let mieux = [travers ? cote[0] : 0, 12];
  for (const t of essais) { const s = await score(t, t ? null : Z); if (s > mieux[1]) mieux = [t, s]; if (s > 45) break; }
  return mieux[0];
}
async function lireTexte(c, g) {
  const D = await mots(); let L = (await lireLignes(c, (await zonesTexte(c)).filter(l => l.f && !l.debout), true)).filter(l => (l.conf > .82 && lettres(l.t) >= 2) || (l.conf > .7 && lettres(l.t) >= 12));
  for (const l of L) { l.cote = g && (l.x0 + l.x1) / 2 > g * c.width ? 1 : 0; l.g = l.x0; l.t = l.t.split(' ').map(m => corriger(m, D)).join(' '); }
  // Une ligne interrompue par le dessin : morceaux remis bout à bout
  const rangees = [];
  for (const l of L.sort((a, b) => a.x0 - b.x0)) {
    const r = rangees.find(r => { const p = r.at(-1), h = Math.max(p.h, l.h); return p.cote === l.cote && l.x0 > p.x1 - h && l.x0 - p.x1 < h * 8 && Math.min(p.h, l.h) > h * .6 && Math.abs(axe(p, p.x1) - axe(l, l.x0)) < h * .55; });
    if (r) r.push(l); else rangees.push([l]);
  }
  const lignes = rangees.map(r => r.length < 2 ? r[0] : { ...r[0], x1: r.at(-1).x1, t: r.map(l => l.t).join(' '), conf: Math.min(...r.map(l => l.conf)) }), blocs = [];
  for (const l of lignes.sort((a, b) => a.y - b.y)) { // pavés : lignes proches, de même corps
    const b = blocs.find(b => { const p = b.at(-1); return p.cote === l.cote && l.y - p.y < Math.max(l.h, p.h) * 2.6 && l.x0 < p.x1 && l.x1 > p.x0 && Math.max(l.h, p.h) / Math.min(l.h, p.h) < 1.8; });
    if (b) b.push(l); else blocs.push([l]);
  }
  blocs.sort((a, b) => a[0].cote - b[0].cote || a[0].y - b[0].y);
  // Enseigne, logo, étiquette dans le dessin : petit pavé isolé sans mot français
  const nb = b => b.reduce((s, l) => s + lettres(l.t), 0), total = blocs.reduce((s, b) => s + nb(b), 0), B = blocs.filter(b => nb(b) > total * .15 || total < 40 || b.some(l => l.t.split(' ').some(m => D.has(nu(m)))));
  return { lignes: L.map(l => { const ys = [0, .5, 1].map(t => val(l.f, t)); return [l.x0 / c.width, (Math.min(...ys) - l.h * .6) / c.height, l.x1 / c.width, (Math.max(...ys) + l.h * .6) / c.height, l.h / c.height]; }), brut: L.map(l => ({ t: l.t, h: l.h, conf: l.conf, y: l.y })), texte: B.map(paragraphes).join('\n') };
}
function paragraphes(L) {
  const x0 = Math.min(...L.map(l => l.x0)), x1 = Math.max(...L.map(l => l.x1)), pas = L.slice(1).map((l, i) => l.y - L[i].y).sort((a, b) => a - b), med = pas[pas.length >> 1] || 0; let s = '';
  L.forEach((l, i) => {
    const p = L[i - 1], t = l.t.replace(/^[-—–•]\s*/, '– ');
    s += (p ? /^– /.test(t) || l.y - p.y > med * 1.45 || (/^[«"]?\p{Lu}/u.test(t) && p.x1 < x1 - (x1 - x0) * .04) ? '\u0001' : '\n' : '') + t;
  });
  return s.split('\u0001').map(typo).join('\n');
}
function typo(s) {
  const n = '\u00a0';
  return s.replace(/(\p{L})-\n(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim().replace(/['‘’]+/g, '’').replace(/ ?[.…]{2,}|_/g, '…').replace(/<<|“/g, '«').replace(/>>|”/g, '»')
    .replace(/« ?/g, '«' + n).replace(/ ?»/g, n + '»').replace(/ ?([?!;:])/g, n + '$1').replace(/([?!])\u00a0([?!])/g, '$1$2').replace(/([,;])(?=\p{L})/gu, '$1 ');
}
let motsP; const mots = () => motsP ??= fetch(OUTILS + 'mots.txt.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text()).then(t => new Set(t.split('\n'))).catch(() => { motsP = null; return new Set(); });
const nu = s => s.toLowerCase().replace(/œ/g, 'oe').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/^(?:[cdjlmnst]|qu|jusqu|lorsqu|puisqu)['’]/, '');
function corriger(m, D) { // « coeur », « ceur », « cæur » -> « cœur » ; ligatures ff, ffl, ll lues comme une seule lettre : « sifle » -> « siffle »
  m = m.replace(/oe(?=[ui])/gi, c => c[0] === 'o' ? 'œ' : 'Œ'); const n = nu(m); if (!D.size || D.has(n)) return m;
  const oe = m.replace(/[œæ]?e(?=u)|æ/i, c => c === c.toLowerCase() ? 'œ' : 'Œ'); if (D.has(nu(oe))) return oe;
  if (n.length < 4 || !/^\p{Ll}/u.test(m) || !/[fl]/.test(n) || n.includes('-')) return m;
  const R = new Set(); for (let i = 0; i < m.length; i++) if (/[fl]/.test(m[i])) { const v = m.slice(0, i) + m[i] + m.slice(i); if (D.has(nu(v))) R.add(v); }
  return R.size === 1 ? [...R][0] : m;
}

/* ---------- 4. cadrer pour le téléphone ---------- */
const VIVANTS = new Set([0, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 77]), IGNORES = new Set([56, 57, 59, 60, 62, 63, 73, 74]); // classes COCO
async function personnages(c, z) { // YOLOX sur une page
  const S = 640, w = (z[2] - z[0]) * c.width, h = (z[3] - z[1]) * c.height, r = S / Math.max(w, h), t = toile(S, S), x = ctx(t); x.fillStyle = 'rgb(114,114,114)'; x.fillRect(0, 0, S, S);
  const p = reduit(c, w * r, h * r, z); x.drawImage(p, 0, 0);
  const d = pixels(t).data, n = S * S, X = new Float32Array(n * 3); for (let i = 0; i < n; i++) { X[i] = d[i * 4 + 2]; X[n + i] = d[i * 4 + 1]; X[2 * n + i] = d[i * 4]; }
  const y = (await infere('personnages', X, [1, 3, S, S])).data, B = []; let i = 0;
  for (const q of [8, 16, 32]) for (let gy = 0; gy < S / q; gy++) for (let gx = 0; gx < S / q; gx++, i++) {
    const o = i * 85, ob = y[o + 4]; if (ob < .1) continue; let k = 0, m = 0; for (let j = 0; j < 80; j++) if (y[o + 5 + j] > m) { m = y[o + 5 + j]; k = j; }
    const v = ob * m; if (v < .15 || IGNORES.has(k) || (!VIVANTS.has(k) && v < .3)) continue;
    const cx = (y[o] + gx) * q / r, cy = (y[o + 1] + gy) * q / r, bw = Math.exp(y[o + 2]) * q / r, bh = Math.exp(y[o + 3]) * q / r;
    B.push({ v, k, b: [Math.max(0, cx - bw / 2) / w, Math.max(0, cy - bh / 2) / h, Math.min(1, (cx + bw / 2) / w), Math.min(1, (cy + bh / 2) / h)] });
  }
  const S2 = b => (b[2] - b[0]) * (b[3] - b[1]), R = [];
  for (const o of B.sort((a, b) => b.v - a.v)) { const s = S2(o.b); if (s > .8 || R.some(({ b }) => { const i = Math.max(0, Math.min(b[2], o.b[2]) - Math.max(b[0], o.b[0])) * Math.max(0, Math.min(b[3], o.b[3]) - Math.max(b[1], o.b[1])); return i / (S2(b) + s - i) > .5; })) continue; R.push(o); }
  return R.map(o => ({ b: o.b, p: o.v * (VIVANTS.has(o.k) ? 1 : .4) * Math.max(.12, S2(o.b)) ** .35 }));
}
async function interet(c, z, T) { // U²-Net : ce qui ressort, texte effacé
  const S = 320, p = reduit(c, S, S, z), d = pixels(p).data, n = S * S, X = new Float32Array(n * 3); let mx = 1; for (let i = 0; i < d.length; i++) if (i % 4 < 3 && d[i] > mx) mx = d[i];
  for (let i = 0; i < n; i++) { X[i] = (d[i * 4] / mx - .485) / .229; X[n + i] = (d[i * 4 + 1] / mx - .456) / .224; X[2 * n + i] = (d[i * 4 + 2] / mx - .406) / .225; }
  const y = (await infere('sujet', X, [1, 3, S, S])).data; let a = 1e9, b = -1e9; for (let i = 0; i < n; i++) { if (y[i] < a) a = y[i]; if (y[i] > b) b = y[i]; }
  const m = Float32Array.from(y.subarray(0, n), v => (v - a) / (b - a + 1e-6));
  for (const t of T) for (let q = Math.max(0, Math.floor((t[1] - .02) * S)); q < Math.min(S, (t[3] + .02) * S); q++) m.fill(0, q * S + Math.max(0, Math.floor((t[0] - .02) * S)), q * S + Math.max(0, Math.min(S, Math.ceil((t[2] + .02) * S))));
  const I = new Float32Array((S + 1) * (S + 1)); for (let q = 0; q < S; q++) { let l = 0; for (let x = 0; x < S; x++) { l += m[q * S + x]; I[(q + 1) * (S + 1) + x + 1] = I[q * (S + 1) + x + 1] + l; } }
  const at = (x, q) => I[Math.round(q * S) * (S + 1) + Math.round(x * S)], tot = at(1, 1) + 1e-6; return (x0, y0, x1, y1) => (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / tot;
}
function pliure(c) { // colonne centrale où un trait vertical continu traverse la page
  const W = 480, H = Math.round(480 * c.height / c.width), d = pixels(reduit(c, W, H)).data, lum = i => d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; let m = [0, .5];
  const S = []; for (let x = Math.round(W * .44); x <= W * .56; x++) { const v = []; for (let y = 4; y < H - 4; y++) v.push(Math.abs(lum((y * W + x + 1) * 4) - lum((y * W + x - 1) * 4))); v.sort((a, b) => a - b); const s = v[Math.floor(v.length * .4)] * Math.exp(-(((x + .5) / W - .5) ** 2) / .0012); S.push(s); if (s > m[0]) m = [s, (x + .5) / W]; }
  S.sort((a, b) => a - b); return m[0] > S[S.length >> 1] * 1.8 + 1 ? m[1] : .5;
}
const cleP = z => 'p' + z;
// Meilleur cadre d'une page : personnages entiers, aucun texte, format proche du carré
async function cadrer(c, z, T, serre = 1) { // serre < 1 : plan rapproché
  const W = (z[2] - z[0]) * c.width / ((z[3] - z[1]) * c.height), loc = b => [(b[0] - z[0]) / (z[2] - z[0]), (b[1] - z[1]) / (z[3] - z[1]), (b[2] - z[0]) / (z[2] - z[0]), (b[3] - z[1]) / (z[3] - z[1])];
  const t = T.map(loc).filter(b => b[2] > 0 && b[0] < 1).map(b => [b[0] - .012, b[1], b[2] + .012, b[3]]), O = await (T[cleP(z)] ??= personnages(c, z)), poids = O.reduce((s, o) => s + o.p, 0), sai = poids > .3 ? () => 0 : await interet(c, z, t);
  let m = { note: -9 };
  for (const f of [1, .85, 1.25, 1.5, 1.9]) for (let i = 0; i < 31; i++) {
    let cw = (.4 + .6 * i / 30) * Math.min(W, f) * serre, ch = cw / f; if (ch > 1) { continue; }
    if (Math.min(cw, ch) < .28 * serre) continue;
    const pas = .0125;
    for (let X = 0; X <= W - cw + 1e-6; X += pas) for (let Y = 0; Y <= 1 - ch + 1e-6; Y += pas) {
      const a = X / W, b = Y, e = (X + cw) / W, g = Y + ch; if (t.some(q => q[2] > a && q[0] < e && q[3] > b && q[1] < g)) continue;
      let s = .25 * sai(a, b, Math.min(1, e), Math.min(1, g)) + .55 * Math.min(1, cw * ch / ((Math.min(1, W) * serre) ** 2)) - .35 * Math.abs(Math.log(f)), vus = 0;
      for (const o of O) { const v = Math.max(0, Math.min(e, o.b[2]) - Math.max(a, o.b[0])) * Math.max(0, Math.min(g, o.b[3]) - Math.max(b, o.b[1])) / ((o.b[2] - o.b[0]) * (o.b[3] - o.b[1])), q = o.p / (poids + .15); s += q * (v > .985 ? 1 : v < .03 ? 0 : v < .5 ? -.3 : (v - .5) * 2.4 - .3); if (v > .7) vus += o.p; }
      if (s > m.note) m = { note: s, vus, z: [z[0] + a * (z[2] - z[0]), z[1] + b * (z[3] - z[1]), z[0] + e * (z[2] - z[0]), z[1] + g * (z[3] - z[1])] };
    }
  }
  return m;
}
async function vuesDe(c, r, g, rang) {
  const M = .012, X = .03, T = r.lignes, mots = r.texte.split(/\s+/).length;
  if (!rang) return [[0, 0, 1, 1]];
  // Texte très long, une seule bonne image : un second écran en plan rapproché
  const rapproche = async (m, z) => { if (mots < 85 || !m.z) return [m.z || [0, 0, 1, 1]]; const p = await cadrer(c, z, T, .66); return p.z && p.vus > .2 ? [m.z, p.z] : [m.z]; };
  if (!g) { const z = [X, M, 1 - X, 1 - M]; return rapproche(await cadrer(c, z, T), z); }
  const za = [X, M, g - .009, 1 - M], zb = [g + .011, M, 1 - X, 1 - M], a = await cadrer(c, za, T), b = await cadrer(c, zb, T), n = m => m.z ? m.note * .4 + m.vus * 2 + (m.z[2] - m.z[0]) * .6 : -1;
  const [un, deux] = n(a) >= n(b) ? [a, b] : [b, a]; if (!un.z) return [[0, 0, 1, 1]];
  // Deuxième page parlante et assez de texte pour deux écrans : les deux, dans l'ordre du livre
  if (deux.z && mots >= 16 && deux.vus > .18 && deux.z[2] - deux.z[0] > .24) return [a.z, b.z];
  return rapproche(un, un === a ? za : zb);
}

/* ---------- échanges avec l'app ---------- */
const decouper = (c, z, max = 1500) => { const w = (z[2] - z[0]) * c.width, h = (z[3] - z[1]) * c.height, k = Math.min(1, max / Math.max(w, h)); return reduit(c, w * k, h * k, z); };
async function composer(plat, rang) { // lecture + cadrage d'une page redressée
  const g = plat.width / plat.height > 1.2 ? pliure(plat) : 0, r = await lireTexte(plat, g); let texte = r.texte;
  // Couverture et page de titre : l'image seule
  const titre = !rang || (rang === 1 && !g && r.brut.length && texte.split(/\s+/).length < 25 && Math.max(...r.brut.map(l => l.h)) > 1.9 * Math.min(...r.brut.map(l => l.h))); if (titre) texte = '';
  const zones = titre ? [[0, 0, 1, 1]] : await vuesDe(plat, r, g, rang);
  return { texte, lu: r.brut, pliure: g, vues: await Promise.all(zones.map(async zone => ({ zone, image: await enBlob(decouper(plat, zone)) }))) };
}
const MODELES = ['texte-zones', 'texte-lecture-v6', 'personnages', 'sujet'];
const actions = {
  async pret() { await preparer(); await Promise.all([...MODELES.map(modele), lettresP(), mots()]); },
  async page({ photo, rang, indice }) {
    await preparer(); const T = [performance.now()], top = () => T.push(performance.now());
    let c = await charger(photo), { s, sur, coins } = trouver(c); top();
    const sens = await orienter(redresser(c, coins), indice); c = pivoter(c, sens); coins = tournerCoins(coins, sens); s = tournerMasque(s, sens); top();
    const courbe = sur ? courbure(s, coins, mesure(c, coins)) : null, plat = redresser(c, coins, courbe); top();
    const r = await composer(plat, rang); top();
    return { ...r, sur, sens, coins, courbe, source: await enBlob(c), plat: await enBlob(plat), temps: T.slice(1).map((t, i) => Math.round(t - T[i])) };
  },
  // Le même contour que « page », pour le montrer avant ; côté et tours réduits : réponse rapide sous la caméra
  async contour({ photo, cote, tours }) { await preparer(); const { sur, coins } = trouver(await charger(photo), cote, tours); photo.close?.(); return { sur, coins }; },
  async plat({ photo, coins, courbe }) { await preparer(); return enBlob(redresser(await charger(photo), coins, courbe), .95); },
  async relire({ photo, coins, courbe, rang }) { await preparer(); return composer(redresser(await charger(photo), coins, courbe), rang); },
};
let suite = Promise.resolve();
self.onmessage = ({ data: { n, action, ...o } }) => { suite = suite.then(async () => { try { postMessage({ n, r: await actions[action](o) }); } catch (e) { console.error(e); postMessage({ n, erreur: String(e?.message || e) }); } }); };
