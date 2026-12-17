"""Text helpers shared by every lane. HTML-to-text, captions and transcript chunking are
ported from ATLAS reach (SK-161), including its rolling auto-caption dedupe."""
import json
import re
from datetime import datetime, timezone
from html import unescape

_COMMENT_RE = re.compile(r"<!--[\s\S]*?-->")
_ANCHOR_RE = re.compile(r'<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)</a>', re.IGNORECASE)
_P_OPEN_RE = re.compile(r"<p(\s[^>]*)?>", re.IGNORECASE)
_BREAK_RE = re.compile(r"<br\s*/?>|</(p|div|li|blockquote|pre|h\d)>", re.IGNORECASE)
_LI_RE = re.compile(r"<li[^>]*>", re.IGNORECASE)
_TAG_RE = re.compile(r"<[^>]+>")
_TRAILING_SPACE_RE = re.compile(r"[ \t]+\n")
_BLANK_LINES_RE = re.compile(r"\n{3,}")
_CUE_RE = re.compile(r"^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})\s+-->")
_COMPACT_OFFSET_RE = re.compile(r"([+-]\d{2})(\d{2})$")


def decode(text: str | None) -> str:
    return unescape(text or "").replace("\xa0", " ")


def _anchor(match: re.Match) -> str:
    href, label = match.group(1), match.group(2)
    text = _TAG_RE.sub("", label).strip()
    url = decode(href)
    # A label that is the (possibly truncated) URL itself adds nothing.
    plain = re.sub(r"(\.{3}|…)$", "", decode(text))
    if not text or (plain.startswith(("http://", "https://")) and url.startswith(plain)):
        return url
    return f"{text} ({url})"


def html_to_text(markup: str | None) -> str:
    text = _COMMENT_RE.sub("", markup or "")
    text = _ANCHOR_RE.sub(_anchor, text)
    text = _P_OPEN_RE.sub("\n\n", text)
    text = _BREAK_RE.sub("\n", text)
    text = _LI_RE.sub("- ", text)
    text = decode(_TAG_RE.sub("", text))
    text = _TRAILING_SPACE_RE.sub("\n", text)
    return _BLANK_LINES_RE.sub("\n\n", text).strip()


def fmt_time(seconds: float) -> str:
    total = max(0, int(seconds))
    hours, rest = divmod(total, 3600)
    minutes, secs = divmod(rest, 60)
    return f"{hours}:{minutes:02d}:{secs:02d}" if hours else f"{minutes}:{secs:02d}"


def parse_iso(value: str | None) -> datetime | None:
    """Parse an ISO-8601 timestamp (``Z`` and ``+0000`` offsets included); None when absent or bad."""
    if not value:
        return None
    text = _COMPACT_OFFSET_RE.sub(r"\1:\2", value.strip().replace("Z", "+00:00"))
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def parse_vtt(text: str) -> list[tuple[float, str]]:
    segments: list[tuple[float, str]] = []
    last = ""
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        match = _CUE_RE.match(lines[i])
        i += 1
        if not match:
            continue
        hours, minutes, secs, millis = match.groups()
        start = int(hours or 0) * 3600 + int(minutes) * 60 + int(secs) + int(millis) / 1000
        while i < len(lines) and lines[i].strip():
            # Auto-captions roll: each cue repeats the previous line, so keep only new lines.
            line = decode(_TAG_RE.sub("", lines[i])).strip()
            if line and line != last:
                segments.append((start, line))
                last = line
            i += 1
    return segments


def parse_json3(text: str) -> list[tuple[float, str]]:
    segments: list[tuple[float, str]] = []
    for event in json.loads(text).get("events") or []:
        parts = event.get("segs")
        if not parts:
            continue
        line = re.sub(r"\s+", " ", "".join(p.get("utf8", "") for p in parts)).strip()
        if line:
            segments.append(((event.get("tStartMs") or 0) / 1000, line))
    return segments


def chunk_transcript(segments: list[tuple[float, str]], span: float = 30) -> str:
    """One timestamp per ~30 s keeps a transcript citable without a marker on every line."""
    chunks: list[tuple[float, list[str]]] = []
    for start, line in segments:
        if not chunks or start - chunks[-1][0] >= span:
            chunks.append((start, [line]))
        else:
            chunks[-1][1].append(line)
    return "\n".join(f"[{fmt_time(start)}] {' '.join(parts)}" for start, parts in chunks)
