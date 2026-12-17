"""Videos from YouTube and every other site yt-dlp supports: info, chapters, captions as a
timestamped transcript, and YouTube comments with replies.

``watch`` adds what eyes and ears get: keyframe contact sheets plus a local Whisper transcript
when the video has no captions, through claude-real-video (crv).
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from scrapepipe.errors import BACKOFF_HINT, ScrapeError, scrub
from scrapepipe.extractors.base import Extractor
from scrapepipe.models import Comment, SocialPost, count_comments
from scrapepipe.utils.text import chunk_transcript, fmt_time, parse_json3, parse_vtt

LANG_RE = re.compile(r"^[a-z]{2,3}(-[A-Za-z]{2,4})?$")
NO_CAPTIONS_NOTE = "No captions"
LOCAL_FILE_NOTE = "Local file"
WATCH_TIMEOUT_S = 1800
_YT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")
_YT_PATH_RE = re.compile(r"^/(?:shorts|live|embed|v)/([^/?#]+)")
_YT_HOSTS = ("youtube.com", "youtube-nocookie.com")


def youtube_id(url: str) -> str | None:
    """The 11-character id of a single YouTube video, or None."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host == "youtu.be" or host.endswith(".youtu.be"):
        candidate = parsed.path.lstrip("/").split("/")[0]
    elif any(host == h or host.endswith(f".{h}") for h in _YT_HOSTS):
        candidate = (parse_qs(parsed.query).get("v") or [""])[0]
        match = _YT_PATH_RE.match(parsed.path)
        if not candidate and match:
            candidate = match.group(1)
    else:
        return None
    return candidate if _YT_ID_RE.match(candidate or "") else None


class QuietLogger:
    """Collects yt-dlp's warnings and errors instead of printing them."""

    def __init__(self) -> None:
        self.warnings: list[str] = []
        self.errors: list[str] = []

    def debug(self, msg: str) -> None:
        pass

    def info(self, msg: str) -> None:
        pass

    def warning(self, msg: str) -> None:
        self.warnings.append(msg)

    def error(self, msg: str) -> None:
        self.errors.append(msg)


class VideoExtractor(Extractor):
    def __init__(self, *, lang: str = "en", max_comments: int = 50) -> None:
        if not LANG_RE.match(lang):
            raise ScrapeError("BAD_INPUT", f"Bad caption language {lang!r}.", "Use a code like en, fr, pt-BR.")
        self.lang = lang
        self.max_comments = max(0, max_comments)

    def fetch(self, url: str) -> SocialPost:
        if not url.lower().startswith(("http://", "https://")):
            path = Path(url)
            if not path.is_file():
                raise ScrapeError("BAD_INPUT", f"No such video file: {url}", "Pass a video URL or a path to a local file.")
            return local_video_post(path)

        video_id = youtube_id(url)
        source = f"https://www.youtube.com/watch?v={video_id}" if video_id else url
        with tempfile.TemporaryDirectory(prefix="scrapepipe-video-") as tmp:
            info, warnings = self._extract(source, tmp, comments=bool(video_id) and self.max_comments > 0)
            manual = set((info.get("subtitles") or {}).keys())
            segments, caption_source = read_captions(Path(tmp), self.lang, manual)
        return self._to_post(
            info, source, segments, caption_source, is_youtube=bool(video_id), warnings=warnings
        )

    def _extract(self, url: str, tmp: str, *, comments: bool) -> tuple[dict, list[str]]:
        try:
            import yt_dlp
        except ImportError as exc:
            raise ScrapeError("NEED_SETUP", "yt-dlp is not installed.", "pip install -r requirements.txt") from exc

        logger = QuietLogger()
        options = {
            "skip_download": True,
            "quiet": True,
            "no_warnings": True,
            "noprogress": True,
            "noplaylist": True,
            "logger": logger,
            # A failed caption or comment download becomes a warning, so the rest of the video is kept.
            "ignoreerrors": True,
            "socket_timeout": 20,
            "writesubtitles": True,
            "writeautomaticsub": True,
            # "en.*" would also pull machine-translated tracks such as en-de, which 429 (KNOWLEDGE-414).
            "subtitleslangs": [self.lang, f"{self.lang}-orig"],
            "subtitlesformat": "json3/vtt/best",
            "outtmpl": os.path.join(tmp, "%(id)s.%(ext)s"),
        }
        if comments:
            options["getcomments"] = True
            options["extractor_args"] = {
                "youtube": {
                    # total, parents, replies, replies per thread
                    "max_comments": [str(self.max_comments), "all", "all", "10"],
                    "comment_sort": ["top"],
                }
            }
        try:
            with yt_dlp.YoutubeDL(options) as ydl:
                # download=True makes yt-dlp write the caption files; skip_download keeps the video out.
                info = ydl.extract_info(url, download=True)
        except yt_dlp.utils.DownloadError as exc:
            raise ytdlp_error(str(exc)) from exc
        if not info:
            # With ignoreerrors, a failed extraction returns None and its reason lands in the logger.
            if logger.errors:
                raise ytdlp_error(logger.errors[-1])
            raise ScrapeError("NOT_FOUND", f"yt-dlp found no video at {url}.", "Check the link.")
        if info.get("_type") == "playlist":
            raise ScrapeError("UNSUPPORTED", "That link is a playlist or channel.", "Pass one video's URL.")
        return info, logger.warnings

    def _to_post(
        self,
        info: dict,
        url: str,
        segments: list[tuple[float, str]],
        caption_source: str,
        *,
        is_youtube: bool,
        warnings: list[str] | None = None,
    ) -> SocialPost:
        fetched = info.get("comments") or []
        tree = build_comment_tree(fetched)
        total = info.get("comment_count")
        if is_youtube and self.max_comments:
            # yt-dlp overwrites comment_count with the number it fetched, so a full batch
            # says nothing about the real total.
            total = len(fetched) if len(fetched) < self.max_comments else None
        evidence: list[str] = []
        notes: list[str] = []

        transcript = chunk_transcript(segments) if segments else ""
        caption_failure = next((w for w in warnings or [] if "Unable to download video subtitles" in w), "")
        if transcript:
            evidence.append("subtitles")
        elif caption_failure:
            notes.append(
                f"{NO_CAPTIONS_NOTE} saved: the caption download failed ({scrub(caption_failure)[-160:]}). "
                "Try again later, or fetch with --watch to transcribe the audio locally."
            )
        else:
            notes.append(f"{NO_CAPTIONS_NOTE} in '{self.lang}': fetch with --watch to transcribe the audio locally.")
        description = (info.get("description") or "").strip()
        if description:
            evidence.append("description")
        if tree:
            evidence.append("comments")
            shown = count_comments(tree)
            if total is None:
                notes.append(f"Top {shown} comments, replies included; the video may have more: raise --comments.")
            elif shown < total:
                notes.append(f"{shown} of {total:,} comments (top first); raise --comments for more.")
        elif self.max_comments and not is_youtube:
            notes.append("Comments are fetched for YouTube only: other sites can return tens of thousands.")
        elif self.max_comments:
            notes.append("YouTube returned no comments: they may be turned off for this video.")

        stats = {}
        if isinstance(info.get("view_count"), int):
            stats["views"] = f"{info['view_count']:,}"
        if info.get("duration"):
            stats["duration"] = fmt_time(info["duration"])
        canonical = info.get("webpage_url") or url
        return SocialPost(
            platform=(info.get("extractor_key") or "video").lower(),
            post_id=str(info.get("id") or _short_hash(canonical)),
            author=info.get("channel") or info.get("uploader") or "[unknown]",
            author_handle=(info.get("uploader_id") or "").lstrip("@") or None,
            title=info.get("title"),
            content=description,
            url=canonical,
            created_at=_upload_time(info),
            likes=info.get("like_count"),
            comments=total,
            stats=stats,
            chapters=[
                f"[{fmt_time(c.get('start_time') or 0)}] {c.get('title') or ''}"
                for c in info.get("chapters") or []
            ],
            transcript=transcript,
            transcript_source=caption_source,
            image_urls=[info["thumbnail"]] if info.get("thumbnail") else [],
            comments_tree=tree,
            evidence=evidence,
            notes=notes,
            raw={"video_url": canonical, "extractor": info.get("extractor_key")},
        )


def watch(post: SocialPost, dest_dir: Path, *, why: str | None = None, max_frames: int = 60) -> None:
    """Run crv on the post's video: contact sheets always, Whisper only when captions are missing."""
    source = post.raw.get("video_url")
    if not source:
        raise ScrapeError(
            "UNSUPPORTED",
            "This item has no video to watch.",
            "Use --watch on video links (YouTube, Vimeo, TikTok, X or Reddit posts with video) or local files.",
        )
    transcribe = not post.transcript
    command = [
        sys.executable, "-m", "claude_real_video", "-o", str(dest_dir),
        "--overwrite", "--grid", "--max-frames", str(max_frames),
    ]
    if why:
        command += ["--why", why]
    if not transcribe:
        command.append("--no-transcribe")
    command += ["--", source]
    # Whisper runs on the CPU: a GPU without the CUDA runtime DLLs crashes it, and the base model is fast on CPU.
    env = {**os.environ, "CUDA_VISIBLE_DEVICES": "-1", "CRV_NO_HINT": "1", "PYTHONIOENCODING": "utf-8"}
    try:
        done = subprocess.run(
            command, env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=WATCH_TIMEOUT_S,
        )
    except subprocess.TimeoutExpired as exc:
        raise ScrapeError(
            "TIMEOUT",
            f"Watching took over {WATCH_TIMEOUT_S // 60} minutes.",
            "Lower --max-frames, or watch a shorter clip.",
        ) from exc
    if done.returncode != 0:
        lines = (done.stderr or done.stdout or "").strip().splitlines()
        raise ytdlp_error(lines[-1] if lines else "crv failed without output")

    post.frames = [str(p) for p in sorted((dest_dir / "grids").glob("*.jpg"))]
    if post.frames:
        post.evidence.append("frames")
    post.notes = [n for n in post.notes if not n.startswith((NO_CAPTIONS_NOTE, LOCAL_FILE_NOTE))]
    if not transcribe:
        return
    segments = _crv_segments(dest_dir / "transcript.json")
    # crv exits 0 even when Whisper itself crashed, so tell a failure apart from silence.
    failure = next(
        (line.strip(" !") for line in (done.stdout + done.stderr).splitlines() if "whisper failed" in line.lower()),
        "",
    )
    if segments:
        post.transcript = chunk_transcript(segments)
        post.transcript_source = "Whisper, local"
        post.evidence.append("transcript")
    elif failure:
        post.notes.append(f"Local transcription failed: {failure}")
    else:
        post.notes.append("Whisper heard no speech in the audio.")


def read_captions(folder: Path, lang: str, manual_langs: set[str]) -> tuple[list[tuple[float, str]], str]:
    """Pick the best caption file yt-dlp wrote: manual first, then the original-language track."""
    candidates = []
    for path in folder.iterdir():
        if path.suffix not in (".json3", ".vtt"):
            continue
        track = path.name.rsplit(".", 2)[-2]
        if track not in (lang, f"{lang}-orig"):
            continue
        manual = track in manual_langs
        rank = (not manual, track != f"{lang}-orig", path.suffix != ".json3")
        candidates.append((rank, path.name, path, track, manual))
    if not candidates:
        return [], ""
    _, _, path, track, manual = min(candidates)
    text = path.read_text(encoding="utf-8", errors="replace")
    segments = parse_json3(text) if path.suffix == ".json3" else parse_vtt(text)
    return segments, f"{track} captions, {'manual' if manual else 'auto-generated'}"


def build_comment_tree(raw_comments: list[dict]) -> list[Comment]:
    nodes: dict[str, Comment] = {}
    roots: list[Comment] = []
    for item in raw_comments:
        flags = [
            label
            for key, label in (("is_pinned", "pinned"), ("author_is_uploader", "uploader"), ("is_favorited", "hearted"))
            if item.get(key)
        ]
        stamp = item.get("timestamp")
        comment = Comment(
            author=item.get("author") or "[unknown]",
            body=item.get("text") or "",
            score=item.get("like_count"),
            created_at=datetime.fromtimestamp(stamp, tz=timezone.utc) if stamp else None,
            flags=flags,
        )
        nodes[str(item.get("id"))] = comment
        parent = nodes.get(str(item.get("parent") or "root"))
        (parent.replies if parent else roots).append(comment)
    return roots


def ytdlp_error(message: str) -> ScrapeError:
    # yt-dlp colours "ERROR:" when it reports through a logger; drop the escape codes first.
    plain = _ANSI_RE.sub("", scrub(message))
    text = plain.replace("ERROR: ", "").strip()[-400:]
    if re.search(r"confirm you.?re not a bot", text, re.IGNORECASE):
        return ScrapeError("PLATFORM_BLOCKED", text, "YouTube wants bot verification. " + BACKOFF_HINT)
    if re.search(r"private video|members[- ]only|confirm your age|age[- ]restricted|log ?in|sign ?in", text, re.IGNORECASE):
        return ScrapeError("NEED_LOGIN", text, "Login-gated video: out of scope without your own browser.")
    if re.search(r"429|too many requests", text, re.IGNORECASE):
        return ScrapeError("RATE_LIMITED", text, BACKOFF_HINT)
    if re.search(r"unsupported url", text, re.IGNORECASE):
        return ScrapeError("UNSUPPORTED", text, "Not a video page: use `fetch` for its text.")
    if re.search(r"unavailable|does not exist|has been removed|not found|HTTP Error 404", text, re.IGNORECASE):
        return ScrapeError("NOT_FOUND", text, "Check the link.")
    return ScrapeError("UPSTREAM_BROKEN", text, "If it says yt-dlp is outdated: pip install -U yt-dlp")


def local_video_post(path: Path) -> SocialPost:
    resolved = path.resolve()
    return SocialPost(
        platform="video",
        post_id=_short_hash(str(resolved)),
        author="local file",
        url=resolved.as_uri(),
        title=resolved.name,
        notes=[f"{LOCAL_FILE_NOTE}: add --watch for frames and a transcript."],
        raw={"video_url": str(resolved)},
    )


def _crv_segments(path: Path) -> list[tuple[float, str]]:
    if not path.is_file():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    return [
        (float(s.get("start") or 0), s["text"].strip())
        for s in data.get("segments") or []
        if (s.get("text") or "").strip()
    ]


def _upload_time(info: dict) -> datetime | None:
    if isinstance(info.get("timestamp"), (int, float)):
        return datetime.fromtimestamp(info["timestamp"], tz=timezone.utc)
    try:
        return datetime.strptime(info.get("upload_date") or "", "%Y%m%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _short_hash(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]
