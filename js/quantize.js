// Des secondes aux temps : chaque note prend sa place sur la grille de la partition.
export const TICKS = 12;                                     // subdivisions d'un temps : divisible par 4 et par 3

/** Place d'un instant sur la grille des temps, en temps. */
export function beatAt(grid, time) {
  let i = 0;
  while (i < grid.length - 2 && grid[i + 1] <= time) i++;
  return i + (time - grid[i]) / (grid[i + 1] - grid[i]);
}

/** L'inverse : l'instant, en secondes, d'une place sur la grille. */
export function timeAt(grid, beat) {
  const i = Math.max(0, Math.min(grid.length - 2, Math.floor(beat)));
  return grid[i] + (beat - i) * (grid[i + 1] - grid[i]);
}

/** Avance ou retard habituel des notes sur les temps, en temps. */
function lag(places) {
  const off = places.map(p => p - Math.round(p)).filter(d => Math.abs(d) < .15).sort((a, b) => a - b);
  return off.length < 4 ? 0 : off[off.length >> 1];
}

/** Un temps se partage-t-il en quatre (binaire) ou en trois (ternaire) ? */
export function division(notes, grid) {
  const all = notes.map(n => beatAt(grid, n.start)), late = lag(all);
  // Les notes qui tombent sur un temps vont aussi bien aux deux.
  const place = all.map(p => (p - late + 1) % 1).filter(p => p > .15 && p < .85);
  if (place.length < 8) return 4;
  const fit = n => place.reduce((s, p) => s + Math.cos(2 * Math.PI * n * p), 0) / place.length;
  return fit(3) > fit(4) + .3 ? 3 : 4;
}

/**
 * Rend les notes avec `at` et `ticks`, leur début et leur durée en subdivisions.
 * On choisit l'ensemble de places qui déplace le moins les notes, deux notes ne pouvant pas se partager une place.
 */
export function quantize(notes, grid, parts) {
  if (!notes.length) return [];
  const unit = TICKS / parts, all = notes.map(n => beatAt(grid, n.start)), late = lag(all);
  const start = all.map(p => (p - late) * parts), stop = notes.map(n => (beatAt(grid, n.end) - late) * parts);
  const weak = g => g % parts === 0 ? 0 : parts === 3 || g % 2 === 0 ? .03 : .12;
  const layers = [];
  start.forEach((p, i) => {
    const here = new Map(), before = [...layers[i - 1] ?? [[-1, { cost: 0 }]]];
    const add = (g, extra) => {
      const from = before.filter(([k]) => k < g).reduce((a, b) => !a || b[1].cost < a[1].cost ? b : a, null);
      if (from) here.set(g, { cost: from[1].cost + extra, from: from[0] });
    };
    for (let g = Math.max(0, Math.round(p) - 2); g <= Math.round(p) + 2; g++) add(g, (g - p) ** 2 + weak(g));
    if (!here.size) add(Math.min(...before.map(b => b[0])) + 1, 4);   // trop serré : juste après la précédente
    layers.push(here);
  });
  const places = [];
  let at = [...layers.at(-1)].reduce((a, b) => b[1].cost < a[1].cost ? b : a)[0];
  for (let i = layers.length - 1; i >= 0; i--) { places.unshift(at); at = layers[i].get(at).from; }
  return notes.map((n, i) => {
    const next = places[i + 1];
    let end = Math.max(places[i] + 1, Math.round(stop[i]));
    // Un petit trou avant la note suivante est une respiration, pas un silence à écrire.
    if (next == null) end = Math.max(places[i] + parts, Math.floor(end / parts + .3) * parts);   // la résonance ne s'écrit pas
    else if (end > next || next - end <= parts / 2) end = next;
    return { ...n, at: places[i] * unit, ticks: (end - places[i]) * unit };
  });
}
