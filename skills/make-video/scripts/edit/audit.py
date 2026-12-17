"""Lists every stretch the tightening pass removed from the chosen takes, with how much sound it held and which
transcribed words fall inside it, so a dropped word cannot hide. python audit.py"""
import json

import build

words = [w for r in json.load(open("words.json", encoding="utf-8")) for w in r["words"]]
tight, _ = build.tighten(build.CLIPS)
kept = sorted((c["a"], c["b"]) for c in tight if c["kind"] in ("live", "hold"))
for c in build.CLIPS:
    if c["kind"] != "live":
        continue
    pos = c["a"]
    holes = []
    for a, b in kept:
        if b <= c["a"] or a >= c["b"]:
            continue
        if a - pos > 0.05:
            holes.append((pos, a))
        pos = max(pos, b)
    if c["b"] - pos > 0.05:
        holes.append((pos, c["b"]))
    for a, b in holes:
        sound = float((build.level(a, b) > -49).sum()) / 100
        inside = [w["w"] for w in words if a < (w["s"] + w["e"]) / 2 < b]
        if sound > 0.2 or inside:
            print(f"removed {a:8.2f}-{b:8.2f} ({b - a:5.2f}s)  sound {sound:4.2f}s  words: {' '.join(inside)}")
