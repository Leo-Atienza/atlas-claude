"""
wiki_figures.py — figure descriptions for wiki-extract-pdf.py and wiki-extract-pptx.py
(v10.22, harvest finding 39), with the local vision model from
config/local-llm.default.json (models.vision).

Each figure is described with the text of its own page or slide, after RAG-Anything's
context-aware image prompt (HKUDS/RAG-Anything, MIT; re-implemented): the description
says what the figure shows in this document, not in general. Opt-in through the
extractors' --figures flag, because a vision call takes about 10 s per figure on this
4 GB card. Standard library only.
"""
import base64
import json
import os
import urllib.request
from pathlib import Path

CONFIG = Path.home() / ".claude" / "config" / "local-llm.default.json"
OLLAMA = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")
PROMPT = (
    "Describe this figure for a reader who cannot see it. Text from the same {where}: {context}\n"
    "In 2-4 sentences: what it shows, the labels or numbers you can read, and its point here. "
    "If it is decorative (a logo, a photo of a person, background art), answer only: DECORATIVE"
)


def _model():
    try:
        cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
        return cfg["models"]["vision"], int(cfg.get("num_ctx", 16384))
    except (OSError, KeyError, ValueError):
        return "qwen3.5:4b", 16384


def describe(image_bytes, context, where="page"):
    """One description line, or None for a decorative image. Raises when Ollama fails."""
    model, num_ctx = _model()
    body = {
        "model": model, "stream": False, "think": False,
        "options": {"temperature": 0, "num_ctx": num_ctx},
        "messages": [{
            "role": "user",
            "content": PROMPT.format(where=where, context=" ".join(context.split())[:800] or "(none)"),
            "images": [base64.b64encode(image_bytes).decode("ascii")],
        }],
    }
    req = urllib.request.Request(f"{OLLAMA}/api/chat", data=json.dumps(body).encode("utf-8"),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=180) as r:
        text = json.loads(r.read())["message"]["content"].strip()
    return None if text.upper().startswith("DECORATIVE") else " ".join(text.split())


def figures_flag(argv):
    """--figures [N] → max figures to describe (default 20); absent → 0."""
    if "--figures" not in argv:
        return 0
    i = argv.index("--figures")
    return int(argv[i + 1]) if i + 1 < len(argv) and argv[i + 1].isdigit() else 20
