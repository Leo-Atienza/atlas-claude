"""Parser tests on trimmed real responses: fxtwitter, HN and Reddit feed shapes captured
2026-10-27 (ATLAS reach fixtures), the Reddit post page captured 2026-11-04."""
import subprocess
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from scrapepipe.errors import ScrapeError
from scrapepipe.models import SocialPost
from scrapepipe.extractors.hn import build_hn_tree
from scrapepipe.extractors.reddit import parse_atom, parse_reddit_page, render_listing
from scrapepipe.extractors.twitter import tweet_to_post
from scrapepipe.extractors.video import VideoExtractor, build_comment_tree, read_captions, watch, ytdlp_error

TWEET = {
    "url": "https://x.com/jack/status/20", "text": "just setting up my twttr",
    "raw_text": {"text": "just setting up my twttr"},
    "author": {"screen_name": "jack", "name": "jack"}, "replies": 1, "retweets": 2, "likes": 3, "views": None,
    "created_timestamp": 1142974214, "media": {"all": [{"type": "photo", "url": "https://pbs.twimg.com/a.jpg"}]},
    "quote": {"url": "https://x.com/b/status/1", "text": "q", "author": {"screen_name": "b", "name": "B"}},
}

ATOM = (
    '<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Eight Bits : programming</title>'
    '<entry><author><name>/u/Dear-Economics-315</name></author><content type="html">&amp;#32; submitted by &amp;#32; '
    '&lt;a href=&quot;https://www.reddit.com/user/D&quot;&gt; /u/D &lt;/a&gt; &lt;br/&gt; &lt;span&gt;&lt;a href=&quot;'
    'https://scotthelme.co.uk/eight-bits/&quot;&gt;[link]&lt;/a&gt;&lt;/span&gt; &amp;#32; &lt;span&gt;&lt;a href=&quot;'
    'https://www.reddit.com/r/programming/comments/1xbl8y1/eight_bits/&quot;&gt;[comments]&lt;/a&gt;&lt;/span&gt;</content>'
    '<id>t3_1xbl8y1</id><link href="https://www.reddit.com/r/programming/comments/1xbl8y1/eight_bits/" />'
    '<published>2026-10-21T12:01:54+00:00</published><title>Eight Bits of Trust; eMudhra&#39;s CA keys</title></entry>'
    '<entry><author><name>/u/Worldly_Topic</name></author><content type="html">&lt;!-- SC_OFF --&gt;&lt;div class=&quot;md&quot;'
    '&gt;&lt;p&gt;They used HSMs &amp;amp; still &amp;lt;4 bits.&lt;/p&gt;&lt;/div&gt;&lt;!-- SC_ON --&gt;</content>'
    '<id>t1_19rftp5</id><link href="https://www.reddit.com/r/programming/comments/1xbl8y1/x/19rftp5/"/>'
    '<updated>2026-10-27T10:00:00+00:00</updated><title>/u/Worldly_Topic on Eight Bits</title></entry></feed>'
)

REDDIT_PAGE = """<html><body>
<shreddit-post permalink="/r/Python/comments/1qpq3cc/rant_ai_is_killing_programming/"
  content-href="https://www.reddit.com/r/Python/comments/1qpq3cc/rant_ai_is_killing_programming/"
  comment-count="478" created-timestamp="2026-01-28T22:24:43.579000+0000" domain="self.Python"
  id="t3_1qpq3cc" post-title="(Rant) AI is killing programming" post-type="text" score="1803"
  subreddit-prefixed-name="r/Python" author="Fragrant_Ad3054">
  <div slot="text-body"><div id="t3_1qpq3cc-post-rtjson-content" class="md">
    <p>First paragraph.</p><p>See <a href="https://example.com/x">this</a>.</p></div></div>
</shreddit-post>
<shreddit-comment-tree-stats total-comments="478"></shreddit-comment-tree-stats>
<shreddit-comment created="2026-01-28T22:33:15.096000+0000" author="metadatame" thingid="t1_o2ay8su" depth="0" score="943">
  <div class="md" id="t1_o2ay8su-comment-rtjson-content" slot="comment"><p>Top comment.</p></div>
  <shreddit-comment created="2026-01-28T22:40:47.463000+0000" author="Slimmanoman" thingid="t1_o2azt7s"
    depth="1" parentid="t1_o2ay8su" score="415" slot="children-t1_o2ay8su-0">
    <div class="md" id="t1_o2azt7s-comment-rtjson-content" slot="comment"><p>A reply.</p></div>
  </shreddit-comment>
  <shreddit-comment created="2026-01-28T22:36:41.985000+0000" author="Fragrant_Ad3054" thingid="t1_o2ayykc"
    depth="1" parentid="t1_o2ay8su" score="20" is-op="" slot="children-t1_o2ay8su-1">
    <div class="md" id="t1_o2ayykc-comment-rtjson-content" slot="comment"><p>OP replies.</p></div>
  </shreddit-comment>
</shreddit-comment>
</body></html>"""


class TwitterTests(unittest.TestCase):
    def test_tweet_to_post_maps_fxtwitter_shape(self):
        post = tweet_to_post(TWEET, fallback_id="20")
        self.assertEqual((post.author, post.author_handle, post.post_id), ("jack", "jack", "20"))
        self.assertEqual(post.created_at, datetime(2006, 3, 21, 20, 50, 14, tzinfo=timezone.utc))
        self.assertEqual(post.image_urls, ["https://pbs.twimg.com/a.jpg"])
        self.assertEqual((post.likes, post.comments, post.stats), (3, 1, {"reposts": "2"}))
        self.assertIn("> Quoting @b (B): https://x.com/b/status/1", post.content)
        self.assertTrue(post.content.startswith("just setting up my twttr"))
        self.assertNotIn("video_url", post.raw)

    def test_a_video_post_can_be_watched(self):
        post = tweet_to_post({**TWEET, "media": {"all": [{"type": "video", "url": "https://video.twimg.com/v.mp4"}]}})
        self.assertEqual(post.raw["video_url"], "https://x.com/jack/status/20")
        self.assertTrue(any("video" in note for note in post.notes))


class HackerNewsTests(unittest.TestCase):
    def test_tree_is_depth_first_capped_and_counts_everything(self):
        children = [
            {"id": 2, "author": "a", "text": "<p>one", "children": [{"id": 3, "author": "b", "text": "two", "children": []}]},
            {"id": 4, "author": "c", "text": "three", "children": []},
            {"id": 5, "author": None, "text": None, "children": []},
        ]
        tree, total = build_hn_tree(children, 2)
        self.assertEqual(total, 3)
        self.assertEqual([(c.author, c.body) for c in tree], [("a", "one")])
        self.assertEqual([(c.author, c.body) for c in tree[0].replies], [("b", "two")])

    def test_replies_of_a_deleted_comment_move_up(self):
        children = [{"id": 1, "author": None, "text": None, "children": [{"id": 2, "author": "z", "text": "kept", "children": []}]}]
        tree, total = build_hn_tree(children, 10)
        self.assertEqual((total, [c.author for c in tree]), (1, ["z"]))


class RedditTests(unittest.TestCase):
    def test_parse_atom_reads_post_and_comment(self):
        post, comment = parse_atom(ATOM)
        self.assertEqual(post["kind"], "post")
        self.assertEqual(post["title"], "Eight Bits of Trust; eMudhra's CA keys")
        self.assertEqual(post["link_url"], "https://scotthelme.co.uk/eight-bits/")
        self.assertEqual(post["text"], "")
        self.assertEqual(post["author"], "Dear-Economics-315")
        self.assertEqual(comment["kind"], "comment")
        self.assertEqual(comment["text"], "They used HSMs & still <4 bits.")
        self.assertEqual(comment["published"], datetime(2026, 10, 27, 10, tzinfo=timezone.utc))

    def test_an_html_block_page_is_platform_blocked_not_empty(self):
        with self.assertRaises(ScrapeError) as ctx:
            parse_atom("<!DOCTYPE html><html><body>blocked</body></html>")
        self.assertEqual(ctx.exception.code, "PLATFORM_BLOCKED")

    def test_listing_renders_numbered_links(self):
        listing = render_listing(parse_atom(ATOM)[:1])
        self.assertTrue(listing.startswith("1. [Eight Bits of Trust; eMudhra's CA keys]("))
        self.assertIn("by u/Dear-Economics-315, 2026-10-21", listing)

    def test_parse_reddit_page_builds_the_scored_comment_tree(self):
        post = parse_reddit_page(REDDIT_PAGE, max_comments=50)
        self.assertEqual((post.post_id, post.author, post.likes, post.comments), ("1qpq3cc", "Fragrant_Ad3054", 1803, 478))
        self.assertEqual(post.title, "(Rant) AI is killing programming")
        self.assertEqual(post.content, "First paragraph.\n\nSee this (https://example.com/x).")
        self.assertEqual(post.url, "https://www.reddit.com/r/Python/comments/1qpq3cc/rant_ai_is_killing_programming/")
        top = post.comments_tree[0]
        self.assertEqual((top.author, top.score, top.body), ("metadatame", 943, "Top comment."))
        self.assertEqual([(r.author, r.score, r.flags) for r in top.replies], [("Slimmanoman", 415, []), ("Fragrant_Ad3054", 20, ["OP"])])
        self.assertEqual(post.evidence, ["body", "comments"])
        self.assertTrue(post.notes[0].startswith("3 of 478 comments"))

    def test_parse_reddit_page_respects_the_comment_cap(self):
        post = parse_reddit_page(REDDIT_PAGE, max_comments=2)
        self.assertEqual([c.author for c in post.comments_tree[0].replies], ["Slimmanoman"])

    def test_a_page_without_the_post_is_platform_blocked(self):
        with self.assertRaises(ScrapeError) as ctx:
            parse_reddit_page("<html><title>Welcome to Reddit</title></html>", max_comments=5)
        self.assertEqual(ctx.exception.code, "PLATFORM_BLOCKED")


class VideoTests(unittest.TestCase):
    def test_comment_tree_nests_replies_and_keeps_flags(self):
        tree = build_comment_tree([
            {"id": "a", "parent": "root", "text": "Great video", "like_count": 120, "author": "@alice",
             "timestamp": 1700000000, "is_pinned": True},
            {"id": "a.r1", "parent": "a", "text": "Agreed", "like_count": 3, "author": "@jawed",
             "author_is_uploader": True, "timestamp": 1700000100},
            {"id": "b", "parent": "root", "text": "Second", "like_count": 0, "author": "@bob", "timestamp": None},
        ])
        self.assertEqual([(c.author, c.score, c.flags) for c in tree], [("@alice", 120, ["pinned"]), ("@bob", 0, [])])
        self.assertEqual([(r.author, r.flags) for r in tree[0].replies], [("@jawed", ["uploader"])])
        self.assertIsNone(tree[1].created_at)

    def test_a_failed_caption_download_keeps_the_rest_of_the_video(self):
        warning = "Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests"
        post = VideoExtractor(max_comments=0)._to_post({"id": "v", "title": "t"}, "u", [], "", is_youtube=True, warnings=[warning])
        self.assertEqual(len(post.notes), 1)
        self.assertTrue(post.notes[0].startswith("No captions saved: the caption download failed"))
        self.assertIn("429", post.notes[0])

    def test_extract_maps_logged_errors_and_returns_warnings(self):
        class FakeYDL:
            def __init__(self, options):
                self.logger = options["logger"]

            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

            def extract_info(self, url, download):
                if "blocked" in url:
                    self.logger.error("ERROR: [youtube] x: Sign in to confirm you're not a bot")
                    return None
                self.logger.warning("Unable to download video subtitles for 'en': HTTP Error 429")
                return {"id": "x"}

        with tempfile.TemporaryDirectory() as tmp, patch("yt_dlp.YoutubeDL", FakeYDL):
            info, warnings = VideoExtractor()._extract("https://v.example/ok", tmp, comments=False)
            self.assertEqual(info, {"id": "x"})
            self.assertEqual(len(warnings), 1)
            with self.assertRaises(ScrapeError) as ctx:
                VideoExtractor()._extract("https://v.example/blocked", tmp, comments=False)
        self.assertEqual(ctx.exception.code, "PLATFORM_BLOCKED")

    def test_a_full_comment_batch_does_not_claim_a_total(self):
        comments = [{"id": "a", "parent": "root", "text": "x"}, {"id": "b", "parent": "root", "text": "y"}]
        info = {"id": "v", "title": "t", "comments": comments, "comment_count": 2}
        full = VideoExtractor(max_comments=2)._to_post(info, "u", [], "", is_youtube=True)
        self.assertIsNone(full.comments)
        self.assertTrue(any(n.startswith("Top 2 comments") for n in full.notes))
        partial = VideoExtractor(max_comments=5)._to_post(info, "u", [], "", is_youtube=True)
        self.assertEqual(partial.comments, 2)
        self.assertFalse(any(n.startswith("Top") for n in partial.notes))
        other = VideoExtractor(max_comments=5)._to_post({"id": "v", "comment_count": 500}, "u", [], "", is_youtube=False)
        self.assertEqual(other.comments, 500)
        self.assertTrue(any("YouTube only" in n for n in other.notes))

    def test_watch_reports_a_whisper_crash_instead_of_silence(self):
        post = SocialPost(platform="video", post_id="v", author="local file", url="file:///v.mp4",
                          notes=["Local file: add --watch for frames and a transcript."], raw={"video_url": "v.mp4"})
        crv_output = "  ! faster-whisper failed (model=base): open() got an unexpected keyword argument\n"
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "v_watch"
            (dest / "grids").mkdir(parents=True)
            (dest / "grids" / "grid_01.jpg").write_bytes(b"jpg")
            done = subprocess.CompletedProcess([], 0, stdout=crv_output, stderr="")
            with patch("scrapepipe.extractors.video.subprocess.run", return_value=done) as run:
                watch(post, dest, why="what is said", max_frames=5)
        command = run.call_args.args[0]
        self.assertEqual(command[-2:], ["--", "v.mp4"])
        self.assertIn("--grid", command)
        self.assertEqual(run.call_args.kwargs["env"]["CUDA_VISIBLE_DEVICES"], "-1")
        self.assertEqual(post.evidence, ["frames"])
        self.assertEqual(post.notes, [
            "Local transcription failed: faster-whisper failed (model=base): open() got an unexpected keyword argument",
        ])

    def test_read_captions_prefers_manual_then_original_track(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / "abc.en.vtt").write_text("WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nhi\n", encoding="utf-8")
            (folder / "abc.en-orig.json3").write_text('{"events":[{"tStartMs":0,"segs":[{"utf8":"hello"}]}]}', encoding="utf-8")
            (folder / "abc.de.vtt").write_text("WEBVTT\n", encoding="utf-8")
            (folder / "abc.info.json").write_text("{}", encoding="utf-8")
            self.assertEqual(read_captions(folder, "en", set()), ([(0.0, "hello")], "en-orig captions, auto-generated"))
            self.assertEqual(read_captions(folder, "en", {"en"}), ([(0.0, "hi")], "en captions, manual"))
            self.assertEqual(read_captions(folder, "fr", set()), ([], ""))

    def test_ytdlp_errors_map_to_stop_rules(self):
        cases = {
            "ERROR: [youtube] x: Sign in to confirm you're not a bot": "PLATFORM_BLOCKED",
            "ERROR: [youtube] x: Private video. Sign in if you've been granted access": "NEED_LOGIN",
            "ERROR: [youtube] x: Video unavailable": "NOT_FOUND",
            "\x1b[0;31mERROR:\x1b[0m [youtube] aaaaaaaaaaa: This video is unavailable": "NOT_FOUND",
            "ERROR: unable to download webpage: HTTP Error 429: Too Many Requests": "RATE_LIMITED",
            "ERROR: Unsupported URL: https://example.com/": "UNSUPPORTED",
            "ERROR: Unable to download webpage: <urlopen error timed out>": "UPSTREAM_BROKEN",
        }
        for message, code in cases.items():
            self.assertEqual(ytdlp_error(message).code, code, message)


if __name__ == "__main__":
    unittest.main()
