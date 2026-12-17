"""List every moment the slide area of a finished video changes (the webcam box is ignored).

python motion_scan.py <video> [rate]      (rate: frames tested per second, default 10)

A slide talk should only change at slide changes, joins and planned effects (the demo highlights). Anything else that
moves on a slide (a mouse pointer, a hover box, a toast, a dissolve that blends two different frames) shows up as a
run here, with how many pixels changed. Compare each run with the cut plan.
It cannot see a pointer that never moves: pair it with full-size stills, and word the report to what it covered.
"""
import subprocess
import sys

import numpy as np

W, H = 960, 540                       # tested at half size
CAM = (0, 450, 170, 540)              # x0, y0, x1, y1 of the webcam box at half size: set it per job
PX = 12                               # grey levels that count as a change
MIN_PX = 25                           # changed pixels that count as motion (half size)


def main():
    video, rate = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 10
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", video, "-vf", f"fps={rate},scale={W}:{H}:flags=area",
                            "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE)
    prev, i, runs = None, 0, []
    while True:
        buf = dec.stdout.read(W * H)
        if len(buf) < W * H:
            break
        g = np.frombuffer(buf, np.uint8).reshape(H, W).astype(np.int16)
        if prev is not None:
            d = np.abs(g - prev) > PX
            x0, y0, x1, y1 = CAM
            d[y0:y1, x0:x1] = False
            n = int(d.sum())
            if n >= MIN_PX:
                t = i / rate
                ys, xs = np.nonzero(d)
                box = (int(xs.min()) * 2, int(ys.min()) * 2, int(xs.max()) * 2, int(ys.max()) * 2)
                if runs and t - runs[-1]["t1"] <= 1.5 / rate:
                    r = runs[-1]
                    r["t1"], r["peak"] = t, max(r["peak"], n)
                    r["box"] = (min(r["box"][0], box[0]), min(r["box"][1], box[1]),
                                max(r["box"][2], box[2]), max(r["box"][3], box[3]))
                else:
                    runs.append({"t0": t, "t1": t, "peak": n, "box": box})
        prev, i = g, i + 1
    dec.wait()
    print(f"{video}: {i} frames tested at {rate:g}/s, {len(runs)} runs of motion on the slide area")
    for r in runs:
        print(f"  {r['t0'] - 1 / rate:7.2f} - {r['t1']:7.2f} s  peak {r['peak']:6d} px  box {r['box']}")


if __name__ == "__main__":
    main()
