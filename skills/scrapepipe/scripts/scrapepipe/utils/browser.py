"""Real headless Chromium through crawl4ai.

It is the one fetch route that runs a site's JavaScript, so it gets past JS interstitials that
every plain HTTP client fails on (KNOWLEDGE-231). No stealth mode, no captcha solving and no
cookies: a login wall is reported, never worked around.
"""
import asyncio
import re
import sys
from urllib.parse import urlparse

from scrapepipe.errors import BACKOFF_HINT, ScrapeError, scrub, status_error

PAGE_TIMEOUT_MS = 60_000
_LOGIN_PATH_RE = re.compile(r"/(?:log-?in|sign-?in|accounts/login|auth/login)\b", re.IGNORECASE)
_CRAWL4AI_PREFIX_RE = re.compile(r"^Unexpected error in \w+ at line \d+ in \w+ \(.*?\):\s*")
_CHROME_SELECTOR = "[role=navigation], [role=contentinfo], [role=complementary], [role=search]"


def run_sync(coro):
    """Run a coroutine to completion from sync code (the CLI, or Streamlit's script thread)."""
    # Playwright starts the browser as a subprocess, which needs the Proactor loop on Windows.
    factory = asyncio.ProactorEventLoop if sys.platform == "win32" else None
    with asyncio.Runner(loop_factory=factory) as runner:
        return runner.run(coro)


def _browser_config():
    from crawl4ai import BrowserConfig

    return BrowserConfig(headless=True, verbose=False)


def _run_config(*, drop_chrome: bool = True, **overrides):
    from crawl4ai import CacheMode, CrawlerRunConfig
    from crawl4ai.content_filter_strategy import PruningContentFilter
    from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator

    if drop_chrome:
        # Menus, sidebars and footers marked by tag or ARIA role are noise in a saved page.
        overrides.setdefault("excluded_tags", ["nav", "footer", "aside"])
        overrides.setdefault("excluded_selector", _CHROME_SELECTOR)
    return CrawlerRunConfig(
        cache_mode=CacheMode.BYPASS,
        markdown_generator=DefaultMarkdownGenerator(content_filter=PruningContentFilter()),
        page_timeout=PAGE_TIMEOUT_MS,
        verbose=False,
        **overrides,
    )


def fetch_page(url: str, *, pdf: bool | None = None):
    """Load one page (or PDF) and return crawl4ai's CrawlResult. ``pdf=None`` decides by the URL."""
    from crawl4ai import AsyncWebCrawler

    is_pdf = urlparse(url).path.lower().endswith(".pdf") if pdf is None else pdf

    async def go():
        if is_pdf:
            from crawl4ai.processors.pdf import PDFContentScrapingStrategy, PDFCrawlerStrategy

            async with AsyncWebCrawler(crawler_strategy=PDFCrawlerStrategy(), config=_browser_config()) as crawler:
                config = _run_config(scraping_strategy=PDFContentScrapingStrategy())
                return await crawler.arun(url, config=config)
        async with AsyncWebCrawler(config=_browser_config()) as crawler:
            return await crawler.arun(url, config=_run_config())

    return run_sync(go())


def crawl_pages(
    url: str,
    *,
    max_pages: int,
    max_depth: int,
    include_external: bool,
    delay: float,
) -> list:
    """Breadth-first crawl from ``url``, honouring robots.txt; returns every CrawlResult."""
    from crawl4ai import AsyncWebCrawler
    from crawl4ai.deep_crawling import BFSDeepCrawlStrategy

    config = _run_config(
        # Keep menus: crawl4ai finds the next pages through the links they hold.
        drop_chrome=False,
        deep_crawl_strategy=BFSDeepCrawlStrategy(
            max_depth=max_depth,
            max_pages=max_pages,
            include_external=include_external,
        ),
        check_robots_txt=True,
        mean_delay=delay,
        max_range=delay / 2,
        semaphore_count=2,
        stream=False,
    )

    async def go():
        async with AsyncWebCrawler(config=_browser_config()) as crawler:
            return await crawler.arun(url, config=config)

    results = run_sync(go())
    return results if isinstance(results, list) else [results]


def started_download(result) -> bool:
    """True when navigating made the browser download a file (often a PDF without .pdf)."""
    return not result.success and "download is starting" in (result.error_message or "").lower()


def check_page(result, requested_url: str) -> None:
    """Raise a ScrapeError when the browser did not get the page the caller asked for."""
    host = urlparse(requested_url).hostname or requested_url
    if not result.success:
        message = _clean_message(result.error_message or "unknown browser error")
        lowered = message.lower()
        if "executable doesn't exist" in lowered:
            raise ScrapeError(
                "NEED_SETUP",
                "Playwright's Chromium browser is not installed.",
                "Run: python -m playwright install chromium",
            )
        if "robots.txt" in lowered:
            raise ScrapeError(
                "PLATFORM_BLOCKED",
                f"{host}'s robots.txt asks crawlers to skip {requested_url}.",
                "Respect it: open the page in your own browser instead.",
            )
        if "timeout" in lowered:
            raise ScrapeError(
                "TIMEOUT",
                f"{host} did not finish loading in {PAGE_TIMEOUT_MS // 1000}s.",
                BACKOFF_HINT,
            )
        if "err_name_not_resolved" in lowered:
            raise ScrapeError("NOT_FOUND", f"No such host: {host}.", "Check the spelling of the domain.")
        raise ScrapeError("UPSTREAM_BROKEN", f"{host} failed to load: {message[:300]}", "Try once later.")
    if (result.status_code or 0) >= 400:
        raise status_error(result.status_code, host)
    final_path = urlparse(result.redirected_url or result.url or requested_url).path
    if _LOGIN_PATH_RE.search(final_path) and not _LOGIN_PATH_RE.search(urlparse(requested_url).path):
        raise ScrapeError(
            "NEED_LOGIN",
            f"{host} redirected to a login page.",
            "Logged-in content is out of scope: open it in your own browser.",
        )


def _clean_message(raw: str) -> str:
    """Drop crawl4ai's source-location prefix and Playwright's call log from an error."""
    text = " ".join(raw.split("Call log:")[0].split())
    return scrub(_CRAWL4AI_PREFIX_RE.sub("", text))
