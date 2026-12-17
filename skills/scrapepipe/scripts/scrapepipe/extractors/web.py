import hashlib
from dataclasses import dataclass, field
from urllib.parse import unquote, urljoin, urlparse

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.base import Extractor
from scrapepipe.models import SocialPost
from scrapepipe.utils import browser
from scrapepipe.utils.text import parse_iso

MAX_CRAWL_PAGES = 100
MAX_CRAWL_DEPTH = 5
_MIN_FIT_WORDS = 50
_MAX_IMAGES = 20


@dataclass
class CrawlReport:
    start_url: str
    pages: list[SocialPost] = field(default_factory=list)
    failures: list[tuple[str, str]] = field(default_factory=list)


class WebExtractor(Extractor):
    """Any page, PDF or JavaScript-built app, read in a real browser."""

    def fetch(self, url: str) -> SocialPost:
        result = browser.fetch_page(url)
        if browser.started_download(result):
            # The link serves a file rather than a page; most often a PDF without a .pdf suffix.
            result = browser.fetch_page(url, pdf=True)
            if not result.success:
                raise ScrapeError(
                    "UNSUPPORTED",
                    f"{url} downloads a file that is not a readable PDF.",
                    "ScrapePipe reads web pages, PDFs and videos.",
                )
        browser.check_page(result, url)
        return page_to_post(result, url)


def crawl_site(
    url: str,
    *,
    max_pages: int = 10,
    max_depth: int = 2,
    include_external: bool = False,
    delay: float = 1.0,
) -> CrawlReport:
    if not 1 <= max_pages <= MAX_CRAWL_PAGES:
        raise ScrapeError("BAD_INPUT", f"max pages must be 1-{MAX_CRAWL_PAGES}.", "Lower --max-pages.")
    if not 0 <= max_depth <= MAX_CRAWL_DEPTH:
        raise ScrapeError("BAD_INPUT", f"max depth must be 0-{MAX_CRAWL_DEPTH}.", "Lower --max-depth.")

    report = CrawlReport(start_url=url)
    results = browser.crawl_pages(
        url,
        max_pages=max_pages,
        max_depth=max_depth,
        include_external=include_external,
        delay=max(delay, 0.0),
    )
    seen: set[str] = set()
    for result in results:
        page_url = result.url or url
        try:
            browser.check_page(result, page_url)
            post = page_to_post(result, page_url)
        except ScrapeError as exc:
            report.failures.append((page_url, str(exc)))
            continue
        # Two links can land on one page (``/`` and ``/index.html``); keep it once.
        if post.url in seen:
            continue
        seen.add(post.url)
        post.raw["depth"] = (result.metadata or {}).get("depth", 0)
        report.pages.append(post)

    if not report.pages:
        detail = report.failures[0][1] if report.failures else "the crawler returned no pages"
        raise ScrapeError(
            "EMPTY",
            f"The crawl of {url} saved no pages: {detail}",
            "Check the start URL with `fetch` first.",
        )
    return report


def page_to_post(result, requested_url: str) -> SocialPost:
    final_url = result.redirected_url or result.url or requested_url
    host = urlparse(final_url).hostname or "web"
    meta = result.metadata or {}
    content, notes = _pick_content(result.markdown)
    if not content.strip():
        raise ScrapeError(
            "EMPTY",
            f"{final_url} loaded but holds no readable text.",
            "Likely an app shell, a login wall or a media-only page. Try `video` if it plays a video.",
        )

    videos = (result.media or {}).get("videos") or []
    if videos:
        notes.append(
            f"The page embeds {len(videos)} video(s): run `video {final_url}` "
            "for transcripts and comments."
        )

    return SocialPost(
        platform="web",
        post_id=hashlib.sha1(final_url.encode("utf-8")).hexdigest()[:10],
        author=meta.get("author") or meta.get("og:site_name") or host,
        url=final_url,
        title=meta.get("title") or meta.get("og:title") or _url_title(final_url),
        content=content,
        description=meta.get("description") or meta.get("og:description") or "",
        created_at=parse_iso(meta.get("article:published_time")),
        image_urls=_image_urls(result, final_url),
        evidence=["body"],
        notes=notes,
        raw={"status": result.status_code},
    )


def _pick_content(markdown) -> tuple[str, list[str]]:
    raw = getattr(markdown, "raw_markdown", markdown) or ""
    fit = getattr(markdown, "fit_markdown", None) or ""
    fit_words, raw_words = len(fit.split()), len(raw.split())
    # The main-content filter can over-prune docs and forum pages; keep the full text then.
    if fit_words >= _MIN_FIT_WORDS and fit_words * 10 >= raw_words:
        return fit, []
    if fit and raw:
        return raw, ["Saved the full page text: the main-content filter kept too little."]
    return raw or fit, []


def _url_title(url: str) -> str:
    """A title for pages and PDFs that carry none: the last path segment, else the host."""
    parsed = urlparse(url)
    segments = [s for s in parsed.path.split("/") if s]
    return unquote(segments[-1]) if segments else parsed.hostname or url


def _image_urls(result, base_url: str) -> list[str]:
    urls: list[str] = []
    for image in (result.media or {}).get("images") or []:
        src = urljoin(base_url, image.get("src") or "")
        if src.startswith(("http://", "https://")) and src not in urls:
            urls.append(src)
        if len(urls) >= _MAX_IMAGES:
            break
    return urls
