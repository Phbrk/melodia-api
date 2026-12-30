// Le son de la lecture : un piano électrique doux, calculé sur place, sans échantillon à télécharger.
import { timeAt, TICKS } from './quantize.js';
import { leftHand } from './score.js';

const HARMONICS = [0, 1, .42, .2, .1, .05, .025];

/** La résonance d'une petite pièce : un souffle qui s'éteint, de plus en plus sourd. */
function room(context) {
  const n = Math.round(context.sampleRate * 1.2), buffer = context.createBuffer(2, n, context.sampleRate);
  for (let c = 0; c < 2; c++) {
    const x = buffer.getChannelData(c);
    let last = 0;
    for (let i = 0; i < n; i++) x[i] = last += (Math.random() * 2 - 1 - last) * .35 * (1 - .8 * i / n);
    for (let i = 0; i < n; i++) x[i] *= Math.exp(-5 * i / n) * (1 - i / n) * Math.min(1, i / 300);
  }
  return buffer;
}

/** Un instrument prêt à jouer dans `context` : `note(midi, from, to, loud)` et `hush(at)`, qui éteint tout sans claquer. */
export function createVoice(context) {
  const wave = context.createPeriodicWave(new Float32Array(HARMONICS.length), Float32Array.from(HARMONICS));
  const mix = context.createGain(), echo = context.createConvolver(), wet = context.createGain(), limit = context.createDynamicsCompressor(), out = context.createGain();
  echo.buffer = room(context);
  wet.gain.value = .22;
  limit.threshold.value = -12;
  limit.ratio.value = 6;
  out.gain.value = .5;   // le compresseur remonte le niveau : on garde de la marge
  mix.connect(limit);
  mix.connect(echo).connect(wet).connect(limit);
  limit.connect(out).connect(context.destination);

  const note = (midi, from, to, loud) => {
    const hz = 440 * 2 ** ((midi - 69) / 12), tone = context.createBiquadFilter(), gain = context.createGain(), end = Math.max(to, from + .06);
    // L'attaque est claire, puis le son s'adoucit et s'éteint lentement, plus vite dans l'aigu.
    tone.type = 'lowpass';
    tone.Q.value = .3;
    tone.frequency.setValueAtTime(Math.min(7000, hz * 7), from);
    tone.frequency.setTargetAtTime(Math.min(4000, hz * 2.5), from, .18);
    gain.gain.setValueAtTime(0, from);
    gain.gain.linearRampToValueAtTime(loud, from + .008);
    gain.gain.setTargetAtTime(loud * .25, from + .008, .9 * 2 ** ((60 - midi) / 24));
    gain.gain.setTargetAtTime(0, end, .07);
    tone.connect(gain).connect(mix);
    // Deux sources à peine désaccordées : le son respire.
    for (const cents of [-2.5, 2.5]) {
      const o = context.createOscillator();
      o.setPeriodicWave(wave);
      o.frequency.value = hz;
      o.detune.value = cents;
      o.connect(tone);
      o.start(from);
      o.stop(end + .5);
    }
  };
  return { note, hush: at => out.gain.setTargetAtTime(0, at, .02) };
}

/** Programme la mélodie à partir de l'instant `from` du morceau, `start` étant l'heure du départ dans `context`. */
export function schedule(voice, song, { start, from, chords }) {
  const place = (a, b, midi, loud, late = 0) => { if (b > from) voice.note(midi, start + Math.max(0, a - from) + late, start + b - from, loud); };
  for (const n of song.notes) if (!n.muted) place(n.start, n.end, n.midi, .3);
  const last = song.notes.at(-1)?.end ?? 0;
  if (chords) for (const c of leftHand(song)) {
    const a = timeAt(song.beats, c.at / TICKS), b = Math.min(last, timeAt(song.beats, (c.at + c.ticks) / TICKS));
    if (b > a) [...c.pitches, c.third].forEach((midi, i) => place(a, b, midi, i ? .07 : .15, i * .014));   // la basse porte le morceau
  }
}
