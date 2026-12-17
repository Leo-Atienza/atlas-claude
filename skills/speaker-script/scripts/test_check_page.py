"""Checks for check_page.py. Run from this folder: python -m unittest test_check_page"""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from check_page import guide_text, problems

TEMPLATE = (Path(__file__).resolve().parent.parent / "template.html").read_text(encoding="utf-8")
FILLED = TEMPLATE.replace("<title>[Topic] Script</title>", "<title>Demo Script</title>")


class CheckPage(unittest.TestCase):
    def test_filled_template_passes(self):
        self.assertEqual(problems(FILLED), [])

    def test_placeholder_title_fails(self):
        self.assertIn("no <title> (or it still has a [placeholder])", problems(TEMPLATE))

    def test_missing_before_section_fails(self):
        page = FILLED.replace('<section id="before">', '<section id="prep">').replace('href="#before"', 'href="#prep"')
        self.assertIn('no Before section (<section id="before">)', problems(page))

    def test_block_without_label_fails(self):
        page = FILLED.replace('<div class="label">Say</div>', "", 1)
        self.assertTrue(any("blocks but" in p for p in problems(page)))

    def test_broken_jump_link_fails(self):
        page = FILLED.replace('href="#part-1"', 'href="#part-9"')
        self.assertIn("jump link #part-9 has no matching id", problems(page))

    def test_em_dash_fails(self):
        page = FILLED.replace("[The exact words, written to be said out loud.]", "Hi — I'm the user.")
        self.assertIn("page text has an em dash", problems(page))

    def test_say_block_must_match_source_word_for_word(self):
        page = FILLED.replace("[The exact words, written to be said out loud.]", "Hi, I'm Sam, and this is our project.")
        ok = "> **Sam:** Hi, I'm Sam, and this\n> is our project. *Keep it short.*"
        changed = "> **Sam:** Hi, I'm Sam, and this is my project."
        self.assertEqual([p for p in problems(page, ok) if "Say block" in p], [])
        self.assertTrue(any("Say block" in p for p in problems(page, changed)))

    def test_guide_text_leaves_out_spoken_lines_and_commands(self):
        text = guide_text(FILLED)
        self.assertNotIn("[The exact words", text)
        self.assertNotIn("[one command, ready to paste]", text)
        self.assertIn("[One action: which window", text)


class Probes(unittest.TestCase):
    """Self-check probes, 2026-11-30: the first five went red before the fix."""

    def test_h2_with_attribute_is_an_h2(self):
        page = FILLED.replace("<h2>Order</h2>", '<h2 class="big">Order</h2>')
        self.assertFalse([p for p in problems(page) if "no <h2>" in p])
    def test_block_with_extra_class_still_counts(self):
        page = FILLED.replace('<div class="do">[One action', '<div class="do wide">[One action')
        self.assertFalse([p for p in problems(page) if "blocks but" in p])
    def test_legend_with_extra_class_is_a_legend(self):
        self.assertNotIn("no legend", problems(FILLED.replace('class="legend"', 'class="legend wide"')))
    def test_data_id_is_not_an_id(self):
        page = FILLED.replace('<main id="start">', '<main id="start" data-id="start">')
        self.assertFalse([p for p in problems(page) if "more than once" in p])
    def test_section_without_blocks_is_fine(self):
        self.assertFalse([p for p in problems(FILLED) if "Order" in p])
    def test_bare_hash_link_is_fine(self):
        page = FILLED.replace('href="#start"', 'href="#"', 1)
        self.assertFalse([p for p in problems(page) if "jump link" in p])
    def test_entity_matches_plain_source(self):
        page = FILLED.replace("[The exact words, written to be said out loud.]", "Salt &amp; pepper.")
        self.assertFalse([p for p in problems(page, "> Salt & pepper.") if "Say block" in p])
    def test_empty_source_flags_every_line(self):
        self.assertEqual(len([p for p in problems(FILLED, "") if "Say block" in p]), 1)
    def test_non_cp1252_text_reports_instead_of_crashing(self):
        page = FILLED.replace("[The exact words, written to be said out loud.]", "Go \u2192 there.")
        with tempfile.TemporaryDirectory() as d:
            pf, sf = Path(d, "p.html"), Path(d, "s.md")
            pf.write_text(page, encoding="utf-8"); sf.write_text("other words", encoding="utf-8")
            r = subprocess.run([sys.executable, str(Path(__file__).with_name("check_page.py")), str(pf), "--source", str(sf)],
                               capture_output=True, env={"PYTHONIOENCODING": "cp1252", "SYSTEMROOT": r"C:\Windows"})
        self.assertEqual(r.returncode, 1)
        self.assertNotIn(b"Traceback", r.stderr)
        self.assertIn(b"FAIL: Say block", r.stdout)


class BlindReviewProbes(unittest.TestCase):
    """Blind-review findings, 2026-11-30: each went red before the fix."""

    def test_part_of_a_word_is_not_word_for_word(self):
        page = FILLED.replace("[The exact words, written to be said out loud.]", "is our project")
        self.assertTrue(any("Say block" in p for p in problems(page, "> this is our projects")))

    def test_link_to_a_commented_out_id_does_not_land(self):
        page = FILLED.replace("</main>", '<!-- <section id="part-2"></section> --><a href="#part-2">x</a></main>')
        self.assertIn("jump link #part-2 has no matching id", problems(page))

    def test_block_with_more_attributes_is_still_a_block(self):
        page = FILLED.replace('<div class="say">[The exact', '<div class="say" id="intro">[The exact')
        self.assertFalse([p for p in problems(page) if "blocks but" in p])
        self.assertTrue(any("Say block" in p for p in problems(page, "> other words")))

    def test_before_section_with_class_first_counts(self):
        page = FILLED.replace('<section id="before">', '<section class="x" id="before">')
        self.assertNotIn('no Before section (<section id="before">)', problems(page))

    def test_empty_source_still_says_it_was_checked(self):
        with tempfile.TemporaryDirectory() as d:
            pf, sf = Path(d, "p.html"), Path(d, "s.md")
            pf.write_text(FILLED, encoding="utf-8"); sf.write_text("", encoding="utf-8")
            r = subprocess.run([sys.executable, str(Path(__file__).with_name("check_page.py")), str(pf), "--source", str(sf)],
                               capture_output=True, text=True)
        self.assertIn("(lines checked against the source)", r.stdout)


class SkillTestFindings(unittest.TestCase):
    """Findings from a test run of the skill, 2026-11-30: each went red before the fix."""

    def test_changed_style_block_fails(self):
        page = FILLED.replace("</style>", "body { background: #000; }\n</style>", 1)
        self.assertIn("the <style> block differs from template.html, which holds the look", problems(page))

    def test_style_named_in_a_comment_is_not_the_style_block(self):
        page = FILLED.replace("<title>", "<!-- see the <style> block --><title>", 1)
        self.assertFalse([p for p in problems(page) if "<style>" in p])

    def test_say_lines_written_out_for_the_ghost_check(self):
        page = FILLED.replace("[The exact words, written to be said out loud.]", "Hi, I'm the user.")
        with tempfile.TemporaryDirectory() as d:
            pf, so = Path(d, "p.html"), Path(d, "say.md")
            pf.write_text(page, encoding="utf-8")
            subprocess.run([sys.executable, str(Path(__file__).with_name("check_page.py")), str(pf), "--say-out", str(so)],
                           capture_output=True)
            self.assertEqual(so.read_text(encoding="utf-8"), "Hi, I'm the user.\n")


if __name__ == "__main__":
    unittest.main()
