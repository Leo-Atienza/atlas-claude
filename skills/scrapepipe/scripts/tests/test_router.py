import unittest

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.hn import HNExtractor
from scrapepipe.extractors.reddit import RedditExtractor, reddit_target
from scrapepipe.extractors.twitter import TwitterExtractor
from scrapepipe.extractors.video import VideoExtractor, youtube_id
from scrapepipe.extractors.web import WebExtractor
from scrapepipe.router import classify, route


class ClassifyTests(unittest.TestCase):
    def assertCode(self, url, code):
        with self.assertRaises(ScrapeError) as ctx:
            classify(url)
        self.assertEqual(ctx.exception.code, code)

    def test_x_posts_on_every_host_form(self):
        for url in (
            "https://x.com/jack/status/20",
            "https://mobile.twitter.com/jack/status/20?s=46",
            "https://x.com/i/web/status/20",
            "https://fxtwitter.com/jack/status/20/photo/1",
        ):
            self.assertEqual(classify(url), "twitter", url)
        self.assertCode("https://x.com/jack", "NEED_LOGIN")

    def test_hn_reddit_and_video_links(self):
        self.assertEqual(classify("https://news.ycombinator.com/item?id=8863"), "hn")
        self.assertEqual(classify("https://news.ycombinator.com/"), "web")
        self.assertEqual(classify("https://old.reddit.com/r/programming/comments/1xbl8y1/eight_bits/"), "reddit")
        self.assertEqual(classify("https://redd.it/1xbl8y1"), "reddit")
        self.assertEqual(classify("https://www.reddit.com/r/LocalLLaMA/top/"), "reddit")
        self.assertEqual(classify("https://www.reddit.com/user/spez/"), "web")
        self.assertEqual(classify("https://youtu.be/jNQXAC9IVRw?t=3"), "video")
        self.assertEqual(classify("https://www.youtube.com/watch?v=jNQXAC9IVRw&list=x"), "video")
        self.assertEqual(classify("https://youtube.com/shorts/jNQXAC9IVRw"), "video")
        self.assertEqual(classify("https://vimeo.com/76979871"), "video")
        self.assertEqual(classify("https://www.youtube.com/@jawed"), "web")
        self.assertEqual(classify("https://docs.python.org/3/"), "web")

    def test_hostile_input_never_reaches_a_lane(self):
        self.assertCode("not a url", "BAD_INPUT")
        self.assertCode("file:///C:/Windows/win.ini", "BAD_INPUT")
        self.assertCode("https://user:pw@x.com/jack/status/20", "BAD_INPUT")
        # A malformed id never reaches yt-dlp: the page is read as a plain web page instead.
        self.assertEqual(classify("https://www.youtube.com/watch?v=--exec=calc"), "web")
        self.assertEqual(classify("https://x.com.evil.example/jack/status/20"), "web")

    def test_route_returns_the_lane_extractor(self):
        self.assertIsInstance(route("https://x.com/jack/status/20"), TwitterExtractor)
        self.assertIsInstance(route("https://news.ycombinator.com/item?id=1"), HNExtractor)
        self.assertIsInstance(route("https://redd.it/abc123"), RedditExtractor)
        self.assertIsInstance(route("https://youtu.be/jNQXAC9IVRw"), VideoExtractor)
        self.assertIsInstance(route("https://example.com/a"), WebExtractor)
        self.assertIsInstance(route("https://example.com/a", force_video=True), VideoExtractor)


class UrlParserTests(unittest.TestCase):
    def test_reddit_target(self):
        self.assertEqual(reddit_target("https://www.reddit.com/r/Python/comments/1QPQ3CC/x/"), ("post", "1qpq3cc", ""))
        self.assertEqual(reddit_target("https://www.reddit.com/comments/1qpq3cc/"), ("post", "1qpq3cc", ""))
        self.assertEqual(reddit_target("https://reddit.com/r/python"), ("sub", "python", "hot"))
        self.assertEqual(reddit_target("https://reddit.com/r/python/new/"), ("sub", "python", "new"))
        self.assertIsNone(reddit_target("https://reddit.com/user/x"))
        self.assertIsNone(reddit_target("https://notreddit.com/r/python"))

    def test_youtube_id(self):
        self.assertEqual(youtube_id("https://m.youtube.com/watch?v=jNQXAC9IVRw"), "jNQXAC9IVRw")
        self.assertEqual(youtube_id("https://www.youtube.com/live/jNQXAC9IVRw?feature=share"), "jNQXAC9IVRw")
        self.assertIsNone(youtube_id("https://www.youtube.com/playlist?list=PL1"))
        self.assertIsNone(youtube_id("https://youtube.com.evil.example/watch?v=jNQXAC9IVRw"))


if __name__ == "__main__":
    unittest.main()
