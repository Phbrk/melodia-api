// Lecture d'une partition imprimée (clé de sol, clé de fa) à partir d'une image en niveaux de gris.
// Méthode classique, sans modèle ni serveur : portées, têtes de notes, altérations.
// Appelée d'habitude par `readSheetPhoto` (sheet-photo.js), à l'écart de l'écran. Entrée : {data: Uint8 (0 noir, 255 blanc), w, h}. Aucune dépendance au navigateur.

import { barTicks } from './figures.js';

const SP = 16; // interligne visé après mise à l'échelle, en pixels

/** Réduction par moyenne de surface, agrandissement bilinéaire. */
export function resize({ data, w, h }, k) {
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k)), out = new Uint8Array(W * H);
  const n = Math.max(1, Math.round(1 / k));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const sx = Math.min(w - 1.001, Math.max(0, (x + (i + .5) / n) / k - .5)), sy = Math.min(h - 1.001, Math.max(0, (y + (j + .5) / n) / k - .5));
      const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0, p = y0 * w + x0;
      const x1 = x0 + 1 < w ? 1 : 0, y1 = y0 + 1 < h ? w : 0;
      sum += (data[p] * (1 - fx) + data[p + x1] * fx) * (1 - fy) + (data[p + y1] * (1 - fx) + data[p + y1 + x1] * fx) * fy;
    }
    out[y * W + x] = sum / (n * n);
  }
  return { data: out, w: W, h: H };
}

export function rotate({ data, w, h }, angle) {
  const out = new Uint8Array(w * h).fill(255), c = Math.cos(angle), s = Math.sin(angle), cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = c * (x - cx) - s * (y - cy) + cx, sy = s * (x - cx) + c * (y - cy) + cy, x0 = Math.floor(sx), y0 = Math.floor(sy);
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) continue;
    const fx = sx - x0, fy = sy - y0, p = y0 * w + x0;
    out[y * w + x] = (data[p] * (1 - fx) + data[p + 1] * fx) * (1 - fy) + (data[p + w] * (1 - fx) + data[p + w + 1] * fx) * fy;
  }
  return { data: out, w, h };
}

/**
 * Seuil local : un pixel est noir s'il est nettement plus sombre que son voisinage,
 * par rapport à l'encre de cette image (une photo grise a une encre pâle).
 */
function binarize({ data, w, h }, radius, mend = 0, level = .3) {
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) { row += data[y * w + x]; sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row; }
  }
  const dark = new Uint8Array(w * h), hist = new Uint32Array(256);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1);
      const mean = (sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      const d = Math.max(0, Math.min(255, (mean - data[y * w + x]) / Math.max(mean, 1) * 255));
      dark[y * w + x] = d; hist[d | 0]++;
    }
  }
  let left = w * h * .01, ink = 255;
  while (ink > 1 && (left -= hist[ink]) > 0) ink--;
  const t = Math.max(level < .2 ? 7 : 12, ink * level), bin = dark.map(d => d > t ? 1 : 0);
  if (!mend) return bin;
  // Hampes fines : un petit trou se comble si le pixel reste un peu sombre et que le trait continue dessus et dessous.
  const out = bin.slice(), faint = Math.max(6, t * .4);
  for (let x = 1; x < w - 1; x++) for (let y = 1, last = -99, col = x; y < h - 1; y++) {
    if (!bin[y * w + x]) continue;
    const gap = y - last - 1;
    if (gap > 0 && gap <= mend) {
      let ok = true;
      for (let v = last + 1; v < y && ok; v++) ok = Math.max(dark[v * w + col - 1], dark[v * w + col], dark[v * w + col + 1]) > faint;
      if (ok) for (let v = last + 1; v < y; v++) out[v * w + col] = 1;
    }
    last = y;
  }
  return out;
}

/** Traits pâles de moins d'un pixel sur l'image d'origine : plus sombres que ce qui les borde des deux côtés. Un filigrane, plus large, n'en est pas un. */
function addFaint({ data, w, h }, bin) {
  const out = bin.slice(), r = Math.round(SP * .45);
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    const p = y * w + x, least = data[p] + 18;
    if (data[p - r] > least && data[p + r] > least || data[p - r * w] > least && data[p + r * w] > least) out[p] = 1;
  }
  return out;
}

/** Épaisseur des lignes et interligne : la paire noir + blanc la plus fréquente en colonne. */
function staffScale(bin, w, h) {
  const max = Math.min(120, h >> 2), pairs = new Map();
  for (let x = 0; x < w; x += 2) {
    let run = 0, last = 0, black = 0;
    for (let y = 0; y < h; y++) {
      const v = bin[y * w + x];
      if (v === last) { run++; continue; }
      if (last) black = run;
      else if (black && run + black <= max && run + black > 4 && black < run) {
        const k = (run + black) * 1000 + black;
        pairs.set(k, (pairs.get(k) || 0) + 1);
      }
      last = v; run = 1;
    }
  }
  const total = new Map();
  for (const [k, n] of pairs) { const s = Math.floor(k / 1000); total.set(s, (total.get(s) || 0) + n); }
  let best = 0, votes = 0;
  for (const s of total.keys()) {
    const n = (total.get(s - 1) || 0) + total.get(s) + (total.get(s + 1) || 0);
    if (n > votes) { votes = n; best = s; }
  }
  let sum = 0, cnt = 0, thick = 0;
  for (const [k, n] of pairs) {
    const s = Math.floor(k / 1000);
    if (Math.abs(s - best) <= 1) { sum += s * n; thick += (k % 1000) * n; cnt += n; }
  }
  return cnt ? { sp: sum / cnt, thick: thick / cnt, votes } : null;
}

/** Inclinaison générale : l'angle qui rend les lignes les plus nettes à l'horizontale. */
function skew(bin, w, h) {
  const pts = [];
  for (let y = 1; y < h; y++) for (let x = (y * 7) % 5; x < w; x += 5) if (bin[y * w + x] && !bin[(y - 1) * w + x]) pts.push(x - w / 2, y);
  const score = a => {
    const rows = new Uint32Array(h * 2), t = Math.tan(a);
    for (let i = 0; i < pts.length; i += 2) { const r = Math.round(pts[i + 1] - pts[i] * t + h / 2); if (r >= 0 && r < rows.length) rows[r]++; }
    let s = 0; for (const n of rows) s += n * n;
    return s;
  };
  let best = 0, top = -1;
  for (let d = -9; d <= 9; d += .5) { const s = score(d * Math.PI / 180); if (s > top) { top = s; best = d; } }
  const around = best;
  for (let d = around - .5; d <= around + .5; d += .1) { const s = score(d * Math.PI / 180); if (s > top) { top = s; best = d; } }
  return best * Math.PI / 180;
}

const median = a => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Cherche les groupes de cinq lignes, bande par bande, puis les relie de gauche à droite. */
function findStaves(bin, w, h, thick) {
  const W = SP * 4, thin = Math.max(3, thick * 2.2), strips = [];
  for (let x0 = 0; x0 + W <= w; x0 += W) {
    const p = new Float32Array(h);
    for (let x = x0; x < x0 + W; x++) for (let y = 0; y < h;) {
      if (!bin[y * w + x]) { y++; continue; }
      let e = y; while (e < h && bin[e * w + x]) e++;
      if (e - y <= thin) p[(y + e - 1) >> 1]++;
      y = e;
    }
    const near = y => (p[y - 1] || 0) + (p[y] || 0) + (p[y + 1] || 0);
    const found = [];
    for (let y = SP * 4; y < h - 1; y++) {
      let best = 0, bs = 0;
      for (let s = SP * .88; s <= SP * 1.12; s += SP * .02) {
        let m = Infinity, t = 0;
        for (let k = 0; k < 5; k++) { const v = near(Math.round(y - k * s)); m = Math.min(m, v); t += v; }
        const v = m + t / 20;
        if (v > best) { best = v; bs = s; }
      }
      if (best > W * .55) found.push({ y, s: bs, v: best });
    }
    found.sort((a, b) => b.v - a.v);
    const kept = [];
    for (const f of found) if (kept.every(k => Math.abs(k.y - f.y) > SP * 3)) kept.push(f);
    strips.push({ x: x0 + W / 2, kept });
  }
  const chains = [];
  strips.forEach(({ x, kept }, i) => {
    for (const f of kept) {
      const c = chains.filter(c => i - c.i <= 5 && i !== c.i && Math.abs(c.pts.at(-1).y - f.y) < SP * .6)
        .sort((a, b) => Math.abs(a.pts.at(-1).y - f.y) - Math.abs(b.pts.at(-1).y - f.y))[0];
      if (c) { c.pts.push({ x, ...f }); c.i = i; } else chains.push({ i, pts: [{ x, ...f }] });
    }
  });
  return chains.filter(c => c.pts.length >= 4 && c.pts.at(-1).x - c.pts[0].x > w * .2).map(({ pts }) => {
    const sp = median(pts.map(p => p.s));
    const ys = pts.map((p, i) => median(pts.slice(Math.max(0, i - 1), i + 2).map(q => q.y)));
    const y = x => {
      if (x <= pts[0].x) return ys[0];
      for (let i = 1; i < pts.length; i++) if (x <= pts[i].x) return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - pts[i - 1].x) / (pts[i].x - pts[i - 1].x);
      return ys.at(-1);
    };
    return { sp, y, x0: pts[0].x - W / 2, x1: pts.at(-1).x + W / 2 };
  }).sort((a, b) => a.y((a.x0 + a.x1) / 2) - b.y((b.x0 + b.x1) / 2));
}

/** Suit les lignes de proche en proche : une page bombée les courbe, surtout vers les bords. */
function follow(st, bin, w, h, thick) {
  const D = 8, thin = Math.max(3, thick * 2.2), n = Math.ceil(w / D) + 1, ys = new Array(n);
  // Combien de colonnes voisines ont un trait fin à chacune des cinq hauteurs.
  const fit = (x, y) => {
    let sum = 0;
    for (let k = 0; k < 5; k++) {
      const c = Math.round(y - k * st.sp);
      let hit = 0;
      for (let i = Math.max(0, x - 12); i <= Math.min(w - 1, x + 12); i += 2) {
        const v = [c, c - 1, c + 1].find(v => v > 0 && v < h && bin[v * w + i]);
        if (v === undefined) continue;
        let a = v, b = v;
        while (a > 0 && v - a <= thin && bin[(a - 1) * w + i]) a--;
        while (b < h - 1 && b - v <= thin && bin[(b + 1) * w + i]) b++;
        if (b - a + 1 <= thin) hit += 1 - Math.min(1, Math.abs((a + b) / 2 - (y - k * st.sp)) / 3);
      }
      sum += Math.min(hit, 9);
    }
    return sum;
  };
  const from = Math.round((st.x0 + st.x1) / 2 / D);
  ys[from] = st.y(from * D);
  for (const dir of [-1, 1]) {
    let slope = (st.y(from * D + dir * SP * 4) - ys[from]) / (SP * 4 / D);
    for (let i = from + dir; i >= 0 && i < n; i += dir) {
      const x = i * D, guess = ys[i - dir] + slope;
      let best = 0, at = guess;
      for (let d = -2; d <= 2; d += .5) { const v = fit(x, guess + d) - Math.abs(d) * .8; if (v > best) { best = v; at = guess + d; } }
      if (best < 14) {
        // Rien de net ici : on revient au premier relevé s'il existe, sinon on continue tout droit.
        const seen = x > st.x0 && x < st.x1 ? st.y(x) : guess;
        ys[i] = guess + Math.max(-1, Math.min(1, (seen - guess) * .3)); continue;
      }
      ys[i] = at;
      slope = Math.max(-1.2, Math.min(1.2, slope * .8 + (at - ys[i - dir]) * .2));
    }
  }
  const even = ys.map((_, i) => { const a = ys.slice(Math.max(0, i - 2), i + 3); return a.reduce((s, v) => s + v, 0) / a.length; });
  st.y = x => { const p = Math.max(0, Math.min(n - 1.001, x / D)), i = p | 0; return even[i] + (even[i + 1] - even[i]) * (p - i); };
}

/** Prolonge la portée jusqu'à ses vraies extrémités, au pixel près. */
function trimEnds(st, bin, w, h) {
  const lined = x => {
    let n = 0;
    for (let k = 0; k < 5; k++) { const y = Math.round(st.y(x) - k * st.sp); for (let d = -2; d <= 2; d++) if (y + d >= 0 && y + d < h && bin[(y + d) * w + x]) { n++; break; } }
    return n >= 4;
  };
  const walk = (x, dir) => { let miss = 0, last = x; for (; x > 0 && x < w - 1 && miss < SP * 2.5; x += dir) lined(x) ? (last = x, miss = 0) : miss++; return last; };
  const inner = SP * 2;
  st.x0 = walk(Math.min(w - 2, Math.round(st.x0 + inner)), -1);
  st.x1 = walk(Math.max(1, Math.round(st.x1 - inner)), 1);
}

function eraseLines(bin, w, h, staves, thick) {
  const out = bin.slice(), limit = Math.max(3, Math.round(thick * 1.7));
  for (const st of staves) for (let x = Math.max(0, st.x0); x <= Math.min(w - 1, st.x1); x++) for (let k = 0; k < 5; k++) {
    const c = Math.round(st.y(x) - k * st.sp);
    for (let d = 0; d <= 2; d++) {
      const y = [c, c - d, c + d].find(v => v > 0 && v < h && bin[v * w + x]);
      if (y === undefined) continue;
      let a = y, b = y;
      while (a > 0 && bin[(a - 1) * w + x]) a--;
      while (b < h - 1 && bin[(b + 1) * w + x]) b++;
      if (b - a + 1 <= limit) for (let v = a; v <= b; v++) out[v * w + x] = 0;
      break;
    }
  }
  return out;
}

/** Points d'une ellipse penchée comme une tête de note, entre deux rayons relatifs. */
function ellipse(a, b, tilt, from, to) {
  const pts = [], c = Math.cos(tilt), s = Math.sin(tilt), r = Math.ceil(a * to);
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    const u = (c * x - s * y) / a, v = (s * x + c * y) / b, d = Math.sqrt(u * u + v * v);
    if (d >= from && d <= to) pts.push([x, y]);
  }
  return pts;
}

/**
 * Lit une page. Rend {image, staves, sharps, meter} : l'image redressée, l'armure (bémols en négatif), la mesure devinée et, par portée :
 * `clef` ('sol' ou 'fa'), `lower` (reliée à la portée au-dessus : la main gauche d'un piano), `x0`, `x1`, `sp` (interligne), `y(x)` (ligne du bas), `bars` (places des barres),
 * `notes` : {x, step, acc, kind, ticks, joined, under} (step 0 : ligne du bas ; acc : 1, 0, -1 ou null ; joined : barrée avec la suivante ;
 * under, s'il y en a : les autres notes de l'accord, {step, acc}, de haut en bas ;
 * tied : liée à la suivante, à la même hauteur, qui la prolonge sans se rejouer ; pour la dernière d'une portée, à la première de la portée d'après),
 * `rests` : {x, ticks}. Les durées sont en divisions d'une noire (24), comme dans `figures.js`.
 */
export function readSheet(image) {
  const usual = read(image);
  // Petite image, souvent prise sur le web : les lignes y font moins d'un pixel, donc un gris pâle que le seuil habituel perd.
  if (usual.staves.length && usual.space >= 12) return usual;
  // La bonne façon dépend de la taille des têtes, qu'on ne connaît pas quand aucune portée n'est trouvée.
  const blind = !usual.staves.length, tries = [usual];
  if (blind || usual.space >= 7) tries.push(read(image, false, true));
  if (blind || !(usual.space >= 7)) tries.push(read(image, true));
  // Le plus de portées, puis les mesures qui tombent juste, puis la lecture la plus complète.
  const wrong = r => wrongBars(r.staves, r.meter).length, heads = r => r.staves.reduce((t, s) => t + s.notes.reduce((n, m) => n + 1 + (m.under?.length ?? 0), 0), 0);
  return tries.reduce((a, b) => (b.staves.length - a.staves.length || wrong(a) - wrong(b) || heads(b) - heads(a)) > 0 ? b : a);
}

/**
 * Une lecture. `faint` : agrandit d'abord l'image et cherche les traits fins (lignes, barres) avec un seuil plus bas que les têtes.
 * `fine` : cherche aussi les têtes autrement, quand elles sont trop petites pour garder leur forme.
 */
function read(image, fine = false, faint = fine) {
  // Mise à l'échelle et redressement.
  let img = image;
  const big = Math.max(img.w, img.h), thin = faint ? .13 : .3;
  if (big > 2600 || faint) img = resize(img, 2600 / big);
  let bin = binarize(img, Math.max(12, Math.round(img.w / 60)), 0, thin);
  const angle = skew(bin, img.w, img.h);
  if (Math.abs(angle) > .003) { img = rotate(img, angle); bin = binarize(img, Math.max(12, Math.round(img.w / 60)), 0, thin); }
  let scale = staffScale(bin, img.w, img.h);
  if (!scale || scale.sp < 5) return { image: img, staves: [], sharps: 0, meter: '4/4' };
  const space = scale.sp * image.w / img.w; // interligne sur l'image reçue
  img = resize(img, SP / scale.sp);
  const { w, h } = img;
  bin = binarize(img, SP * 2, 3);
  const pale = faint ? addFaint(img, binarize(img, SP * 2, 0, .13)) : binarize(img, SP * 2, 0, .13);
  const lines = faint ? pale : bin;
  scale = staffScale(lines, w, h);
  if (!scale) return { image: img, staves: [], sharps: 0, meter: '4/4' };
  const thick = Math.min(scale.thick, SP * .3);

  const staves = findStaves(lines, w, h, thick);
  for (const st of staves) follow(st, lines, w, h, thick);
  for (const st of staves) trimEnds(st, lines, w, h);
  // Sur une petite image, `bin` a parfois déjà perdu les lignes : effacer trop large emporterait les points.
  const inked = staves.some(st => {
    let ink = 0, all = 0;
    for (let x = Math.round(st.x0); x < st.x1; x += 4) for (let k = 0; k < 5; k++, all++) ink += bin[Math.round(st.y(x) - k * st.sp) * w + x] || 0;
    return ink > all / 2;
  });
  const clean = eraseLines(bin, w, h, staves, !faint || inked ? thick : 1);
  const at = (b, x, y) => x >= 0 && y >= 0 && x < w && y < h ? b[y * w + x] : 0;
  const share = (b, pts, x, y) => { let n = 0; for (const [i, j] of pts) n += at(b, x + i, y + j); return n / pts.length; };

  const full = ellipse(SP * .62, SP * .44, .35, 0, .95);
  const rim = ellipse(SP * .62, SP * .44, .35, .62, .95);
  const ring = ellipse(SP * .62, SP * .46, .35, .78, 1.02), hole = ellipse(SP * .62, SP * .46, .62, 0, .34);

  // Le trou penché d'une blanche, au-dessus et en dessous de la ligne qui le traverse.
  const slit = ellipse(SP * .62, SP * .46, .62, 0, .62).filter(([, y]) => Math.abs(y) > 2);
  const lightness = (pts, x, y) => { let t = 0; for (const [i, j] of pts) t += img.data[(y + j) * w + x + i] ?? 255; return t / pts.length; };
  const middle = (x, y) => { let t = 0; for (let j = -1; j <= 1; j++) for (let i = -3; i <= 3; i++) t += img.data[Math.min(h - 1, y + j) * w + x + i] ?? 255; return t / 21; };
  const cheek = side => { const pts = []; for (let y = -3; y <= 3; y++) for (let x = Math.round(SP * .5); x <= Math.round(SP * .68); x++) pts.push([x * side, y]); return pts; };
  const spot = ellipse(SP * .19, SP * .19, 0, 0, 1), halo = ellipse(SP * .48, SP * .48, 0, .85, 1.02);
  /** Une ronde déborde des deux côtés d'une tête de blanche. Une ligne fine ne compte pas. */
  const broad = (x, y) => [-1, 1].every(k => { let n = 0; for (let v = -2; v <= 2; v++) for (const o of [.7, .76]) n += at(clean, Math.round(x + k * o * SP), y + v); return n >= 8; });
  const cheekL = cheek(-1), cheekR = cheek(1);

  // Portées d'un même système : la barre du début les relie. La mélodie est sur celle du haut.
  staves.forEach((st, i) => {
    const up = staves[i - 1];
    if (!up || Math.abs(up.x0 - st.x0) > SP * 1.5) return;
    const from = Math.round(up.y(up.x0)) + 4, to = Math.round(st.y(st.x0) - 4 * st.sp) - 4;
    for (let x = Math.round(Math.min(st.x0, up.x0)) - 6; x <= Math.max(st.x0, up.x0) + 6 && !st.lower; x++) {
      let n = 0; for (let y = from; y < to; y++) n += at(lines, x, y) || at(lines, x + 1, y) ? 1 : 0;
      if (to > from && n > (to - from) * .85) st.lower = true;
    }
  });
  /** De combien un point dépasse d'une portée, et s'il est plus près d'une autre. */
  const beyond = (st, x, y) => Math.max(0, y - st.y(x), st.y(x) - 4 * st.sp - y);
  const elsewhere = (st, x, y) => { const d = beyond(st, x, y); return d > SP && [-1, 1].some(k => { const o = staves[staves.findIndex(s => s.y === st.y) + k]; return o && beyond(o, x, y) < d; }); };

  /** Longueur de trait vertical partant de (x, y) dans une direction, en suivant un léger biais. */
  const stroke = (x, y, dir) => {
    // Avec un seuil bas et sans effacer les lignes : une hampe fine photographiée est pâle et coupée.
    let n = 0, miss = 0, holes = 0;
    for (let v = y; v > 0 && v < h && miss <= 4; v += dir) {
      const next = [x, x - 1, x + 1].find(i => at(pale, i, v));
      if (next === undefined) { miss++; continue; }
      x = next; n = Math.abs(v - y); holes += miss; miss = 0;
    }
    return holes > n * .2 ? 0 : n;
  };
  // Large en haut et en bas : un chiffre de mesure. Une note n'a qu'une hampe à l'un des bouts.
  const wideEnds = c => {
    const span = (a, b) => {
      let l = w, r = 0;
      for (let y = Math.round(c.y0 + (c.y1 - c.y0) * a); y <= c.y0 + (c.y1 - c.y0) * b; y++) for (let x = c.x0; x <= c.x1; x++) if (label[y * w + x] === c.id) { if (x < l) l = x; if (x > r) r = x; }
      return r - l;
    };
    return span(0, .3) > SP * .5 && span(.7, 1) > SP * .5;
  };
  /** Un bout de barre de croches, pas une tête : bien plus large, ou pendu à une hampe de chaque côté. */
  const barred = (x, y) => {
    let long = 0;
    for (let v = y - 7; v <= y + 7; v++) {
      let from = [0, 1, -1, 2, -2].map(i => x + i).find(u => at(clean, u, v));
      if (from === undefined) continue;
      let l = from, r = from;
      while (at(clean, l - 1, v)) l--;
      while (at(clean, r + 1, v)) r++;
      if (r - l > SP * 2.3) long++;
    }
    if (long >= 4) return true;
    const side = (s, dir) => { let n = 0; for (let d = Math.round(SP * .3); d <= SP * .95; d++) n = Math.max(n, stroke(x + s * d, y + 2 * dir, dir)); return n > SP * 1.3; };
    // Une vraie tête noire est pleine. Son crochet peut descendre de l'autre côté, sans que ce soit une barre.
    const m = middle(x, y);
    return m > 50 && [1, -1].some(dir => (m < 125 || ![1.2, 1.3, 1.4].some(k => at(clean, x, Math.round(y + dir * SP * k)))) && side(1, dir) && side(-1, dir));
  };
  const stem = (x, y) => {
    let up = 0, down = 0, ux = 0, dx = 0;
    for (let d = Math.round(SP * .3); d <= SP * .85; d++) {
      const u = stroke(x + d, y - 2, -1), v = stroke(x - d, y + 2, 1);
      if (u > up) { up = u; ux = x + d; }
      if (v > down) { down = v; dx = x - d; }
    }
    if (Math.max(up, down) < SP * 1.9) return null;
    return up >= down ? { dir: 1, x: ux, tip: y - 2 - up } : { dir: -1, x: dx, tip: y + 2 + down };
  };

  /** Crochets ou barres d'une note noire : les traits épais qui croisent un côté de la hampe, près de son bout. */
  const flags = (n, near) => {
    const { dir, x, tip } = n.stem, room = Math.abs(near - tip) - SP * .95;
    const count = o => {
      let best = 0;
      for (const q of [o, o * 1.35]) {
        const u = Math.round(x + q * SP), runs = [];
        // Un crochet seul est étroit : raide, il fait un long trait sans être double.
        const lone = v => { const c = parts[at(label, u, v)]; return fine && c && c.x1 - c.x0 < SP * 1.4; };
        for (let d = -Math.round(SP * .45), run = 0; d <= Math.min(room, SP * 2.6) + 1; d++) {
          const ink = d <= Math.min(room, SP * 2.6) && at(clean, u, Math.round(tip + dir * d));
          if (ink) run++; else { if (run) runs.push(lone(Math.round(tip + dir * (d - 1))) ? Math.min(run, SP * .9) : run); run = 0; }
        }
        // Deux barres collées par le flou font un trait trop épais pour une seule.
        const seen = runs.reduce((s, r) => s + (r < SP * .2 ? 0 : r > SP * 1.75 ? 3 : r > SP * .95 ? 2 : 1), 0);
        // Tout contre la hampe, un crochet peut paraître double : le compte le plus bas des deux endroits est le bon.
        // Une hampe baveuse encre le premier endroit, jamais le second.
        if (fine && !seen) return 0;
        best = best && seen ? Math.min(best, seen) : best || seen;
      }
      return best;
    };
    return Math.min(3, Math.max(count(-.42), count(.42)));
  };

  // Morceaux d'encre d'un seul tenant, une fois les lignes effacées.
  const label = new Int32Array(w * h), parts = [null], stack = [];
  for (let p = 0; p < clean.length; p++) {
    if (!clean[p] || label[p]) continue;
    const id = parts.length, c = { id, x0: w, x1: 0, y0: h, y1: 0, n: 0 };
    label[p] = id; stack.push(p);
    while (stack.length) {
      const q = stack.pop(), x = q % w, y = (q / w) | 0;
      c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const r = q + j * w + i;
        if (x + i >= 0 && x + i < w && r >= 0 && r < clean.length && clean[r] && !label[r]) { label[r] = id; stack.push(r); }
      }
    }
    parts.push(c);
  }

  /** Contient une tête pleine : des notes empilées, ni une altération, ni un silence, ni un chiffre. */
  const solid = c => {
    if (c.solid === undefined) {
      c.solid = false;
      if (fine || !faint) return false;                        // ailleurs, un chiffre gras peut en contenir une
      for (let y = c.y0 + 5; y < c.y1 - 4 && !c.solid; y++) for (let x = c.x0 + 7; x < c.x1 - 6; x++) if (at(label, x, y) === c.id && share(bin, full, x, y) > .97) { c.solid = true; break; }
    }
    return c.solid;
  };

  /** Effacer les lignes peut emporter les deux barres d'un dièse : restent ses deux grands traits debout, qu'on recolle. */
  const tall = parts.filter(c => faint && c && c.x1 - c.x0 < SP * .45 && c.y1 - c.y0 > SP * 2.1 && c.y1 - c.y0 < SP * 3.4);
  for (const a of tall) for (const b of tall) {
    const gap = b.x0 - a.x1, lift = (a.y0 + a.y1 - b.y0 - b.y1) / 2;
    if (a.gone || b.gone || a === b || gap < SP * .15 || gap > SP * .7 || lift < 0 || lift > SP * .7) continue;
    Object.assign(a, { x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), n: a.n + b.n, sharp: true }); b.gone = true; parts[b.id] = a;
  }

  /** Reconnaît ♯ ♭ ♮ d'après ce qui dépasse en haut et en bas. */
  const accidental = c => {
    if (c.sharp) return { sign: 1, y: (c.y0 + c.y1) / 2 };
    const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
    if (ch < SP * 1.7 || ch > SP * 3.5 || cw < SP * .45 || cw > SP * 1.6 || solid(c)) return null;
    const mid = (c.x0 + c.x1) / 2;
    if (fine) {
      // Les traits debout du dièse ont pu se perdre : restent ses deux barres, moins larges que deux têtes empilées.
      if (cw > SP * 1.25 || c.n > cw * ch * .8) return null;
      const wide = [];
      for (let y = c.y0; y <= c.y1; y++) { let l = w, r = 0; for (let x = c.x0; x <= c.x1; x++) if (label[y * w + x] === c.id) { if (x < l) l = x; r = x; } wide.push((r - l + 1) / cw); }
      const a = wide.findIndex(v => v > .8), b = wide.findLastIndex(v => v > .8);
      if (cw > SP * .8 && b - a > SP * .9 && b - a < SP * 2 && Math.min(...wide.slice(a, b)) < .7) return { sign: 1, y: c.y0 + (a + b) / 2 };
    }
    const ink = (a, b) => {
      let l = 0, r = 0;
      for (let y = Math.round(c.y0 + ch * a); y < c.y0 + ch * b; y++) for (let x = c.x0; x <= c.x1; x++) if (label[y * w + x] === c.id) x < mid ? l++ : r++;
      return [l, r];
    };
    const [tl, tr] = ink(0, .2), [bl, br] = ink(.84, 1), [ml, mr] = ink(.45, .8);
    if (tl > 3 * tr && br > 3 * bl) return { sign: 0, y: (c.y0 + c.y1) / 2 };
    if (tl > 3 * tr && ml && mr) return { sign: -1, y: c.y1 - SP * .55 };
    if (tr && tl && br && bl) return { sign: 1, y: (c.y0 + c.y1) / 2 };
    return null;
  };

  /**
   * Clé en début de portée. La clé de sol dépasse nettement en haut et en bas ;
   * la clé de fa pend de la ligne du haut et s'arrête avant celle du bas.
   */
  const readClef = st => {
    const near = parts.filter(c => c && c.x1 - c.x0 < SP * 4.5 && c.y1 - c.y0 < SP * 9 && c.x0 > st.x0 + SP * .3 && c.x0 < st.x0 + SP * 3 && c.x1 < st.x0 + SP * 5);
    const lo = st.y(st.x0 + SP * 2), hi = lo - 4 * st.sp;
    // Seuls comptent les morceaux qui touchent la portée, pas les paroles ni les accords.
    const on = near.filter(c => c.y0 < lo - st.sp * .3 && c.y1 > hi + st.sp * .3 && c.y1 - c.y0 > SP * .8 && c.x1 - c.x0 > SP * .5);
    if (!on.length) return { clef: 'sol', right: 0 };
    const top = Math.min(...on.map(c => c.y0)), bottom = Math.max(...on.map(c => c.y1));
    const main = on.reduce((a, b) => b.n > a.n ? b : a);
    const bass = top > hi - st.sp * .45 && top < hi + st.sp && bottom < lo - st.sp * .25 && bottom > hi + st.sp * 2;
    return { clef: bass ? 'fa' : 'sol', right: main.x1 };
  };

  /** Silence au milieu de la portée : sa durée en divisions d'une noire, ou 0. Un dièse a deux grands traits debout, un soupir aucun. */
  const restOf = (c, st) => {
    const cw = (c.x1 - c.x0 + 1) / SP, ch = (c.y1 - c.y0 + 1) / SP, low = st.y((c.x0 + c.x1) / 2), from = (low - c.y1) / st.sp, to = (low - c.y0) / st.sp, fill = c.n / (cw * ch * SP * SP);
    // Pause et demi-pause : un petit rectangle plein, pendu à la quatrième ligne ou posé sur la troisième.
    if (cw > .85 && cw < 1.8 && ch > .3 && ch < .75 && fill > .75) return from > 2.35 && to < 3.3 ? 96 : from > 1.75 && to < 2.75 ? 48 : 0;
    if (from < -.35 || from > 1.5 || to < 2.35 || to > 4 || cw < .6 || cw > 1.7 || ch < 1.3 || ch > 3.4 || solid(c)) return 0;
    const tall = Array.from({ length: c.x1 - c.x0 + 1 }, (_, i) => { let ink = 0; for (let y = c.y0; y <= c.y1; y++) ink += label[y * w + c.x0 + i] === c.id; return ink / (ch * SP); });
    // Un grand trait debout : un bémol. Deux, séparés par du plus clair : un dièse ou un bécarre.
    const first = tall.findIndex(v => v > .6), last = tall.findLastIndex(v => v > .6);
    if (tall.slice(0, tall.length >> 2).some(v => v > .85) || last - first > SP * .3 && Math.min(...tall.slice(first, last)) < .5) return 0;
    return ch < 2.2 ? from > .5 ? 12 : 0 : from < .2 ? 6 : 24;
  };
  /** Chiffrage de la mesure : deux chiffres l'un sur l'autre, de part et d'autre de la ligne du milieu. Rend l'endroit où il finit. */
  const meterEnd = st => {
    const seen = parts.filter(c => c && c.x0 > st.x0 + SP * 2.5 && c.x1 < st.x0 + SP * 14 && c.x1 - c.x0 > SP * .4 && c.x1 - c.x0 < SP * 2.2 && !solid(c)).map(c => { const low = st.y(c.x0); return { c, from: (low - c.y1) / st.sp, to: (low - c.y0) / st.sp }; });
    const near = (a, b) => Math.abs(a - b) < .35;
    // Souvent collés l'un à l'autre une fois les lignes effacées.
    const whole = seen.find(({ c, from, to }) => near(from, 0) && near(to, 4) && c.x1 - c.x0 > SP * 1.35 && c.x1 - c.x0 < SP * 1.85 && wideEnds(c));
    if (whole) return whole.c.x1;
    for (const a of seen) if (near(a.from, 0) && near(a.to, 2)) {
      const b = seen.find(b => near(b.from, 2) && near(b.to, 4) && Math.abs(b.c.x0 + b.c.x1 - a.c.x0 - a.c.x1) < SP * 1.6);
      if (b) return Math.max(a.c.x1, b.c.x1);
    }
    return 0;
  };

  /** Passage en clé de sol au milieu d'une portée : une grande forme qui dépasse en haut et en bas, tout près d'une barre de mesure. */
  const change = st => parts.find(c => {
    if (!c || c.x0 < st.x0 + SP * 10 || c.x1 > st.x1 - SP * 6) return false;
    const cw = (c.x1 - c.x0) / SP, low = st.y(c.x0), high = low - 4 * st.sp;
    if (cw < 1.4 || cw > 3.2 || c.y0 > high - SP * .3 || c.y0 < high - SP * 2.5 || c.y1 < low - SP * .8 || c.y1 > low + SP * 2.5) return false;
    for (let x = c.x1 + 2; x < c.x1 + SP * 3; x++) { let n = 0; for (let y = Math.round(high); y <= low; y++) n += at(lines, x, y) || at(lines, x + 1, y) ? 1 : 0; if (n > (low - high) * .7) return true; } // une double barre se lit moins bien
    return false;
  });

  // Une portée qui change de clé se lit en deux morceaux, un par clé.
  const pieces = staves.flatMap(st => {
    const c = readClef(st).clef === 'fa' && change(st);
    return c ? [{ ...st, x1: c.x0 - 2 }, { ...st, x0: c.x0 - Math.round(SP * .5), later: true }] : [st];
  });
  const out = pieces.map(st => {
    const step = (x, y) => (st.y(x) - y) / (st.sp / 2);
    const { clef, right } = st.later ? { clef: 'sol', right: 0 } : readClef(st), digits = meterEnd(st), start = Math.max(st.x0 + SP * 3.1, right + SP * .7, digits && digits + SP * .3);
    const silent = new Map(parts.filter(c => c && c.x0 > start && c.x1 < st.x1).map(c => [c, restOf(c, st)]).filter(([, ticks]) => ticks));
    const cand = [];
    for (let x = Math.round(start); x < st.x1 - SP * .8; x++) for (let s = -8; s <= 16; s++) {
      const y0 = st.y(x) - s * st.sp / 2;
      for (let d = -2; d <= 2; d++) {
        const y = Math.round(y0 + d);
        if (y < 0 || y >= h) continue;
        // La portée est surtout blanche : un premier regard évite presque tous les calculs.
        if (!fine && !(at(bin, x - 8, y) || at(bin, x - 9, y + 1) || at(bin, x - 8, y + 2)) && !(at(bin, x + 8, y) || at(bin, x + 9, y - 1) || at(bin, x + 8, y - 2))) continue;
        if (fine && share(bin, cheekL, x, y) + share(bin, cheekR, x, y) <= 1) continue;
        const f = share(bin, full, x, y);
        if (fine) {
          if (f <= .6) continue;
          // Un petit trou se bouche au seuil, mais reste bien plus clair que l'encre.
          const edge = share(bin, rim, x, y);
          // Entre deux têtes empilées, la tache se resserre : ce n'est pas une troisième note.
          if ((f > .88 || f > .6 && edge > .85) && share(bin, cheekL, x, y) > .5 && share(bin, cheekR, x, y) > .5 && !(middle(x, y) > 100 && at(clean, x, y - SP * .75) && at(clean, x, y + SP * .75))) cand.push({ x, y, s, v: (middle(x, y) > 100 ? 1.1 : f) + edge / 2 - Math.abs(d) * .004, kind: middle(x, y) > 100 ? 'half' : 'black' });
          continue;
        }
        if (f > .88) { cand.push({ x, y, s, v: f + .5 - Math.abs(d) * .004, kind: 'black' }); continue; }
        // Blanche au trou presque bouché : tout le tour est plein, il ne manque qu'un peu d'encre au milieu.
        if (f > .8 && share(bin, rim, x, y) > .92) { cand.push({ x, y, s, v: f + .3 - Math.abs(d) * .004, kind: 'half' }); continue; }
        // Au-dessus ou en dessous de la portée, la petite ligne de la note peut traverser son trou.
        const crossed = s % 2 === 0 && (s >= 10 || s <= -2);
        if (share(clean, hole, x, y) < (crossed ? .6 : .25)) {
          const r = share(bin, ring, x, y);
          // Un vrai trou est fermé à gauche et à droite ; l'espace entre deux barres de croches, non.
          if (r > .8 && share(clean, cheekL, x, y) > .35 && share(clean, cheekR, x, y) > .35) { cand.push({ x, y, s, v: r - Math.abs(d) * .004, kind: broad(x, y) ? 'whole' : 'half' }); continue; }
        }
        if (faint) {
          // Une ligne reste parfois en travers du trou, qui paraît alors plein. Il est pourtant bien plus clair que l'encre.
          const r = share(bin, ring, x, y);
          if (r > .88 && share(clean, cheekL, x, y) + share(clean, cheekR, x, y) > .6 && lightness(slit, x, y) > 115) cand.push({ x, y, s, v: r - .05 - Math.abs(d) * .004, kind: broad(x, y) ? 'whole' : 'half' });
        }
      }
    }
    // Sur une petite image, les têtes d'un accord se collent en une seule tache : ses deux bouts passent d'abord, jamais son milieu.
    if (fine) for (const c of cand) if (c.kind === 'black' && [1, -1].every(k => share(bin, full, c.x, Math.round(c.y + k * SP / 2)) > .88)) c.v -= .5;
    // Entre deux têtes creuses empilées, l'encre se touche : ce n'est pas une troisième note.
    const hollow = cand.filter(c => c.kind !== 'black' && c.v < 1), beside = (c, k, d) => hollow.some(o => Math.abs(o.x - c.x) <= SP * .3 && Math.abs(o.y - c.y - k * d) <= SP * .2);
    const piled = c => c.kind !== 'black' && hollow.some(o => o.kind === 'whole' && Math.abs(o.x - c.x) <= SP * .3 && Math.abs(o.y - c.y) > SP * .8 && Math.abs(o.y - c.y) < SP * 2.6);
    if (faint && !fine) for (const c of cand) if (c.v > 1 && beside(c, 1, SP / 2) && beside(c, -1, SP / 2)) c.v -= 1;
    cand.sort((a, b) => b.v - a.v);
    const notes = [];
    for (const c of cand) {
      if (notes.some(n => Math.abs(n.x - c.x) < SP * 1.05 && Math.abs(n.y - c.y) < SP * .8)) continue;
      // Une barre de liaison est bien plus large qu'une tête.
      let l = c.x, r = c.x;
      const white = x => !at(clean, x, c.y) && !at(clean, x, c.y - 1) && !at(clean, x, c.y + 1);
      if (c.kind === 'black') { while (l > 0 && !white(l)) l--; while (r < w && !white(r)) r++; if (r - l > SP * 2.3) continue; }
      if ((fine || c.kind === 'half') && !(faint && !fine && [1, -1].some(k => beside(c, k, SP))) && barred(c.x, c.y)) continue;
      const found = c.kind === 'whole' ? null : stem(c.x, c.y);
      if (!found && faint && piled(c)) c.kind = 'whole';
      if (!found && c.kind !== 'whole') continue;
      c.stem = found;
      // Un creux entre deux barres de croches non plus : sa hampe porte déjà une note noire.
      if (c.kind === 'half' && notes.some(n => n.kind === 'black' && Math.abs(n.stem.x - found.x) <= 3 && c.y > Math.min(n.y, n.stem.tip) - SP * .5 && c.y < Math.max(n.y, n.stem.tip) + SP * .5)) continue;
      // Un creux entre une hampe et son crochet n'est pas une blanche.
      if (!fine && c.kind === 'half' && notes.some(n => n.kind === 'black' && Math.abs(n.x - c.x) < SP * 1.4 && Math.abs(n.y - c.y) < SP * 4)) continue;
      const part = parts[at(label, c.x, c.y) || at(label, c.x, c.y - 3) || at(label, c.x, c.y + 3) || at(label, c.x - Math.round(SP * .5), c.y)];
      if (part) {
        // Ni un dièse épaissi par le flou, ni un chiffre de mesure.
        const ph = part.y1 - part.y0;
        if (accidental(part) && !(faint && piled(c)) && !(found && (found.dir > 0 ? part.y0 - found.tip : found.tip - part.y1) > SP * 1.2)) continue;
        if (part.x1 - part.x0 < SP * 2 && c.x < st.x0 + SP * 16 && Math.abs(part.y1 - st.y(c.x)) < SP * .4 && Math.abs(part.y0 - st.y(c.x) + 4 * st.sp) < SP * .4 && wideEnds(part) && !solid(part)) continue;
      }
      notes.push(c);
    }
    // Rondes : forme isolée, large, creuse.
    for (const c of parts) {
      if (!c || c.x0 < start || c.x1 > st.x1) continue;
      const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1, x = Math.round((c.x0 + c.x1) / 2), y = Math.round((c.y0 + c.y1) / 2);
      if (cw < SP * 1.35 || cw > SP * 2.9 || ch < SP * .75 || ch > SP * 1.35 || c.n > cw * ch * .75) continue;
      if (silent.has(c)) continue;
      const s = step(x, y);
      if (s < -8.5 || s > 16.5 || Math.abs(s - Math.round(s)) > .4) continue;
      const outside = s < -1.5 || s > 9.5, open = d => share(clean, hole, x, y + d) < .35;
      if (!outside && (cw > SP * 2.2 || !open(0))) continue;
      if (outside && !open(0) && !(open(-3) && open(3))) continue;
      // Fermée en haut et en bas : deux liaisons qui se suivent ne font pas une ronde.
      const shut = (a, b) => { for (let v = a; v <= b; v++) if (at(clean, x, v) || at(clean, x - 2, v) || at(clean, x + 2, v)) return true; return false; };
      if ((s < -.5 || s > 8.5) && !(shut(c.y0, y - SP * .2 | 0) && shut(Math.ceil(y + SP * .2), c.y1))) continue;
      if (!notes.some(n => Math.abs(n.x - x) < SP * 1.2)) notes.push({ x, y, s: Math.round(s), kind: 'whole' });
    }
    // Ronde entre deux lignes : effacer les lignes la coupe en deux joues, qu'on cherche alors ensemble.
    for (let x = Math.round(start + SP); x < st.x1 - SP; x++) for (let s = -3; s <= 11; s++) {
      const y = Math.round(st.y(x) - s * st.sp / 2);
      if (share(clean, cheekL, x, y) < .85 || share(clean, cheekR, x, y) < .85 || share(clean, hole, x, y) > .3) continue;
      if (notes.some(n => Math.abs(n.x - x) < SP * 1.4)) continue;
      if ([...silent.keys()].some(c => c.x0 < x + SP && c.x1 > x - SP)) continue;
      let around = 0;
      for (const [i, j] of [[-1.25, 0], [1.25, 0], [-.6, -.85], [.6, -.85], [-.6, .85], [.6, .85]]) around += at(clean, Math.round(x + i * SP), Math.round(y + j * SP));
      if (!around) notes.push({ x, y, s, kind: 'whole' });
    }
    // Dans un accord de rondes, une tête mal vue passe pour une blanche.
    for (const n of notes) if (n.kind === 'half' && notes.some(m => m.kind === 'whole' && Math.abs(m.x - n.x) < SP * .5 && Math.abs(m.y - n.y) < SP * 2.6)) { n.kind = 'whole'; n.stem = null; }
    // Hors de la portée, une vraie note repose sur des lignes supplémentaires.
    const real = notes.filter(n => {
      if (elsewhere(st, n.x, n.y)) return false;
      const ledger = k => { const y = Math.round(st.y(n.x) - k * st.sp / 2); for (let d = -3; d <= 3; d++) { let c = 0; for (const o of [-.85, -.78, .78, .85]) c += at(lines, Math.round(n.x + o * SP), y + d); if (c >= 2 && (!fine || at(lines, n.x, y + d))) return true; } return false; };
      // Un bout de barre au bout de la hampe d'une autre note.
      if (fine && n.kind === 'half' && notes.some(m => m.kind === 'black' && Math.abs(m.stem.x - n.x) < SP && Math.abs(m.stem.tip - n.y) < SP)) return false;
      if (n.s >= 10) return ledger(10) || !fine && ledger(n.s - n.s % 2);
      if (n.s <= -2) return ledger(-2) || ledger(n.s - n.s % 2);
      return true;
    }).sort((a, b) => a.x - b.x);

    const firstX = real[0]?.x ?? st.x1, taken = new Set();
    for (const n of real) {
      n.acc = null;
      let best = null;
      for (const c of parts) {
        if (!c || c.x1 >= n.x - SP * .4 || c.x1 < n.x - SP * 1.7 || c.y0 > n.y || c.y1 < n.y) continue;
        const a = silent.has(c) ? null : accidental(c);
        if (a && Math.abs(a.y - n.y) < SP * .6 && (!best || c.x1 > best.c.x1)) best = { c, a };
      }
      if (best) { n.acc = best.a.sign; taken.add(best.c.id); }
    }
    // Un point collé à une liaison ou à une petite ligne : un disque plein, presque seul.
    const dotted = n => {
      const wide = n.kind === 'whole' ? 2.1 : 1.8;
      for (let x = Math.round(n.x + SP * 1.05); x < n.x + SP * wide; x++) for (let y = Math.round(n.y - SP * .7); y <= n.y + SP * .2; y++) if (share(clean, spot, x, y) === 1 && share(clean, halo, x, y) < .3) return true;
      return false;
    };
    const dotSize = SP * (fine ? .7 : .62);
    /* Durées : forme de la tête, crochets ou barres, point. En divisions d'une noire (24). */
    // Dans un accord, les crochets se cherchent au-delà de la dernière tête avant le bout de la hampe.
    const last = n => real.filter(m => m.stem && m.stem.dir === n.stem.dir && Math.abs(m.x - n.x) < SP * .6 && (n.y - m.y) * n.stem.dir > 0 && (m.y - n.stem.tip) * n.stem.dir > SP).reduce((y, m) => n.stem.dir > 0 ? Math.min(y, m.y) : Math.max(y, m.y), n.y);
    for (const n of real) {
      const base = n.kind === 'whole' ? 96 : n.kind === 'half' ? 48 : [24, 12, 6, 3][flags(n, last(n))];
      const dot = parts.some(c => {
        if (!c) return false;
        const cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1, cx = (c.x0 + c.x1) / 2 - n.x, cy = (c.y0 + c.y1) / 2 - n.y;
        return cw >= SP * .2 && cw <= dotSize && ch >= SP * .2 && ch <= dotSize && c.n > cw * ch * .55 && cx > SP * .8 && cx < SP * (n.kind === 'whole' ? 2.1 : 1.8) && cy > -SP * .8 && cy < SP * .45;
      }) || !fine && dotted(n);  // trop petite, une note d'agrément ressemble à un point
      n.ticks = base * (dot && base > 3 ? 1.5 : 1);
    }
    // Les notes d'un accord partagent leur hampe, donc leur durée : la plus souvent lue, et un crochet vu par une seule compte pour toutes.
    const spans = new Map(real.map(n => {
      const all = real.filter(m => m === n || m.stem && n.stem && m.stem.dir === n.stem.dir && Math.abs(m.stem.x - n.stem.x) < SP * .3).map(m => m.ticks), short = all.filter(t => t < 24);
      return [n, common(short.length ? short : all)];
    }));
    if (faint) for (const [n, ticks] of spans) if (n.kind !== 'whole') n.ticks = ticks;
    // Notes barrées ensemble : un trait épais relie leurs hampes.
    real.forEach((n, i) => {
      const next = real[i + 1];
      n.joined = false;
      if (!next || n.kind !== 'black' || next.kind !== 'black' || n.ticks >= 24 || next.ticks >= 24 || n.stem.dir !== next.stem.dir) return;
      let hit = 0;
      for (const q of [.3, .4, .5, .6, .7]) {
        const x = Math.round(n.stem.x + (next.stem.x - n.stem.x) * q), y = n.stem.tip + (next.stem.tip - n.stem.tip) * q;
        let run = 0; for (let d = -Math.round(SP * .9); d <= SP * .9; d++) run += at(clean, x, Math.round(y + d));
        hit += run >= SP * .3;
      }
      n.joined = hit >= 4;
    });

    // Armure : les altérations qui suivent la clé, jusqu'au premier autre signe.
    const sig = parts.filter(c => c && !taken.has(c.id) && c.x0 > st.x0 + SP * 2 && c.x1 < Math.min(firstX, st.x0 + SP * 13) && c.y1 > st.y(c.x0) - 5.5 * st.sp && c.y0 < st.y(c.x0) + st.sp && c.y1 - c.y0 > SP * 1.2)
      .sort((a, b) => a.x0 - b.x0);
    let key = 0, prev = null;
    for (const c of sig) {
      const a = accidental(c);
      if (!a || !a.sign || (key && Math.sign(key) !== a.sign) || (prev && c.x0 - prev.x1 > SP)) { if (key) break; else continue; }
      const want = (a.sign > 0 ? [8, 5, 9, 6, 3, 7, 4] : [4, 7, 3, 6, 2, 5, 1])[Math.abs(key)] - (clef === 'fa' ? 2 : 0);
      if (Math.abs(step(c.x0, a.y) - want) > 1.1) { if (key) break; else continue; }
      key += a.sign; prev = c; taken.add(c.id);
    }

    // Barres de mesure : un trait fin d'une ligne extrême à l'autre, sans tête à côté.
    const bars = [];
    for (let x = Math.round(Math.max(start, Math.min(firstX, ...[...silent.keys()].filter(c => !taken.has(c.id)).map(c => c.x1)))); x < st.x1 - SP; x++) {
      const lo = Math.round(st.y(x)), hi = Math.round(st.y(x) - 4 * st.sp);
      let n = 0; for (let y = hi; y <= lo; y++) n += at(lines, x, y) || at(lines, x + 1, y) ? 1 : 0;
      if (n < (lo - hi) * .95 || real.some(m => Math.abs(m.x - x) < SP * .95)) continue;
      // Une accolade de piano prolonge la barre d'un côté ; des deux côtés, c'est autre chose.
      let above = 0, below = 0; for (const o of [.35, .5, .65]) { above += at(clean, x, Math.round(hi - o * SP)); below += at(clean, x, Math.round(lo + o * SP)); }
      if ((above + below < 3 || !above || !below) && (!bars.length || x - bars.at(-1) > SP * 2)) bars.push(x);
    }
    /* Silences : ce qui reste au milieu de la portée, entre les notes. */
    const rests = [], edges = [...bars, st.x1];
    for (const [c, ticks] of silent) {
      const x = (c.x0 + c.x1) / 2, low = st.y(x);
      if (taken.has(c.id) || real.some(n => n.x > c.x0 - SP * .75 && n.x < c.x1 + SP * .75) || bars.some(b => b >= c.x0 - 2 && b <= c.x1 + 2)) continue;
      const dot = parts.some(p => p && p !== c && p.x1 - p.x0 < SP * .62 && p.x1 - p.x0 > SP * .18 && p.y1 - p.y0 < SP * .62 && p.y1 - p.y0 > SP * .18 && p.x0 > c.x1 && p.x0 < c.x1 + SP * .9 && Math.abs((low - (p.y0 + p.y1) / 2) / st.sp - 2.5) < .4);
      rests.push({ x, ticks: dot ? ticks * 1.5 : ticks });
    }
    rests.sort((a, b) => a.x - b.x);
    // Une pause seule dans sa mesure dure toute la mesure, quelle qu'elle soit.
    for (const r of rests) {
      const end = edges.find(b => b > r.x), begin = [...bars].reverse().find(b => b < r.x) ?? st.x0;
      if (r.ticks === 96 && ![...real, ...rests].some(n => n !== r && n.x > begin && n.x < end)) r.whole = true;
    }
    return {
      clef, lower: !!st.lower, key: st.later ? null : key, x0: st.x0, x1: st.x1, sp: st.sp, y: st.y, bars, rests,
      notes: real.filter(n => !bars.some(b => b < n.x && n.x > st.x1 - SP * 3 && n.x - b < SP * 2)).map(n => ({ x: n.x, step: n.s, acc: n.acc, kind: n.kind, ticks: n.ticks, joined: n.joined, stem: n.stem }))
    };
  });
  const sharps = settleKeys(out);
  for (const s of out) { dropArcs(s); melodyOnly(s); findTies(s, clean, pale, w, h, space < 6); }
  const kept = out.filter(s => s.notes.length), top = kept.filter(s => s.clef === 'sol' && !s.lower), voices = top.length ? top : kept, meter = guessMeter(voices);
  settle(kept, meter);
  return { image: img, staves: kept, sharps, meter, space };
}

const common = list => { const n = new Map(); for (const k of list) n.set(k, (n.get(k) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0; };

/** Ce que l'armure fait à un degré : 1, 0 ou -1. */
function keyAlter(step, sharps, clef) {
  const letter = (((step + 2 - (clef === 'fa' ? 12 : 0)) % 7) + 7) % 7;
  return sharps > 0 ? +[3, 0, 4, 1, 5, 2, 6].slice(0, sharps).includes(letter) : -[6, 2, 5, 1, 4, 0, 3].slice(0, -sharps).includes(letter) || 0;
}

/** Écrit une portée avec une autre armure : la différence passe en altérations sur les notes. */
export function rekey(s, from, to) {
  if (from !== to) for (const b of barsOf(s)) {
    const held = new Set();
    for (const n of b.notes.flatMap(n => [n, ...n.under ?? []])) {
      if (n.acc == null && !held.has(n.step) && keyAlter(n.step, from, s.clef) !== keyAlter(n.step, to, s.clef)) n.acc = keyAlter(n.step, from, s.clef);
      if (n.acc != null) held.add(n.step);
    }
  }
}

/** Une seule armure pour la page, la plus fréquente : là où elle change, les notes gardent leur hauteur grâce à `rekey`. */
function settleKeys(staves) {
  const systems = [];
  for (const s of staves) if (s.lower && systems.length || s.key === null) systems.at(-1)?.push(s); else systems.push([s]);
  const read = systems.map(g => g.filter(s => s.key !== null).map(s => s.key));
  const treble = staves.filter(s => s.key !== null && s.clef === 'sol'), usual = common((treble.length ? treble : staves).map(s => s.key).filter(k => k !== null));
  // Une armure différente ne compte que si deux portées la confirment : une clé mal lue ne doit pas changer la ligne.
  const sure = read.map((keys, i) => { const k = common(keys); return keys.filter(v => v === k).length > 1 || k === common(read[i - 1] ?? []) || k === common(read[i + 1] ?? []) ? k : usual; });
  systems.forEach((g, i) => { for (const s of g) { rekey(s, sure[i], usual); delete s.key; } });
  return usual;
}

/**
 * Plusieurs pages lues, chacune comme le rend `omr-worker.js` (`ys` : la ligne du bas tous les huit pixels), en une seule :
 * les images l'une sous l'autre, les portées à la suite, une seule armure et une seule mesure, celles de la plupart des portées.
 */
export function joinPages(pages) {
  if (pages.length === 1) return pages[0];
  const w = Math.max(1, ...pages.map(p => p.image.w)), h = pages.reduce((t, p) => t + p.image.h, 0), data = new Uint8Array(w * h).fill(255);
  const each = name => common(pages.flatMap(p => p.staves.map(() => p[name]))), sharps = each('sharps'), meter = each('meter') || '4/4', staves = [];
  let top = 0;
  for (const { image, staves: list, sharps: own } of pages) {
    for (let y = 0; y < image.h; y++) data.set(image.data.subarray(y * image.w, (y + 1) * image.w), (top + y) * w);
    for (const s of list) { rekey(s, own, sharps); staves.push({ ...s, ys: s.ys.map(y => y + top) }); }
    top += image.h;
  }
  return { image: { data, w, h }, staves, sharps, meter };
}

/**
 * Un arc qui traverse une ligne ressemble à une ronde. Mais une ronde commence sa mesure : serrée entre deux notes de la même mesure, c'est un arc.
 * Par-dessus une barre de mesure, il ressemble à une blanche dont la barre, bien trop longue, serait la hampe, entre deux notes de même hauteur.
 */
function dropArcs(s) {
  const long = s.notes.filter((n, i, { [i - 1]: from, [i + 1]: to }) => n.kind === 'half' && n.stem && from && from.step === to?.step && Math.abs(n.step - from.step) < 5
    && Math.abs(n.stem.tip - s.y(n.x) + n.step * s.sp / 2) > SP * 6.5);
  for (const { stem } of long) if (!s.bars.some(b => Math.abs(b - stem.x) < SP)) s.bars = [...s.bars, stem.x].sort((a, b) => a - b);
  s.notes = s.notes.filter(n => !long.includes(n)).filter(n => n.kind !== 'whole' || ![-1, 1].every(side => s.notes.some(m => {
    const far = (m.x - n.x) * side;
    return m.kind !== 'whole' && far > SP && far < SP * 4 && !s.bars.some(b => (b - m.x) * (b - n.x) < 0);
  })));
}

/** La mélodie est en haut : d'un accord, il reste une note, celle du haut, et les autres dans son `under`. De deux voix sur la même portée, il reste celle du haut. */
function melodyOnly(s) {
  const under = (m, n) => m.step > n.step && Math.abs(m.x - n.x) < SP * .9;
  const chord = (m, n) => m.stem && n.stem ? m.stem.dir === n.stem.dir && Math.abs(m.stem.x - n.stem.x) < SP * .3 : m.ticks === n.ticks;
  const top = s.notes.filter(n => !s.notes.some(m => under(m, n)));
  for (const m of top) {
    const low = s.notes.filter(n => under(m, n) && chord(m, n)).sort((a, b) => b.step - a.step);
    if (low.length) m.under = low.map(({ step, acc }) => ({ step, acc }));
  }
  s.notes = top;
  for (const n of top) delete n.stem;
  for (const b of barsOf(s)) for (const long of b.notes) if (long.kind === 'whole') {
    const rest = b.notes.filter(n => n !== long);
    // Une ronde remplit sa mesure : ce qui s'y joue en même temps est une autre voix.
    if (!rest.length || b.ticks - long.ticks < 72 || rest.some(n => n.x < long.x - SP * 1.5)) continue;
    const drop = rest.every(n => n.step < long.step) ? new Set([...rest, ...b.rests]) : new Set([long]);
    s.notes = s.notes.filter(n => !drop.has(n)); s.rests = s.rests.filter(n => !drop.has(n));
    break;
  }
}

/**
 * Liaisons de durée : un arc fin entre deux notes voisines de même hauteur. `tied` : la note se prolonge dans la suivante,
 * ou, pour la dernière d'une portée, dans la première de la portée d'après. `tiny` : image minuscule,
 * où le bord flou des lignes ressemble à un arc plat : seuls comptent les arcs bien ronds, entre deux notes de la portée.
 */
function findTies(s, clean, pale, w, h, tiny) {
  const onLine = (x, y) => { const k = (s.y(x) - y) / s.sp; return k > -.3 && k < 4.3 && Math.abs(k - Math.round(k)) < (tiny ? .36 : .25); };
  // Les bouts d'un arc sont très fins, donc pâles : on les cherche aussi au seuil bas, hors des lignes.
  const ink = (x, y) => clean[y * w + x] || pale[y * w + x] && !onLine(x, y);
  /** Ce qui se trouve à une place : 1, un trait fin ; 0, du blanc ou une tache ; -1, on ne sait pas (ligne de la portée, hampe). */
  const look = (x, y, end) => {
    if (onLine(x, y)) return -1;
    if (x < 0 || x >= w || y < 1 || y >= h - 1 || !ink(x, y)) return 0;
    let up = 0, down = 0;
    while (up < SP * 2 && y - up > 0 && ink(x, y - up - 1)) up++;
    while (down < SP * 2 && y + down < h - 1 && ink(x, y + down + 1)) down++;
    if (up + down + 1 <= SP * .45) return 1;
    if (up + down > SP * 1.4) return -1;
    // Un petit arc bien rond tombe presque droit à ses deux bouts.
    if (!end) return 0;
    let side = 1;
    for (const d of [-1, 1]) for (let k = 1; k < SP * .4 && x + k * d >= 0 && x + k * d < w && ink(x + k * d, y); k++) side++;
    return side <= SP * .32 ? 1 : 0;
  };
  const around = (x, y, end) => { let best = -1; for (const d of [0, -1, 1, -2, 2]) { const v = look(x, y + d, end); if (v === 1) return 1; if (!d) best = v; } return best; };
  /** L'arc qui colle le mieux à l'image entre les places `x0` et `x1`, du côté `k` (-1 : au-dessus) de la tête : la part de ses points qu'on retrouve. `open` : il continue hors de la portée. */
  const arc = (x0, x1, yOf, k, open) => {
    let best = 0;
    for (const a of [.1, .35, .6, .85, 1.1, 1.35]) for (const b of open ? [0] : [.1, .35, .6, .85, 1.1, 1.35]) {
      const l = x0 + a * SP, r = x1 - b * SP, wide = open ? (r - l) * open : r - l;
      if (r - l < Math.max(SP * 1.1, (x1 - x0) * .4)) continue;
      for (let e = .23; e <= 1.3; e += .12) for (let rise = tiny ? .66 : .3; rise <= 1.35; rise += .12) {
        if (rise * SP > wide * .6 || e < .6 && a < .6) continue;
        const seen = [0, 0, 0], known = [0, 0, 0];
        let miss = 0;
        const step = Math.max(1, (r - l) / 36), room = Math.ceil((r - l) / step) * .3;
        for (let x = l; x <= r && miss <= room; x += step) {
          const t = Math.abs((x - l) / wide * 2 - 1), c = Math.round(x), v = around(c, Math.round(yOf(c) + k * SP * (e + rise * (1 - t ** 2.3))), t > .7), third = Math.min(2, Math.floor((x - l) / (r - l + 1) * 3));
          if (v < 0) continue;
          known[third]++; if (v) seen[third]++; else miss++;
        }
        const all = known[0] + known[1] + known[2], hit = all ? (seen[0] + seen[1] + seen[2]) / all : 0;
        if (miss > room || all * step < (r - l) * .3 || [0, 1, 2].some(q => known[q] && seen[q] < known[q] * .5) || seen.filter(Boolean).length < 2) continue;
        if (hit > best) best = hit;
      }
    }
    return best;
  };
  s.notes.forEach((n, i) => {
    const next = s.notes[i + 1], yOf = x => s.y(x) - n.step * s.sp / 2;
    if (next && (next.step !== n.step || next.acc !== null && next.acc !== n.acc || s.rests.some(r => r.x > n.x && r.x < next.x))) return;
    const end = next?.x ?? s.x1 - SP * .3, scores = [-1, 1].map(k => Math.max(...(next ? [0] : [1.05, 1.2, 1.6, 2]).map(open => arc(n.x, end, yOf, k, open))));
    n.tied = (next || !tiny && end - n.x < SP * 16) && Math.max(...scores) > .7;
  });
  for (const n of s.notes) if (!n.tied) delete n.tied;
}

/** Une portée mesure par mesure : [{from, to, notes, rests, ticks}]. */
export function barsOf(s) {
  const edges = [-Infinity, ...s.bars, Infinity], inside = (list, i) => (list ?? []).filter(n => n.x > edges[i] && n.x <= edges[i + 1]);
  return edges.slice(1).map((_, i) => {
    const notes = inside(s.notes, i), rests = inside(s.rests, i);
    return { from: Math.max(edges[i], s.x0), to: Math.min(edges[i + 1], s.x1), notes, rests, ticks: [...notes, ...rests].reduce((t, n) => t + n.ticks, 0) };
  }).filter(b => b.notes.length + b.rests.length);
}

/** La mesure la plus fréquente d'après les durées lues, plus sûre que des chiffres souvent abîmés. */
function guessMeter(staves) {
  const NAMED = { 48: '2/4', 72: '3/4', 96: '4/4', 108: '9/8', 120: '5/4', 144: '12/8' }, count = new Map(), bars = staves.flatMap(barsOf).filter(b => !b.rests.some(r => r.whole));
  for (const b of bars) if (NAMED[b.ticks]) count.set(b.ticks, (count.get(b.ticks) ?? 0) + 1);
  const size = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 96;
  if (size !== 72) return NAMED[size];
  // Six croches : trois temps, ou deux temps divisés en trois ? Tout dépend de l'endroit où les notes commencent.
  let three = 0, two = 0;
  for (const b of bars) if (b.ticks === 72) {
    const starts = new Set();
    [...b.notes, ...b.rests].sort((a, b) => a.x - b.x).reduce((t, n) => { starts.add(t); return t + n.ticks; }, 0);
    if (!starts.has(36)) { if (starts.has(24) || starts.has(48)) two++; } else if (!(starts.has(24) && starts.has(48))) three++;
  }
  return three > two ? '6/8' : '3/4';
}
const beamed = notes => { const out = []; let g = []; for (const n of notes) { g.push(n); if (!n.joined) { out.push(g); g = []; } } if (g.length) out.push(g); return out; };

/** Fait tomber juste ce qui peut l'être : une pause seule dure toute sa mesure, et trois croches (ou doubles croches) de trop dans une mesure sont un triolet. */
function settle(staves, meter) {
  const size = barTicks(meter);
  for (const s of staves) for (const b of barsOf(s)) {
    for (const r of b.rests) if (r.whole) { r.ticks = size; delete r.whole; }
    let over = b.ticks - size;
    for (const g of beamed(b.notes)) if (over >= 12 && over % 12 === 0 && g.length === 3 && g.every(n => n.ticks === 12)) { for (const n of g) n.ticks = 8; over -= 12; }
    // Un triolet de doubles croches, même relié à une croche : le seul groupe de trois doubles de la mesure.
    const fast = b.notes.map((n, i) => n.ticks === 6 ? i : -1).filter(i => i >= 0);
    if (over === 6 && fast.length === 3 && fast[2] - fast[0] === 2) for (const i of fast) b.notes[i].ticks = 4;
  }
}

/** Les mesures dont les durées ne tombent pas juste : [{staff, from, to}]. Une levée et la mesure coupée par une fin de ligne sont admises. */
export function wrongBars(staves, meter) {
  const size = barTicks(meter), all = staves.flatMap((s, staff) => barsOf(s).map((b, i, list) => ({ ...b, staff, first: !i, last: i === list.length - 1 }))), out = [];
  all.forEach((b, k) => {
    if (b.ticks === size || b.ticks < size && (!k || k === all.length - 1)) return;
    const next = all[k + 1], prev = all[k - 1];
    if (b.last && next?.first && b.ticks + next.ticks === size || b.first && prev?.last && b.ticks + prev.ticks === size) return;
    out.push({ staff: b.staff, from: b.from, to: b.to });
  });
  return out;
}
