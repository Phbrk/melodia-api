// La page, dans un vrai navigateur au format téléphone. `CHROMIUM` donne son chemin ; sinon, le Chrome installé.
// `MOTEUR=webkit` : le moteur de Safari, avec le micro simulé du moteur.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { perform, toWav, TUNE } from '../son.mjs';

const ROOT = join(import.meta.dirname, '../..'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const sound = toWav(perform(TUNE, { bass: [36, 43, 41, 36] })), file = { name: 'gamme.wav', mimeType: 'audio/wav', buffer: sound };
const server = createServer(async (q, r) => {
  const path = normalize(new URL(q.url, 'http://x').pathname).replace(/^\/$/, '/index.html');
  try { const data = await readFile(join(ROOT, path)); r.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'text/plain' }).end(data); } catch { r.writeHead(404).end(); }
});
const safari = process.env.MOTEUR === 'webkit';
let browser, context, page, url, folder, trouble;

before(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${server.address().port}/`;
  folder = await mkdtemp(join(tmpdir(), 'melodia-'));
  await writeFile(join(folder, 'micro.wav'), sound);
  browser = safari ? await webkit.launch({ args: ['--features=+MockCaptureDevices,+RequiresUserGestureForAudioPlayback'] }) : await chromium.launch({
    ...process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' },
    args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${join(folder, 'micro.wav')}`],
  });
});
after(async () => { await browser?.close(); server.close(); await rm(folder, { recursive: true, force: true }); });

beforeEach(async () => {
  trouble = [];
  context = await browser.newContext({ viewport: { width: 412, height: 840 }, hasTouch: true, isMobile: true, permissions: ['microphone'] });
  page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => trouble.push(e.message));
  page.on('request', r => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) trouble.push(`Requête extérieure : ${r.url()}`); });
  await page.goto(url);
});
afterEach(async () => { await context.close(); assert.deepEqual(trouble, []); });

const open = async () => { await page.setInputFiles('#fichier', file); await page.waitForSelector('.m-score svg'); };
const heads = () => page.locator('[data-of="melody"]').count(), tab = () => page.textContent('#tablature');
const choose = note => page.locator(`[data-note="${note}"]`).first().tap();

test('un fichier devient une partition, sans rien envoyer ailleurs', async () => {
  await open();
  assert.equal(await heads(), TUNE.length);
  assert.match(await page.textContent('#infos'), /^Do majeur, mesure à 4\/4, 1(19|20|21) temps/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
});

test('le nom se lit Melodia, et M3lod!a seulement pendant le glitch', async () => {
  assert.ok(await page.getByRole('heading', { level: 1, name: 'Melodia' }).isVisible());
  const seen = at => page.evaluate(at => {
    const parts = ['.logo-plain', '.logo-glitch'].map(s => document.querySelector(s));
    for (const a of parts.flatMap(p => p.getAnimations())) { a.pause(); a.currentTime = at; }
    return parts.map(p => getComputedStyle(p).opacity);
  }, at);
  assert.deepEqual(await seen(10000), ['1', '0']);
  assert.deepEqual(await seen(2900), ['0', '1']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.deepEqual(await page.evaluate(() => [document.querySelector('.logo-plain').getAnimations().length, getComputedStyle(document.querySelector('.logo-glitch')).opacity]), [0, '0']);
});

test('le micro donne aussi une partition', async () => {
  await page.click('#ecouter');
  await page.waitForFunction(() => /depuis 7 s/.test(document.querySelector('#etat').textContent));
  await page.click('#ecouter');
  await page.waitForSelector('.m-score svg');
  assert.ok(await heads() >= (safari ? 1 : 8));            // le micro simulé de WebKit ne joue que quelques bips
});

test('l’écoute dure jusqu’à dix minutes, écran allumé, puis s’écrit toute seule', async () => {
  await page.evaluate(() => {
    window.lock = 'aucun';
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.lock = 'tenu'; return { release: async () => { window.lock = 'rendu'; } }; } }, configurable: true });
    const now = Date.now;
    window.later = 0;
    Date.now = () => now() + window.later;
  });
  const said = text => page.waitForFunction(t => document.querySelector('#etat').textContent.includes(t), text);
  await page.click('#ecouter');
  await said('depuis 4 s');
  assert.equal(await page.evaluate(() => window.lock), 'tenu');
  await page.evaluate(() => { window.later = 585000; });
  await said('depuis 9 min 5');
  await page.evaluate(() => { window.later = 600000; });
  await page.waitForFunction(() => document.querySelector('#libelle').textContent === 'Écouter');
  assert.equal(await page.evaluate(() => window.lock), 'rendu');
  await page.waitForFunction(() => !document.querySelector('#ecouter').disabled);
});

test('sur iPhone, le mode silencieux ne coupe pas la lecture, et le micro s’ouvre encore après', async () => {
  // Le réglage du son d'un iPhone, que les navigateurs d'ordinateur n'ont pas. Il refuse le micro à une page qui ne fait que jouer.
  await page.evaluate(() => {
    const session = { type: 'auto' }, media = navigator.mediaDevices, ask = media.getUserMedia.bind(media);
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true });
    media.getUserMedia = async o => { if (session.type === 'playback') throw new DOMException('', 'InvalidStateError'); return ask(o); };
    window.media = media;
  });
  const kind = () => page.evaluate(() => navigator.audioSession.type);
  await open();
  await page.click('.m-play');
  await page.waitForSelector('.m-played');
  assert.equal(await kind(), 'playback');
  await page.click('#ecouter');
  await page.waitForFunction(() => /J'écoute/.test(document.querySelector('#etat').textContent));
  assert.equal(await kind(), 'play-and-record');
  await page.click('#ecouter');
  assert.equal(await kind(), 'auto');
});

test('un fichier illisible le dit', async () => {
  await page.setInputFiles('#fichier', { name: 'x.wav', mimeType: 'audio/wav', buffer: Buffer.from('rien') });
  await page.getByText("Ce fichier n'a pas pu être lu.").waitFor();
});

// Le doigt qui glisse ne se simule que dans Chrome.
test('glisser une note la change, seulement si elle est choisie', { skip: safari }, async () => {
  await open();
  const touch = await context.newCDPSession(page), send = (type, x, y) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const slide = async dy => {
    const zone = page.locator('[data-note="4"]').first();
    await zone.scrollIntoViewIfNeeded();
    const r = await zone.boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    await send('touchStart', x, y);
    for (let i = 1; i <= 8; i++) await send('touchMove', x, y + dy * i / 8);
    await send('touchEnd');
    await page.waitForTimeout(150);
  };
  const first = await tab();
  await slide(-28);
  assert.equal(await tab(), first);
  await choose(4);
  assert.equal(await page.textContent('.m-note'), 'Sol');
  await slide(-28);
  assert.equal(await page.textContent('.m-note'), 'Ré');
  assert.notEqual(await tab(), first);
  await page.click('.m-undo');
  assert.equal(await tab(), first);
});

test('glisser une note à la souris la change', async () => {
  await open();
  const zone = page.locator('[data-note="4"]').first();
  await zone.scrollIntoViewIfNeeded();
  const r = await zone.boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 28, { steps: 8 });
  await page.mouse.up();
  assert.equal(await page.textContent('.m-note'), 'Ré');
});

test('supprimer et décaler une note, puis tout annuler', async () => {
  await open();
  const first = await tab();
  await choose(2);
  await page.click('[data-shift="1"]');
  assert.equal(await page.textContent('.m-note'), 'Fa');
  await page.click('.m-remove');
  assert.equal(await heads(), TUNE.length - 1);
  await page.click('.m-undo');
  await page.click('.m-undo');
  assert.equal(await tab(), first);
  assert.ok(await page.isHidden('.m-undo'));
});

test('une note se coupe et retrouve le son, sans quitter la partition', async () => {
  await open();
  const first = await tab();
  await choose(2);
  await page.click('.m-mute');
  assert.equal(await heads(), TUNE.length);
  assert.equal(await page.locator('.muette').count(), 1);
  assert.equal(await page.getAttribute('.m-mute', 'aria-pressed'), 'true');
  assert.notEqual(await tab(), first);
  await page.click('.m-mute');
  assert.equal(await tab(), first);
});

test('une mesure d’une autre piste remplace celle de la mélodie', async () => {
  await open();
  await page.click('[data-view="tracks"]');
  const first = await tab();
  await page.locator('[data-bar="1"][data-track="bass"]').tap();
  assert.notEqual(await tab(), first);
});

test('la lecture suit les notes, s’arrête et reprend au même endroit', async () => {
  await open();
  const now = async () => +await page.locator('.m-played').first().getAttribute('data-head');
  await page.click('.m-play');
  await page.waitForSelector('.m-played[data-head="3"]');
  await page.click('.m-play');
  const stopped = await now();
  assert.ok(stopped >= 3);
  await page.waitForTimeout(700);
  assert.equal(await now(), stopped);
  await page.click('.m-play');
  await page.waitForSelector(`.m-played[data-head="${stopped + 1}"]`);
});

test('le pas à pas avance note par note, sous la barre toujours visible', async () => {
  await open();
  await page.click('.m-step');
  for (const name of ['Do', 'Ré', 'Mi', 'Fa', 'Sol', 'La', 'Si', 'Do', 'Do', 'Si', 'La']) {
    assert.equal(await page.textContent('.m-note'), name);
    await page.click('[data-step="1"]');
  }
  await page.waitForTimeout(500);
  const [bar, head] = await page.evaluate(() => ['.m-bar', '.m-chosen'].map(s => document.querySelector(s).getBoundingClientRect().toJSON()));
  assert.ok(bar.top >= 0 && head.top > bar.bottom && head.bottom < 840);
});

test('les fichiers se téléchargent, dans la vue choisie', async () => {
  await open();
  await page.click('[data-view="piano"]');
  for (const [format, start] of [['pdf', '%PDF-'], ['musicxml', '<?xml'], ['mid', 'MThd'], ['abc', 'X:1']]) {
    const [got] = await Promise.all([page.waitForEvent('download'), page.click(`[data-format="${format}"]`)]), text = await readFile(await got.path(), 'latin1');
    assert.equal(got.suggestedFilename(), `gamme.${format}`);
    assert.ok(text.startsWith(start));
    if (format === 'musicxml') assert.match(text, /<staves>2/);
  }
});

// Un partage de téléphone simulé : il garde ce qu'on lui donne, ou refuse avec l'erreur demandée.
const sharing = error => page.evaluate(error => {
  navigator.canShare = () => true;
  navigator.share = async d => {
    if (error) throw new DOMException('', error);
    window.shared = { text: d.text, files: await Promise.all(d.files.map(async f => ({ name: f.name, type: f.type, size: f.size, start: (await f.text()).slice(0, 4) }))) };
  };
}, error);
const mails = () => page.evaluate(() => { document.addEventListener('click', e => { const a = e.target.closest('a'); if (a?.href.startsWith('mailto:')) { e.preventDefault(); window.mail = decodeURIComponent(a.href); } }, true); HTMLAnchorElement.prototype.click = function () { document.body.append(this); this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }; });
const said = () => page.textContent('#exemple [role="status"]');
const long = { name: 'long.wav', mimeType: 'audio/wav', buffer: toWav(perform([...TUNE, ...TUNE, ...TUNE, ...TUNE, ...TUNE])) };      // 40 s

test('un exemple mal reconnu se partage : 30 s de son, la partition, la remarque', async () => {
  assert.equal(await page.isVisible('#exemple'), false);
  await page.setInputFiles('#fichier', long);
  await page.waitForSelector('#exemple:not([hidden])');
  await sharing();
  await page.locator('[name="debut"]').fill('5');
  assert.equal(await page.textContent('#exemple output'), '0:05 à 0:35');
  await page.waitForFunction(() => Math.abs(document.querySelector('#exemple audio').duration - 30) < .1);
  await page.setInputFiles('[name="partition"]', { name: 'vraie.mid', mimeType: 'audio/midi', buffer: Buffer.from('MThd') });
  assert.equal(await page.textContent('.joint'), 'vraie.mid');
  await page.fill('[name="remarque"]', 'Il manque trois notes.');
  await page.click('#exemple [type="submit"]');
  await page.waitForFunction(() => window.shared);
  const { text, files } = await page.evaluate(() => window.shared);
  assert.deepEqual(files.map(f => [f.name, f.type, f.start]), [['long 0min05.wav', 'audio/wav', 'RIFF'], ['vraie.mid.txt', 'text/plain', 'MThd']]);
  assert.equal(files[0].size, 44 + 30 * 22050 * 2);
  assert.match(text, /contact@phbrk\.fr[^]*Il manque trois notes\.[^]*Morceau : long[^]*Extrait : 0:05 à 0:35[^]*Do majeur/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
});

test('un partage annulé n’envoie rien, un partage refusé passe par l’e-mail', async () => {
  await open();
  await page.waitForSelector('#exemple:not([hidden])');
  await sharing('AbortError');
  await page.click('#exemple [type="submit"]');
  await page.waitForFunction(() => /Rien n'a été envoyé/.test(document.querySelector('#exemple [role="status"]').textContent));
  await sharing('NotAllowedError');
  await mails();
  const [got] = await Promise.all([page.waitForEvent('download'), page.click('#exemple [type="submit"]')]);
  assert.equal(got.suggestedFilename(), 'gamme 0min00.wav');
  await page.waitForFunction(() => window.mail);
  assert.match(await page.evaluate(() => window.mail), /^mailto:contact@phbrk\.fr\?subject=Melodia : exemple « gamme »[^]*Vraie partition : non jointe/);
  assert.match(await said(), /téléchargements/);
});

test('un morceau sans mélodie trouvée peut aussi être envoyé', async () => {
  await page.setInputFiles('#fichier', { name: 'silence.wav', mimeType: 'audio/wav', buffer: toWav(new Float32Array(66150)) });
  await page.waitForSelector('#exemple:not([hidden])');
  assert.equal(await page.isVisible('#resultat'), false);
  assert.equal(await page.isDisabled('[name="debut"]'), true);
});

// Playwright ne sait pas couper le réseau de WebKit avec une page gardée.
test('la page marche hors ligne après une première visite', { skip: safari }, async () => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await open();
  await context.setOffline(true);
  await page.reload();
  await open();
  assert.equal(await heads(), TUNE.length);
});

test('l’éditeur se pose dans une autre page, en anglais, et se retire', async () => {
  await page.route('**/ailleurs', r => r.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width"><div id="ici"></div>' }));
  await page.goto(`${url}ailleurs`);
  await page.evaluate(async data => {
    const { analyzeInBackground, readFile } = await import('/js/browser.js'), { createEditor } = await import('/js/editor.js');
    const { channels, rate } = await readFile(new Blob([Uint8Array.from(data)]));
    window.seen = [];
    window.editor = createEditor(document.querySelector('#ici'), { lang: 'en', views: ['melody', 'tracks'], onChange: s => window.seen.push(s.notes.length) });
    window.editor.open(await analyzeInBackground(channels, rate));
  }, [...sound]);
  assert.deepEqual(await page.locator('[data-view]').allTextContents(), ['Melody', 'All tracks']);
  await choose(4);
  assert.equal(await page.textContent('.m-note'), 'G');
  await page.getByRole('button', { name: 'Delete' }).click();
  assert.deepEqual(await page.evaluate(() => window.seen), [TUNE.length, TUNE.length - 1]);
  await page.click('[data-view="tracks"]');
  assert.deepEqual((await page.locator('.piste').allTextContents()).filter(Boolean), ['Melody', 'Full detail', 'Lower voice', 'Bass']);
  await page.evaluate(() => window.editor.close());
  assert.equal(await page.locator('#ici').innerHTML(), '');
});
