// L'analyse, à l'écart de l'écran pour ne pas le figer.
import { analyze } from './melodia.js';

onmessage = ({ data: { id, channels, rate, options } }) => {
  try { postMessage({ id, song: analyze(channels, rate, options) }); } catch (e) { postMessage({ id, error: e.message }); }
};
