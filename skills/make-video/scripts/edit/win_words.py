"""Transcribe one short window of any media file, word by word (no VAD), to settle what a spot really says.

python win_words.py <media> <t0> <t1> ["prompt"]
A prompt naming one candidate word ("...here with Sam and...") scores how the audio fits it; run once per candidate.
Prints each word with its time on the file's own timeline and its probability.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from faster_whisper import WhisperModel

def main():
    media, t0, t1 = sys.argv[1], float(sys.argv[2]), float(sys.argv[3])
    prompt = sys.argv[4] if len(sys.argv) > 4 else None
    tmp = Path(tempfile.gettempdir()) / "win_words.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t0:.3f}", "-to", f"{t1:.3f}", "-i", media, "-ac", "1",
                    "-ar", "16000", str(tmp)], check=True)
    model = WhisperModel("turbo", device="cpu", compute_type="int8", cpu_threads=12)
    segs, _ = model.transcribe(str(tmp), language="en", word_timestamps=True, vad_filter=False,
                               condition_on_previous_text=False, initial_prompt=prompt)
    for s in segs:
        print(" ".join(f"{w.word.strip()}[{w.start + t0:.2f}-{w.end + t0:.2f} p{w.probability:.2f}]" for w in s.words))


if __name__ == "__main__":
    main()
