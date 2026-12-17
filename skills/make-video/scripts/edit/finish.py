"""Clean and level the assembled audio, then encode the final file.

python finish.py <out.mp4>

Audio: gain -> rumble filter -> noise reduction (profile learned from room noise) -> soft gate ->
gentle compression -> trim to -14 LUFS -> peak limiter.
Video: the lossless pieces are joined and encoded once, with a short fade in and fade out.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

from nr_test import quietest, read, write

OUT = Path("out")
TARGET = -14.0
PRE = 3.0  # seconds of pure room noise put in front so the filter can learn the noise profile
CLEAN = ("volume=24dB,highpass=f=80,"
         f"asendcmd=c='0.05 afftdn sn start; {PRE - 0.1:.2f} afftdn sn stop',afftdn=nr=16:nf=-30:rf=-60,"
         "agate=threshold=0.02:ratio=2:range=0.45:attack=4:release=220:knee=6:detection=rms,"
         f"atrim=start={PRE},asetpts=PTS-STARTPTS,"
         "acompressor=threshold=-18dB:ratio=2.5:attack=8:release=180:knee=6")
LIMIT = "alimiter=limit=-2dB:level=disabled:attack=5:release=80"


def ff(args):
    return subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-y"] + args, check=True, capture_output=True, text=True,
                          encoding="utf-8", errors="replace").stderr


def loudness(path, chain=None):
    af = (chain + "," if chain else "") + "ebur128=peak=true"
    log = ff(["-i", str(path), "-af", af, "-f", "null", "-"])
    tail = log[log.rfind("Summary:"):]
    integrated = float(re.search(r"I:\s+(-?[\d.]+) LUFS", tail).group(1))
    lra = float(re.search(r"LRA:\s+(-?[\d.]+) LU", tail).group(1))
    peak = float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", tail).group(1))
    return integrated, lra, peak


def main(dest):
    raw = OUT / "edit_with_noise_lead.wav"
    write(str(raw), np.concatenate([quietest(read("audio48k.wav"), PRE), read(str(OUT / "edit_raw.wav"))]))
    gain = 0.0
    for _ in range(3):
        chain = f"{CLEAN},volume={gain:.2f}dB,{LIMIT}"
        integrated, lra, peak = loudness(raw, chain)
        print(f"gain {gain:+.2f} dB -> {integrated} LUFS, LRA {lra}, peak {peak} dBFS")
        if abs(integrated - TARGET) < 0.15:
            break
        gain += TARGET - integrated
    final_wav = OUT / "final.wav"
    ff(["-i", str(raw), "-af", chain, "-ar", "48000", "-c:a", "pcm_s16le", str(final_wav)])

    edl = json.load(open(OUT / "edl.json"))
    total = (edl[-1]["start"] + edl[-1]["L"]) / 60
    fades = f"fade=t=in:st=0:d=0.35,fade=t=out:st={total - 0.7:.3f}:d=0.7"
    ff(["-f", "concat", "-safe", "0", "-i", str(OUT / "pieces.txt"), "-i", str(final_wav),
        "-map", "0:v", "-map", "1:a", "-vf", fades,
        "-c:v", "libx264", "-crf", "17", "-preset", "slow", "-pix_fmt", "yuv420p", "-r", "60",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", "-movflags", "+faststart", dest])
    print("final", loudness(dest))


if __name__ == "__main__":
    main(sys.argv[1])
