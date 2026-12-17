"""ScrapePipe CLI, run by the scrapepipe skill: python scrape.py <command> <target> --json."""
import argparse
import json
import sys
import time
import traceback
from dataclasses import asdict
from pathlib import Path

DEFAULT_OUTDIR = Path.home() / "Downloads" / "scrapepipe"
SETUP_HINT = (
    "Install the packages: python -m pip install -r scripts/requirements.txt, "
    "then python -m playwright install chromium."
)
# Keep the skill folder free of __pycache__ litter.
sys.dont_write_bytecode = True


def main(argv: list[str] | None = None) -> int:
    from scrapepipe.search import ENGINES

    parser = argparse.ArgumentParser(
        prog="scrapepipe",
        description=(
            "Scrape anything on the web into LLM-ready Markdown: pages, PDFs, whole sites, "
            "videos (transcripts, frames, comments), Reddit, X, Hacker News and search results."
        ),
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    fetch_parser = subparsers.add_parser("fetch", help="Fetch one URL: any page, PDF, video, Reddit, X or HN.")
    fetch_parser.add_argument("url", help="Any http(s) URL.")
    _add_fetch_args(fetch_parser)
    _add_common_args(fetch_parser)

    many_parser = subparsers.add_parser(
        "fetch-many",
        help="Fetch multiple URLs from positional URLs or a file.",
    )
    many_parser.add_argument(
        "urls",
        nargs="*",
        help="URLs. Omit if using --file.",
    )
    many_parser.add_argument(
        "--file",
        dest="url_file",
        help="Path to a file with one URL per line (# comments allowed).",
    )
    _add_delay_arg(many_parser)
    _add_fetch_args(many_parser)
    _add_common_args(many_parser)

    crawl_parser = subparsers.add_parser(
        "crawl",
        help="Follow links from a start URL and save every page (honours robots.txt).",
    )
    crawl_parser.add_argument("url", help="Start URL.")
    crawl_parser.add_argument(
        "--max-pages", type=_bounded_int(1, 100), default=10,
        help="Most pages to save (default: 10, max: 100).",
    )
    crawl_parser.add_argument(
        "--max-depth", type=_bounded_int(0, 5), default=2,
        help="Link hops from the start page (default: 2, max: 5).",
    )
    crawl_parser.add_argument(
        "--include-external", action="store_true",
        help="Also follow links to other domains.",
    )
    _add_delay_arg(crawl_parser)
    _add_common_args(crawl_parser)

    search_parser = subparsers.add_parser(
        "search",
        help="Search the web, Reddit, Hacker News or YouTube and save the results.",
    )
    search_parser.add_argument("query", help="What to look for.")
    search_parser.add_argument(
        "--engine", choices=ENGINES, default="web",
        help="Where to search (default: web).",
    )
    search_parser.add_argument(
        "--limit", type=_bounded_int(1, 50), default=10,
        help="Max results (default: 10, max: 50).",
    )
    search_parser.add_argument(
        "--sort",
        default="relevance",
        choices=["relevance", "top", "new", "hot", "comments"],
        help="Sort order, Reddit only (default: relevance).",
    )
    search_parser.add_argument(
        "--read", type=_bounded_int(0, 20), default=0,
        help="Also fetch the top N results in full (default: 0, max: 20).",
    )
    _add_delay_arg(search_parser)
    _add_fetch_args(search_parser)
    _add_common_args(search_parser)

    video_parser = subparsers.add_parser(
        "video",
        help="Read a video from any yt-dlp site or a local file; add --watch to see and hear it.",
    )
    video_parser.add_argument("source", help="Video URL (any site yt-dlp supports) or a local video file.")
    _add_fetch_args(video_parser)
    _add_common_args(video_parser)

    args = parser.parse_args(argv)

    handlers = {
        "fetch": _run_fetch,
        "fetch-many": _run_fetch_many,
        "crawl": _run_crawl,
        "search": _run_search,
        "video": _run_fetch,
    }
    try:
        return handlers[args.command](args)
    except Exception as exc:
        return _report_failure(exc, args)


def _add_common_args(subparser: argparse.ArgumentParser) -> None:
    subparser.add_argument(
        "--outdir",
        default=str(DEFAULT_OUTDIR),
        help=f"Output directory for .md files (default: {DEFAULT_OUTDIR}).",
    )
    subparser.add_argument(
        "--download-images",
        action="store_true",
        help="Download images next to the .md file and reference them locally.",
    )
    subparser.add_argument(
        "--json",
        action="store_true",
        help="Print one JSON object (for scripts and agents) instead of text.",
    )
    subparser.add_argument(
        "--verbose",
        action="store_true",
        help="Print full stack traces on error.",
    )


def _add_fetch_args(subparser: argparse.ArgumentParser) -> None:
    subparser.add_argument(
        "--comments", type=_bounded_int(0, 500), default=50,
        help="Max comments to keep, replies included (default: 50, max: 500).",
    )
    subparser.add_argument(
        "--lang", default="en",
        help="Caption language for videos (default: en).",
    )
    subparser.add_argument(
        "--watch", action="store_true",
        help="Videos: save keyframe contact sheets, and transcribe locally when there are no captions.",
    )
    subparser.add_argument(
        "--why",
        help="With --watch: what you want to learn from the video (focuses the frame summary).",
    )
    subparser.add_argument(
        "--max-frames", type=_bounded_int(1, 300), default=60,
        help="With --watch: cap on keyframes (default: 60, max: 300).",
    )


def _add_delay_arg(subparser: argparse.ArgumentParser) -> None:
    subparser.add_argument(
        "--delay",
        type=float,
        default=1.0,
        help="Seconds to wait between fetches (default: 1.0).",
    )


def _bounded_int(low: int, high: int):
    def parse(text: str) -> int:
        try:
            value = int(text)
        except ValueError as exc:
            raise argparse.ArgumentTypeError(f"{text!r} is not a whole number") from exc
        if not low <= value <= high:
            raise argparse.ArgumentTypeError(f"must be between {low} and {high}")
        return value

    return parse


def _collect_urls(cli_urls: list[str], url_file: str | None) -> list[str]:
    urls: list[str] = list(cli_urls or [])
    if url_file:
        for raw in Path(url_file).read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if line and not line.startswith("#"):
                urls.append(line)
    # de-dupe while preserving order
    seen: set[str] = set()
    deduped: list[str] = []
    for u in urls:
        if u not in seen:
            seen.add(u)
            deduped.append(u)
    return deduped


def _fetch_options(args: argparse.Namespace):
    from scrapepipe.pipeline import FetchOptions

    return FetchOptions(
        max_comments=args.comments,
        lang=args.lang,
        watch=args.watch,
        why=args.why,
        max_frames=args.max_frames,
        download_images=args.download_images,
        force_video=args.command == "video",
    )


def _run_fetch(args: argparse.Namespace) -> int:
    from scrapepipe import pipeline

    target = args.source if args.command == "video" else args.url
    path, post = pipeline.save(target, Path(args.outdir), _fetch_options(args))
    _emit(args, _saved_payload(path, post), [f"Saved: {path}", *_note_lines(post.notes)])
    return 0


def _run_fetch_many(args: argparse.Namespace) -> int:
    from scrapepipe.errors import ScrapeError

    urls = _collect_urls(args.urls, args.url_file)
    if not urls:
        raise ScrapeError("BAD_INPUT", "No URLs given.", "Pass URLs as arguments or use --file.")
    results = _save_each(urls, args)
    failed = sum(1 for r in results if not r["ok"])
    summary = f"Done: {len(results) - failed} succeeded, {failed} failed."
    _emit(args, {"ok": failed == 0, "results": results}, ["", summary])
    return 0 if failed == 0 else 1


def _run_crawl(args: argparse.Namespace) -> int:
    from scrapepipe import pipeline
    from scrapepipe.writers.markdown import UNTRUSTED_NOTE

    if not args.json:
        print(f"Crawling {args.url} (up to {args.max_pages} pages, depth {args.max_depth})...")
    index, report = pipeline.save_crawl(
        args.url,
        Path(args.outdir),
        max_pages=args.max_pages,
        max_depth=args.max_depth,
        include_external=args.include_external,
        delay=args.delay,
        download_images=args.download_images,
    )
    payload = {
        "ok": True,
        "index": str(index),
        "untrusted": UNTRUSTED_NOTE,
        "pages": [
            {"url": p.url, "title": p.title, "characters": len(p.content)} for p in report.pages
        ],
        "failed": [{"url": url, "error": error} for url, error in report.failures],
    }
    human = [f"Saved {len(report.pages)} page(s). Index: {index}"]
    human += [f"  failed: {url}: {error}" for url, error in report.failures]
    _emit(args, payload, human)
    return 0


def _run_search(args: argparse.Namespace) -> int:
    from scrapepipe import pipeline
    from scrapepipe.writers.markdown import UNTRUSTED_NOTE

    path, hits = pipeline.save_search(
        args.engine, args.query, Path(args.outdir), limit=args.limit, sort=args.sort
    )
    if not args.json:
        print(f"Found {len(hits)} result(s) for {args.query!r} on {args.engine}. Saved: {path}")
    read = _save_each([hit.url for hit in hits[: args.read]], args) if args.read else []
    payload = {
        "ok": True,
        "path": str(path),
        "untrusted": UNTRUSTED_NOTE,
        "hits": [asdict(hit) for hit in hits],
        "read": read,
    }
    _emit(args, payload, [])
    return 0


def _save_each(urls: list[str], args: argparse.Namespace) -> list[dict]:
    from scrapepipe import pipeline
    from scrapepipe.errors import ScrapeError

    options = _fetch_options(args)
    options.force_video = False
    results: list[dict] = []
    for i, url in enumerate(urls, start=1):
        if not args.json:
            print(f"[{i}/{len(urls)}] {url}")
        try:
            path, post = pipeline.save(url, Path(args.outdir), options)
        except ScrapeError as exc:
            results.append({"ok": False, "url": url, "error": exc.to_dict()})
            if not args.json:
                print(f"  Error: {exc}", file=sys.stderr)
        else:
            results.append({"url": url, **_saved_payload(path, post)})
            if not args.json:
                print("\n".join([f"  Saved: {path}", *_note_lines(post.notes)]))
        if i < len(urls) and args.delay > 0:
            time.sleep(args.delay)
    return results


def _saved_payload(path: Path, post) -> dict:
    from scrapepipe.models import count_comments
    from scrapepipe.writers.markdown import UNTRUSTED_NOTE

    return {
        "ok": True,
        "path": str(path),
        "platform": post.platform,
        "title": post.title,
        "url": post.url,
        "evidence": post.evidence,
        "notes": post.notes,
        "comments_saved": count_comments(post.comments_tree),
        "frames": post.frames,
        "untrusted": UNTRUSTED_NOTE,
    }


def _note_lines(notes: list[str]) -> list[str]:
    return [f"  note: {note}" for note in notes]


def _emit(args: argparse.Namespace, payload: dict, human: list[str]) -> None:
    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=1))
    elif human:
        print("\n".join(human))


def _browser_missing(exc: Exception) -> bool:
    text = str(exc).lower()
    return "executable doesn't exist" in text or "playwright install" in text


def _report_failure(exc: Exception, args: argparse.Namespace) -> int:
    from scrapepipe.errors import ScrapeError, scrub

    if isinstance(exc, ScrapeError):
        error, code = exc.to_dict(), exc.exit_code
    elif isinstance(exc, ModuleNotFoundError) or _browser_missing(exc):
        missing = f"Python package '{exc.name}'" if isinstance(exc, ModuleNotFoundError) else "the Chromium browser"
        error, code = {"code": "NEED_SETUP", "message": f"Missing {missing}.", "hint": SETUP_HINT}, 1
    else:
        if args.verbose:
            traceback.print_exc()
        error = {
            "code": "INTERNAL",
            "message": scrub(exc),
            "hint": "Run again with --verbose for the stack trace.",
        }
        code = 1
    if args.json:
        print(json.dumps({"ok": False, "error": error}, ensure_ascii=False, indent=1))
    else:
        hint = f" Hint: {error['hint']}" if error.get("hint") else ""
        print(f"Error: {error['code']}: {error['message']}{hint}", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main())
