#!/usr/bin/env python3
"""Design lint for a .pptx file.

Usage:
    python lint_deck.py deck.pptx [--mode presented|sent] [--json]

Checks what can be measured from the file: text below the size floor, leftover
placeholder text, empty placeholders, shapes off the slide or hugging its edge,
text that probably overflows its box, auto-shrink, stretched images, too many
fonts, word counts, topic-only titles, three look-alike slides in a row, emoji,
and a "thank you" ending. It cannot see the rendered slide: render the deck and
look at it as well.

Exit code: 0 no errors, 1 errors found, 2 bad input.
Needs python-pptx.
"""

import argparse
import json
import math
import re
import sys

try:
    from pptx import Presentation
    from pptx.enum.shapes import MSO_SHAPE_TYPE
except ImportError:
    print("python-pptx is not installed: pip install python-pptx", file=sys.stderr)
    sys.exit(2)

EMU_PER_IN = 914400
EMU_PER_PT = 12700
BODY_FLOOR_PT = 14      # at 13.333 in slide width
LABEL_FLOOR_PT = 10
EDGE_IN = 0.3           # text closer than this to the slide edge
WORDS = {"presented": 45, "sent": 120}

PLACEHOLDER_RE = re.compile(
    r"lorem ipsum|click to (add|edit)|your (text|title|name) here|insert (image|text|chart|logo)"
    r"|\bTODO\b|\bTBD\b|\bXXX\b|placeholder",
    re.IGNORECASE,
)
TOPIC_TITLES = {
    "overview", "introduction", "intro", "background", "agenda", "results", "conclusion",
    "conclusions", "summary", "next steps", "about us", "problem", "solution", "market",
    "team", "methodology", "findings", "discussion", "outline", "contents",
}
ENDING_RE = re.compile(r"^\s*(thank\s*you|thanks|questions\??|q\s*&\s*a|any questions\??)[!.\s]*$", re.IGNORECASE)
EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F000-\U0001F2FF]")
OFFICE_FONTS = {
    "aptos", "aptos display", "aptos narrow", "calibri", "calibri light", "segoe ui", "segoe ui light",
    "segoe ui semibold", "arial", "arial black", "arial narrow", "bahnschrift", "corbel", "candara",
    "franklin gothic medium", "franklin gothic book", "franklin gothic demi", "gill sans mt",
    "century gothic", "tw cen mt", "georgia", "cambria", "constantia", "garamond", "book antiqua",
    "palatino linotype", "rockwell", "consolas", "times new roman", "verdana", "tahoma",
    "trebuchet ms", "lucida sans", "courier new", "sitka", "sitka text", "sitka heading",
    "grandview", "seaford", "tenorite", "avenir next lt pro", "dubai", "impact",
}


def iter_shapes(shapes):
    for shape in shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            yield from iter_shapes(shape.shapes)
        else:
            yield shape


def shape_text(shape):
    if not shape.has_text_frame:
        return ""
    return "\n".join(p.text for p in shape.text_frame.paragraphs).strip()


def is_title(shape):
    if not shape.is_placeholder:
        return False
    try:
        return shape.placeholder_format.type in (1, 3)  # TITLE, CENTER_TITLE
    except ValueError:
        return False


def slide_title(slide):
    for shape in slide.shapes:
        if is_title(shape) and shape_text(shape):
            return shape_text(shape)
    # No title placeholder: take the text with the largest explicit font size.
    best, best_size = "", 0
    for shape in iter_shapes(slide.shapes):
        if not shape.has_text_frame:
            continue
        for p in shape.text_frame.paragraphs:
            for r in p.runs:
                if r.font.size and r.font.size.pt > best_size and r.text.strip():
                    best, best_size = p.text.strip(), r.font.size.pt
    return best


WEIGHT_WORDS = re.compile(
    r"\s+(thin|extralight|ultralight|light|semilight|regular|book|medium|semibold|demibold|demi|bold"
    r"|extrabold|black|heavy|condensed|semicondensed|narrow|display|text|heading)$",
    re.IGNORECASE,
)
NARROW_RE = re.compile(r"condensed|narrow|compressed|bahnschrift|oswald|bebas|league gothic|impact", re.IGNORECASE)
WIDE_RE = re.compile(r"extended|wide|expanded|black|heavy|century gothic", re.IGNORECASE)


def family(font):
    """'Bahnschrift SemiBold' -> 'bahnschrift': weights and widths of one family count once."""
    name = font.strip()
    while True:
        base = WEIGHT_WORDS.sub("", name)
        if base == name:
            return name.lower()
        name = base


def width_factor(font):
    """Average glyph width in em, by face genre (rough)."""
    if NARROW_RE.search(font or ""):
        return 0.48
    if WIDE_RE.search(font or ""):
        return 0.62
    return 0.55


def estimate_overflow(shape):
    """Rough line-count estimate. Returns needed/available height ratio, or None."""
    tf = shape.text_frame
    if not shape.width or not shape.height:
        return None
    inset_x = tf.margin_left + tf.margin_right   # python-pptx returns the defaults when unset
    inset_y = tf.margin_top + tf.margin_bottom
    width_pt = (shape.width - inset_x) / EMU_PER_PT
    height_pt = (shape.height - inset_y) / EMU_PER_PT
    if width_pt <= 0 or height_pt <= 0:
        return None
    needed, sized = 0.0, False
    for p in tf.paragraphs:
        sizes = [r.font.size.pt for r in p.runs if r.font.size]
        if not sizes:
            size = 18.0
        else:
            size, sized = max(sizes), True
        chars = max(len(p.text), 1)
        fonts_here = [r.font.name for r in p.runs if r.font.name]
        per_line = max(width_pt / (size * width_factor(fonts_here[0] if fonts_here else "")), 1)
        lines = math.ceil(chars / per_line) if tf.word_wrap is not False else 1
        needed += lines * size * 1.2
    if not sized:
        return None
    return needed / height_pt


def visible_ratio(pic):
    try:
        px_w, px_h = pic.image.size
    except Exception:
        return None
    if not px_w or not px_h:
        return None
    w = px_w * (1 - pic.crop_left - pic.crop_right)
    h = px_h * (1 - pic.crop_top - pic.crop_bottom)
    return w / h if h else None


def signature(slide, sw, sh):
    """Coarse layout fingerprint: what kinds of content, and where the text blocks sit."""
    pics = charts = tables = shapes = 0
    cells = set()
    for shape in iter_shapes(slide.shapes):
        if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
            pics += 1
        elif getattr(shape, "has_chart", False) and shape.has_chart:
            charts += 1
        elif getattr(shape, "has_table", False) and shape.has_table:
            tables += 1
        elif shape.has_text_frame and shape_text(shape) and shape.left is not None:
            size = max((r.font.size.pt for p in shape.text_frame.paragraphs for r in p.runs if r.font.size), default=0)
            cells.add((int(3 * shape.left / sw), int(3 * shape.top / sh), size >= 60))
        elif shape.shape_type == MSO_SHAPE_TYPE.AUTO_SHAPE:
            shapes += 1
    return (min(pics, 2), charts > 0, tables > 0, min(shapes, 3), frozenset(cells))


def lint(path, mode):
    prs = Presentation(path)
    sw, sh = prs.slide_width, prs.slide_height
    scale = (sw / EMU_PER_IN) / 13.333  # point floors scale with slide width
    body_floor = BODY_FLOOR_PT * scale
    label_floor = LABEL_FLOOR_PT * scale
    findings = []
    fonts = {}

    def add(level, slide_no, msg):
        findings.append({"level": level, "slide": slide_no, "message": msg})

    ratio = sw / sh
    if abs(ratio - 16 / 9) > 0.01:
        add("WARN", 0, f"slide is {sw / EMU_PER_IN:.2f} x {sh / EMU_PER_IN:.2f} in, not 16:9")

    theme_fonts_hint = False
    sigs = []
    untitled = []
    titles = {}
    slides = list(prs.slides)
    for n, slide in enumerate(slides, start=1):
        words = 0
        title = slide_title(slide)
        for shape in iter_shapes(slide.shapes):
            name = shape.name
            # Placement
            if shape.width is not None and shape.left is not None:
                l, t = shape.left, shape.top
                r, b = l + shape.width, t + shape.height
                tol = int(0.05 * EMU_PER_IN)
                is_pic = shape.shape_type == MSO_SHAPE_TYPE.PICTURE
                off = l < -tol or t < -tol or r > sw + tol or b > sh + tol
                if off and not is_pic:
                    add("ERROR", n, f"'{name}' extends past the slide edge")
                elif shape.has_text_frame and shape_text(shape) and not off:
                    edge = int(EDGE_IN * EMU_PER_IN)
                    if l < edge or t < edge or r > sw - edge or b > sh - edge:
                        add("WARN", n, f"'{name}' text sits within {EDGE_IN} in of the slide edge")
            # Pictures
            if shape.shape_type == MSO_SHAPE_TYPE.PICTURE and shape.height:
                vr = visible_ratio(shape)
                if vr:
                    sr = shape.width / shape.height
                    if abs(sr - vr) / vr > 0.03:
                        add("ERROR", n, f"picture '{name}' is stretched ({sr:.2f} frame vs {vr:.2f} image); crop it instead")
            # Empty placeholders
            if shape.is_placeholder and shape.has_text_frame and not shape_text(shape):
                add("ERROR", n, f"empty placeholder '{name}' (delete it or fill it)")
            if not shape.has_text_frame:
                continue
            text = shape_text(shape)
            if not text:
                continue
            words += len(text.split())
            if PLACEHOLDER_RE.search(text):
                add("ERROR", n, f"placeholder text in '{name}': {text[:60]!r}")
            if EMOJI_RE.search(text):
                add("WARN", n, f"emoji in '{name}'")
            body_pr = shape.text_frame._txBody.find(
                "{http://schemas.openxmlformats.org/drawingml/2006/main}bodyPr")
            if body_pr is not None and body_pr.find(
                    "{http://schemas.openxmlformats.org/drawingml/2006/main}normAutofit") is not None:
                add("WARN", n, f"'{name}' is set to shrink text on overflow; cut words or split the slide instead")
            for p in shape.text_frame.paragraphs:
                p_words = len(p.text.split())
                if p.text.lstrip().startswith(("•", "●", "▪", "- ", "* ")):
                    add("WARN", n, f"typed bullet character in '{name}'; use paragraph bullets instead")
                reported = False
                for run in p.runs:
                    font = run.font.name
                    if font and not font.startswith("+"):  # "+mn-lt" / "+mj-lt" are theme references
                        fonts.setdefault(font, set()).add(n)
                    elif run.text.strip():
                        theme_fonts_hint = True
                    if reported or not run.font.size or not run.text.strip():
                        continue
                    pt = run.font.size.pt
                    if pt < label_floor - 0.01:
                        add("ERROR", n, f"{pt:g} pt text in '{name}' is below the {label_floor:g} pt label floor")
                        reported = True
                    elif pt < body_floor - 0.01 and p_words > 12:
                        add("ERROR", n, f"{pt:g} pt body text in '{name}' is below the {body_floor:g} pt floor")
                        reported = True
            ratio_needed = estimate_overflow(shape)
            if ratio_needed and ratio_needed > 1.15:
                add("WARN", n, f"'{name}' probably overflows its box (estimate {ratio_needed:.1f}x its height); check the render")
        if words > WORDS[mode]:
            level = "ERROR" if words > WORDS["sent"] else "WARN"
            add(level, n, f"{words} words on the slide (limit about {WORDS[mode]} for {mode} decks)")
        if title and title.strip().lower().rstrip(":.") in TOPIC_TITLES:
            add("WARN", n, f"topic title {title!r}: state the slide's conclusion instead")
        if mode == "presented" and n not in (1, len(slides)):
            notes_tf = slide.notes_slide.notes_text_frame if slide.has_notes_slide else None
            notes = notes_tf.text.strip() if notes_tf is not None else ""
            if not notes:
                add("INFO", n, "no speaker notes")
        sigs.append(signature(slide, sw, sh))
        has_title_ph = any(is_title(s) and shape_text(s) for s in slide.shapes)
        if not has_title_ph:
            untitled.append(n)
        if title:
            titles.setdefault(title.strip().lower(), []).append(n)

    if untitled:
        add("INFO", 0, f"slides without text in a title placeholder ({', '.join(map(str, untitled[:10]))}); "
            "screen readers and the outline view use it: add one, off-slide if the design hides it")
    for title_key, nums in titles.items():
        if len(nums) > 1:
            add("WARN", nums[1], f"slides {', '.join(map(str, nums))} share the title {title_key!r}; titles should be unique")

    for i in range(2, len(sigs)):
        if sigs[i] == sigs[i - 1] == sigs[i - 2]:
            add("WARN", i + 1, f"slides {i - 1}-{i + 1} share the same structure; vary the middle one")

    if slides:
        last_title = slide_title(slides[-1])
        if last_title and ENDING_RE.match(last_title):
            add("WARN", len(slides), "deck ends on 'thank you' / 'questions'; end on the ask or next step")

    families = {family(f) for f in fonts}
    if len(families) > 2:
        add("WARN", 0, f"{len(families)} font families set explicitly ({', '.join(sorted(fonts))}); use two at most")
    non_office = sorted(f for f in fonts if f.lower() not in OFFICE_FONTS and family(f) not in OFFICE_FONTS)
    if non_office:
        add("INFO", 0, f"fonts that may not ship with Office: {', '.join(non_office)}; install them on the presenting machine or present from PDF")
    if theme_fonts_hint and not fonts:
        add("INFO", 0, "all text uses theme fonts; check the theme's fonts are the ones you chose")

    return {
        "file": path,
        "slides": len(slides),
        "fonts": sorted(fonts),
        "errors": sum(f["level"] == "ERROR" for f in findings),
        "warnings": sum(f["level"] == "WARN" for f in findings),
        "findings": findings,
    }


def main():
    ap = argparse.ArgumentParser(description="Design lint for a .pptx deck")
    ap.add_argument("deck")
    ap.add_argument("--mode", choices=sorted(WORDS), default="presented")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    try:
        report = lint(args.deck, args.mode)
    except Exception as exc:  # unreadable or not a pptx
        print(f"cannot read {args.deck}: {exc}", file=sys.stderr)
        sys.exit(2)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        for f in report["findings"]:
            where = f"slide {f['slide']}" if f["slide"] else "deck"
            print(f"{f['level']:5} {where}: {f['message']}")
        print(f"\n{report['slides']} slides, {report['errors']} errors, {report['warnings']} warnings. "
              f"Fonts: {', '.join(report['fonts']) or 'theme defaults'}")
    sys.exit(1 if report["errors"] else 0)


if __name__ == "__main__":
    main()
