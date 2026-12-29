// La lecture d'une partition prend quelques secondes : elle se fait à l'écart de l'écran pour ne pas le figer.
import { readSheet } from './omr.js';

onmessage = ({ data }) => {
  try {
    const { image, staves, sharps, meter } = readSheet(data);
    // Une fonction ne passe pas d'un fil à l'autre : la ligne du bas est relevée tous les huit pixels.
    const flat = staves.map(({ y, ...s }) => ({ ...s, ys: Array.from({ length: Math.ceil(image.w / 8) + 1 }, (_, i) => y(i * 8)) }));
    postMessage({ image, staves: flat, sharps, meter }, [image.data.buffer]);
  } catch (e) { postMessage({ error: e.message }); }
};
