"""Cut list + renderer (a worked example from one job).

python build.py plan     -> print the cut list and total duration
python build.py render   -> render video pieces, assemble audio, write out/edit_raw.mp4

Times are source seconds, snapped to the 60 fps frame grid. A clip is live footage,
fast-forwarded footage, or a held frame under live audio. Joins overlap by d frames:
0 = continuous in the source, otherwise a blend of d frames with an audio crossfade.
"""
import hashlib
import json
import subprocess
import sys
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

SRC = "raw.mp4"  # set this per job
FPS = 60
SR = 48000
SPF = SR // FPS  # audio samples per video frame
DISSOLVE = 12    # frames, when the same page continues
QUICK = 3        # frames, when the page changes
PIECES = Path("pieces")
OUT = Path("out")

vad = {r["i"]: r for r in json.load(open("vad.json", encoding="utf-8"))}


def S(i):
    return vad[i]["s"]


def E(i):
    return vad[i]["e"]


def live(a, b, join="auto", v=None, keep_head=False):
    """v: take the picture from this source time instead (the sound still comes from a..b).
    keep_head: the start was set by ear, do not trim it."""
    c = {"kind": "live", "a": a, "b": b, "join": join, "keep_head": keep_head}
    if v is not None:
        c["v"] = v
    return c


def fast(a, b, k, badge=True):
    return {"kind": "fast", "a": a, "b": b, "k": k, "join": 0, "badge": badge}


def hold(frame_t, a, b):
    return {"kind": "hold", "t": frame_t, "a": a, "b": b, "join": 0}


# join = how this clip meets the NEXT one: 0 continuous, "auto" = dissolve or quick cut by picture.
CLIPS = [
    # An invented example with one of each kind. S(i) and E(i) are the start and end of speech segment i.
    # 1. Intro
    live(S(0) - 0.60, E(1) + 0.50),
    # 2. First topic, second take
    live(S(4) - 0.40, 67.25),
    # 3. A held frame covers something private on screen while the voice goes on
    live(S(9) - 0.60, 128.85, 0),
    hold(128.80, 128.85, 130.55),
    live(130.55, E(12) + 0.50),
    # 4. The wait while typing is fast-forwarded
    live(S(13) - 1.20, 180.00, 0),
    fast(180.00, 196.00, 8),
    live(196.00, E(15) + 0.50, "gap"),
    # 5. The start was set by ear, and the picture comes from another moment
    live(204.10, E(16) + 0.50, keep_head=True, v=240.00),
    # 6. Wrap up
    live(S(17) - 1.20, E(17) + 0.90, 0),
]


def q(t):
    return round(t * FPS)


def run(cmd, **kw):
    return subprocess.run(cmd, check=True, capture_output=True, **kw)


def gray_frame(t):
    """One 160x90 gray frame of the browser area at source time t."""
    out = run(["ffmpeg", "-v", "error", "-ss", f"{t:.4f}", "-t", "0.2", "-i", SRC, "-frames:v", "1",
               "-vf", "crop=1180:800:740:0,scale=160:90,format=gray", "-f", "rawvideo", "-"]).stdout
    return np.frombuffer(out[: 160 * 90], dtype=np.uint8).astype(np.int16)


# ---------- pause tightening ----------
# Every silence longer than PAUSE_MAX is shortened: a still screen is cut, on-screen action is sped up.

PAUSE_MAX = 0.9   # seconds of silence left alone
TAIL = 0.30       # kept after the last word
HEAD = 0.35       # kept before the next word
QUIET_DB = -49.0  # room noise sits near -56 dB, soft word starts near -47 dB
GAP_JOIN = 6      # frames, for a cut inside one take
CACHE = Path("joins.json")
known = json.loads(CACHE.read_text()) if CACHE.exists() else {}
_env = None


def level(t0, t1):
    """10 ms sound levels (dB) of the source between two times."""
    global _env
    if _env is None:
        with wave.open("audio16k.wav") as wf:
            x = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768
        x = x[: len(x) // 160 * 160].reshape(-1, 160)
        _env = 20 * np.log10(np.sqrt((x ** 2).mean(1)) + 1e-9)
    return _env[max(0, int(t0 * 100)): max(1, int(t1 * 100))]


def quiet(t):
    return level(t - 0.04, t + 0.04).max() < QUIET_DB


def after_speech(e, pad=TAIL):
    t = e + pad
    while not quiet(t) and t < e + pad + 0.5:
        t += 0.02
    return t + (0.10 if t > e + pad else 0)  # extra room when the word ran on past the detected end


def before_speech(s, pad=HEAD):
    t = s - pad
    while not quiet(t) and t > s - pad - 0.5:
        t -= 0.02
    return t - (0.10 if t < s - pad else 0)  # extra room when the word began before the detected start


def motion(t0, t1):
    """Share of the browser picture that changes during t0..t1 (cursor moves alone stay under 0.003)."""
    key = f"V{t0:.2f}-{t1:.2f}"
    if key not in known:
        raw = run(["ffmpeg", "-v", "error", "-ss", f"{t0:.3f}", "-t", f"{t1 - t0:.3f}", "-i", SRC,
                   "-vf", "fps=4,crop=1180:800:740:0,scale=160:90,format=gray", "-f", "rawvideo", "-"]).stdout
        f = np.frombuffer(raw[: len(raw) // 14400 * 14400], dtype=np.uint8).astype(np.int16).reshape(-1, 14400)
        f = [gray_frame(t0)] + list(f) + [gray_frame(t1)]  # the sampled frames miss both ends
        steps = [(np.abs(a - b) > 24).mean() for a, b in zip(f, f[1:])] + [(np.abs(f[0] - f[-1]) > 24).mean()]
        known[key] = float(max(steps))
    return known[key]


def tighten(clips):
    out, notes = [], []
    for i, c in enumerate(clips):
        if c["kind"] != "live" or "v" in c:
            out.append(c)
            continue
        a, b = c["a"], c["b"]
        sp = [(max(r["s"], a), min(r["e"], b)) for r in vad.values() if r["e"] > a and r["s"] < b]
        if not sp:
            out.append(c)
            continue
        first, last = i == 0, i == len(clips) - 1
        if not (i and clips[i - 1]["join"] == 0) and sp[0][0] - a > HEAD and not c["keep_head"]:
            a = max(a, before_speech(sp[0][0], 0.45 if first else HEAD))
        if c["join"] != 0 and b - sp[-1][1] > TAIL and not last:
            b = min(b, after_speech(sp[-1][1]))
        cur = a
        gaps = [(e0, s1, after_speech(e0), before_speech(s1)) for (_, e0), (s1, _) in zip(sp, sp[1:])]
        if i and clips[i - 1]["join"] == 0:  # silence right after a held frame
            gaps.insert(0, (a, sp[0][0], a + 0.25, before_speech(sp[0][0])))
        if c["join"] == 0 and not last:      # silence right before a held frame
            gaps.append((sp[-1][1], b, after_speech(sp[-1][1]), b - 0.25))
        for e0, s1, x0, x1 in gaps:
            if s1 - e0 <= PAUSE_MAX:
                continue
            mid = x1 - x0
            if mid < 0.3:
                continue
            loud = float((level(x0, x1) > -42).sum()) / 100
            moving = motion(x0, x1) >= 0.003
            what = "cut"
            if moving and mid <= 4.0:
                k = round(mid / min(0.6, max(0.25, mid / 5)), 2)
                out += [live(cur, x0, 0), fast(x0, x1, k, badge=False)]
                what = f"x{k}"
            else:
                out.append(live(cur, x0, "gap"))
            notes.append(f"  pause {e0:8.2f}-{s1:8.2f} ({s1 - e0:4.1f}s) {what:6s} {'moving' if moving else 'still '}"
                         + (f"  LOUD {loud:.2f}s" if loud > 0.25 else ""))
            cur = x1
        out.append(live(cur, b, c["join"]))
    return out, notes


def prepare():
    tight, notes = tighten(CLIPS)
    clips = []
    for c in tight:
        c = dict(c)
        c["fa"], c["fb"] = q(c["a"]), q(c["b"])
        c["va"] = q(c["v"]) if "v" in c else c["fa"]  # first picture frame
        src_frames = c["fb"] - c["fa"]
        c["L"] = max(1, round(src_frames / c["k"])) if c["kind"] == "fast" else src_frames
        clips.append(c)
    for i, c in enumerate(clips[:-1]):
        n = clips[i + 1]
        if c["join"] not in ("auto", "gap"):
            c["d"] = c["join"]
            continue
        last_pic = q(c["t"]) if c["kind"] == "hold" else c["va"] + c["L"] - 1
        first_pic = q(n["t"]) if n["kind"] == "hold" else n["va"]
        key = f"{last_pic + 1}>{first_pic}"
        if key not in known:
            a = gray_frame(last_pic / FPS)
            b = gray_frame(first_pic / FPS)
            known[key] = float((np.abs(a - b) > 24).mean())
        c["diff"] = known[key]
        same_page = known[key] < 0.06
        still = known[key] < 0.01
        c["d"] = (GAP_JOIN if c["join"] == "gap" and still else DISSOLVE) if same_page else QUICK
    clips[-1]["d"] = 0
    CACHE.write_text(json.dumps(known, indent=1))
    print("\n".join(notes))
    pos = 0
    for i, c in enumerate(clips):
        c["start"] = pos
        pos += c["L"] - c["d"]
    return clips, pos + clips[-1]["d"]


def tc(frames):
    s = frames / FPS
    return f"{int(s // 60)}:{s % 60:05.2f}"


def plan(clips, total):
    for i, c in enumerate(clips):
        extra = f" x{c['k']}" if c["kind"] == "fast" else (f" hold@{c['t']}" if c["kind"] == "hold" else "")
        join = {0: "continuous", DISSOLVE: "dissolve", GAP_JOIN: "short dissolve", QUICK: "cut"}[c["d"]]
        print(f"{i:2d} out {tc(c['start'])}  src {c['a']:8.2f}-{c['b']:8.2f}  {c['L'] / FPS:6.2f}s  {c['kind']}{extra}  -> {join}"
              + (f" (diff {c['diff']:.3f})" if "diff" in c else ""))
    print(f"TOTAL {tc(total)}  ({total / FPS:.2f}s, {total} frames)")


# ---------- video pieces ----------

def vsource(c, f0, f1, idx):
    """ffmpeg input args + filter chain producing frames f0..f1 of clip c as stream [p{idx}]."""
    n = f1 - f0
    if c["kind"] == "live":
        ss = (c["va"] + f0) / FPS
        args = ["-ss", f"{ss:.5f}", "-t", f"{n / FPS + 1:.5f}", "-i", SRC]
        chain = f"[{idx}:v]fps={FPS},trim=end_frame={n},setpts=PTS-STARTPTS,format=yuv420p[p{idx}]"
    elif c["kind"] == "fast":
        k = c["k"]
        ss = (c["fa"] + f0 * k) / FPS
        args = ["-ss", f"{ss:.5f}", "-t", f"{n * k / FPS + 1:.5f}", "-i", SRC]
        badge = (f"drawtext=fontfile=arial.ttf:text='>> {k}x':x=w-tw-48:y=h-th-64:fontsize=40:fontcolor=white@0.92:"
                 f"box=1:boxcolor=black@0.55:boxborderw=14,") if c["badge"] else ""
        chain = (f"[{idx}:v]setpts=(PTS-STARTPTS)/{k},fps={FPS},trim=end_frame={n},setpts=PTS-STARTPTS,"
                 f"{badge}format=yuv420p[p{idx}]")
    else:
        args = ["-ss", f"{c['t']:.5f}", "-t", "0.5", "-i", SRC]
        chain = (f"[{idx}:v]trim=end_frame=1,loop=loop={n - 1}:size=1:start=0,setpts=N/({FPS}*TB),fps={FPS},"
                 f"trim=end_frame={n},format=yuv420p[p{idx}]")
    return args, chain


ENC = ["-an", "-c:v", "libx264", "-qp", "0", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-r", str(FPS),
       "-video_track_timescale", "15360"]


def piece_jobs(clips):
    jobs = []
    for i, c in enumerate(clips):
        d_in = clips[i - 1]["d"] if i else 0
        f0, f1 = d_in, c["L"] - c["d"]
        if f1 <= f0:
            raise SystemExit(f"clip {i} too short for its joins")
        args, chain = vsource(c, f0, f1, 0)
        jobs.append({"n": f1 - f0, "cmd": args + ["-filter_complex", chain, "-map", "[p0]"]})
        if c["d"]:
            d, n = c["d"], clips[i + 1]
            a_args, a_chain = vsource(c, c["L"] - d, c["L"], 0)
            b_args, b_chain = vsource(n, 0, d, 1)
            mix = f"[p0][p1]blend=all_expr='A*(1-(N+1)/{d + 1})+B*(N+1)/{d + 1}',format=yuv420p[o]"
            jobs.append({"n": d, "cmd": a_args + b_args + ["-filter_complex", f"{a_chain};{b_chain};{mix}", "-map", "[o]"]})
    for j in jobs:
        j["file"] = PIECES / (hashlib.sha1(json.dumps(j["cmd"]).encode()).hexdigest()[:16] + ".mkv")
    return jobs


def frame_count(path):
    try:
        out = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries",
                   "stream=nb_read_packets", "-of", "csv=p=0", str(path)]).stdout
        return int(out.decode().strip().strip(","))
    except (subprocess.CalledProcessError, ValueError):
        return -1  # unreadable or half-written piece: render it again


def render_piece(j):
    if not (j["file"].exists() and frame_count(j["file"]) == j["n"]):
        run(["ffmpeg", "-hide_banner", "-v", "error", "-y"] + j["cmd"] + ["-frames:v", str(j["n"])] + ENC + [str(j["file"])])
        got = frame_count(j["file"])
        if got != j["n"]:
            raise SystemExit(f"{j['file']} has {got} frames, wanted {j['n']}")
    return j["file"]


# ---------- audio ----------

def load_audio():
    wav = Path("audio48k.wav")
    if not wav.exists():
        run(["ffmpeg", "-v", "error", "-y", "-i", SRC, "-vn", "-ac", "2", "-ar", str(SR), "-c:a", "pcm_s16le", str(wav)])
    with wave.open(str(wav)) as wf:
        data = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    return data.reshape(-1, 2)


def clip_audio(c, src):
    n = c["L"] * SPF
    if c["kind"] != "fast":
        return src[c["fa"] * SPF: c["fa"] * SPF + n].copy()
    # Fast-forward: real-speed sound from the start and the end of the stretch, crossfaded in the middle.
    x = 2400
    half = n // 2
    head = src[c["fa"] * SPF: c["fa"] * SPF + half + x].copy()
    tail = src[c["fb"] * SPF - (n - half) - x: c["fb"] * SPF].copy()
    ramp = np.sin(np.linspace(0, np.pi / 2, 2 * x, dtype=np.float32))[:, None]
    head[-2 * x:] *= ramp[::-1]
    tail[: 2 * x] *= ramp
    out = np.zeros((n, 2), dtype=np.float32)
    out[: half + x] += head
    out[half - x:] += tail
    return out


def assemble_audio(clips, total):
    src = load_audio()
    out = np.zeros((total * SPF, 2), dtype=np.float32)
    for i, c in enumerate(clips):
        a = clip_audio(c, src)
        d_in = clips[i - 1]["d"] * SPF if i else 0
        d_out = c["d"] * SPF
        if d_in:
            a[:d_in] *= np.sin(np.linspace(0, np.pi / 2, d_in, dtype=np.float32))[:, None]
        if d_out:
            a[-d_out:] *= np.cos(np.linspace(0, np.pi / 2, d_out, dtype=np.float32))[:, None]
        p = c["start"] * SPF
        out[p: p + len(a)] += a
    fi, fo = int(0.15 * SR), int(0.7 * SR)
    out[:fi] *= np.linspace(0, 1, fi, dtype=np.float32)[:, None]
    out[-fo:] *= np.linspace(1, 0, fo, dtype=np.float32)[:, None]
    pcm = (np.clip(out, -1, 1) * 32767).astype(np.int16)
    with wave.open(str(OUT / "edit_raw.wav"), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def render(clips, total):
    PIECES.mkdir(exist_ok=True)
    OUT.mkdir(exist_ok=True)
    jobs = piece_jobs(clips)
    with ThreadPoolExecutor(max_workers=4) as pool:
        files = list(pool.map(render_piece, jobs))
    if sum(j["n"] for j in jobs) != total:
        raise SystemExit("piece frames do not add up to the timeline")
    (OUT / "pieces.txt").write_text("ffconcat version 1.0\n" + "".join(f"file '../{f.as_posix()}'\n" for f in files))
    assemble_audio(clips, total)
    json.dump([{k: c[k] for k in ("kind", "a", "b", "L", "d", "start")} for c in clips],
              open(OUT / "edl.json", "w"), indent=1)
    print(f"pieces {len(files)}  frames {total}  duration {tc(total)}")


if __name__ == "__main__":
    clips, total = prepare()
    plan(clips, total)
    if sys.argv[1:] == ["render"]:
        render(clips, total)
