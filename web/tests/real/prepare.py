"""Download the real recordings for `npm run measure:real`: python3 prepare.py TARGET_DIR (about 750 MB).

GuitarSet (doi 10.5281/zenodo.3371780) and vocadito (doi 10.5281/zenodo.5578807), both CC BY 4.0.
"""

import json
import os
import sys
import urllib.request
import zipfile

FILES = {
    "annotation.zip": "https://zenodo.org/api/records/3371780/files/annotation.zip/content",
    "audio_mono-mic.zip": "https://zenodo.org/api/records/3371780/files/audio_mono-mic.zip/content",
    "vocadito.zip": "https://zenodo.org/api/records/5578807/files/vocadito.zip/content",
}

target = sys.argv[1]
for d in ("guitar", "voice"):
    os.makedirs(os.path.join(target, d), exist_ok=True)
for name, url in FILES.items():
    path = os.path.join(target, name)
    if not os.path.exists(path):
        print("downloading", name)
        urllib.request.urlretrieve(url, path + ".part")
        os.rename(path + ".part", path)


def members(z, suffixes):
    """Base names only, so nothing in an archive can choose where it is written."""
    return {
        os.path.basename(n): n
        for n in z.namelist()
        if n.endswith(suffixes) and not n.startswith("__MACOSX")
    }


with zipfile.ZipFile(os.path.join(target, "vocadito.zip")) as z:
    for base, n in members(z, (".wav", "_f0.csv")).items():
        with open(os.path.join(target, "voice", base), "wb") as f:
            f.write(z.read(n))

with (
    zipfile.ZipFile(os.path.join(target, "annotation.zip")) as notes,
    zipfile.ZipFile(os.path.join(target, "audio_mono-mic.zip")) as audio,
):
    jams = members(notes, (".jams",))
    wavs = members(audio, (".wav",))
    solos = sorted(b for b in jams if "_solo" in b)
    comps = sorted(b for b in jams if "_comp" in b)
    for base in solos[::6] + comps[::15]:
        doc = json.loads(notes.read(jams[base]))
        out = {"kind": "solo" if "_solo" in base else "comp", "notes": [], "chords": []}
        for a in doc["annotations"]:
            if a["namespace"] not in ("note_midi", "tempo", "key_mode", "chord"):
                continue
            data = [[o["time"], o["duration"], o["value"]] for o in a["data"]]
            if a["namespace"] == "note_midi":
                out["notes"] += data
            elif a["namespace"] == "tempo":
                out["tempo"] = data[0][2]
            elif a["namespace"] == "key_mode":
                out["key"] = data[0][2]
            else:
                out["chords"].append(data)
        out["notes"].sort()
        stem = os.path.join(target, "guitar", base[: -len(".jams")])
        with open(stem + "_mic.wav", "wb") as f:
            f.write(audio.read(wavs[os.path.basename(stem) + "_mic.wav"]))
        with open(stem + ".json", "w") as f:
            json.dump(out, f)
print("ready: set WG_REAL_DIR to", target)
