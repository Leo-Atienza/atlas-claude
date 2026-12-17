"""Offline tests for text helpers and the error model. Caption cases are ported from ATLAS reach."""
import json
import unittest
from datetime import datetime, timezone

from scrapepipe.errors import ScrapeError, scrub, status_error
from scrapepipe.utils.text import (
    chunk_transcript,
    decode,
    fmt_time,
    html_to_text,
    parse_iso,
    parse_json3,
    parse_vtt,
)


class TextTests(unittest.TestCase):
    def test_html_to_text_keeps_paragraphs_links_and_entities(self):
        html = (
            'First &amp; best<p>See <a href="https:&#x2F;&#x2F;example.com&#x2F;a" rel="nofollow">'
            'https:&#x2F;&#x2F;example.com&#x2F;a</a><p>And <a href="https://b.example">docs</a> &gt; 2'
        )
        self.assertEqual(
            html_to_text(html),
            "First & best\n\nSee https://example.com/a\n\nAnd docs (https://b.example) > 2",
        )

    def test_decode_handles_numeric_named_and_unknown_entities(self):
        self.assertEqual(decode("&#32;&#x41;&nbsp;&bogus;"), " A &bogus;")

    def test_parse_vtt_collapses_rolling_auto_captions(self):
        vtt = "\n".join([
            "WEBVTT", "Kind: captions", "",
            "00:00:01.000 --> 00:00:02.500 align:start position:0%",
            "so<00:00:01.400><c> here</c><00:00:01.800><c> we</c>", "",
            "00:00:02.500 --> 00:00:02.510", "so here we", "",
            "00:00:02.510 --> 00:00:05.000", "so here we", "are in &amp; front", "",
        ])
        self.assertEqual(parse_vtt(vtt), [(1.0, "so here we"), (2.51, "are in & front")])

    def test_parse_json3_and_chunk_transcript(self):
        payload = json.dumps({"events": [
            {"tStartMs": 1200, "segs": [{"utf8": "All right, so here we are,\nin front"}]},
            {"tStartMs": 1500},
            {"tStartMs": 40000, "segs": [{"utf8": "and that"}, {"utf8": "'s cool"}]},
        ]})
        segments = parse_json3(payload)
        self.assertEqual(segments, [(1.2, "All right, so here we are, in front"), (40.0, "and that's cool")])
        self.assertEqual(
            chunk_transcript(segments),
            "[0:01] All right, so here we are, in front\n[0:40] and that's cool",
        )

    def test_parse_iso_accepts_z_and_compact_offsets(self):
        self.assertEqual(
            parse_iso("2026-01-28T22:33:15.096000+0000"),
            datetime(2026, 1, 28, 22, 33, 15, 96000, tzinfo=timezone.utc),
        )
        self.assertEqual(parse_iso("2026-10-21T12:01:54.000Z"), datetime(2026, 10, 21, 12, 1, 54, tzinfo=timezone.utc))
        self.assertIsNone(parse_iso("yesterday"))
        self.assertIsNone(parse_iso(None))

    def test_fmt_time(self):
        self.assertEqual(fmt_time(59.9), "0:59")
        self.assertEqual(fmt_time(3725), "1:02:05")


class ErrorTests(unittest.TestCase):
    def test_scrub_removes_url_credentials_and_secret_query_values(self):
        self.assertEqual(
            scrub("GET https://u:p@h.example/x?v=1&signature=ABC&key=dg_yt0 failed"),
            "GET https://***@h.example/x?v=1&signature=***&key=*** failed",
        )

    def test_scrape_error_scrubs_its_message(self):
        err = ScrapeError("UPSTREAM_BROKEN", "failed https://h.example/?token=abc")
        self.assertEqual(err.message, "failed https://h.example/?token=***")

    def test_status_error_maps_codes_and_exit_codes(self):
        self.assertEqual(status_error(401, "X").code, "NEED_LOGIN")
        self.assertEqual(status_error(403, "X").code, "PLATFORM_BLOCKED")
        not_found = status_error(410, "X")
        self.assertEqual((not_found.code, not_found.exit_code), ("NOT_FOUND", 3))
        limited = status_error(429, "X", retry_after=30)
        self.assertEqual((limited.code, limited.exit_code, limited.retry_after), ("RATE_LIMITED", 4, 30))
        self.assertEqual(status_error(503, "X").code, "UPSTREAM_BROKEN")
        self.assertEqual(ScrapeError("BAD_INPUT", "x").exit_code, 2)


if __name__ == "__main__":
    unittest.main()
