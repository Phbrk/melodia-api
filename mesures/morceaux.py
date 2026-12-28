"""Fabrique des morceaux d'essai dont on connaît la partition : mélodies du domaine public, arrangées avec
accords, basse et batterie, jouées par une banque de sons (fluidsynth), avec un jeu un peu humain.

    pip install numpy scipy pretty_midi ; apt install fluidsynth fluid-soundfont-gm
    python mesures/morceaux.py [dossier]
"""
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pretty_midi
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

FONT = "/usr/share/sounds/sf2/FluidR3_GM.sf2"
# (hauteur ou None, durée en temps) ; accords : (nom, durée en temps)
def tune(text):
    """« C4:1 D4:.5 R:1 » : hauteur et durée en temps."""
    out = []
    for w in text.split():
        p, d = w.split(":")
        out.append((None if p == "R" else pretty_midi.note_name_to_number(p), float(d)))
    return out

SONGS = {
    "saints": dict(size=4, bpm=132, key=(5, False), pickup=3, melody=tune(
        "F4:1 A4:1 Bb4:1 C5:4 R:1 F4:1 A4:1 Bb4:1 C5:4 R:1 F4:1 A4:1 Bb4:1 C5:2 A4:2 F4:2 A4:2 G4:4 "
        "R:1 A4:1 A4:1 G4:1 F4:3 F4:1 A4:2 C5:2 Bb4:4 R:1 F4:1 A4:1 Bb4:1 C5:2 A4:2 F4:2 G4:2 F4:4"),
        chords="F:4 F:4 F:4 F:4 F:4 F:4 C:4 C:4 F:4 F:4 Bb:4 Bb:4 F:4 C:4 F:4"),
    "ode": dict(size=4, bpm=112, key=(2, False), pickup=0, melody=tune(
        "F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 F#4:1.5 E4:.5 E4:2 "
        "F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 E4:1.5 D4:.5 D4:2 "
        "E4:1 E4:1 F#4:1 D4:1 E4:1 F#4:.5 G4:.5 F#4:1 D4:1 E4:1 F#4:.5 G4:.5 F#4:1 E4:1 D4:1 E4:1 A3:2 "
        "F#4:1 F#4:1 G4:1 A4:1 A4:1 G4:1 F#4:1 E4:1 D4:1 D4:1 E4:1 F#4:1 E4:1.5 D4:.5 D4:2"),
        chords="D:4 A:4 D:4 A:4 D:4 A:4 D:4 D:4 A:4 A:4 A:4 A:4 D:4 A:4 D:4 D:4"),
    "greensleeves": dict(size=3, bpm=108, key=(9, True), pickup=1, melody=tune(
        "A4:1 C5:2 D5:1 E5:1.5 F5:.5 E5:1 D5:2 B4:1 G4:1.5 A4:.5 B4:1 C5:2 A4:1 A4:1.5 G#4:.5 A4:1 B4:2 G#4:1 E4:2 A4:1 "
        "C5:2 D5:1 E5:1.5 F5:.5 E5:1 D5:2 B4:1 G4:1.5 A4:.5 B4:1 C5:1.5 B4:.5 A4:1 G#4:1.5 F#4:.5 G#4:1 A4:3 A4:3"),
        chords="Am:3 Am:3 G:3 G:3 Am:3 Am:3 E:3 E:3 Am:3 Am:3 G:3 G:3 Am:3 E:3 Am:3 Am:3"),
    "danny": dict(size=4, bpm=76, key=(3, False), pickup=3, melody=tune(
        "D4:1 Eb4:1 F4:1 G4:3 F4:.5 G4:.5 C5:1 G4:1 F4:.5 Eb4:.5 C4:1 Eb4:3 R:1 C5:3 A#4:.5 G4:.5 G#4:1 G4:.5 F4:.5 G4:1 Eb4:1 F4:4 "
        "R:1 D4:1 Eb4:1 F4:1 G4:3 F4:.5 G4:.5 C5:1 A#4:.5 G4:.5 F4:1 Eb4:1 G4:2 Eb4:2 D4:1 Eb4:1 F4:1 G4:1 G#4:2 G4:.5 F4:.5 Eb4:.5 F4:.5 Eb4:4"),
        chords="Eb:4 Ab:4 Eb:4 Ab:4 Eb:4 Bb:4 Bb:4 Eb:4 Ab:4 Eb:4 Bb:4 Bb:4 Eb:4"),
    "mineur-swing": dict(size=4, bpm=100, key=(4, True), pickup=0, swing=True, melody=tune(
        "E4:.667 G4:.333 A4:.667 B4:.333 A4:.667 G4:.333 E4:1 D4:.667 E4:.333 G4:1 E4:2 "
        "E4:.667 G4:.333 A4:.667 B4:.333 D5:.667 B4:.333 A4:1 B4:3 R:1 "
        "E5:.667 D5:.333 B4:.667 A4:.333 B4:.667 A4:.333 G4:1 A4:.667 G4:.333 E4:1 D4:2 "
        "E4:.667 G4:.333 A4:.667 G4:.333 E4:.667 D4:.333 B3:1 E4:4") * 2,
        chords="Em:4 Em:4 Am:4 Em:4 Em:4 Am:4 Am:4 Em:4 " * 2),
    # Ces deux-là n'ont pas servi à régler l'outil : ce sont les plus honnêtes.
    "temoin-amazing": dict(size=3, bpm=92, key=(7, False), pickup=1, melody=tune(
        "D4:1 G4:2 B4:.5 G4:.5 B4:2 A4:1 G4:2 E4:1 D4:2 D4:1 G4:2 B4:.5 G4:.5 B4:2 A4:1 D5:5 "
        "B4:1 D5:2 B4:.5 G4:.5 B4:2 A4:1 G4:2 E4:1 D4:2 D4:1 G4:2 B4:.5 G4:.5 B4:2 A4:1 G4:5"),
        chords="G:3 G:3 C:3 G:3 G:3 G:3 D:3 D:3 G:3 G:3 C:3 G:3 G:3 D:3 G:3 G:3"),
    "temoin-clair": dict(size=4, bpm=120, key=(0, False), pickup=0, melody=tune(
        "C5:1 C5:1 C5:1 D5:1 E5:2 D5:2 C5:1 E5:1 D5:1 D5:1 C5:4 C5:1 C5:1 C5:1 D5:1 E5:2 D5:2 C5:1 E5:1 D5:1 D5:1 C5:4 "
        "D5:1 D5:1 D5:1 D5:1 A4:2 A4:2 D5:1 C5:1 B4:1 A4:1 G4:4 C5:1 C5:1 C5:1 D5:1 E5:2 D5:2 C5:1 E5:1 D5:1 D5:1 C5:4"),
        chords="C:4 C:2 G:2 C:2 G:2 C:4 C:4 C:2 G:2 C:2 G:2 C:4 G:4 F:4 G:4 G:4 C:4 C:2 G:2 C:2 G:2 C:4"),
}
PROGRAMS = {"flute": 73, "violon": 40, "sax": 65, "piano": 0, "chant": None}
SHAPES = {"": (0, 4, 7), "m": (0, 3, 7)}


def sing(notes, rate, length, rng):
    """Une voix de synthèse : vibrato, attaques prises par en dessous, voyelles qui changent."""
    n = int(length * rate)
    pitch, loud = np.zeros(n), np.zeros(n)
    vowel = np.zeros((n, 3))
    vowels = np.array([[730, 1090, 2440], [530, 1840, 2480], [570, 840, 2410], [390, 1990, 2550]])
    last = None
    for p, a, b, *_ in notes:
        i, j = int(a * rate), min(n, int(b * rate))
        t = np.arange(j - i) / rate
        slide = (last - p if last and a - last_end < .12 else -1.2) * np.exp(-t / .03)
        depth = .35 * np.clip((t - .2) / .2, 0, 1)
        pitch[i:j] = p + slide + depth * np.sin(2 * np.pi * 5.6 * t) + rng.normal(0, .12)
        loud[i:j] = np.minimum(1, t / .03) * np.minimum(1, (b - a - t) / .04) * rng.uniform(.75, 1)
        vowel[i:j] = vowels[rng.integers(4)]
        last, last_end = p, b
    hz = 440 * 2 ** ((pitch - 69) / 12)
    phase, out = 2 * np.pi * np.cumsum(hz) / rate, np.zeros(n)
    for h in range(1, 25):
        f = h * hz
        gain = sum(g / (1 + ((f - vowel[:, k]) / w) ** 2) for k, (g, w) in enumerate(((1, 110), (.6, 130), (.3, 180)))) + .04
        out += np.sin(h * phase) * gain / h ** .6 * (f < rate / 2)
    breath = rng.normal(0, 1, n) * .02
    return (out + breath) * np.clip(loud, 0, 1)


def phone(x, rate, rng):
    """Ce qu'entend un téléphone posé dans la pièce : ni graves ni extrêmes aigus, de l'écho et du bruit."""
    t = np.arange(int(.35 * rate)) / rate
    room = rng.normal(0, 1, len(t)) * np.exp(-t / .07) * .012
    room[0] = 1
    y = sosfilt(butter(2, [180, 7000], "band", fs=rate, output="sos"), fftconvolve(x, room)[:len(x)])
    return y + rng.normal(0, y.std() * 10 ** (-18 / 20), len(y))


def write(song, lead_name, path, drums=True, micro=False, pad=False, seed=0):
    """Écrit le .wav et rend la vérité : notes, temps, accords."""
    program = PROGRAMS[lead_name]
    rng, s, beat = np.random.default_rng(seed), SONGS[song], 60 / SONGS[song]["bpm"]
    start = .6
    pm = pretty_midi.PrettyMIDI(initial_tempo=s["bpm"])
    strings = pretty_midi.Instrument(48)                    # des cordes tenues, dans le registre de la voix
    lead, comp, bass, kit = (pretty_midi.Instrument(p, d) for p, d in ((program or 0, False), (25, False), (33, False), (0, True)))
    human = lambda: rng.normal(0, .010)
    at, truth = 0.0, []
    for p, d in s["melody"]:
        if p is not None:
            a, b = start + at * beat + human(), start + (at + d * .94) * beat
            lead.notes.append(pretty_midi.Note(int(rng.integers(92, 112)), p, a, b))
            truth.append((p, a, b, at, d))
        at += d
    chords, at = [], float(s["pickup"])
    off = 2 / 3 if s.get("swing") else .5
    for w in s["chords"].split():
        name, n = w.split(":")
        root = pretty_midi.note_name_to_number(name.rstrip("m") + "3") % 12
        minor = name.endswith("m")
        chords.append((root, minor, start + at * beat, start + (at + int(n)) * beat))
        if pad:
            for d in SHAPES["m" if minor else ""]:
                p = 60 + (root + d) % 12
                strings.notes += [pretty_midi.Note(80, q, start + at * beat, start + (at + int(n)) * beat) for q in (p, p + 12) if q < 77]
        for i in range(int(n)):
            t = start + (at + i) * beat
            for when, loud in ((t, 62), (t + off * beat, 48)):
                for d in SHAPES["m" if minor else ""]:
                    comp.notes.append(pretty_midi.Note(loud, 48 + (root + d) % 12, when + human(), when + beat * .45))
            low = 36 + root if root < 8 else 24 + root
            if i in (0, 2):
                if s["size"] == 4 or not i:
                    bass.notes.append(pretty_midi.Note(88, low + (7 if i else 0), t, t + beat * 1.6))
            if drums:
                kit.notes += [pretty_midi.Note(90, 36 if i % (2 if s["size"] == 4 else 3) == 0 else 38, t, t + .1), pretty_midi.Note(60, 42, t, t + .05),
                              pretty_midi.Note(50, 42, t + off * beat, t + off * beat + .05)]
        at += int(n)
    pm.instruments = [lead] * (program is not None) + [comp, bass] + [kit] * drums + [strings] * pad
    path = Path(path)
    pm.write(str(path.with_suffix(".mid")))
    subprocess.run(["fluidsynth", "-ni", "-g", ".6", "-r", "44100", "-F", str(path), FONT, str(path.with_suffix(".mid"))], check=True, capture_output=True)
    path.with_suffix(".mid").unlink()
    rate, x = wavfile.read(path)
    x = x.astype(float).mean(1)[:int((start + at * beat + 1) * rate)]
    if program is None:
        voice = sing(truth, rate, len(x) / rate, rng)
        x += voice[:len(x)] * x.std() / voice.std() * 1.2     # la voix un peu devant l'accompagnement
    if micro:
        x = phone(x, rate, rng)
    wavfile.write(path, rate, (x / np.abs(x).max() * 30000).astype(np.int16))
    beats = [start + i * beat for i in range(int(at))]
    path.with_suffix(".json").write_text(json.dumps(dict(
        notes=truth, beats=beats, downs=beats[s["pickup"] % s["size"]::s["size"]], chords=chords, key=s["key"], size=s["size"],
        bpm=s["bpm"], basse=[(n.pitch, n.start, n.end) for n in bass.notes], swing=bool(s.get("swing")))))


def main():
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/melodia-mesures")
    folder.mkdir(parents=True, exist_ok=True)
    jobs = [(s, p, folder / f"{s}-{p}{tail}.wav", drums, micro, pad) for s in SONGS for p, drums, micro, pad, tail in (
        ("flute", True, False, False, ""), ("violon", True, False, False, ""), ("piano", True, False, False, ""),
        ("chant", True, False, False, ""), ("sax", False, False, False, "-sans-batterie"), ("chant", True, True, False, "-micro"),
        ("flute", True, True, False, "-micro"), ("chant", True, False, True, "-nappe"), ("chant", True, True, True, "-nappe-micro"),
        ("sax", True, False, True, "-nappe"))]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda j: write(*j), jobs))
    print(len(jobs), "morceaux dans", folder)


if __name__ == "__main__":
    main()
