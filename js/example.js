// Envoyer un exemple mal reconnu : un extrait du son, la vraie partition et une remarque.
// Rien ne part tout seul : la page prépare un message, et c'est la personne qui l'envoie depuis son appli.
import { mixDown } from './sound.js';

export const LENGTH = 30;                                    // durée de l'extrait, en secondes
const HEAD = 44, HEAVY = 20e6;                               // au-delà, beaucoup de messageries refusent les fichiers joints

const header = (size, rate) => {
  const v = new DataView(new ArrayBuffer(HEAD)), word = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, HEAD - 8 + size, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, 2 * rate, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  word(36, 'data'); v.setUint32(40, size, true);
  return v;
};

/** Garde un son en 16 bits, sur une voie. `cut(from, length)` en rend un extrait, en fichier WAV. */
export function keepSound(channels, rate) {
  const data = new Blob([Int16Array.from(mixDown(channels), v => Math.round(32767 * Math.max(-1, Math.min(1, v))))]);
  return {
    duration: data.size / 2 / rate,
    cut(from = 0, length = LENGTH) {
      const part = data.slice(2 * Math.round(from * rate), 2 * Math.round((from + length) * rate));
      return new Blob([header(part.size, rate), part], { type: 'audio/wav' });
    },
  };
}

export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const plain = title => title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'morceau';

// Les navigateurs ne partagent qu'une liste fermée de fichiers : une partition MIDI ou MusicXML passe avec « .txt » au bout.
const shareable = file => /^(image\/|application\/pdf$|text\/plain$)/.test(file.type) ? file : new File([file], `${file.name}.txt`, { type: 'text/plain' });

function save(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/**
 * Branche le formulaire `form`. `address` reçoit les messages, `about()` rend les lignes qui décrivent l'analyse.
 * Rend {open(sound, title), close()}.
 */
export function createExample(form, { address, about }) {
  const $ = name => form.querySelector(`[name="${name}"]`), start = $('debut'), audio = form.querySelector('audio'), said = form.querySelector('[role="status"]');
  let sound = null, title = '', link = null;

  const extract = () => sound.cut(+start.value);
  const show = () => {
    const from = +start.value;
    form.querySelector('output').textContent = start.ariaValueText = `${clock(from)} à ${clock(Math.min(sound.duration, from + LENGTH))}`;
  };
  const load = () => { audio.pause(); if (link) URL.revokeObjectURL(link); audio.src = link = URL.createObjectURL(extract()); };
  start.oninput = show;
  start.onchange = load;
  $('partition').onchange = () => { form.querySelector('.joint').textContent = $('partition').files[0]?.name ?? ''; };

  form.onsubmit = async e => {
    e.preventDefault();
    audio.pause();
    const from = +start.value, sheet = $('partition').files[0], wav = new File([extract()], `${plain(title)} ${clock(from).replace(':', 'min')}.wav`, { type: 'audio/wav' });
    if (wav.size + (sheet?.size ?? 0) > HEAVY) { said.textContent = 'La partition est trop lourde pour un e-mail. Essaie une photo ou un PDF plus léger.'; return; }
    const subject = `Melodia : exemple « ${title} »`;
    const lines = [$('remarque').value.trim(), '', `Morceau : ${title}`, `Extrait : ${form.querySelector('output').textContent}`, `Vraie partition : ${sheet ? sheet.name : 'non jointe'}`, ...about()];
    // Le partage du téléphone joint les fichiers, mais ne sait pas remplir l'adresse.
    const files = sheet ? [wav, shareable(sheet)] : [wav];
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files })) {
      navigator.clipboard?.writeText(address).catch(() => {});
      said.textContent = `Choisis ton appli d'e-mail, puis mets ${address} comme destinataire. L'adresse est aussi dans le message.`;
      try { await navigator.share({ files, title: subject, text: [`À envoyer à ${address}`, '', ...lines].join('\n') }); return; } catch (e) {
        if (e.name === 'AbortError') { said.textContent = "Rien n'a été envoyé."; return; }
      }
    }
    save(wav);
    said.textContent = `L'extrait est dans tes téléchargements : « ${wav.name} ». Joins-le ${sheet ? `avec « ${sheet.name} » ` : ''}au message qui s'ouvre, puis envoie-le à ${address}.`;
    const mail = document.createElement('a');
    mail.href = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent([`[Joins ici l'extrait « ${wav.name} »${sheet ? ` et la partition « ${sheet.name} »` : ''}]`, '', ...lines].join('\r\n'))}`;
    mail.click();
  };

  return {
    open(channels, rate, name) {
      sound = keepSound(channels, rate);
      title = name;
      form.reset();
      form.querySelector('.joint').textContent = said.textContent = '';
      start.max = Math.max(0, Math.floor(sound.duration - LENGTH));
      start.value = 0;
      start.disabled = start.max === '0';
      show();
      load();
      form.hidden = false;
    },
    rename(name) { title = name; },
    close() { audio.pause(); form.hidden = true; sound = null; },
  };
}
