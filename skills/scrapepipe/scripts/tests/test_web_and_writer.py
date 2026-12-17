import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from scrapepipe.errors import ScrapeError
from scrapepipe.extractors.web import CrawlReport, WebExtractor, crawl_site, page_to_post
from scrapepipe.models import Comment, SocialPost
from scrapepipe.utils.browser import check_page
from scrapepipe.writers.markdown import UNTRUSTED_NOTE, render, slug_for, write_crawl, write_markdown

LONG_TEXT = " ".join(["word"] * 120)


def fake_result(**overrides):
    values = dict(
        url="https://ex.com/a",
        redirected_url=None,
        success=True,
        status_code=200,
        error_message="",
        metadata={
            "title": "A page",
            "og:site_name": "Example",
            "article:published_time": "2026-10-01T10:00:00Z",
            "description": "Short summary",
        },
        media={"images": [{"src": "/img.png"}, {"src": "data:image/png;base64,xx"}], "videos": []},
        markdown=SimpleNamespace(raw_markdown=f"nav nav\n\n{LONG_TEXT}", fit_markdown=LONG_TEXT),
        html="",
    )
    values.update(overrides)
    return SimpleNamespace(**values)


class PageToPostTests(unittest.TestCase):
    def test_uses_main_content_and_page_metadata(self):
        post = page_to_post(fake_result(), "https://ex.com/a")
        self.assertEqual((post.platform, post.title, post.author), ("web", "A page", "Example"))
        self.assertEqual(post.content, LONG_TEXT)
        self.assertEqual(post.created_at, datetime(2026, 10, 1, 10, tzinfo=timezone.utc))
        self.assertEqual(post.image_urls, ["https://ex.com/img.png"])
        self.assertEqual((post.evidence, post.notes), (["body"], []))
        self.assertEqual(len(post.post_id), 10)

    def test_falls_back_to_full_text_when_the_filter_over_prunes(self):
        result = fake_result(markdown=SimpleNamespace(raw_markdown=LONG_TEXT, fit_markdown="tiny"))
        post = page_to_post(result, "https://ex.com/a")
        self.assertEqual(post.content, LONG_TEXT)
        self.assertIn("full page text", post.notes[0])

    def test_an_empty_page_is_loud(self):
        result = fake_result(markdown=SimpleNamespace(raw_markdown="  ", fit_markdown=""))
        with self.assertRaises(ScrapeError) as ctx:
            page_to_post(result, "https://ex.com/a")
        self.assertEqual(ctx.exception.code, "EMPTY")

    def test_embedded_videos_are_pointed_at_the_video_lane(self):
        post = page_to_post(fake_result(media={"images": [], "videos": [{"src": "v.mp4"}]}), "https://ex.com/a")
        self.assertIn("video https://ex.com/a", post.notes[0])


class CheckPageTests(unittest.TestCase):
    def assertCode(self, result, code, url="https://ex.com/post/1"):
        with self.assertRaises(ScrapeError) as ctx:
            check_page(result, url)
        self.assertEqual(ctx.exception.code, code)

    def test_maps_browser_failures(self):
        self.assertCode(fake_result(success=False, error_message="Access denied by robots.txt"), "PLATFORM_BLOCKED")
        self.assertCode(fake_result(success=False, error_message="Page.goto: Timeout 60000ms exceeded"), "TIMEOUT")
        self.assertCode(fake_result(success=False, error_message="net::ERR_NAME_NOT_RESOLVED"), "NOT_FOUND")
        self.assertCode(fake_result(success=False, error_message="BrowserType.launch: Executable doesn't exist"), "NEED_SETUP")
        self.assertCode(fake_result(status_code=404), "NOT_FOUND")
        self.assertCode(fake_result(status_code=403), "PLATFORM_BLOCKED")

    def test_a_redirect_to_a_login_page_is_need_login(self):
        self.assertCode(fake_result(redirected_url="https://ex.com/login/?next=/post/1"), "NEED_LOGIN")
        check_page(fake_result(url="https://ex.com/login"), "https://ex.com/login")

    def test_a_normal_page_passes(self):
        self.assertIsNone(check_page(fake_result(), "https://ex.com/post/1"))


DOWNLOAD_ERROR = (
    "Unexpected error in _crawl_web at line 779 in _crawl_web (crawl4ai\\async_crawler_strategy.py):\n"
    "Error: Failed on navigating ACS-GOTO:\nPage.goto: Download is starting\n"
    'Call log:\n  - navigating to "https://arxiv.org/pdf/1"'
)


class DownloadFallbackTests(unittest.TestCase):
    def test_a_link_that_downloads_is_retried_as_pdf(self):
        pdf = fake_result(url="https://arxiv.org/pdf/1")
        with patch("scrapepipe.utils.browser.fetch_page",
                   side_effect=[fake_result(success=False, error_message=DOWNLOAD_ERROR), pdf]) as fetch:
            post = WebExtractor().fetch("https://arxiv.org/pdf/1")
        self.assertEqual(fetch.call_args_list[1].kwargs, {"pdf": True})
        self.assertEqual(post.url, "https://arxiv.org/pdf/1")

    def test_an_unreadable_download_is_unsupported(self):
        results = [fake_result(success=False, error_message=DOWNLOAD_ERROR), fake_result(success=False, error_message="bad pdf")]
        with patch("scrapepipe.utils.browser.fetch_page", side_effect=results), self.assertRaises(ScrapeError) as ctx:
            WebExtractor().fetch("https://ex.com/file.zip")
        self.assertEqual(ctx.exception.code, "UNSUPPORTED")

    def test_browser_errors_drop_source_locations_and_call_logs(self):
        message = DOWNLOAD_ERROR.replace("Download is starting", "net::ERR_CONNECTION_RESET")
        with self.assertRaises(ScrapeError) as ctx:
            check_page(fake_result(success=False, error_message=message), "https://ex.com/")
        self.assertEqual(
            ctx.exception.message,
            "ex.com failed to load: Error: Failed on navigating ACS-GOTO: Page.goto: net::ERR_CONNECTION_RESET",
        )


class CrawlTests(unittest.TestCase):
    def test_keeps_good_pages_and_reports_failures(self):
        results = [
            fake_result(url="https://ex.com/", metadata={"title": "Home", "depth": 0}),
            fake_result(url="https://ex.com/gone", status_code=404),
        ]
        with patch("scrapepipe.utils.browser.crawl_pages", return_value=results):
            report = crawl_site("https://ex.com/", max_pages=5)
        self.assertEqual([p.url for p in report.pages], ["https://ex.com/"])
        self.assertEqual(report.failures[0][0], "https://ex.com/gone")
        self.assertIn("NOT_FOUND", report.failures[0][1])

    def test_pages_reached_twice_are_saved_once(self):
        results = [
            fake_result(url="https://ex.com/", metadata={"title": "Home", "depth": 0}),
            fake_result(url="https://ex.com/index.html", redirected_url="https://ex.com/", metadata={"title": "Home", "depth": 1}),
        ]
        with patch("scrapepipe.utils.browser.crawl_pages", return_value=results):
            report = crawl_site("https://ex.com/")
        self.assertEqual([p.url for p in report.pages], ["https://ex.com/"])

    def test_a_crawl_that_saves_nothing_is_loud(self):
        with patch("scrapepipe.utils.browser.crawl_pages", return_value=[fake_result(status_code=500)]):
            with self.assertRaises(ScrapeError) as ctx:
                crawl_site("https://ex.com/")
        self.assertEqual(ctx.exception.code, "EMPTY")

    def test_rejects_out_of_range_limits(self):
        with self.assertRaises(ScrapeError):
            crawl_site("https://ex.com/", max_pages=0)
        with self.assertRaises(ScrapeError):
            crawl_site("https://ex.com/", max_depth=9)


def sample_post(**overrides) -> SocialPost:
    values = dict(
        platform="reddit",
        post_id="abc",
        author="alice",
        author_handle="alice",
        url="https://www.reddit.com/r/x/comments/abc/",
        title="Hello",
        content="Body text",
        likes=1234,
        comments=10,
        stats={"views": "5,000", "duration": ""},
        evidence=["body", "comments"],
        notes=["3 of 10 comments."],
        comments_tree=[
            Comment(author="bob", body="Top", score=5, created_at=datetime(2026, 1, 2, tzinfo=timezone.utc),
                    replies=[Comment(author="carol", body="Reply", flags=["OP"])]),
            Comment(author="dan", body="Second"),
        ],
        fetched_at=datetime(2026, 11, 4, 12, 0, tzinfo=timezone.utc),
    )
    values.update(overrides)
    return SocialPost(**values)


class WriterTests(unittest.TestCase):
    def test_header_marks_untrusted_content_evidence_and_notes(self):
        text = render(sample_post())
        self.assertIn(f"> {UNTRUSTED_NOTE}", text)
        self.assertIn("**Evidence:** body, comments", text)
        self.assertIn("- 3 of 10 comments.", text)
        self.assertIn("**Stats:** likes 1,234 • comments 10 • views 5,000", text)
        self.assertIn("**Fetched:** 2026-11-04T12:00:00+00:00", text)
        self.assertNotIn("**Posted:**", text)

    def test_comment_tree_renders_depth_scores_and_flags(self):
        text = render(sample_post())
        self.assertIn("## Comments (3 shown of 10)", text)
        self.assertIn("**u/bob** · ↑ 5 · 2026-01-02", text)
        self.assertIn("> **u/carol** · OP", text)
        self.assertIn("**u/dan**\n", text)

    def test_video_sections(self):
        post = sample_post(
            platform="youtube", comments_tree=[], description="About this video",
            chapters=["[0:00] Intro"], transcript="[0:01] hello", transcript_source="en captions, manual",
        )
        text = render(post)
        self.assertIn("## Description\n\nAbout this video", text)
        self.assertIn("## Chapters\n\n- [0:00] Intro", text)
        self.assertIn("## Transcript (en captions, manual)\n\n[0:01] hello", text)

    def test_files_frames_and_crawl_index(self):
        with tempfile.TemporaryDirectory() as tmp:
            outdir = Path(tmp)
            frame = outdir / "x_watch" / "grids" / "grid_01.jpg"
            post = sample_post(frames=[str(frame)])
            path = write_markdown(post, outdir)
            self.assertEqual(path.name, f"{slug_for(post)}.md")
            self.assertIn("![](x_watch/grids/grid_01.jpg)", path.read_text(encoding="utf-8"))

            page = sample_post(platform="web", url="https://ex.com/a|b", raw={"depth": 1}, comments_tree=[])
            report = CrawlReport("https://ex.com/", pages=[page], failures=[("https://ex.com/gone", "NOT_FOUND: gone")])
            index = write_crawl(report, outdir).read_text(encoding="utf-8")
            self.assertIn("**Pages saved:** 1 • **Failed:** 1", index)
            self.assertIn("| 1 | [Hello](", index)
            self.assertIn("| 1 | 9 | https://ex.com/a\\|b |", index)
            self.assertIn("- https://ex.com/gone: NOT_FOUND: gone", index)


if __name__ == "__main__":
    unittest.main()
