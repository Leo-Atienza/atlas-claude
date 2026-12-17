"""Pick the lane for a URL: specific platforms first, any other http(s) page goes to the web lane."""
import re
from urllib.parse import ParseResult, urlparse

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.base import Extractor
from scrapepipe.extractors.hn import HNExtractor, hn_item_id
from scrapepipe.extractors.reddit import RedditExtractor, reddit_target
from scrapepipe.extractors.twitter import X_STATUS_RE, TwitterExtractor
from scrapepipe.extractors.video import VideoExtractor, youtube_id
from scrapepipe.extractors.web import WebExtractor

LANES = ("twitter", "hn", "reddit", "video", "web")

_X_HOSTS = {"x.com", "twitter.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com", "fixvx.com"}
_YOUTUBE_HOSTS = ("youtube.com", "youtu.be", "youtube-nocookie.com")
# Sites whose pages are the video itself. Any other site's video can be forced with `video <url>`.
_VIDEO_HOSTS = _YOUTUBE_HOSTS + (
    "vimeo.com", "tiktok.com", "twitch.tv", "dailymotion.com", "rumble.com",
    "streamable.com", "bilibili.com", "loom.com", "odysee.com", "kick.com",
)
_HOST_PREFIX_RE = re.compile(r"^(?:www|m|mobile|old|new|np)\.")


def validate_url(url: str) -> ParseResult:
    try:
        parsed = urlparse(url.strip())
        host = parsed.hostname
    except ValueError as exc:
        raise ScrapeError("BAD_INPUT", f"Not a valid URL: {url!r}", "Pass a full https:// link.") from exc
    if parsed.scheme not in ("http", "https") or not host:
        raise ScrapeError("BAD_INPUT", f"Not an http(s) URL: {url!r}", "Pass a full https:// link.")
    if parsed.username or parsed.password:
        raise ScrapeError("BAD_INPUT", "The URL carries credentials.", "Remove the user:pass@ part.")
    return parsed


def classify(url: str) -> str:
    parsed = validate_url(url)
    host = _HOST_PREFIX_RE.sub("", parsed.hostname.lower())
    if host in _X_HOSTS:
        if X_STATUS_RE.match(parsed.path):
            return "twitter"
        raise ScrapeError(
            "NEED_LOGIN",
            "Only single X posts (/<user>/status/<id>) are public.",
            "Profiles, search and reply streams need a login: open them in your own browser.",
        )
    if hn_item_id(url):
        return "hn"
    if reddit_target(url):
        return "reddit"
    if _on_host(host, _VIDEO_HOSTS):
        # Only single YouTube videos go to yt-dlp; channel and playlist pages read fine as web pages.
        if not _on_host(host, _YOUTUBE_HOSTS) or youtube_id(url):
            return "video"
    return "web"


def route(url: str, *, max_comments: int = 50, lang: str = "en", force_video: bool = False) -> Extractor:
    lane = "video" if force_video else classify(url)
    if lane == "twitter":
        return TwitterExtractor()
    if lane == "hn":
        return HNExtractor(max_comments=max_comments)
    if lane == "reddit":
        return RedditExtractor(max_comments=max_comments)
    if lane == "video":
        return VideoExtractor(lang=lang, max_comments=max_comments)
    return WebExtractor()


def _on_host(host: str, domains: tuple[str, ...]) -> bool:
    return any(host == d or host.endswith(f".{d}") for d in domains)
