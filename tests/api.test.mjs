import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { after, test } from 'node:test';
import { createWorkshop } from '../api/atelier.js';
import { createApi, FORMATS } from '../api/routes.js';
import { start } from '../api/serveur.js';
import { hasFfmpeg, readWav } from '../api/son.js';
import { analyze, HARPS, muteNote, removeNote, toHarpTab, toMidi, toMusicXML } from '../js/melodia.js';
import { perform, RATE, toWav, TUNE } from './son.mjs';

const sound = perform(TUNE, { bass: [36, 43, 41, 36] }), wav = toWav(sound), song = analyze(sound, RATE, { title: 'Gamme' });
const server = await start({ port: 0, host: '127.0.0.1', maxBytes: 3e6, maxSeconds: 30 }), base = `http://127.0.0.1:${server.address().port}`;
after(() => { server.closeAllConnections(); server.close(); });
const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', body, headers });
const refused = async (response, status, code) => { assert.deepEqual([response.status, (await response.json()).error.code], [status, code]); };

test('un WAV envoyé rend sa mélodie', async () => {
  const response = await post('/v1/melody?title=Gamme', wav, { 'content-type': 'audio/wav' }), got = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual([got.title, got.key.tonic, got.size], ['Gamme', 0, 4]);
  assert.deepEqual(got.notes.map(n => n.midi), TUNE.map(n => n[0]));
});

test('chaque format sort du son comme du morceau déjà analysé, pareil', async () => {
  for (const [format, { type }] of Object.entries(FORMATS)) {
    if (format === 'json') continue;
    const direct = await post(`/v1/melody?title=Gamme&view=piano&format=${format}`, wav), later = await post(`/v1/export?view=piano&format=${format}`, JSON.stringify(song));
    assert.deepEqual([direct.status, later.status, direct.headers.get('content-type')], [200, 200, type], format);
    assert.ok(Buffer.from(await direct.arrayBuffer()).equals(Buffer.from(await later.arrayBuffer())), format);
  }
});

test('un morceau corrigé s’exporte comme avec la bibliothèque', async () => {
  const edited = removeNote(muteNote(song, 3), 0);
  assert.equal(await (await post('/v1/export?format=tab&harp=G', JSON.stringify(edited))).text(), toHarpTab(edited, 'G'));
  assert.equal(await (await post('/v1/export?format=musicxml&view=tracks', JSON.stringify(edited))).text(), toMusicXML(edited, { view: 'tracks' }));
  assert.deepEqual(new Uint8Array(await (await post('/v1/export?format=midi', JSON.stringify(edited))).arrayBuffer()), toMidi(edited));
});

test('les demandes de travers sont refusées avec leur raison', async () => {
  await refused(await post('/v1/melody?format=pdf', wav), 400, 'bad_parameter');
  await refused(await post('/v1/melody?harp=H', wav), 400, 'bad_parameter');
  await refused(await post('/v1/melody'), 400, 'empty');
  await refused(await post('/v1/melody', 'pas un son du tout, vraiment'), 415, 'unreadable');
  await refused(await post('/v1/melody', '#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n'), 415, 'unreadable');
  await refused(await post('/v1/melody', toWav(new Float32Array(RATE * 5))), 422, 'no_melody');
  await refused(await post('/v1/melody', toWav(new Float32Array(8000 * 31), 8000)), 413, 'too_long');
  await refused(await fetch(`${base}/v1/melody`), 405, 'method');
  await refused(await fetch(`${base}/ailleurs`), 404, 'not_found');
});

test('un fichier trop lourd est refusé, même sans annoncer sa taille', async () => {
  // La taille annoncée suffit : rien n'est encore envoyé.
  const announced = request(`${base}/v1/melody`, { method: 'POST', headers: { 'content-length': 4e6 } });
  announced.flushHeaders();
  const [response] = await once(announced, 'response');
  assert.equal(response.statusCode, 413);
  announced.destroy();
  const api = createApi({ maxBytes: 1000 }), body = new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(400)); } });
  await refused(await api(new Request('http://api/v1/melody', { method: 'POST', body, duplex: 'half' })), 413, 'too_big');
});

test('un morceau de travers est refusé sans bloquer le serveur', async () => {
  const bad = { notes: [{ midi: 60.5, at: 0, ticks: 12 }], more: [{ midi: 60, at: 1, ticks: 12 }], long: [{ midi: 60, at: 0, ticks: 1e12 }], none: [null] };
  for (const notes of Object.values(bad)) await refused(await post('/v1/export', JSON.stringify({ ...song, notes })), 422, 'bad_song');
  for (const wrong of [{ size: 0 }, { parts: 5 }, { tempo: 'vite' }, { key: null }, { key: { tonic: 0, fifths: .5 } }, { chords: [{}] }, { tracks: [{ id: 'autre', notes: [] }] }, { box: { begin: 0, end: 7, long: 0 } }])
    await refused(await post('/v1/export?format=svg', JSON.stringify({ ...song, ...wrong })), 422, 'bad_song');
  await refused(await post('/v1/export', 'null'), 422, 'bad_song');
  await refused(await post('/v1/export', '{'), 422, 'bad_song');
});

test('seuls les sites autorisés peuvent appeler depuis un navigateur', async () => {
  const from = (origin, options) => createApi(options ?? {})(new Request('http://api/', { headers: { origin } }));
  for (const origin of ['https://harpsistant.phbrk.fr', 'https://phbrk.fr', 'http://localhost:8080']) assert.equal((await from(origin)).headers.get('access-control-allow-origin'), origin);
  for (const origin of ['https://autre.fr', 'https://phbrk.fr.autre.fr', 'https://fauxphbrk.fr', 'http://harpsistant.phbrk.fr', 'null']) {
    const response = await from(origin);
    assert.deepEqual([response.status, response.headers.get('access-control-allow-origin')], [403, null], origin);
  }
  assert.equal((await from('https://autre.fr', { origins: ['https://autre.fr'] })).status, 200);
  const ask = await fetch(`${base}/v1/melody`, { method: 'OPTIONS', headers: { origin: 'https://harpsistant.phbrk.fr', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  assert.deepEqual([ask.status, ask.headers.get('access-control-allow-headers')], [204, 'content-type']);
});

test('au-delà des places, le serveur dit de revenir, puis reprend', async () => {
  let release;
  const wait = new Promise(ok => { release = ok; }), api = createApi({ slots: 1, decode: async () => { await wait; return { channels: [], rate: 1 }; }, analyze: async () => song });
  const ask = () => api(new Request('http://api/v1/melody', { method: 'POST', body: 'x' })), first = ask(), second = await ask();
  assert.equal(second.headers.get('retry-after'), '10');
  await refused(second, 503, 'busy');
  release();
  assert.equal((await first).status, 200);
  assert.equal((await ask()).status, 200);
});

test('une analyse trop longue est arrêtée, et la suivante marche', async () => {
  const slow = createWorkshop({ patience: 1 });
  await assert.rejects(slow.analyze([Float32Array.from(sound)], RATE, {}), { code: 'too_slow' });
  slow.close();
  const shop = createWorkshop(), both = await Promise.all([shop.analyze([Float32Array.from(sound)], RATE, {}), shop.analyze([Float32Array.from(sound)], RATE, {})]);
  shop.close();
  assert.deepEqual(both.map(s => s.notes.length), [TUNE.length, TUNE.length]);
});

test('le WAV se lit dans ses formes courantes', () => {
  const make = (format, bits, count, write) => {
    const b = Buffer.alloc(44 + 100 * count * bits / 8);
    b.write('RIFF', 0); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(format, 20); b.writeUInt16LE(count, 22); b.writeUInt32LE(44100, 24); b.writeUInt16LE(bits, 34);
    b.write('data', 36); b.writeUInt32LE(0xffffffff, 40);              // taille laissée fausse par un enregistreur
    for (let i = 0; i < 100 * count; i++) write(b, 44 + i * bits / 8);
    return b;
  };
  const kinds = [[1, 8, 1, (b, i) => b.writeUInt8(64, i)], [1, 16, 2, (b, i) => b.writeInt16LE(-16384, i)], [1, 24, 2, (b, i) => b.writeIntLE(-4194304, i, 3)], [1, 32, 1, (b, i) => b.writeInt32LE(-1073741824, i)], [3, 32, 2, (b, i) => b.writeFloatLE(-.5, i)]];
  for (const kind of kinds) {
    const { channels: [x], rate } = readWav(make(...kind));
    assert.deepEqual([x.length, rate], [100, 44100]);
    assert.ok(x.every(v => Math.abs(v + .5) < 1e-6), kind.slice(0, 3).join());
  }
  assert.equal(readWav(make(1, 12, 2, () => {})), null);
});

test('les sons compressés passent par ffmpeg', { skip: !hasFfmpeg() && 'ffmpeg absent' }, async () => {
  for (const [kind, ...codec] of [['mp3'], ['ogg', '-c:a', 'flac'], ['matroska', '-c:a', 'aac']]) {
    const { stdout } = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', ...codec, '-f', kind, 'pipe:1'], { input: wav, maxBuffer: 1e8 });
    const response = await post('/v1/melody', stdout), got = await response.json();
    assert.equal(response.status, 200, `${kind} ${JSON.stringify(got.error)}`);
    assert.deepEqual(got.notes.map(n => n.midi), TUNE.map(n => n[0]), kind);
  }
});

test('la documentation dit ce que fait l’API', async () => {
  const docs = JSON.parse(readFileSync(new URL('../api/openapi.json', import.meta.url))), about = await (await fetch(base)).json();
  assert.deepEqual(await (await fetch(base + about.docs)).json(), docs);
  for (const path of ['/v1/melody', '/v1/export']) {
    const { parameters, responses } = docs.paths[path].post, values = name => parameters.find(p => p.name === name).schema.enum;
    assert.deepEqual([values('format'), values('harp')], [Object.keys(FORMATS), HARPS]);
    assert.deepEqual(Object.keys(responses[200].content), Object.values(FORMATS).map(f => f.type.split(';')[0]));
  }
});
