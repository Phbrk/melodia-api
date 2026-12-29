// L'API REST : une demande entre, une réponse sort (objets Request et Response du web). Rien n'est gardé.
// Ne dépend ni de Node ni d'un hébergeur : `serveur.js` la branche sur Node et lui donne de quoi décoder et analyser.
import { HARPS, toAbc, toHarpTab, toMidi, toMusicXML, toSvg, VERSION } from '../js/melodia.js';
import { checkSong } from './morceau.js';
import { Refusal } from './refus.js';

const VIEWS = ['melody', 'piano', 'tracks'], TITLE = 200, SONG_BYTES = 2e6;
// Quatre décimales suffisent à une seconde : la réponse en est bien plus courte.
const toJson = song => JSON.stringify(song, (_, v) => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);

export const FORMATS = {
  json: { type: 'application/json', write: toJson },
  tab: { type: 'text/plain; charset=utf-8', write: (song, { harp }) => toHarpTab(song, harp) },
  abc: { type: 'text/vnd.abc; charset=utf-8', write: toAbc },
  midi: { type: 'audio/midi', write: toMidi },
  musicxml: { type: 'application/vnd.recordare.musicxml+xml', write: toMusicXML },
  svg: { type: 'image/svg+xml', write: toSvg },
};

/** Les sites autorisés par défaut : ceux de phbrk.fr, et une appli en cours de développement. */
const HOME = /^https:\/\/([a-z0-9-]+\.)*phbrk\.fr$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function choices(query) {
  const pick = (name, list, fallback) => {
    const value = query.get(name) || fallback;
    if (value !== null && !list.includes(value)) throw new Refusal(400, 'bad_parameter', `« ${name} » doit être : ${list.join(', ')}.`);
    return value;
  };
  return { format: pick('format', Object.keys(FORMATS), 'json'), view: pick('view', VIEWS, 'melody'), harp: pick('harp', HARPS, null) };
}

/** Lit le corps de la demande sans jamais dépasser `most` octets. */
async function read(request, most) {
  const tooBig = () => new Refusal(413, 'too_big', `Le fichier dépasse ${Math.round(most / 1e6)} Mo.`);
  if (Number(request.headers.get('content-length')) > most) throw tooBig();
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > most) throw tooBig();
    parts.push(part);
  }
  if (!size) throw new Refusal(400, 'empty', 'La demande ne contient rien.');
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
}

/**
 * Rend la fonction qui répond aux demandes.
 * `decode(octets, secondes)` : une promesse de {channels, rate}. `analyze(channels, rate, options)` : une promesse du morceau, ou null.
 * `origins` : les sites autorisés à appeler depuis un navigateur, ou ['*'] ; sans précision, ceux de phbrk.fr.
 * `slots` : combien d'audios à la fois, en comptant ceux qui attendent. `docs` : la description OpenAPI, en texte.
 */
export function createApi({ decode, analyze, docs, formats = ['wav'], origins = null, maxBytes = 32e6, maxSeconds = 600, slots = 4 }) {
  const allowed = origin => origins ? origins.includes('*') || origins.includes(origin) : HOME.test(origin);
  let busy = 0;

  const send = (song, options) => {
    const { type, write } = FORMATS[options.format];
    return new Response(write(song, options), { headers: { 'content-type': type } });
  };

  const routes = {
    'GET /': () => Response.json({ name: 'Melodia', version: VERSION, docs: '/openapi.json', audio: formats, formats: Object.keys(FORMATS), harps: HARPS, maxBytes, maxSeconds }),
    'GET /openapi.json': () => new Response(docs, { headers: { 'content-type': 'application/json' } }),
    async 'POST /v1/melody'(request, query) {
      const options = choices(query), title = (query.get('title') ?? '').trim().slice(0, TITLE) || undefined;
      if (busy >= slots) throw new Refusal(503, 'busy', 'Trop de demandes à la fois. Réessaie dans quelques secondes.');
      busy++;
      try {
        const { channels, rate } = await decode(await read(request, maxBytes), maxSeconds);
        const song = await analyze(channels, rate, { title });
        if (!song?.notes.length) throw new Refusal(422, 'no_melody', 'Aucune mélodie entendue : le son est silencieux, trop court ou sans note nette.');
        return send(song, options);
      } finally { busy--; }
    },
    async 'POST /v1/export'(request, query) {
      const options = choices(query), song = checkSong(await read(request, SONG_BYTES));
      try { return send(song, options); } catch { throw new Refusal(422, 'bad_song', 'Ce morceau ne peut pas être écrit.'); }
    },
  };

  async function answer(request, origin) {
    // Un site inconnu est refusé avant tout calcul. Une appli hors navigateur n'envoie pas d'origine.
    if (origin && !allowed(origin)) throw new Refusal(403, 'origin', "Ce site n'est pas autorisé à utiliser cette API.");
    const { pathname, searchParams } = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
    const route = Object.hasOwn(routes, `${request.method} ${pathname}`) && routes[`${request.method} ${pathname}`];
    if (route) return route(request, searchParams);
    const others = Object.keys(routes).filter(r => r.endsWith(` ${pathname}`)).map(r => r.split(' ')[0]);
    if (others.length) throw new Refusal(405, 'method', `Cette adresse s'utilise avec ${others.join(', ')}.`, { allow: others.join(', ') });
    throw new Refusal(404, 'not_found', "Cette adresse n'existe pas.");
  }

  return async request => {
    const origin = request.headers.get('origin');
    let response;
    try { response = await answer(request, origin); } catch (e) {
      if (!(e instanceof Refusal)) console.error(e);
      const { status, code, message, headers } = e instanceof Refusal ? e : new Refusal(500, 'internal', "L'analyse a échoué.");
      response = Response.json({ error: { code, message } }, { status, headers });
      if (status === 503) response.headers.set('retry-after', '10');
    }
    response.headers.set('vary', 'Origin');
    response.headers.set('cache-control', 'no-store');
    response.headers.set('x-content-type-options', 'nosniff');
    if (origin && allowed(origin)) {
      response.headers.set('access-control-allow-origin', origin);
      response.headers.set('access-control-expose-headers', 'Retry-After');
    }
    return response;
  };
}
