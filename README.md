# Melodia

Fais écouter un morceau, Melodia en écrit la mélodie : les notes, les accords, la tonalité, les mesures et le tempo.
Le résultat sort en portée, en PDF à imprimer, en MIDI, en MusicXML, en texte ABC ou en tablature d'harmonica pour Harpsistant.
Il existe aussi en version piano, à deux mains, et les autres pistes entendues restent à côté pour corriger la mélodie.

Pas d'IA et pas de serveur : c'est du calcul classique, en JavaScript, qui tourne dans le navigateur du téléphone.
L'outil entier pèse 51 ko compressé, plus 37 ko de polices, sans dépendance, et le son ne quitte pas l'appareil, sauf si la personne envoie elle-même un exemple.

## Essayer

En ligne : https://melodia.phbrk.fr

Sur ton ordinateur :

```
npm start      # http://localhost:8080
```

Le micro demande une adresse en `https` ou `localhost`. Les fichiers sont servis tels quels, sans compilation : GitHub Pages suffit.
Après une première visite, la page marche aussi hors ligne (`sw.js`).

Un morceau mal reconnu ? Sous le résultat, « Mal reconnu ? » prépare un e-mail avec 30 secondes du son, la vraie partition et une remarque (`js/example.js`).
Sur téléphone, le partage joint les fichiers. Sur ordinateur, l'extrait est téléchargé et il reste à le joindre au message.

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
| `toSvg(song, { width, view, touch, names })` | la partition, en texte SVG, de la couleur du texte autour. `names` change le nom des portées (`{ bass: 'Bass' }`). `touch: true` ajoute des zones à toucher : `data-note` (rang de la note de la mélodie), `data-bar` et `data-track` (mesure et piste). Les têtes de note portent `data-head` et `data-of` (rang et piste) |
| `toPdf(song, { view, names })` | la partition sur des pages A4, avec le titre et le tempo (`Uint8Array`). Un titre dans un autre alphabet que le latin y perd ses lettres |
| `toMusicXML(song, { view })` | la partition, pour MuseScore et les autres éditeurs |
| `toMidi(song, { view })` | un fichier MIDI (`Uint8Array`), une piste par portée. En vue `'melody'`, les accords y sont aussi |
| `toAbc(song)` | la mélodie et le nom des accords, en texte |
| `replaceBar(song, bar, track)` | le morceau dont une mesure de la mélodie (à partir de 0) vient d'une autre piste |
| `changeNote(song, index, shift)`, `removeNote(song, index)` | le morceau dont une note de la mélodie est déplacée de `shift` demi-tons, ou supprimée |
| `muteNote(song, index)` | le morceau dont une note de la mélodie devient muette (`muted: true`), ou retrouve le son. Elle reste en gris sur la partition, mais ne se joue pas et ne part ni dans les fichiers ni dans la tablature |
| `moveOnStaff(midi, count, fifths)` | la hauteur située `count` degrés plus haut sur la portée, dans l'armure |
| `staves(song, view)` | les portées d'une vue : nom, clé et notes |
| `toHarpTab(song, key)` | une tablature à importer dans Harpsistant. `key` : la tonalité de l'harmonica (`'C'`, `'Bb'`…, liste dans `HARPS`), quitte à transposer ; sans elle, l'harmonica le plus confortable, dans la tonalité du morceau |
| `measures(song, notes)` | les mesures complètes d'une piste (la mélodie sans précision), silences et liaisons compris, pour écrire un autre format |
| `noteName(midi, fifths)`, `chordName(chord, fifths)`, `keyName(key)`, `meterText(song)` | les noms à afficher |

`view` choisit la partition : `'melody'` (par défaut), `'piano'` (mélodie à droite, à gauche la basse, la quinte et l'octave de chaque accord) ou `'tracks'` (toutes les pistes).
Les corrections rendent un nouveau morceau sans toucher à l'ancien : pour annuler, il suffit de garder le précédent.

### `js/browser.js` : ce qui dépend du navigateur

| Fonction | Rend |
| --- | --- |
| `listen({ onLevel })` | une promesse de `{ stop }` ; `stop()` coupe le micro et rend `{ channels, rate }`. L'écran reste allumé pendant l'écoute, et le son est réduit au fur et à mesure : environ 2,6 Mo par minute |
| `readFile(file)` | une promesse de `{ channels, rate }`, pour un fichier audio ou vidéo que le navigateur sait lire |
| `analyzeInBackground(channels, rate, options)` | une promesse du morceau, calculé sans figer l'écran |
| `play(song, { chords, from, onEnd, onNote })` | joue la mélodie et ses accords, d'un son de piano électrique calculé sur place (`voice.js`), et rend une fonction qui l'arrête. `from` : l'instant où commencer. `onEnd` reçoit l'instant de l'arrêt, à redonner à `from` pour reprendre, ou `null` à la fin du morceau. `onNote` reçoit le rang de la note entendue, ou `null` |
| `sound(midi)` | fait entendre une note, brièvement |

### `js/sheet.js` : une partition avec autre chose sous les notes

`showSheet(box, { notes, meter, tempo, marks, scale })` dessine une portée sur toute la largeur d'un élément, et pose sous chaque note l'élément fourni : un trou d'harmonica, un doigté, des paroles. Harpsistant s'en sert pour ses tablatures.

```js
import { showSheet } from 'https://melodia.phbrk.fr/js/sheet.js';
const sheet = showSheet(document.querySelector('#partition'), {
  meter: '3/4', tempo: 100,                           // tempo en noires par minute
  notes: [{ pitches: [67], ticks: 24, el }, { pitches: [], ticks: 12 }, …],   // 24 par noire ; sans hauteur, un silence
});
```

- `bar: true` : une barre de mesure est écrite devant la note. Sans aucune barre, elles se placent d'après `meter`. `title` : un élément à montrer devant une nouvelle partie.
- `marks: true` colore les mesures dont les durées ne tombent pas juste ; `sheet.wrong` les compte.
- `sheet.setPitches(liste)` transpose sans recréer les éléments, `sheet.setScale(1.2)` change la taille, `sheet.close()` cesse de suivre la largeur.
- Couleurs : variables CSS `--m-ink`, `--m-line` et `--m-wrong`. Une colonne a la classe `m-column` et porte `data-index`, le rang de sa note.
- `figureIcon(figure)` dessine une figure seule, pour un bouton. `js/figures.js` donne `FIGURES`, `figureName`, `cutBars` et le reste du calcul, sans navigateur.

### `js/sheet-print.js` : la même partition, en PDF

`sheetPdf({ title, lines, memo, legend, notes, meter, tempo, tail, footer, file })` rend la partition et ce qui est sous ses notes sur des pages A4 (`Uint8Array`), dans le navigateur ou avec Node. Les options sont décrites en tête de la fonction. Sans `meter`, les étiquettes se suivent sans portée.

```js
import { sheetPdf } from 'https://melodia.phbrk.fr/js/sheet-print.js';
const pdf = sheetPdf({
  title: 'Mon beau sapin', meter: '3/4', tempo: 100,
  notes: [{ pitches: [67], ticks: 24, label: { text: '3', fill: [205, 222, 238] }, under: 'Mon' }, …],
  file: { name: 'mon-appli.txt', text: '…' },         // voyage dans le PDF, en pièce jointe
});
```

`attachedFiles(pdf)`, dans `js/sheet-photo.js`, rend une promesse de `[{ name, text }]` : les fichiers texte joints à un PDF, tels quels. Une appli peut ainsi rouvrir un PDF qu'elle a fait sans relire le dessin. Un PDF réimprimé ou photographié a perdu sa pièce jointe : il se lit alors comme une partition. Comme `toPdf`, le dessin perd les lettres des autres alphabets que le latin ; la pièce jointe les garde.

### `js/sheet-photo.js` : lire une partition en photo ou en PDF

`readSheetPhoto(file)` rend une promesse de `{ image, staves, sharps, meter }` pour une partition imprimée : notes, altérations, barres, durées et silences, portée par portée (détail en tête de `readSheet`, dans `js/omr.js`). `wrongBars(staves, meter)`, dans `js/omr.js`, donne les mesures à relire. C'est du calcul classique, sans IA, sur l'appareil.
Un PDF se lit de la même façon, toutes ses pages à la suite : `readSheetPhoto(file, { onPage(lues, total) {} })`. pdf.js (`js/pdf/`) n'est téléchargé qu'à ce moment-là. `joinPages`, dans `js/omr.js`, réunit les pages. Plusieurs fichiers, images ou PDF, se lisent aussi à la suite, dans l'ordre de leurs noms : `readSheetPhoto([page1, page2])`.
Une petite image du web (interligne de 4 pixels, lignes pâles, filigrane) se lit aussi. D'un accord, il reste la note du haut, et les autres dans `note.under` ; de deux voix, celle du haut. `note.tied` : une liaison prolonge cette note dans la suivante, de même hauteur ; un arc entre deux hauteurs différentes n'en est pas une. Une portée qui passe de la clé de fa à la clé de sol est rendue en deux morceaux. `lower: true` marque une portée reliée à celle du dessus : la main gauche d'un piano.
Les liaisons, les notes d'agrément et les doubles points ne sont pas lus. Une partition manuscrite ne se lit pas.

### `js/played.js` : le rythme de ce qui se joue, en direct

`followRhythm({ tempo, sure, stop, hush })` rend une fonction à rappeler à chaque nouvelle note d'une mélodie jouée au micro, sans métronome. Elle donne le tempo, la durée de chaque note et les silences, avec les mêmes divisions que `sheet.js`.

```js
import { followRhythm } from 'https://melodia.phbrk.fr/js/played.js';
const write = followRhythm({ tempo: 90 });             // le tempo attendu, à peu près
write([{ start: 0, end: .6 }, { start: .67, end: .9 }]);   // en secondes → { tempo, notes: [{ ticks, rest }, …] }
```

La reconnaissance des notes reste à la page : Harpsistant a la sienne, faite pour l'harmonica. La mesure (3/4, 4/4…) et la levée ne se devinent pas. Un tempo et son double donnent la même musique : `tempo` aide à choisir.

### `js/editor.js` : corriger la partition

`createEditor(box, { lang, views, onChange })` pose dans un élément la partition à écouter et à corriger, celle de la page Melodia : lecture, pas à pas, glisser une note, la rendre muette, la supprimer, reprendre une mesure d'une autre piste, annuler. La page Melodia et Harpsistant s'en servent.

```js
import { createEditor } from 'https://melodia.phbrk.fr/js/editor.js';
const editor = createEditor(document.querySelector('#partition'), { onChange: song => {} });
editor.open(song);                                    // le morceau rendu par l'analyse
```

- `lang` : `'fr'` (par défaut) ou `'en'`. `views` : les vues proposées, `['melody', 'piano', 'tracks']` par défaut.
- `onChange(song)` reçoit le morceau à l'ouverture et après chaque correction. `editor.song` et `editor.view` les donnent aussi.
- `editor.stop()` arrête la lecture, `editor.close()` retire l'éditeur.
- Les couleurs suivent la page avec les variables CSS `--m-ink`, `--m-bg`, `--m-chosen`… (début de `STYLE` dans le fichier). `--m-top` : la hauteur d'un en-tête fixe, sous lequel la barre de lecture se cale.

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
  tracks: [{ id: 'detail', notes: […] }, { id: 'low', notes: […] }, { id: 'bass', notes: […] }],
}
```

`at` et `ticks` sont la place et la durée écrites, en douzièmes de temps. Ajouter un instrument, c'est partir de `notes` et `chords`.

`notes` est une mélodie à peine simplifiée : les notes les plus douteuses n'y sont pas (`ideal.js`). Aucune note n'est inventée.
`tracks` sert à corriger : `detail`, la même mélodie avec tout ce qui a été entendu ; `low`, la voix du dessous ; `bass`, la basse, temps par temps, dont l'octave est de convention.
Quand une voix parle ou rappe sur une musique en boucle, `notes` suit la musique, et une piste de plus, `voice`, garde ce que fait la voix.
Ce sont des registres et non des instruments : sans IA, un mélange déjà enregistré ne se sépare pas instrument par instrument.
Une « voix du dessus » a existé. Elle a été retirée : sur de vraies guitares, 6 de ses notes sur 10 n'étaient jouées par personne.

## Comment ça marche

1. `sound.js` : une seule voie, 11 025 échantillons par seconde.
2. `melody.js` : à chaque instant, les fréquences entendues votent pour les hauteurs dont elles peuvent être un harmonique. On suit ensuite le chemin le plus régulier, puis on le découpe en notes sans se laisser prendre au vibrato. Une note rejouée se reconnaît à la remontée de ses harmoniques. Le même suivi, tiré vers le grave, donne la voix du dessous.
3. `loop.js` : si la ligne suivie est une voix parlée ou rappée et que la musique tourne en boucle, on garde ce qui revient à chaque tour. La voix, qui change, s'efface (principe publié sous le nom de REPET, Rafii et Pardo, 2013).
4. `struck.js` : un piano grave résonne d'une note sur l'autre, et l'octave du dessus y sonne aussi fort que la note jouée. Dans ces passages seulement, on compare le son juste avant et juste après chaque demi-temps : ce qui vient d'apparaître est la note frappée.
5. `rhythm.js` : le tempo est l'intervalle auquel les attaques reviennent, et le premier temps, l'endroit où l'harmonie change et où les notes longues commencent.
6. `harmony.js` : accords majeurs, mineurs et de septième, temps par temps, puis tonalité.
7. `ideal.js` : une note reste si elle est nette, dans l'harmonie, sans saut isolé, et pas trop brève.
8. `quantize.js`, `score.js`, `staff.js`, `print.js`, `harp.js` : la partition. `pdf-file.js` : l'écriture d'un PDF. `edit.js` : les corrections.
9. `figures.js`, `engrave.js`, `sheet.js`, `sheet-print.js` : la partition avec un élément sous chaque note, à l'écran et en PDF. `omr.js` : la lecture d'une photo (portées, têtes de notes, crochets, silences).

C'est une écriture originale, à partir de principes publiés. Elle ne contient pas de code de l'extension MELODIA de l'université Pompeu Fabra, un autre outil du même nom.

## Ce que ça vaut

Une note est juste si sa hauteur est exacte et son attaque à moins de 80 ms.

### Sur de vrais instruments

120 mélanges d'une mélodie et d'un accompagnement de guitare, joués par deux guitaristes gardés à part : aucun réglage n'a été fait dessus.

| | Notes écrites qui sont justes | Vraies notes retrouvées | Accords justes |
| --- | --- | --- | --- |
| Saxophone, flûte, violon, clarinette ou trompette, devant une guitare | 84 % | 84 % | 65 % du temps |
| Guitare, devant une autre guitare | 65 % | 74 % | 64 % du temps |

La tonalité est juste 3 fois sur 4. Le tempo l'est 8 fois sur 10 sur les guitares, mais une partie des temps est mal placée plus d'une fois sur deux, souvent décalée d'un demi-temps sur les morceaux syncopés, et la mesure est fausse une fois sur deux.
Les mélodies de saxophone, flûte, etc. sont assemblées à partir de vraies notes isolées : elles sont plus régulières qu'un vrai musicien.

### Sur des morceaux fabriqués

70 enregistrements : 7 airs, 5 instruments, avec accords, basse et le plus souvent batterie.

| | Notes écrites qui sont justes | Vraies notes retrouvées |
| --- | --- | --- |
| Chant (voix de synthèse) | 85 % | 95 % |
| Chant, devant des cordes tenues dans le même registre | 76 % | 86 % |
| Saxophone, sans batterie | 98 % | 97 % |
| Saxophone, devant des cordes tenues | 89 % | 90 % |
| Flûte | 94 % | 87 % |
| Violon | 88 % | 82 % |
| Piano | 56 % | 80 % |
| Tous | 84 % | 88 % |
| Tous, son de téléphone simulé | 83 % | 88 % |

Tempo juste partout, mesure 96 %, tonalité 97 %, accords 88 % du temps. La basse porte le bon nom de note 75 % du temps. L'analyse prend environ 2 % de la durée du morceau sur un ordinateur.

**À savoir :** ces morceaux sont plus simples que de vrais disques, et les réglages ont été faits sur cinq des sept airs. Sur les deux autres, 81 % des notes écrites sont justes et 83 % des vraies notes sont retrouvées.
Le résultat est un brouillon à corriger.

Premier essai sur deux vrais disques, sans partition de référence : un thème joué par un instrument bien en avant ressort proprement, et sa reprise s'écrit presque comme la première fois.
En revanche, une voix d'homme devant des accords tenus n'est pas suivie : l'outil écrit les accords à sa place.
Sur un morceau de rap, la voix s'efface et la petite mélodie de synthé qui tourne derrière ressort à chaque tour. Il faut que la boucle passe au moins trois fois.
Sur une ballade au piano et chantée, dont une partition est publiée, l'intro au piano est retrouvée à 71 %, à la bonne octave (46 % sans `struck.js`, réglé sur ce morceau). Ensuite, quand le chant et le groupe entrent, 64 % des notes du dessus sont retrouvées, à l'octave près, et près de deux notes écrites sur trois sont en trop ou fausses.
Une mélodie noyée dans des instruments de même registre et de même force, comme au piano, est la limite de la méthode.

## Développement

```
npm test                                  # les calculs, sans navigateur ni installation
npm ci && npm run test:page               # la page, dans le Chrome installé (ou celui de la variable CHROMIUM)
MOTEUR=webkit npm run test:page          # la même chose avec le moteur de Safari (npx playwright-core install webkit)
python mesures/morceaux.py dossier        # fabrique les morceaux d'essai (voir l'en-tête du fichier)
python mesures/enregistrements.py GuitarSet TinySOL dossier   # de vrais enregistrements (idem)
npm run mesurer -- dossier                # mesure la qualité dessus
npm run regler -- dossier [dossier…]       # cherche de meilleurs réglages dessus
```

Les tests se lancent à chaque pull request. Leurs sons sont fabriqués par `tests/son.mjs` : le dépôt ne contient aucun enregistrement.
`regler` change un nombre à la fois dans une copie de `js/`, transcrit les morceaux, compare avec les vraies notes, et ne garde un changement que s'il dépasse le hasard sans abîmer une famille (guitares, autres instruments, piano, morceaux fabriqués). Les morceaux « temoin » ne servent qu'à confirmer à la fin. Avec `--ecrire`, les nombres retenus vont dans `js/`. Ce n'est pas un entraînement d'IA : ce sont une vingtaine de seuils, dont chacun a un rôle connu.
`playwright-core` ne sert qu'à tester la page, l'outil reste sans dépendance.

## Enregistrements d'essai

Ils servent à régler et à mesurer, et ne sont pas dans le dépôt. Les deux sont en licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) :

- [GuitarSet](https://zenodo.org/record/3371780), Q. Xi, R. Bittner, J. Pauwels, X. Ye, J. P. Bello
- [TinySOL](https://zenodo.org/record/3685367), C. E. Cella, D. Ghisi, V. Lostanlen, F. Lévy, J. Fineberg, Y. Maresz

## Licence

Le code est open source, sous [licence MIT](LICENSE) : tu peux l'utiliser, le modifier et le partager, y compris dans un projet commercial, en gardant la mention de copyright.
Les noms, les logos, les icônes et leurs animations ne sont pas couverts : tous droits réservés, détails dans [NOTICE.txt](NOTICE.txt).

## Licences tierces

Signes de musique (`js/glyphs.js`) : police Bravura, © Steinberg, [SIL Open Font License 1.1](fonts/LICENSE-bravura.txt).
Polices Orbitron et Rajdhani (`fonts/`) : SIL Open Font License 1.1, textes à côté des fichiers. Le thème est le Cyberpunk de Harpsistant.

Le nom animé de l'en-tête vient de `.github/logo-melodia.js` (dépôt Phbrk/assets), aplati en deux tracés dans `index.html` ; le glitch est dans `css/page.css`.
