"""Hacker News through the public Algolia API: the story plus its whole comment tree."""
import re
from urllib.parse import parse_qs, urlparse

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.base import Extractor
from scrapepipe.models import Comment, SocialPost, count_comments
from scrapepipe.utils.http import USER_AGENT, get_checked
from scrapepipe.utils.text import html_to_text, parse_iso

_ITEM_API = "https://hn.algolia.com/api/v1/items/{item_id}"
_SEARCH_API = "https://hn.algolia.com/api/v1/search"
_HEADERS = {"User-Agent": USER_AGENT, "Accept": "application/json"}


def hn_item_id(url: str) -> str | None:
    parsed = urlparse(url)
    item_id = (parse_qs(parsed.query).get("id") or [""])[0]
    if (
        (parsed.hostname or "").lower() == "news.ycombinator.com"
        and parsed.path == "/item"
        and re.fullmatch(r"\d{1,12}", item_id)
    ):
        return item_id
    return None


class HNExtractor(Extractor):
    def __init__(self, max_comments: int = 50) -> None:
        self.max_comments = max(0, max_comments)

    def fetch(self, url: str) -> SocialPost:
        item_id = hn_item_id(url)
        if item_id is None:
            raise ScrapeError("BAD_INPUT", f"Not an HN item URL: {url}", "Use https://news.ycombinator.com/item?id=N.")
        data = get_checked(_ITEM_API.format(item_id=item_id), platform="Hacker News", headers=_HEADERS).json()
        if not isinstance(data, dict) or not data.get("id"):
            raise ScrapeError("NOT_FOUND", f"No HN item {item_id}.", "Check the id.")

        tree, total = build_hn_tree(data.get("children") or [], self.max_comments)
        shown = count_comments(tree)
        link = data.get("url")
        content = html_to_text(data.get("text"))
        if link:
            content = f"**Link:** {link}\n\n{content}".strip()
        notes = []
        if total > shown:
            notes.append(f"{shown} of {total} comments, depth-first; raise --comments for more.")
        return SocialPost(
            platform="hn",
            post_id=str(data["id"]),
            author=data.get("author") or "[deleted]",
            title=data.get("title"),
            content=content,
            url=f"https://news.ycombinator.com/item?id={data['id']}",
            created_at=parse_iso(data.get("created_at")),
            comments=total,
            stats={"points": f"{data['points']:,}"} if isinstance(data.get("points"), int) else {},
            comments_tree=tree,
            evidence=["body", "comments"] if tree else ["body"],
            notes=notes,
            raw={"link_url": link},
        )


def build_hn_tree(children: list[dict], limit: int) -> tuple[list[Comment], int]:
    """Depth-first tree of at most ``limit`` comments, plus the count of every live comment."""
    total = 0
    kept = 0

    def walk(nodes: list[dict]) -> list[Comment]:
        nonlocal total, kept
        out: list[Comment] = []
        for node in nodes:
            replies = node.get("children") or []
            if not (node.get("author") or node.get("text")):
                # A deleted comment's visible replies move up to its level.
                out.extend(walk(replies))
                continue
            total += 1
            if kept >= limit:
                walk(replies)
                continue
            kept += 1
            comment = Comment(
                author=node.get("author") or "[deleted]",
                body=html_to_text(node.get("text")),
                created_at=parse_iso(node.get("created_at")),
            )
            comment.replies = walk(replies)
            out.append(comment)
        return out

    return walk(children), total


def search_hn(query: str, *, limit: int = 10) -> list[dict]:
    params = {"query": query, "tags": "story", "hitsPerPage": max(1, min(limit, 100))}
    data = get_checked(_SEARCH_API, platform="Hacker News", headers=_HEADERS, params=params).json()
    return data.get("hits") or []
