// Glitch du logo Phbrk, à côté de « Offre-moi un café » : le logo se décale par bandes, et le 4 et le ! cachés s'allument un instant.
// Même dessin que sign.js de Phbrk/harpsistant et de Phbrk/website, et src/ui/signatureLogo.ts de Phbrk/classtant : reporter une retouche partout.

// Repère du logo : 1086 × 376. Le canvas déborde de MARGIN de chaque côté, pour les bandes décalées.
const W = 1086, H = 376, MARGIN = W / 13;
const HIDDEN = 'M464 54L526 54L526 228L554 228L554 268L526 268L526 334L486 334L486 268L386 268L386 220ZM486 228L486 104L428 228Z'
  + 'M822 54L870 54L866 258L826 258ZM825 284L867 284L867 334L825 334Z';

// En ms : attente à l'arrivée, montée (et descente) du glitch, temps où le 4 et le ! restent allumés, pause entre deux glitchs.
const START = 800, TURN = 350, KEEP = 700, PAUSE = 4000;
export const GLITCH = 2 * TURN + KEEP;

/** À l'instant t d'un glitch : force des décalages, et part des bandes où le 4 et le ! sont allumés (0 au repos). */
export function glitchAt(t) {
  const k = Math.max(0, Math.min(1, Math.min(t, GLITCH - t) / TURN));
  return { shake: Math.sin(Math.PI * k), lit: k };
}

const random = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;

/** Le logo prêt à dessiner : une image, ou un SVG de la page avec les couleurs du thème. */
function painter(logo) {
  if (logo instanceof HTMLImageElement) return g => g.drawImage(logo, 0, 0, W, H);
  const parts = [...logo.querySelectorAll('path')].map(p => {
    const style = getComputedStyle(p);
    return { path: new Path2D(p.getAttribute('d')), fill: style.fill, alpha: +style.opacity };
  });
  return (g, alpha) => {
    for (const p of parts) { g.globalAlpha = alpha * p.alpha; g.fillStyle = p.fill; g.fill(p.path, 'evenodd'); }
    g.globalAlpha = 1;
  };
}

function draw(canvas, paint, hidden, color, t) {
  const g = canvas.getContext('2d'), scale = canvas.width / (W + 2 * MARGIN), { shake, lit } = glitchAt(t);
  // Les seuils ne changent pas : le 4 et le ! s'allument bande par bande. Les décalages changent toutes les 50 ms.
  const fixed = random(90001), jump = random((3 + Math.floor(t / 50)) * 7919 + 13);
  fixed(); jump(); jump();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < H;) {
    const h = 14 + fixed() * 26, dx = (jump() * 2 - 1) * (jump() < .2 ? 75 : 28) * shake;
    const y0 = Math.round(y * scale), y1 = Math.round((y + h) * scale);
    y += h;
    g.save();
    g.beginPath(); g.rect(0, y0, canvas.width, y1 - y0); g.clip();
    if (shake > .03) for (const d of [-14, 14]) {
      g.setTransform(scale, 0, 0, scale, (MARGIN + dx + d * shake) * scale, 0);
      g.globalAlpha = .45; paint(g, .45); g.globalAlpha = 1;
    }
    g.setTransform(scale, 0, 0, scale, (MARGIN + dx) * scale, 0);
    paint(g, 1);
    if (fixed() < lit) { g.fillStyle = color; g.fill(hidden, 'evenodd'); }
    g.restore();
  }
}

/**
 * Joue un glitch quand le logo arrive à l'écran, puis un toutes les quelques secondes tant qu'il y reste.
 * Pendant le glitch, `canvas` remplace `logo` (classe « glitch » sur leur parent) ; sa couleur CSS est celle du 4 et du !.
 * Si l'appareil demande de réduire les animations, le logo reste fixe.
 */
export function playSign(logo, canvas) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const hidden = new Path2D(HIDDEN), show = on => logo.parentElement?.classList.toggle('glitch', on);
  let frame = 0, wait;
  const stop = () => { cancelAnimationFrame(frame); clearTimeout(wait); show(false); };
  const glitch = () => {
    const paint = painter(logo), color = getComputedStyle(canvas).color;
    canvas.width = Math.round(canvas.clientWidth * devicePixelRatio);
    canvas.height = Math.round(canvas.clientHeight * devicePixelRatio);
    let start;
    const step = now => {
      start ??= now;
      const t = now - start;
      if (t >= GLITCH || logo.naturalWidth === 0) { show(false); wait = setTimeout(glitch, PAUSE); return; }
      draw(canvas, paint, hidden, color, t);
      show(true);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  new IntersectionObserver(([entry]) => { stop(); if (entry.isIntersecting) wait = setTimeout(glitch, START); }).observe(logo);
}
