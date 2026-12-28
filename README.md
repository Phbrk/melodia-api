# Melodia

Fais écouter un morceau, Melodia en écrit la mélodie : les notes, les accords, la tonalité, les mesures et le tempo.
Le résultat sort en portée, en MIDI, en MusicXML, en texte ABC ou en tablature d'harmonica pour Harpsistant.
Il existe aussi en version piano, à deux mains, et les autres pistes entendues restent à côté pour corriger la mélodie.

Pas d'IA et pas de serveur : c'est du calcul classique, en JavaScript, qui tourne dans le navigateur du téléphone.
L'outil entier pèse 47 ko compressé, plus 37 ko de polices, sans dépendance, et le son ne quitte pas l'appareil.

## Essayer

En ligne : https://melodia.phbrk.fr

Sur ton ordinateur :

```
npm start      # http://localhost:8080
```

Le micro demande une adresse en `https` ou `localhost`. Les fichiers sont servis tels quels, sans compilation : GitHub Pages suffit.
Après une première visite, la page marche aussi hors ligne (`sw.js`).

## L'utiliser dans une autre appli

```js
import { analyzeInBackground, listen } from 'https://melodia.phbrk.fr/js/browser.js';
import { toSvg, toHarpTab } from 'https://melodia.phbrk.fr/js/melodia.js';

const mic = await listen({ onLevel: v => {} });      // au clic sur un bouton
// … quand la personne appuie de nouveau :
const { channels, rate } = mic.stop();
const song = await analyzeInBackground(channels, rate, { title: 'Mon morceau' });
if (song) document.querySelector('#portee').innerHTML = toSvg(song);
```

Le dossier `js/` peut aussi être copié dans l'appli, ce qui lui permet de marcher hors ligne.

### `js/melodia.js` : l'analyse et les formats (navigateur ou Node)

| Fonction | Rend |
| --- | --- |
| `analyze(channels, rate, { title })` | un morceau (voir plus bas), ou `null` si le son est silencieux ou dure moins de deux secondes. `channels` : une `Float32Array`, ou un tableau d'une par voie |
| `toSvg(song, { width, view, touch })` | la partition, en texte SVG, de la couleur du texte autour. `touch: true` ajoute des zones à toucher : `data-note` (rang de la note de la mélodie), `data-bar` et `data-track` (mesure et piste). Les têtes de note portent `data-head` et `data-of` (rang et piste) |
| `toMusicXML(song, { view })` | la partition, pour MuseScore et les autres éditeurs |
| `toMidi(song, { view })` | un fichier MIDI (`Uint8Array`), une piste par portée. En vue `'melody'`, les accords y sont aussi |
| `toAbc(song)` | la mélodie et le nom des accords, en texte |
| `replaceBar(song, bar, track)` | le morceau dont une mesure de la mélodie (à partir de 0) vient d'une autre piste |
| `changeNote(song, index, shift)`, `removeNote(song, index)` | le morceau dont une note de la mélodie est déplacée de `shift` demi-tons, ou supprimée |
| `moveOnStaff(midi, count, fifths)` | la hauteur située `count` degrés plus haut sur la portée, dans l'armure |
| `staves(song, view)` | les portées d'une vue : nom, clé et notes |
| `toHarpTab(song, key)` | une tablature à importer dans Harpsistant. `key` : la tonalité de l'harmonica (`'C'`, `'Bb'`…, liste dans `HARPS`), quitte à transposer ; sans elle, l'harmonica le plus confortable, dans la tonalité du morceau |
| `measures(song, notes)` | les mesures complètes d'une piste (la mélodie sans précision), silences et liaisons compris, pour écrire un autre format |
| `noteName(midi, fifths)`, `chordName(chord, fifths)`, `keyName(key)`, `meterText(song)` | les noms à afficher |

`view` choisit la partition : `'melody'` (par défaut), `'piano'` (mélodie à droite, accords plaqués à gauche) ou `'tracks'` (toutes les pistes).
Les corrections rendent un nouveau morceau sans toucher à l'ancien : pour annuler, il suffit de garder le précédent.

### `js/browser.js` : ce qui dépend du navigateur

| Fonction | Rend |
| --- | --- |
| `listen({ onLevel })` | une promesse de `{ stop }` ; `stop()` coupe le micro et rend `{ channels, rate }` |
| `readFile(file)` | une promesse de `{ channels, rate }`, pour un fichier audio ou vidéo que le navigateur sait lire |
| `analyzeInBackground(channels, rate, options)` | une promesse du morceau, calculé sans figer l'écran |
| `play(song, { chords, from, onEnd, onNote })` | joue la mélodie et ses accords, d'un son de piano électrique calculé sur place (`voice.js`), et rend une fonction qui l'arrête. `from` : l'instant où commencer. `onEnd` reçoit l'instant de l'arrêt, à redonner à `from` pour reprendre, ou `null` à la fin du morceau. `onNote` reçoit le rang de la note entendue, ou `null` |
| `sound(midi)` | fait entendre une note, brièvement |

### Un morceau

```js
{
  title: 'Mon morceau', duration: 31.2,       // secondes
  tempo: 92,                                  // temps par minute
  steady: true,                               // false : pas de pulsation nette, rythme approximatif
  size: 3,                                    // temps par mesure
  parts: 4,                                   // le temps se divise en 4, ou en 3 (6/8, 9/8, 12/8)
  first: 1,                                   // rang, dans beats, du premier « un »
  key: { tonic: 7, minor: false, fifths: 1 }, // sol majeur, un dièse
  tuning: 5,                                  // écart avec le la 440, en centièmes de demi-ton
  beats: [0.6, 1.25, …],                      // instant de chaque temps
  notes: [{ midi: 67, start: 1.25, end: 2.5, sure: 0.98, at: 12, ticks: 24, volume: 30 }, …],
  chords: [{ root: 7, quality: '', beat: 1, beats: 6 }, …],   // quality : '', 'm' ou '7'
  tracks: [{ id: 'high', notes: […] }, { id: 'low', notes: […] }, { id: 'bass', notes: […] }],
}
```

`at` et `ticks` sont la place et la durée écrites, en douzièmes de temps. Ajouter un instrument, c'est partir de `notes` et `chords`.

`tracks` contient ce qu'on entend d'autre : la voix du dessus, celle du dessous, et la basse, temps par temps, dont l'octave est de convention.
Ce sont des registres et non des instruments : sans IA, un mélange déjà enregistré ne se sépare pas instrument par instrument.
Quand un seul instrument joue la mélodie, les deux premières lui ressemblent beaucoup.

## Comment ça marche

1. `sound.js` : une seule voie, 11 025 échantillons par seconde.
2. `melody.js` : à chaque instant, les fréquences entendues votent pour les hauteurs dont elles peuvent être un harmonique. On suit ensuite le chemin le plus régulier, puis on le découpe en notes sans se laisser prendre au vibrato. Le même suivi, tiré vers l'aigu puis vers le grave, donne les autres pistes.
3. `rhythm.js` : le tempo est l'intervalle auquel les attaques reviennent, et le premier temps, l'endroit où l'harmonie change et où les notes longues commencent.
4. `harmony.js` : accords majeurs, mineurs et de septième, temps par temps, puis tonalité.
5. `quantize.js`, `score.js`, `staff.js`, `harp.js` : la partition. `edit.js` : les corrections.

C'est une écriture originale, à partir de principes publiés. Elle ne contient pas de code de l'extension MELODIA de l'université Pompeu Fabra, un autre outil du même nom.

## Ce que ça vaut

Mesuré sur 70 enregistrements fabriqués, dont la partition est connue : 7 airs, 5 instruments, avec accords, basse et le plus souvent batterie.
Une note est juste si sa hauteur est exacte et son attaque à moins de 80 ms.

| | Notes écrites qui sont justes | Vraies notes retrouvées |
| --- | --- | --- |
| Chant (voix de synthèse) | 86 % | 94 % |
| Chant, devant des cordes tenues dans le même registre | 64 % | 85 % |
| Saxophone, sans batterie | 94 % | 97 % |
| Saxophone, devant des cordes tenues | 79 % | 87 % |
| Flûte | 89 % | 87 % |
| Violon | 78 % | 75 % |
| Piano | 48 % | 60 % |
| Tous | 78 % | 85 % |
| Tous, son de téléphone simulé | 73 % | 87 % |

Au total, 90 % des vraies notes sont dans la mélodie ou dans l'une des deux voix voisines, donc à portée de correction. La basse porte le bon nom de note 74 % du temps.

Tempo juste partout, mesure 97 %, tonalité 96 %, accords 88 % du temps. L'analyse prend environ 2 % de la durée du morceau sur un ordinateur.

**À savoir :** ces morceaux sont plus simples que de vrais disques, et les réglages ont été faits sur cinq des sept airs. Sur les deux autres, les notes sont à 76 % et 82 %.
Le résultat est un brouillon à corriger.

Premier essai sur deux vrais disques, sans partition de référence : un thème joué par un instrument bien en avant ressort proprement, et sa reprise s'écrit presque comme la première fois.
En revanche, une voix d'homme devant des accords tenus n'est pas suivie : l'outil écrit les accords à sa place.
Une mélodie noyée dans des instruments de même registre et de même force, comme au piano, est la limite de la méthode.

## Développement

```
npm test                                  # les calculs, sans navigateur ni installation
npm ci && npm run test:page               # la page, dans le Chrome installé (ou celui de la variable CHROMIUM)
python mesures/morceaux.py dossier        # fabrique les morceaux d'essai (voir l'en-tête du fichier)
npm run mesurer -- dossier                # mesure la qualité dessus
```

Les tests se lancent à chaque pull request. Leurs sons sont fabriqués par `tests/son.mjs` : le dépôt ne contient aucun enregistrement.
`playwright-core` ne sert qu'à tester la page, l'outil reste sans dépendance.

## Licences tierces

Signes de musique (`js/glyphs.js`) : police Bravura, © Steinberg, [SIL Open Font License 1.1](LICENSE-bravura.txt).
Polices Orbitron et Rajdhani (`fonts/`) : SIL Open Font License 1.1, textes à côté des fichiers. Le thème est le Cyberpunk de Harpsistant.
