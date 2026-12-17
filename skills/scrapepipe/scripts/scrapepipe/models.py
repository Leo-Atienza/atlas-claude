from dataclasses import dataclass, field
from datetime import datetime, timezone


@dataclass
class Comment:
    author: str
    body: str
    score: int | None = None
    created_at: datetime | None = None
    replies: list["Comment"] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)


@dataclass
class SocialPost:
    platform: str
    post_id: str
    author: str
    url: str
    content: str = ""
    author_handle: str | None = None
    title: str | None = None
    created_at: datetime | None = None
    likes: int | None = None
    comments: int | None = None
    image_urls: list[str] = field(default_factory=list)
    comments_tree: list[Comment] = field(default_factory=list)
    raw: dict = field(default_factory=dict)
    fetched_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    # Extra numbers shown as-is in the header, e.g. views, duration, reposts.
    stats: dict[str, str] = field(default_factory=dict)
    description: str = ""
    chapters: list[str] = field(default_factory=list)
    transcript: str = ""
    transcript_source: str = ""
    # Contact-sheet images from watching a video.
    frames: list[str] = field(default_factory=list)
    # What the file actually holds: body, comments, subtitles, description, snippets, frames.
    evidence: list[str] = field(default_factory=list)
    # What is missing or partial, in plain words.
    notes: list[str] = field(default_factory=list)


def count_comments(comments: list[Comment]) -> int:
    return sum(1 + count_comments(c.replies) for c in comments)
