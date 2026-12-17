"""Reddit without the blocked JSON API.

Checked 2026-11-04: anonymous ``.json`` requests get a 403 challenge page, new OAuth apps need
Reddit's approval, and old.reddit sends logged-out browsers to a login page. What still works is
the normal post page in a real browser, which ships the post and its first batch of comments as
``<shreddit-*>`` elements with stable attributes, and the public Atom feeds as the fallback.
"""
import os
import re
import xml.etree.ElementTree as ET
from datetime import datetime
from html import unescape
from urllib.parse import urlparse

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.base import Extractor
from scrapepipe.models import Comment, SocialPost, count_comments
from scrapepipe.utils.http import USER_AGENT, get_checked
from scrapepipe.utils.text import html_to_text, parse_iso

LISTING_LIMIT = 25
VALID_SORTS = ("relevance", "top", "new", "hot", "comments")

_ATOM = "{http://www.w3.org/2005/Atom}"
_HOST_PREFIX_RE = re.compile(r"^(?:www|m|old|new|np)\.")
_POST_PATH_RE = re.compile(r"^/(?:r/[A-Za-z0-9_]{2,21}/)?comments/([a-z0-9]{3,12})(?:/|$)", re.IGNORECASE)
_SUB_PATH_RE = re.compile(r"^/r/([A-Za-z0-9_]{2,21})(?:/(hot|new|top|rising))?/?$", re.IGNORECASE)
_SHORT_ID_RE = re.compile(r"^/([a-z0-9]{3,12})/?$", re.IGNORECASE)
_LINK_RE = re.compile(r'<a href="([^"]+)">\[link\]</a>')
_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".gif", ".webp")
_FEED_HINT = "Reddit throttles anonymous feed reads fast: wait a minute, then try once more."


def reddit_target(url: str) -> tuple[str, str, str] | None:
    """("post", id, "") or ("sub", name, sort) for a Reddit URL this lane reads, else None."""
    parsed = urlparse(url)
    host = _HOST_PREFIX_RE.sub("", (parsed.hostname or "").lower())
    if host == "redd.it":
        match = _SHORT_ID_RE.match(parsed.path)
        return ("post", match.group(1).lower(), "") if match else None
    if host != "reddit.com":
        return None
    match = _POST_PATH_RE.match(parsed.path)
    if match:
        return ("post", match.group(1).lower(), "")
    match = _SUB_PATH_RE.match(parsed.path)
    if match:
        return ("sub", match.group(1), (match.group(2) or "hot").lower())
    return None


class RedditExtractor(Extractor):
    def __init__(self, max_comments: int = 50) -> None:
        self.max_comments = max(0, max_comments)
        self.user_agent = os.environ.get("REDDIT_USER_AGENT") or USER_AGENT

    def fetch(self, url: str) -> SocialPost:
        target = reddit_target(url)
        if target is None:
            raise ScrapeError("UNSUPPORTED", f"Not a Reddit post or subreddit: {url}", "Fetch it as a web page.")
        kind, name, sort = target
        if kind == "sub":
            return self.listing(name, sort)
        try:
            return self._from_page(name)
        except ScrapeError as exc:
            if exc.code == "NOT_FOUND":
                raise
            page_error = exc
        post = self._from_feed(name)
        post.notes.insert(
            0,
            f"The browser route failed ({page_error.code}), so comments come from the RSS feed: "
            "flat, unscored and in no ranked order.",
        )
        return post

    def listing(self, sub: str, sort: str) -> SocialPost:
        params = {"limit": LISTING_LIMIT}
        if sort == "top":
            params["t"] = "week"
        entries = [
            e for e in self._feed(f"https://www.reddit.com/r/{sub}/{sort}.rss", params)
            if e["kind"] == "post"
        ]
        return SocialPost(
            platform="reddit",
            post_id=f"r-{sub}-{sort}",
            author=f"r/{sub}",
            title=f"r/{sub} ({sort})",
            url=f"https://www.reddit.com/r/{sub}/{sort}/",
            content=render_listing(entries),
            evidence=["snippets"],
            notes=["Listing only: fetch a post URL for its full text and comments."],
        )

    def search_feed(self, query: str, *, limit: int = 10, sort: str = "relevance") -> list[dict]:
        if sort not in VALID_SORTS:
            raise ScrapeError("BAD_INPUT", f"Invalid sort '{sort}'.", f"Choose from: {', '.join(VALID_SORTS)}.")
        params = {"q": query, "limit": max(1, min(limit, 100)), "sort": sort}
        entries = self._feed("https://www.reddit.com/search.rss", params)
        return [e for e in entries if e["kind"] == "post"]

    def _from_page(self, post_id: str) -> SocialPost:
        from scrapepipe.utils import browser

        page_url = f"https://www.reddit.com/comments/{post_id}/"
        result = browser.fetch_page(page_url)
        browser.check_page(result, page_url)
        return parse_reddit_page(result.html or "", max_comments=self.max_comments)

    def _from_feed(self, post_id: str) -> SocialPost:
        entries = self._feed(
            f"https://www.reddit.com/comments/{post_id}/.rss",
            {"limit": max(1, min(self.max_comments, 100))},
        )
        post_entry = next((e for e in entries if e["kind"] == "post"), None)
        if post_entry is None:
            raise ScrapeError("NOT_FOUND", f"No Reddit post {post_id}.", "Removed, private, or mistyped.")
        comments = [
            Comment(author=e["author"], body=e["text"], created_at=e["published"])
            for e in entries
            if e["kind"] == "comment"
        ][: self.max_comments]
        content = post_entry["text"]
        if post_entry["link_url"]:
            content = f"**Link:** {post_entry['link_url']}\n\n{content}".strip()
        return SocialPost(
            platform="reddit",
            post_id=post_id,
            author=post_entry["author"] or "[deleted]",
            author_handle=post_entry["author"] or None,
            title=post_entry["title"],
            content=content,
            url=post_entry["url"] or f"https://www.reddit.com/comments/{post_id}/",
            created_at=post_entry["published"],
            comments_tree=comments,
            evidence=["body", "comments"] if comments else ["body"],
        )

    def _feed(self, url: str, params: dict) -> list[dict]:
        response = get_checked(url, platform="Reddit", headers={"User-Agent": self.user_agent}, params=params)
        return parse_atom(response.text)


def parse_reddit_page(html: str, *, max_comments: int) -> SocialPost:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html, "html.parser")
    post_el = soup.find("shreddit-post")
    if post_el is None:
        raise ScrapeError(
            "PLATFORM_BLOCKED",
            "Reddit served a page without the post (login wall, challenge or a new layout).",
            _FEED_HINT,
        )

    thing_id = post_el.get("id", "")
    body_el = soup.find(id=f"{thing_id}-post-rtjson-content")
    content = html_to_text(body_el.decode_contents()) if body_el else ""
    link = post_el.get("content-href") or ""
    is_self = (post_el.get("domain") or "").startswith("self.")
    link_url = link if link and not is_self and "/comments/" not in link else ""
    if link_url:
        content = f"**Link:** {link_url}\n\n{content}".strip()

    roots = _page_comments(soup, max_comments)
    total = _int(post_el.get("comment-count"))
    shown = count_comments(roots)
    notes = []
    if total and shown < total:
        # Compare against the page's own count so a short scrape is never mistaken for a quiet thread.
        notes.append(
            f"{shown} of {total} comments: Reddit sends the first batch with the page "
            "and loads the rest on demand."
        )

    author = post_el.get("author") or "[deleted]"
    url = f"https://www.reddit.com{post_el.get('permalink', '')}"
    raw = {
        "subreddit": post_el.get("subreddit-prefixed-name"),
        "post_type": post_el.get("post-type"),
        "link_url": link_url or None,
    }
    if post_el.get("post-type") == "video":
        raw["video_url"] = url
    return SocialPost(
        platform="reddit",
        post_id=thing_id.removeprefix("t3_"),
        author=author,
        author_handle=author if author != "[deleted]" else None,
        title=post_el.get("post-title"),
        content=content,
        url=url,
        created_at=parse_iso(post_el.get("created-timestamp")),
        likes=_int(post_el.get("score")),
        comments=total,
        image_urls=[link] if _looks_like_image(link) else [],
        comments_tree=roots,
        evidence=["body", "comments"] if roots else ["body"],
        notes=notes,
        raw=raw,
    )


def _page_comments(soup, max_comments: int) -> list[Comment]:
    nodes: dict[str, Comment] = {}
    roots: list[Comment] = []
    # Document order is depth-first, so a parent is always registered before its replies.
    for element in soup.find_all("shreddit-comment"):
        if len(nodes) >= max_comments:
            break
        thing_id = element.get("thingid") or ""
        body_el = element.find(id=f"{thing_id}-comment-rtjson-content")
        comment = Comment(
            author=element.get("author") or "[deleted]",
            body=html_to_text(body_el.decode_contents()) if body_el else "[removed]",
            score=_int(element.get("score")),
            created_at=parse_iso(element.get("created")),
            flags=["OP"] if element.has_attr("is-op") else [],
        )
        nodes[thing_id] = comment
        parent = nodes.get(element.get("parentid") or "")
        (parent.replies if parent else roots).append(comment)
    return roots


def parse_atom(xml: str) -> list[dict]:
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as exc:
        raise ScrapeError("PLATFORM_BLOCKED", "Reddit answered with a page, not a feed.", _FEED_HINT) from exc
    if root.tag != f"{_ATOM}feed":
        raise ScrapeError("PLATFORM_BLOCKED", "Reddit answered with a page, not a feed.", _FEED_HINT)

    entries = []
    for entry in root.findall(f"{_ATOM}entry"):
        entry_id = entry.findtext(f"{_ATOM}id") or ""
        markup = entry.findtext(f"{_ATOM}content") or ""
        text = html_to_text(markup)
        link_url = None
        if entry_id.startswith("t3_"):
            # Post bodies end with Reddit's "submitted by /u/x [link] [comments]" footer.
            cut = text.rfind("submitted by")
            if cut >= 0:
                text = text[:cut].strip()
            match = _LINK_RE.search(markup)
            if match and "/comments/" not in match.group(1):
                link_url = unescape(match.group(1))
        link_el = entry.find(f"{_ATOM}link")
        entries.append({
            "kind": "post" if entry_id.startswith("t3_") else "comment" if entry_id.startswith("t1_") else "other",
            "title": entry.findtext(f"{_ATOM}title") or "",
            "url": link_el.get("href") if link_el is not None else None,
            "link_url": link_url,
            "author": (entry.findtext(f"{_ATOM}author/{_ATOM}name") or "").removeprefix("/u/"),
            "published": parse_iso(entry.findtext(f"{_ATOM}published") or entry.findtext(f"{_ATOM}updated")),
            "text": text,
        })
    return entries


def render_listing(entries: list[dict]) -> str:
    lines = []
    for i, entry in enumerate(entries, start=1):
        when = _date(entry["published"])
        lines.append(f"{i}. [{_escape(entry['title'])}]({entry['url']}) by u/{entry['author']}{when}")
        snippet = " ".join(entry["text"].split())[:280]
        if snippet:
            lines.append(f"   {snippet}")
    return "\n".join(lines) or "_(no posts)_"


def _date(value: datetime | None) -> str:
    return f", {value:%Y-%m-%d}" if value else ""


def _escape(text: str) -> str:
    return text.replace("[", "\\[").replace("]", "\\]")


def _int(value: str | None) -> int | None:
    return int(value) if value and value.lstrip("-").isdigit() else None


def _looks_like_image(url: str) -> bool:
    return url.lower().split("?", 1)[0].endswith(_IMAGE_EXTS)
