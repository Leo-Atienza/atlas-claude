"""Speech intervals (silero VAD bundled with faster-whisper) labelled with the whisper words inside them."""
import json
import wave

import numpy as np
from faster_whisper.vad import VadOptions, get_speech_timestamps

with wave.open("audio16k.wav") as wf:
    sr = wf.getframerate()
    pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

opts = VadOptions(threshold=0.5, min_speech_duration_ms=120, min_silence_duration_ms=350, speech_pad_ms=0)
speech = [(s["start"] / sr, s["end"] / sr) for s in get_speech_timestamps(pcm, opts)]
words = [w for r in json.load(open("words.json", encoding="utf-8")) for w in r["words"]]

rows = []
for i, (a, b) in enumerate(speech):
    inside = [w["w"] for w in words if a - 0.15 <= (w["s"] + w["e"]) / 2 <= b + 0.15]
    rows.append({"i": i, "s": round(a, 2), "e": round(b, 2), "text": " ".join(inside)})
    gap = a - speech[i - 1][1] if i else a
    print(f"{i:3d} {a:8.2f}-{b:8.2f} (gap {gap:5.1f}) {' '.join(inside)}")
json.dump(rows, open("vad.json", "w", encoding="utf-8"), indent=1)
