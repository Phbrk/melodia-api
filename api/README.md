# L'API REST de Melodia

Une appli envoie un morceau, l'API rend sa mélodie : en données, en tablature pour Harpsistant, en portée, en MIDI, en MusicXML ou en ABC.
C'est le même calcul que la bibliothèque (`js/`), sur un serveur Node sans dépendance. Pas d'IA, pas de compte, pas de base de données.

## Bibliothèque ou API ?

| | Bibliothèque (`js/`) | API REST |
| --- | --- | --- |
| Où va le son | il reste sur l'appareil | il part sur le serveur, qui l'oublie dès la réponse |
| Hors ligne | oui | non |
| Hébergement | aucun, GitHub Pages suffit | un serveur à héberger et à surveiller |
| Pour qui | toute appli web | aussi les applis qui ne sont pas en JavaScript, les scripts, les appareils trop lents |

Pour une appli web, la bibliothèque est le choix le plus sobre. Une appli qui promet que le son reste sur l'appareil doit changer cette promesse avant d'appeler l'API.

## Essayer sur son ordinateur

Il faut Node 20 ou plus récent. Avec ffmpeg installé, l'API lit aussi le MP3, le M4A, l'OGG, le WebM et le FLAC ; sans lui, seulement le WAV.

```
npm run api                       # http://localhost:8787
curl --data-binary @morceau.mp3 'http://localhost:8787/v1/melody?format=tab&title=Mon%20morceau'
```

## Les adresses

| Adresse | Reçoit | Rend |
| --- | --- | --- |
| `POST /v1/melody` | le fichier audio lui-même, sans formulaire autour | la mélodie |
| `POST /v1/export` | un morceau déjà rendu en `json`, corrigé ou non | le même, dans un autre format, sans renvoyer ni réécouter le son |
| `GET /` | | la version, les formats lus et les limites de ce serveur |
| `GET /openapi.json` | | la description complète, au format [OpenAPI](openapi.json) |

Les réglages se mettent dans l'adresse :

| Réglage | Valeurs |
| --- | --- |
| `format` | `json` (par défaut), `tab`, `abc`, `midi`, `musicxml`, `svg` |
| `title` | le titre du morceau (`/v1/melody` seulement) |
| `harp` | pour `tab`, la tonalité de l'harmonica (`C`, `Bb`…), quitte à transposer. Sans elle, l'harmonica le plus confortable |
| `view` | pour `midi`, `musicxml` et `svg` : `melody` (par défaut), `piano` ou `tracks` |

Le `json` est le morceau décrit dans le [README](../README.md#un-morceau). Il se corrige avec les fonctions de la bibliothèque.

Un refus rend toujours `{ "error": { "code": "…", "message": "…" } }`. Le code est pour l'appli, le message, en français, pour la personne :

| État | Codes |
| --- | --- |
| 400 | `bad_parameter`, `empty` |
| 403 | `origin` : ce site n'est pas autorisé |
| 413 | `too_big`, `too_long` |
| 415 | `unreadable` |
| 422 | `no_melody`, `bad_song` |
| 503 | `busy` : attendre le nombre de secondes de `Retry-After` ; `too_slow` |

## Depuis Harpsistant

`file` est un fichier choisi, ou une prise de son (`Blob`). La réponse a la forme que « Importer des tablatures » lit déjà.

```js
const answer = await fetch(`${API}/v1/melody?${new URLSearchParams({ format: 'tab', title: 'Mon morceau' })}`, { method: 'POST', body: file });
if (!answer.ok) throw new Error((await answer.json()).error.message);
const [tab] = readImport(await answer.text());          // js/notation.js de Harpsistant
```

## Réglages du serveur

| Variable | Par défaut |
| --- | --- |
| `PORT` | `8787` |
| `ORIGINS` | les sites en `phbrk.fr` et `localhost`. Sinon une liste d'adresses séparées par des virgules, ou `*` |
| `MAX_MB` | `32` |
| `MAX_MINUTES` | `10` |

`ORIGINS` empêche un autre site de se servir de l'API depuis un navigateur. Ce n'est pas une protection contre un programme, qui peut appeler sans dire d'où il vient : la dépense se limite chez l'hébergeur (une seule instance, alerte de budget).

Une seule analyse se fait à la fois, trois autres attendent, les suivantes reçoivent `busy`.

## Héberger

`api/Dockerfile` construit l'image, ffmpeg compris :

```
docker build -f api/Dockerfile -t melodia-api .
docker run --rm -p 8787:8787 melodia-api
```

Mesuré sur un ordinateur, avec un MP3 : 3 minutes de musique prennent 4 secondes et 160 Mo de mémoire, 10 minutes prennent 14 secondes et 340 Mo. Prévoir 1 Go et un processeur.

`routes.js` n'utilise que `Request` et `Response` : il se branche aussi sur un hébergeur qui n'est pas Node, à condition de lui donner `decode` et `analyze`.

## Vie privée

Le son est lu en mémoire. S'il n'est pas en WAV, il passe par un fichier temporaire, effacé dès qu'il est lu. L'API n'écrit aucun journal des demandes ; l'hébergeur, lui, peut garder les adresses IP.
