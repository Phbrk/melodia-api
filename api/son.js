// D'un fichier audio reçu à une seule voie d'échantillons. Le WAV se lit ici ; les autres formats passent par ffmpeg, s'il est installé.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Refusal } from './refus.js';

const RATE = 22050, PATIENCE = 30000;                        // la même cadence que dans le navigateur
// Des sons et des vidéos courants. Ni listes de lecture ni formats qui feraient lire une autre adresse.
const KNOWN = 'wav,mp3,ogg,flac,aac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm';

const unreadable = () => new Refusal(415, 'unreadable', "Ce fichier n'est pas un son que l'API sait lire.");
const tooLong = most => new Refusal(413, 'too_long', `Le son dure plus de ${Math.round(most / 60)} minutes.`);

export const hasFfmpeg = () => !spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).error;

const isWav = b => b.length > 12 && String.fromCharCode(...b.subarray(0, 4), ...b.subarray(8, 12)) === 'RIFFWAVE';

/** Lit un WAV non compressé (8, 16, 24 ou 32 bits, ou 32 bits flottants), voies mélangées. Rend null s'il est d'une autre sorte. */
export function readWav(bytes, most = Infinity) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format = 0, count = 0, rate = 0, bits = 0;
  for (let at = 12; at + 8 <= v.byteLength;) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4)), size = v.getUint32(at + 4, true), from = at + 8;
    if (id === 'fmt ' && from + 16 <= v.byteLength) {
      [format, count, rate, bits] = [v.getUint16(from, true), v.getUint16(from + 2, true), v.getUint32(from + 4, true), v.getUint16(from + 14, true)];
      if (format === 0xfffe && size >= 26 && from + 26 <= v.byteLength) format = v.getUint16(from + 24, true);
    }
    if (id === 'data') {
      const get = { '1/8': i => (v.getUint8(i) - 128) / 128, '1/16': i => v.getInt16(i, true) / 32768, '1/24': i => (v.getUint16(i, true) | v.getInt8(i + 2) << 16) / 8388608, '1/32': i => v.getInt32(i, true) / 2147483648, '3/32': i => v.getFloat32(i, true) }[`${format}/${bits}`];
      if (!get || count < 1 || count > 8 || rate < 8000 || rate > 192000) return null;
      // Un enregistreur qui écrit au fil de l'eau peut laisser une taille fausse : on s'arrête au bout du fichier.
      const step = bits / 8, n = Math.floor(Math.min(size, v.byteLength - from) / step / count), x = new Float32Array(n);
      if (n / rate > most) throw tooLong(most);
      for (let i = 0, p = from; i < n; i++) {
        let sum = 0;
        for (let c = 0; c < count; c++, p += step) sum += get(p);
        x[i] = Number.isFinite(sum) ? sum / count : 0;
      }
      return { channels: [x], rate };
    }
    at = from + size + size % 2;
  }
  return null;
}

/** Fait lire le fichier par ffmpeg. Il passe par le disque, le temps de la lecture : beaucoup de .m4a se lisent en commençant par la fin. */
async function convert(bytes, most) {
  const folder = await mkdtemp(join(tmpdir(), 'melodia-'));
  try {
    const file = join(folder, 'son');
    await writeFile(file, bytes);
    const parts = [], tool = spawn('ffmpeg', ['-v', 'error', '-nostdin', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-format_whitelist', KNOWN, '-i', file,
      '-map', '0:a:0', '-t', String(most + 1), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: PATIENCE, killSignal: 'SIGKILL' });
    tool.stdout.on('data', p => parts.push(p));
    const code = await new Promise((resolve, reject) => { tool.on('error', reject); tool.on('close', resolve); });
    const all = Buffer.concat(parts);
    if (code !== 0 || !all.length) throw unreadable();
    const x = new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length - all.length % 4));
    if (x.length / RATE > most) throw tooLong(most);
    return { channels: [x], rate: RATE };
  } finally { await rm(folder, { recursive: true, force: true }); }
}

export async function decode(bytes, most, { ffmpeg = false } = {}) {
  const sound = isWav(bytes) ? readWav(bytes, most) : null;
  if (sound) return sound;
  if (!ffmpeg) throw unreadable();
  return convert(bytes, most);
}
