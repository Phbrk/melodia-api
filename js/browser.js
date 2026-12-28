// Ce qui dépend du navigateur : le micro, les fichiers, et l'analyse en arrière-plan.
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

const RECORDER = `registerProcessor('melodia', class extends AudioWorkletProcessor {
  process([[x]]) { if (x) this.port.postMessage(x.slice()); return true; }
});`;

/**
 * Écoute le micro. Rend {stop} : `stop()` coupe le micro et rend {channels, rate}.
 * `onLevel` reçoit le volume, de 0 à 1, plusieurs fois par seconde. À appeler depuis un geste (un clic).
 */
export async function listen({ onLevel = () => {} } = {}) {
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
    throw e;
  }
  const parts = [], source = context.createMediaStreamSource(stream), node = new AudioWorkletNode(context, 'melodia', { numberOfOutputs: 0 });
  let top = 0;
  node.port.onmessage = ({ data }) => {
    parts.push(data);
    for (const v of data) top = Math.max(top, Math.abs(v));
    if (parts.length % 12 === 0) { onLevel(top); top = 0; }
  };
  source.connect(node);
  return {
    stop() {
      node.port.onmessage = null;
      source.disconnect();
      stream.getTracks().forEach(t => t.stop());
      const rate = context.sampleRate, x = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { x.set(p, at); at += p.length; }
      context.close();
      return { channels: [x], rate };
    },
  };
}

/**
 * Joue la mélodie trouvée, avec ses accords en fond, pour la comparer au morceau. Rend une fonction qui l'arrête.
 * `onNote` reçoit le rang de la note au moment où on l'entend, et `null` pendant un silence.
 * `from` : l'instant du morceau où commencer. `onEnd` reçoit l'instant où on l'a arrêtée, pour reprendre, ou `null` si elle est allée au bout.
 */
export function play(song, { chords = true, onEnd = () => {}, onNote = () => {}, from = song.notes[0]?.start ?? 0 } = {}) {
  const context = new AudioContext(), start = context.currentTime + .1, zero = from;
  const tone = (midi, on, to, type, loud) => {
    const o = context.createOscillator(), g = context.createGain(), a = start + Math.max(0, on - zero), b = start + to - zero;
    if (b <= a) return;
    o.type = type;
    o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    g.gain.setValueAtTime(0, a);
    g.gain.linearRampToValueAtTime(loud, a + .015);
    g.gain.setValueAtTime(loud, Math.max(a + .015, b - .04));
    g.gain.linearRampToValueAtTime(0, b);
    o.connect(g).connect(context.destination);
    o.start(a);
    o.stop(b);
  };
  const last = song.notes.at(-1)?.end ?? 0;
  for (const n of song.notes) tone(n.midi, n.start, n.end, 'triangle', .3);
  if (chords) for (const c of song.chords) for (const d of c.quality === 'm' ? [0, 3, 7] : [0, 4, 7]) tone(48 + (c.root + d) % 12, song.beats[c.beat], Math.min(last, song.beats[c.beat + c.beats]), 'sine', .05);
  let open = true, current = null, frame = 0;
  const show = i => { if (i !== current) { current = i; onNote(i); } };
  const place = () => context.currentTime - (context.outputLatency || 0) - start + zero;
  const follow = () => {
    const now = place(), i = song.notes.findIndex(n => n.start <= now && now < n.end);
    show(i < 0 ? null : i);
    frame = requestAnimationFrame(follow);
  };
  follow();
  const close = at => { if (open) { open = false; clearTimeout(timer); cancelAnimationFrame(frame); context.close(); onEnd(at); } };
  const stop = () => close(Math.max(zero, place()));
  const timer = setTimeout(() => close(null), (last - zero + .4) * 1000);
  return stop;
}

let voice = null;
/** Fait entendre une note, brièvement : pour savoir ce qu'on écrit. */
export function sound(midi) {
  voice ??= new AudioContext();
  voice.resume();
  const o = voice.createOscillator(), g = voice.createGain(), now = voice.currentTime;
  o.type = 'triangle';
  o.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  g.gain.setValueAtTime(.25, now);
  g.gain.exponentialRampToValueAtTime(.001, now + .35);
  o.connect(g).connect(voice.destination);
  o.start(now);
  o.stop(now + .35);
}
