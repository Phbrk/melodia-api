"""Prépare de vrais enregistrements dont on connaît les notes, pour mesurer Melodia. Rien de tout cela n'entre dans le dépôt.

    guitare  un solo de guitare et son accompagnement, enregistrés séparément puis mélangés (GuitarSet)
    autres   le même genre de mélodie, avec de vraies notes de saxophone, de flûte, de violon… sur le même accompagnement (TinySOL)

GuitarSet : Q. Xi, R. Bittner, J. Pauwels, X. Ye, J. P. Bello, CC BY 4.0, https://zenodo.org/record/3371780
            (annotation.zip et audio_mono-mic.zip, dépliés dans le même dossier)
TinySOL :   C. E. Cella, D. Ghisi, V. Lostanlen, F. Lévy, J. Fineberg, Y. Maresz, CC BY 4.0, https://zenodo.org/record/3685367

    pip install numpy scipy soundfile
    python mesures/enregistrements.py GuitarSet TinySOL sortie

Les guitaristes 04 et 05 sont gardés à part (« temoin ») : aucun réglage ne doit être fait dessus.
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.io import wavfile
from scipy.signal import resample_poly

RATE = 22050
INSTRUMENTS = {"sax": "ASax", "flute": "Fl", "violon": "Vn", "clarinette": "ClBb", "trompette": "TpC"}
NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def load(path):
    x, rate = sf.read(path, dtype="float32", always_2d=True)
    return resample_poly(x.mean(1), RATE, rate).astype(np.float32)


def notes(jams):
    """Toutes les notes des six cordes : [hauteur, début, fin]."""
    out = [[round(n["value"]), n["time"], n["time"] + n["duration"]] for a in jams["annotations"] if a["namespace"] == "note_midi" for n in a["data"]]
    return sorted(out, key=lambda n: n[1])


def top_line(found):
    """Une seule note à la fois : la plus aiguë de celles qui partent ensemble, coupée par la suivante."""
    line = []
    for n in found:
        if line and n[1] - line[-1][1] < .05:
            if n[0] > line[-1][0]:
                line[-1] = list(n)
        else:
            line.append(list(n))
    for a, b in zip(line, line[1:]):
        a[2] = min(a[2], b[1])
    return line


def bank(folder, code):
    """Une note enregistrée par hauteur, jouée à nuance moyenne."""
    out = {}
    for f in sorted(Path(folder).rglob(f"{code}-ord-*.wav")):
        m = re.match(rf"{code}-ord-([A-G])(#?)(\d)-(\w+)-", f.name)
        midi = 12 * (int(m[3]) + 1) + NAMES[m[1]] + bool(m[2])
        if midi not in out or m[4] == "mf":
            out[midi] = f
    return out


def perform(line, sounds, cache):
    """Joue la mélodie avec ces notes, à l'octave qui convient à l'instrument."""
    low, high = min(sounds), max(sounds)
    shift = min((12 * k for k in range(-2, 4)), key=lambda s: (sum(not low <= n[0] + s <= high for n in line), abs(s)))
    line = [[n[0] + shift, n[1], n[2]] for n in line if low <= n[0] + shift <= high and n[0] + shift in sounds]
    x = np.zeros(int((line[-1][2] + 1) * RATE), np.float32)
    for midi, a, b in line:
        if midi not in cache:
            s = load(sounds[midi])
            s = s[max(0, int(np.argmax(np.abs(s) > .1 * np.abs(s).max())) - int(.01 * RATE)):]
            cache[midi] = s / np.sqrt(np.mean(s[: RATE // 2] ** 2))
        s = cache[midi][: int((max(b - a, .08) + .04) * RATE)].copy()
        fade = min(len(s), int(.04 * RATE))
        s[-fade:] *= np.linspace(1, 0, fade)
        at = int(a * RATE)
        x[at : at + len(s)] += s[: len(x) - at]
    return line, x


def level(x):
    e = np.sqrt(np.mean(x[: len(x) // RATE * RATE].reshape(-1, RATE) ** 2, axis=1))
    return np.sqrt(np.mean(np.sort(e)[len(e) // 3 :] ** 2))


def write(out, name, line, melody, comp, truth, back):
    n = max(len(melody), len(comp))
    mix = np.zeros(n, np.float32)
    mix[: len(melody)] += melody / level(melody)
    mix[: len(comp)] += comp / level(comp) * 10 ** (-back / 20)
    wavfile.write(out / f"{name}.wav", RATE, (mix / np.abs(mix).max() * 29000).astype(np.int16))
    (out / f"{name}.json").write_text(json.dumps({**truth, "notes": line}))


def main(guitar, tiny, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    guitar = Path(guitar)
    banks = {k: (bank(tiny, c), {}) for k, c in INSTRUMENTS.items()}
    for i, f in enumerate(sorted(guitar.rglob("*_solo.jams"))):
        player, piece = f.stem[:2], f.stem[3:-5]
        solo, comp = (json.loads(f.with_name(f"{player}_{piece}_{k}.jams").read_text()) for k in ("solo", "comp"))
        audio = {k: load(next(guitar.rglob(f"{player}_{piece}_{k}_mic.wav"))) for k in ("solo", "comp")}
        get = lambda name: next(a["data"] for a in comp["annotations"] if a["namespace"] == name)
        beats = get("beat_position")
        tonic, mode = get("key_mode")[0]["value"].split(":")
        chords = []
        for c in get("chord"):
            root, kind = (c["value"].split(":") + [""])[:2]
            if root != "N":
                chords.append([(NAMES[root[0]] + root.count("#") - root.count("b")) % 12, kind.startswith(("min", "dim", "hdim")), c["time"], c["time"] + c["duration"]])
        truth = {"accompagnement": notes(comp), "beats": [b["time"] for b in beats], "downs": [b["time"] for b in beats if b["value"]["position"] == 1],
                 "size": beats[0]["value"]["num_beats"], "chords": chords, "key": [(NAMES[tonic[0]] + tonic.count("#") - tonic.count("b")) % 12, mode.startswith("min")]}
        line, test = top_line(notes(solo)), "temoin-" if player in ("04", "05") else ""
        write(out, f"{test}guitare-{player}-{piece}", line, audio["solo"], audio["comp"], truth, 4)
        kind = list(INSTRUMENTS)[i % len(INSTRUMENTS)]
        line, x = perform(line, *banks[kind])
        write(out, f"{test}{kind}-{player}-{piece}", line, x, audio["comp"], truth, 4)


main(*sys.argv[1:4])
