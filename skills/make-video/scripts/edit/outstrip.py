"""Montage of exact frames from the export (browser half): python outstrip.py out.jpg cols t1 t2 ..."""
import subprocess
import sys

VIDEO = "out/A3-VIDEO-EDITED.mp4"
out, cols, times = sys.argv[1], int(sys.argv[2]), [float(t) for t in sys.argv[3:]]
cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"]
for t in times:
    cmd += ["-ss", f"{t:.4f}", "-t", "0.2", "-i", VIDEO]
parts = []
for i, t in enumerate(times):
    label = f"{t:.2f}".replace(".", "\\.")
    parts.append(
        f"[{i}:v]trim=end_frame=1,crop=1180:880:740:0,scale=640:-2,"
        f"drawtext=fontfile=arial.ttf:text='{label}':x=250:y=4:fontsize=22:fontcolor=yellow:box=1:boxcolor=black@0.85:boxborderw=4[v{i}]"
    )
layout = "|".join(f"{(i % cols) * 640}_{(i // cols) * 478}" for i in range(len(times)))
parts.append("".join(f"[v{i}]" for i in range(len(times))) + f"xstack=inputs={len(times)}:layout={layout}:fill=black[o]")
cmd += ["-filter_complex", ";".join(parts), "-map", "[o]", "-frames:v", "1", "-q:v", "3", out]
subprocess.run(cmd, check=True)
print(out)
