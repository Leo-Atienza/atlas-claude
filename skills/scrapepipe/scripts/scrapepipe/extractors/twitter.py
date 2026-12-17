"""X posts through the open-source FxEmbed public API (api.fxtwitter.com): text, author, stats,
media, quoted post and community note, with no login or key. Replies are login-only on X."""
import re
from datetime import datetime, timezone
from urllib.parse import urlparse

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.base import Extractor
from scrapepipe.models import SocialPost
from scrapepipe.utils.http import USER_AGENT, get_checked

X_STATUS_RE = re.compile(r"^/(?:([A-Za-z0-9_]{1,15})|i(?:/web)?)/status(?:es)?/(\d{1,25})(?:/|$)")
_FX_API = "https://api.fxtwitter.com/{user}/status/{status_id}"


def parse_status_url(url: str) -> tuple[str, str]:
    match = X_STATUS_RE.match(urlparse(url).path)
    if not match:
        raise ScrapeError("BAD_INPUT", f"Not an X post URL: {url}", "Use https://x.com/<user>/status/<id>.")
    return match.group(1) or "i", match.group(2)


class TwitterExtractor(Extractor):
    def fetch(self, url: str) -> SocialPost:
        user, status_id = parse_status_url(url)
        response = get_checked(
            _FX_API.format(user=user, status_id=status_id),
            platform="X",
            headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
        )
        try:
            data = response.json()
        except ValueError:
            # FxEmbed answers an unknown id with its HTML landing page, not a JSON 404.
            data = None
        tweet = data.get("tweet") if isinstance(data, dict) else None
        if not tweet:
            raise ScrapeError(
                "NOT_FOUND",
                f"No public post at {url}.",
                "Deleted, private or mistyped. Protected accounts need a login.",
            )
        return tweet_to_post(tweet, fallback_id=status_id)


def tweet_to_post(tweet: dict, *, fallback_id: str = "") -> SocialPost:
    author = tweet.get("author") or {}
    media = (tweet.get("media") or {}).get("all") or []
    videos = [m for m in media if m.get("type") in ("video", "gif")]
    url = tweet.get("url") or ""
    notes = ["Replies are not included: X shows them only to logged-in users."]
    raw: dict = {}
    if videos:
        notes.append(f"The post has {len(videos)} video(s): fetch it with --watch to see and hear them.")
        raw["video_url"] = url
    stats = {
        label: f"{tweet[key]:,}"
        for key, label in (("retweets", "reposts"), ("views", "views"))
        if isinstance(tweet.get(key), int)
    }
    return SocialPost(
        platform="twitter",
        post_id=str(tweet.get("id") or fallback_id),
        author=author.get("name") or "[unknown]",
        author_handle=author.get("screen_name"),
        url=url,
        content=_tweet_text(tweet),
        created_at=_tweet_time(tweet),
        likes=tweet.get("likes"),
        comments=tweet.get("replies"),
        stats=stats,
        image_urls=[m["url"] for m in media if m.get("type") == "photo" and m.get("url")],
        evidence=["body"],
        notes=notes,
        raw=raw,
    )


def _tweet_text(tweet: dict, *, quoted: bool = False) -> str:
    parts = []
    if tweet.get("replying_to"):
        parts.append(f"_Replying to @{tweet['replying_to']}_")
    parts.append((tweet.get("raw_text") or {}).get("text") or tweet.get("text") or "")
    note = (tweet.get("community_note") or {}).get("text")
    if note:
        parts.append(f"**Community note:** {note}")
    quote = tweet.get("quote")
    if quote and not quoted:
        q_author = quote.get("author") or {}
        lines = _tweet_text(quote, quoted=True).splitlines() or [""]
        header = f"> Quoting @{q_author.get('screen_name')} ({q_author.get('name')}): {quote.get('url')}"
        parts.append("\n".join([header, ">"] + [f"> {line}" for line in lines]))
    return "\n\n".join(p for p in parts if p)


def _tweet_time(tweet: dict) -> datetime | None:
    stamp = tweet.get("created_timestamp")
    if isinstance(stamp, (int, float)):
        return datetime.fromtimestamp(stamp, tz=timezone.utc)
    try:
        return datetime.strptime(tweet.get("created_at") or "", "%a %b %d %H:%M:%S %z %Y")
    except ValueError:
        return None
