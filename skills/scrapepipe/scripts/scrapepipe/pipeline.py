"""The one entry point the CLI, the GUI and the Claude skill share: route, fetch, watch, write."""
import os
from dataclasses import dataclass
from pathlib import Path

from scrapepipe.extractors.video import watch
from scrapepipe.extractors.web import CrawlReport, crawl_site
from scrapepipe.models import SocialPost
from scrapepipe.router import route, validate_url
from scrapepipe.search import SearchHit, hits_to_post, search
from scrapepipe.utils.http import USER_AGENT
from scrapepipe.writers.markdown import slug_for, write_crawl, write_markdown


@dataclass
class FetchOptions:
    max_comments: int = 50
    lang: str = "en"
    watch: bool = False
    why: str | None = None
    max_frames: int = 60
    download_images: bool = False
    force_video: bool = False


def default_user_agent() -> str:
    return os.environ.get("REDDIT_USER_AGENT") or USER_AGENT


def fetch(url: str, options: FetchOptions) -> SocialPost:
    extractor = route(
        url,
        max_comments=options.max_comments,
        lang=options.lang,
        force_video=options.force_video,
    )
    return extractor.fetch(url)


def save(url: str, outdir: Path, options: FetchOptions) -> tuple[Path, SocialPost]:
    post = fetch(url, options)
    if options.watch:
        if post.raw.get("video_url"):
            watch(post, outdir / f"{slug_for(post)}_watch", why=options.why, max_frames=options.max_frames)
        else:
            post.notes.append("--watch skipped: this item has no video.")
    path = write_markdown(
        post,
        outdir,
        download_images_enabled=options.download_images,
        user_agent=default_user_agent(),
    )
    return path, post


def save_crawl(
    url: str,
    outdir: Path,
    *,
    max_pages: int = 10,
    max_depth: int = 2,
    include_external: bool = False,
    delay: float = 1.0,
    download_images: bool = False,
) -> tuple[Path, CrawlReport]:
    validate_url(url)
    report = crawl_site(
        url,
        max_pages=max_pages,
        max_depth=max_depth,
        include_external=include_external,
        delay=delay,
    )
    index = write_crawl(
        report,
        outdir,
        download_images_enabled=download_images,
        user_agent=default_user_agent(),
    )
    return index, report


def save_search(
    engine: str,
    query: str,
    outdir: Path,
    *,
    limit: int = 10,
    sort: str = "relevance",
) -> tuple[Path, list[SearchHit]]:
    hits = search(engine, query, limit=limit, sort=sort)
    return write_markdown(hits_to_post(engine, query, hits), outdir), hits
