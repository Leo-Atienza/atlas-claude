"""Compare noise-reduction settings on one minute of the edit. Prints pause level, speech level and per-band speech change."""
import subprocess
import wave

import numpy as np

SR = 48000
PRE = 3.0  # seconds of pure room noise put in front, used to teach the filter the noise profile


def read(path):
    with wave.open(path) as wf:
        x = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        return x.reshape(-1, wf.getnchannels())


def write(path, x):
    with wave.open(path, "wb") as wf:
        wf.setnchannels(x.shape[1])
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())


def quietest(src, seconds):
    hop = SR // 20
    mono = src.mean(1)
    r = np.sqrt((mono[: len(mono) // hop * hop].reshape(-1, hop) ** 2).mean(1))
    n = int(seconds * 20)
    worst = np.lib.stride_tricks.sliding_window_view(r, n).max(1)
    i = int(worst.argmin())
    print(f"noise sample: source {i / 20:.2f}s, loudest 50 ms inside it {20 * np.log10(worst[i]):.1f} dB")
    return src[i * hop: i * hop + int(seconds * SR)]


def stats(x, label, ref=None):
    mono = x.mean(1)
    n = 960
    f = mono[: len(mono) // n * n].reshape(-1, n)
    r = 20 * np.log10(np.sqrt((f ** 2).mean(1)) + 1e-9)
    p10, p50, p90, p99 = np.percentile(r, [10, 50, 90, 99])
    line = f"{label:34s} pause {p10:6.1f}  mid {p50:6.1f}  speech {p90:6.1f}  loud {p99:6.1f}  speech-pause {p90 - p10:5.1f}"
    spec = np.abs(np.fft.rfft(f * np.hanning(n), axis=1)) ** 2
    loud = spec[r > p90].mean(0)
    fr = np.fft.rfftfreq(n, 1 / SR)
    bands = [(100, 250), (250, 1000), (1000, 2000), (2000, 4000), (4000, 8000)]
    lv = np.array([10 * np.log10(loud[(fr >= a) & (fr < b)].sum()) for a, b in bands])
    if ref is not None:
        line += "  band change " + " ".join(f"{d:+5.1f}" for d in lv - ref)
    print(line)
    return lv


if __name__ == "__main__":
    noise = quietest(read("audio48k.wav"), PRE)
    edit = read("out/edit_raw.wav")[: 60 * SR]
    write("out/nr_in.wav", np.concatenate([noise, edit]))
    learn = f"asendcmd=c='0.05 afftdn sn start; {PRE - 0.1:.2f} afftdn sn stop'"
    trim = f"atrim=start={PRE},asetpts=PTS-STARTPTS"
    gate = "agate=threshold={t}:ratio=2:range={r}:attack=4:release=220:knee=6:detection=rms"
    chains = {
        "gain only": f"volume=24dB,highpass=f=80,{trim}",
        "nr 12": f"volume=24dB,highpass=f=80,{learn},afftdn=nr=12:nf=-30:rf=-60,{trim}",
        "nr 18": f"volume=24dB,highpass=f=80,{learn},afftdn=nr=18:nf=-30:rf=-60,{trim}",
        "nr 24": f"volume=24dB,highpass=f=80,{learn},afftdn=nr=24:nf=-30:rf=-60,{trim}",
        "nr 18 + gate": f"volume=24dB,highpass=f=80,{learn},afftdn=nr=18:nf=-30:rf=-60,{gate.format(t=0.02, r=0.3)},{trim}",
        "nr 12 + gate": f"volume=24dB,highpass=f=80,{learn},afftdn=nr=12:nf=-30:rf=-60,{gate.format(t=0.02, r=0.3)},{trim}",
    }
    ref = None
    for name, chain in chains.items():
        out = f"out/nr_{name.replace(' ', '_').replace('+', 'p')}.wav"
        p = subprocess.run(["ffmpeg", "-hide_banner", "-v", "warning", "-y", "-i", "out/nr_in.wav", "-af", chain, out],
                           capture_output=True, text=True)
        if p.returncode:
            print(name, "FAILED", p.stderr[-400:])
            continue
        lv = stats(read(out), name, ref)
        if ref is None:
            ref = lv
