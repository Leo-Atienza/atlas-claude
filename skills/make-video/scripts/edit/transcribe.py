"""Word-level transcript of the recording (CPU, faster-whisper)."""
import json
import sys

from faster_whisper import WhisperModel

audio, out = sys.argv[1], sys.argv[2]
model = WhisperModel("small.en", device="cpu", compute_type="int8")
segments, _ = model.transcribe(
    audio,
    language="en",
    word_timestamps=True,
    vad_filter=True,
    vad_parameters={"min_silence_duration_ms": 500},
    condition_on_previous_text=False,
    initial_prompt="Names and terms the speaker says, spelled the way you want them.",
)
rows = []
for seg in segments:
    rows.append({
        "start": round(seg.start, 2),
        "end": round(seg.end, 2),
        "text": seg.text.strip(),
        "words": [{"s": round(w.start, 2), "e": round(w.end, 2), "w": w.word.strip()} for w in (seg.words or [])],
    })
    print(f"[{seg.start:7.2f} - {seg.end:7.2f}] {seg.text.strip()}", flush=True)
with open(out, "w", encoding="utf-8") as fh:
    json.dump(rows, fh, indent=1)
