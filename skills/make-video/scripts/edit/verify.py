"""Checks on the finished file: remaining pauses, cue words, retaken lines. python verify.py <final16k.wav>"""
import json
import re
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel
from faster_whisper.vad import VadOptions, get_speech_timestamps

FPS = 60
with wave.open(sys.argv[1]) as wf:
    sr = wf.getframerate()
    pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

edl = json.load(open("out/edl.json"))


def clip_at(t):
    for c in edl:
        if c["start"] / FPS <= t < (c["start"] + c["L"]) / FPS:
            return c
    return edl[-1]


opts = VadOptions(threshold=0.5, min_speech_duration_ms=120, min_silence_duration_ms=350, speech_pad_ms=0)
speech = [(s["start"] / sr, s["end"] / sr) for s in get_speech_timestamps(pcm, opts)]
gaps = [(a[1], b[0]) for a, b in zip(speech, speech[1:]) if b[0] - a[1] > 1.0]
print(f"length {len(pcm) / sr:.2f}s, pauses over 1.0s: {len(gaps)}, longest {max(g[1] - g[0] for g in gaps):.2f}s")
for a, b in sorted(gaps, key=lambda g: g[0] - g[1]):
    kinds = sorted({clip_at(t)["kind"] for t in np.arange(a, b, 0.1)})
    src = clip_at((a + b) / 2)
    print(f"  {a:7.2f}-{b:7.2f}  {b - a:4.2f}s  {'+'.join(kinds):14s} source ~{src['a']:.1f}-{src['b']:.1f}")

model = WhisperModel("small.en", device="cpu", compute_type="int8")
segments, _ = model.transcribe(pcm, language="en", vad_filter=True)
text = " ".join(s.text.strip() for s in segments)
open("out/final_text.txt", "w", encoding="utf-8").write(text)
cues = re.findall(r"\b(cut|repeat|restart|reset|pause|go back)\b", text, flags=re.I)
print("cue words:", cues or "none")
for phrase in ("first retaken line", "second retaken line"):  # set per job
    print(f"  '{phrase}': {len(re.findall(phrase, text, flags=re.I))}")
