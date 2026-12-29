// L'analyse dans un fil à part : le serveur continue de répondre pendant le calcul. Une seule à la fois.
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { analyze } from '../js/melodia.js';
import { Refusal } from './refus.js';

if (!isMainThread) parentPort.on('message', ({ channels, rate, options }) => {
  try { parentPort.postMessage({ song: analyze(channels, rate, options) }); } catch (e) { parentPort.postMessage({ error: e.message }); }
});

/** Rend `analyze`, en promesse, et `close`. `patience` : le temps laissé à une analyse, en millisecondes. */
export function createWorkshop({ patience = 60000 } = {}) {
  let worker = null, last = Promise.resolve();
  const drop = () => { worker?.terminate(); worker = null; };
  const run = (channels, rate, options) => new Promise((resolve, reject) => {
    if (!worker) { worker = new Worker(new URL(import.meta.url)); worker.unref(); }
    const own = worker, end = (settle, value) => { clearTimeout(timer); own.off('message', done).off('error', fail); settle(value); };
    const timer = setTimeout(() => { drop(); end(reject, new Refusal(503, 'too_slow', "L'analyse a pris trop de temps. Essaie un extrait plus court.")); }, patience);
    const done = ({ song, error }) => error ? end(reject, new Error(error)) : end(resolve, song), fail = e => { drop(); end(reject, e); };
    own.on('message', done).on('error', fail);
    // Le son change de fil sans être copié.
    own.postMessage({ channels, rate, options }, channels.map(c => c.buffer));
  });
  return {
    analyze(...sound) { const next = last.then(() => run(...sound)); last = next.catch(() => {}); return next; },
    close: drop,
  };
}
