#!/usr/bin/env python3
"""Builds the attention sounds from macOS system sounds (not redistributed):
done = Glass, soft; blocked = Funk twice, full volume. make-sounds.py <dir>"""
import array, os, subprocess, sys, tempfile, wave

out = sys.argv[1] if len(sys.argv) > 1 else "sounds"
os.makedirs(out, exist_ok=True)


def load(name):
    tmp = tempfile.mktemp(suffix=".wav")
    subprocess.run(["afconvert", "-f", "WAVE", "-d", "LEI16", f"/System/Library/Sounds/{name}.aiff", tmp], check=True)
    with wave.open(tmp) as w:
        params, frames = w.getparams(), w.readframes(w.getnframes())
    os.remove(tmp)
    return params, array.array("h", frames)


def save(path, params, samples):
    with wave.open(path, "wb") as w:
        w.setparams(params)
        w.writeframes(samples.tobytes())


params, glass = load("Glass")
save(f"{out}/done.wav", params, array.array("h", (int(s * 0.4) for s in glass)))
params, funk = load("Funk")
gap = array.array("h", [0] * int(params.framerate * 0.12) * params.nchannels)
save(f"{out}/blocked.wav", params, funk + gap + funk)
