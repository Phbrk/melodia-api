// Ce qui dépend du navigateur : le micro, les fichiers, et l'analyse en arrière-plan.
import { createResampler, RATE } from './sound.js';
import { createVoice, schedule } from './voice.js';
let worker = null, count = 0;
const waiting = new Map();

/** Comme `analyze`, sans figer l'écran. Rend une promesse. Le son reste sur l'appareil. */
export function analyzeInBackground(channels, rate, options = {}) {
  if (!worker) {
    // Un worker doit venir du site qui l'ouvre : ce petit module local permet d'utiliser Melodia depuis un autre site.
    const url = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL('./worker.js', import.meta.url).href)};`], { type: 'text/javascript' }));
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      const { resolve, reject } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) reject(new Error(data.error)); else resolve(data.song);
    };
    worker.onerror = e => {
      for (const { reject } of waiting.values()) reject(new Error(e.message || "L'analyse n'a pas pu démarrer"));
      waiting.clear();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    waiting.set(++count, { resolve, reject });
    worker.postMessage({ id: count, channels, rate, options });
  });
}

/** Lit un fichier audio ou vidéo : {channels, rate}. */
export async function readFile(file) {
  const audio = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(await file.arrayBuffer());
  return { channels: Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)), rate: audio.sampleRate };
}

// L'iPhone demande à quoi sert le son : pour jouer seulement, le bouton silencieux ne le coupe plus, mais le micro est refusé.
const session = type => { if (navigator.audioSession) navigator.audioSession.type = type; };
const aloud = () => { if (navigator.audioSession?.type !== 'play-and-record') session('playback'); };

const RECORDER = `registerProcessor('melodia', class extends AudioWorkletProcessor {
  process([[x]]) { if (x) this.port.postMessage(x.slice()); return true; }
});`;

/**
 * Écoute le micro, écran allumé. Rend {stop} : `stop()` coupe le micro et rend {channels, rate}.
 * `onLevel` reçoit le volume, de 0 à 1, plusieurs fois par seconde. À appeler depuis un geste (un clic).
 */
export async function listen({ onLevel = () => {} } = {}) {
  session('play-and-record');
  const context = new AudioContext();
  let stream;
  try {
    // Les traitements prévus pour la voix au téléphone effacent la musique.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const url = URL.createObjectURL(new Blob([RECORDER], { type: 'text/javascript' }));
    await context.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    await context.resume();
  } catch (e) {
    stream?.getTracks().forEach(t => t.stop());
    context.close();
    session('auto');
    throw e;
  }
  const kept = createResampler(context.sampleRate), source = context.createMediaStreamSource(stream), node = new AudioWorkletNode(context, 'melodia', { numberOfOutputs: 0 });
  let top = 0, count = 0, open = true, lock = null;
  // Un téléphone qui éteint son écran coupe le micro.
  navigator.wakeLock?.request('screen').then(l => { if (open) lock = l; else l.release(); }).catch(() => {});
  node.port.onmessage = ({ data }) => {
    kept.push(data);
    for (const v of data) top = Math.max(top, Math.abs(v));
    if (++count % 12 === 0) { onLevel(top); top = 0; }
  };
  source.connect(node);
  return {
    stop() {
      node.port.onmessage = null;
      source.disconnect();
      stream.getTracks().forEach(t => t.stop());
      open = false;
      lock?.release();
      context.close();
      session('auto');
      return { channels: [kept.end()], rate: RATE };
    },
  };
}

/**
 * Joue la mélodie trouvée, avec ses accords en fond, pour la comparer au morceau. Rend une fonction qui l'arrête.
 * `onNote` reçoit le rang de la note au moment où on l'entend, et `null` pendant un silence.
 * `from` : l'instant du morceau où commencer. `onEnd` reçoit l'instant où on l'a arrêtée, pour reprendre, ou `null` si elle est allée au bout.
 */
export function play(song, { chords = true, onEnd = () => {}, onNote = () => {}, from = song.notes[0]?.start ?? 0 } = {}) {
  aloud();
  const context = new AudioContext(), voice = createVoice(context), start = context.currentTime + .1, zero = from;
  schedule(voice, song, { start, from, chords });
  const last = song.notes.at(-1)?.end ?? 0;
  let open = true, current = null, frame = 0;
  const show = i => { if (i !== current) { current = i; onNote(i); } };
  const place = () => context.currentTime - (context.outputLatency || 0) - start + zero;
  const follow = () => {
    const now = place(), i = song.notes.findIndex(n => !n.muted && n.start <= now && now < n.end);
    show(i < 0 ? null : i);
    frame = requestAnimationFrame(follow);
  };
  follow();
  const close = at => { if (open) { open = false; clearTimeout(timer); cancelAnimationFrame(frame); voice.hush(context.currentTime); setTimeout(() => context.close(), 150); onEnd(at); } };
  const stop = () => close(Math.max(zero, place()));
  const timer = setTimeout(() => close(null), (last - zero + .9) * 1000);
  return stop;
}

let own = null;
/** Fait entendre une note, brièvement : pour savoir ce qu'on écrit. */
export function sound(midi) {
  aloud();
  if (!own) { const context = new AudioContext(); own = { context, voice: createVoice(context) }; }
  own.context.resume();
  const now = own.context.currentTime + .01;
  own.voice.note(midi, now, now + .4, .3);
}
