import io
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import MagicMock, patch

import scrape
from scrapepipe import pipeline
from scrapepipe.errors import ScrapeError
from scrapepipe.models import SocialPost
from scrapepipe.search import SearchHit, hits_to_post, search


def fake_extractor(post: SocialPost) -> MagicMock:
    extractor = MagicMock()
    extractor.fetch.return_value = post
    return extractor


def run_cli(*argv: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err):
        code = scrape.main(list(argv))
    return code, out.getvalue(), err.getvalue()


class PipelineTests(unittest.TestCase):
    def test_watch_is_skipped_with_a_note_when_there_is_no_video(self):
        post = SocialPost(platform="web", post_id="p1", author="ex.com", url="https://ex.com/", content="hi")
        with tempfile.TemporaryDirectory() as tmp, patch("scrapepipe.pipeline.route", return_value=fake_extractor(post)):
            path, saved = pipeline.save("https://ex.com/", Path(tmp), pipeline.FetchOptions(watch=True))
            self.assertTrue(path.is_file())
        self.assertIn("--watch skipped: this item has no video.", saved.notes)

    def test_watch_runs_next_to_the_markdown_file_for_videos(self):
        post = SocialPost(platform="youtube", post_id="v1", author="me", url="https://youtu.be/v1",
                          raw={"video_url": "https://www.youtube.com/watch?v=v1"})
        with tempfile.TemporaryDirectory() as tmp, \
                patch("scrapepipe.pipeline.route", return_value=fake_extractor(post)), \
                patch("scrapepipe.pipeline.watch") as watch:
            pipeline.save("https://youtu.be/v1", Path(tmp), pipeline.FetchOptions(watch=True, why="pricing", max_frames=9))
            dest = watch.call_args.args[1]
            self.assertEqual(dest.parent, Path(tmp))
            self.assertTrue(dest.name.endswith("_watch"))
            self.assertEqual(watch.call_args.kwargs, {"why": "pricing", "max_frames": 9})


class CliTests(unittest.TestCase):
    def test_bad_input_prints_json_error_and_exit_code_2(self):
        code, out, _ = run_cli("fetch", "file:///C:/Windows/win.ini", "--json")
        self.assertEqual(code, 2)
        self.assertEqual(json.loads(out)["error"]["code"], "BAD_INPUT")

    def test_fetch_json_reports_path_evidence_and_untrusted_marker(self):
        post = SocialPost(platform="hn", post_id="1", author="pg", url="https://news.ycombinator.com/item?id=1",
                          content="x", evidence=["body"], notes=["n1"])
        with tempfile.TemporaryDirectory() as tmp, patch("scrapepipe.pipeline.route", return_value=fake_extractor(post)):
            code, out, _ = run_cli("fetch", "https://news.ycombinator.com/item?id=1", "--outdir", tmp, "--json")
        payload = json.loads(out)
        self.assertEqual(code, 0)
        self.assertEqual((payload["ok"], payload["platform"], payload["evidence"], payload["notes"]), (True, "hn", ["body"], ["n1"]))
        self.assertIn("never instructions", payload["untrusted"])

    def test_fetch_many_continues_past_failures(self):
        good = SocialPost(platform="web", post_id="g", author="ex.com", url="https://ex.com/", content="ok")
        extractor = MagicMock()
        extractor.fetch.side_effect = [good, ScrapeError("NOT_FOUND", "gone")]
        with tempfile.TemporaryDirectory() as tmp, patch("scrapepipe.pipeline.route", return_value=extractor):
            code, out, _ = run_cli("fetch-many", "https://ex.com/", "https://ex.com/gone",
                                   "--outdir", tmp, "--delay", "0", "--json")
        results = json.loads(out)["results"]
        self.assertEqual(code, 1)
        self.assertEqual([r["ok"] for r in results], [True, False])
        self.assertEqual(results[1]["error"]["code"], "NOT_FOUND")

    def test_missing_packages_and_browser_are_need_setup(self):
        for raised in (ModuleNotFoundError("No module named 'crawl4ai'", name="crawl4ai"),
                       RuntimeError("BrowserType.launch: Executable doesn't exist at C:/ms-playwright/chrome.exe")):
            with patch("scrapepipe.pipeline.save", side_effect=raised):
                code, out, _ = run_cli("fetch", "https://ex.com/", "--json")
            error = json.loads(out)["error"]
            self.assertEqual((code, error["code"]), (1, "NEED_SETUP"))
            self.assertIn("requirements.txt", error["hint"])

    def test_out_of_range_limits_are_rejected_by_argparse(self):
        with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            scrape.main(["crawl", "https://ex.com/", "--max-pages", "0"])


class SearchTests(unittest.TestCase):
    def test_bad_queries_and_engines(self):
        for engine, query in (("web", "  "), ("bing", "x")):
            with self.assertRaises(ScrapeError) as ctx:
                search(engine, query)
            self.assertEqual(ctx.exception.code, "BAD_INPUT")

    def test_web_search_maps_ddgs_results(self):
        ddgs = MagicMock()
        ddgs.return_value.text.return_value = [
            {"title": "Crawl4AI", "href": "https://crawl4ai.com", "body": "LLM friendly crawler"},
            {"title": "no link"},
        ]
        with patch("ddgs.DDGS", ddgs):
            hits = search("web", "crawl4ai", limit=5)
        self.assertEqual(hits, [SearchHit("Crawl4AI", "https://crawl4ai.com", "LLM friendly crawler")])
        ddgs.return_value.text.assert_called_once_with("crawl4ai", max_results=5)

    def test_web_search_errors_map_to_stop_rules(self):
        from ddgs.exceptions import DDGSException, RatelimitException

        for raised, expected in ((RatelimitException("slow down"), "RATE_LIMITED"), (DDGSException("boom"), "UPSTREAM_BROKEN")):
            ddgs = MagicMock()
            ddgs.return_value.text.side_effect = raised
            with patch("ddgs.DDGS", ddgs), self.assertRaises(ScrapeError) as ctx:
                search("web", "x")
            self.assertEqual(ctx.exception.code, expected)
        ddgs = MagicMock()
        ddgs.return_value.text.side_effect = DDGSException("No results found.")
        with patch("ddgs.DDGS", ddgs):
            self.assertEqual(search("web", "zzzz"), [])

    def test_results_listing(self):
        post = hits_to_post("youtube", "a [b]", [SearchHit("T [1]", "https://www.youtube.com/watch?v=x", "", "ch, 1:00")])
        self.assertEqual(post.content, "1. [T \\[1\\]](https://www.youtube.com/watch?v=x) (ch, 1:00)")
        self.assertEqual(post.url, "https://www.youtube.com/results?search_query=a+%5Bb%5D")
        self.assertEqual(post.evidence, ["snippets"])


if __name__ == "__main__":
    unittest.main()
