"""Search the web (DuckDuckGo through ddgs), Reddit, Hacker News or YouTube.

Results are snippets, never full posts; read the top hits through the normal lanes for that.
"""
import hashlib
from dataclasses import dataclass
from urllib.parse import quote_plus

from scrapepipe.errors import BACKOFF_HINT, ScrapeError
from scrapepipe.models import SocialPost
from scrapepipe.utils.text import fmt_time

ENGINES = ("web", "reddit", "hn", "youtube")
MAX_RESULTS = 50

_SEARCH_PAGES = {
    "web": "https://duckduckgo.com/?q={q}",
    "reddit": "https://www.reddit.com/search/?q={q}",
    "hn": "https://hn.algolia.com/?q={q}",
    "youtube": "https://www.youtube.com/results?search_query={q}",
}


@dataclass
class SearchHit:
    title: str
    url: str
    snippet: str = ""
    meta: str = ""


def search(engine: str, query: str, *, limit: int = 10, sort: str = "relevance") -> list[SearchHit]:
    query = query.strip()
    if not query:
        raise ScrapeError("BAD_INPUT", "Empty search query.", "Type what to look for.")
    if engine not in ENGINES:
        raise ScrapeError("BAD_INPUT", f"Unknown engine {engine!r}.", f"Choose from: {', '.join(ENGINES)}.")
    limit = max(1, min(limit, MAX_RESULTS))
    if engine == "web":
        return _web(query, limit)
    if engine == "reddit":
        return _reddit(query, limit, sort)
    if engine == "hn":
        return _hn(query, limit)
    return _youtube(query, limit)


def hits_to_post(engine: str, query: str, hits: list[SearchHit]) -> SocialPost:
    lines = []
    for i, hit in enumerate(hits, start=1):
        title = hit.title.replace("[", "\\[").replace("]", "\\]")
        lines.append(f"{i}. [{title}]({hit.url})" + (f" ({hit.meta})" if hit.meta else ""))
        snippet = " ".join(hit.snippet.split())[:300]
        if snippet:
            lines.append(f"   {snippet}")
    return SocialPost(
        platform="search",
        post_id=hashlib.sha1(f"{engine}:{query}".encode("utf-8")).hexdigest()[:10],
        author=engine,
        title=f'Search {engine}: "{query}"',
        url=_SEARCH_PAGES[engine].format(q=quote_plus(query)),
        content="\n".join(lines) or "_(no results)_",
        evidence=["snippets"],
        notes=["Snippets only: fetch a result for its full text, or search again with --read N."],
    )


def _web(query: str, limit: int) -> list[SearchHit]:
    try:
        from ddgs import DDGS
        from ddgs.exceptions import DDGSException, RatelimitException, TimeoutException
    except ImportError as exc:
        raise ScrapeError("NEED_SETUP", "ddgs is not installed.", "pip install -r requirements.txt") from exc
    try:
        results = DDGS().text(query, max_results=limit)
    except RatelimitException as exc:
        raise ScrapeError("RATE_LIMITED", "The web search engines rate-limited this machine.", BACKOFF_HINT) from exc
    except TimeoutException as exc:
        raise ScrapeError("TIMEOUT", "The web search timed out.", BACKOFF_HINT) from exc
    except DDGSException as exc:
        if "no results" in str(exc).lower():
            return []
        raise ScrapeError("UPSTREAM_BROKEN", f"Web search failed: {exc}", "Try once later.") from exc
    return [
        SearchHit(title=r.get("title") or r["href"], url=r["href"], snippet=r.get("body") or "")
        for r in results or []
        if r.get("href")
    ]


def _reddit(query: str, limit: int, sort: str) -> list[SearchHit]:
    # Imported here so the CLI can start, and report missing packages, without them.
    from scrapepipe.extractors.reddit import RedditExtractor

    entries = RedditExtractor().search_feed(query, limit=limit, sort=sort)
    return [
        SearchHit(
            title=e["title"],
            url=e["url"],
            snippet=e["text"],
            meta=f"u/{e['author']}" + (f", {e['published']:%Y-%m-%d}" if e["published"] else ""),
        )
        for e in entries
        if e["url"]
    ]


def _hn(query: str, limit: int) -> list[SearchHit]:
    hits = []
    from scrapepipe.extractors.hn import search_hn

    for h in search_hn(query, limit=limit):
        meta = [f"{h.get('points') or 0} points", f"{h.get('num_comments') or 0} comments", f"by {h.get('author')}"]
        if h.get("created_at"):
            meta.append(h["created_at"][:10])
        hits.append(SearchHit(
            title=h.get("title") or f"HN item {h.get('objectID')}",
            url=f"https://news.ycombinator.com/item?id={h.get('objectID')}",
            snippet=h.get("url") or "",
            meta=", ".join(meta),
        ))
    return hits


def _youtube(query: str, limit: int) -> list[SearchHit]:
    from scrapepipe.extractors.video import QuietLogger, ytdlp_error

    try:
        import yt_dlp
    except ImportError as exc:
        raise ScrapeError("NEED_SETUP", "yt-dlp is not installed.", "pip install -r requirements.txt") from exc
    options = {"quiet": True, "no_warnings": True, "extract_flat": True, "logger": QuietLogger()}
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            data = ydl.extract_info(f"ytsearch{limit}:{query}", download=False)
    except yt_dlp.utils.DownloadError as exc:
        raise ytdlp_error(str(exc)) from exc
    hits = []
    for entry in (data or {}).get("entries") or []:
        if not entry.get("id"):
            continue
        meta = [entry.get("channel") or entry.get("uploader") or ""]
        if entry.get("duration"):
            meta.append(fmt_time(entry["duration"]))
        if isinstance(entry.get("view_count"), int):
            meta.append(f"{entry['view_count']:,} views")
        hits.append(SearchHit(
            title=entry.get("title") or entry["id"],
            url=f"https://www.youtube.com/watch?v={entry['id']}",
            meta=", ".join(m for m in meta if m),
        ))
    return hits
