#!/usr/bin/env python3
"""Design lint for a .docx file.

Usage:
    python lint_docx.py file.docx [--json]

Checks what can be measured from the file: fake headings (bold body lines),
empty paragraphs used as spacing, placeholder text, small text, skipped heading
levels, heading styles still bound to theme fonts or the default theme colour,
too many font families, typed bullets, manual page breaks, full-grid tables,
tables without a repeating header row, images without alt text, heavy direct
formatting, loose or 'At least' line spacing, Title Case headings, more than
three heading levels, typewriter habits (straight quotes, '--', '...', double
spaces), leftover Markdown, emoji and symbol bullets, and over-budget counts of
the patterns that mark generated prose (inline bold, bulleted lists, em dashes,
groups of three, "not just X, but Y"). It cannot see the rendered page: render it and look as well.

Exit code: 0 no errors, 1 errors found, 2 bad input.
Needs python-docx.
"""

import argparse
import json
import re
import sys

try:
    from docx import Document
    from docx.oxml.ns import qn
    from docx.text.paragraph import Paragraph
except ImportError:
    print("python-docx is not installed: pip install python-docx", file=sys.stderr)
    sys.exit(2)

MIN_PT = 8          # captions and footnotes
BODY_MIN_PT = 9.5   # running text
PLACEHOLDER_RE = re.compile(
    r"lorem ipsum|\[insert[^\]]*\]|\binsert (name|date|text|image|logo) here|your (name|title|company) here"
    r"|\bTODO\b|\bTBD\b|\bXXX\b|click (here )?to (add|enter)",
    re.IGNORECASE,
)
# Case-sensitive: template fields written in title case.
FIELD_RE = re.compile(r"\b(Your Name|Your Title|Company Name|Firstname Lastname|First Last|Recipient Name)\b")
BULLET_RE = re.compile(r"^\s*([•●▪◦■\-\*]|\d+[.)])\s+")
HEADING_RE = re.compile(r"^(heading|title)\s*(\d*)$", re.IGNORECASE)
WEIGHT_WORDS = re.compile(
    r"\s+(light|semilight|regular|book|roman|medium|semibold|demibold|demi|bold|black|condensed|narrow|display|text|heading)$",
    re.IGNORECASE,
)


MARKDOWN_RE = re.compile(r"\*\*[^*]+\*\*|^#{1,6}\s|^-{3,}$|```|contentReference\[|oaicite", re.MULTILINE)
TELL_CHARS_RE = re.compile("[─-╿⚠✅≈]")
LEAD_SYMBOL_RE = re.compile("^\\s*([→➡]|[\U0001F300-\U0001FAFF☀-➿])")
STRAIGHT_QUOTE_RE = re.compile(r"(?<![0-9])[\"']")  # after a digit it is a foot or inch mark
TRIPLET_RE = re.compile(r"\b\w+, \w+,? and \w+\b")
NOT_JUST_RE = re.compile(r"\bnot (just|only|merely) [^.,;]{1,40}, but\b|\bit'?s not [^.,;]{1,30}, it'?s\b", re.IGNORECASE)
SMALL_WORDS = {"a", "an", "the", "and", "or", "but", "of", "in", "on", "at", "to", "for", "by", "with", "vs"}
# Per 10,000 words, generous budgets well above human rates (Pangram's comparison): bold 2, lists 3, em dash 5, triplets 5.
BUDGETS = {"bold phrases in body text": 15, "bulleted lists": 12, "em dashes": 12, "groups of three": 12}


def is_title_case(text):
    words = [w for w in re.findall(r"[A-Za-z][A-Za-z'-]*", text)]
    content = [w for w in words if w.lower() not in SMALL_WORDS]
    if len(content) < 3:
        return False
    return sum(w[0].isupper() for w in content) == len(content) and not text.isupper()


def family(font):
    name = font.strip()
    while True:
        base = WEIGHT_WORDS.sub("", name)
        if base == name:
            return name.lower()
        name = base


def heading_level(paragraph):
    m = HEADING_RE.match(style_name(paragraph) or "")
    if not m:
        return None
    return 0 if m.group(1).lower() == "title" else int(m.group(2) or 1)


def has_page_break(paragraph):
    return any(br.get(qn("w:type")) == "page" for br in paragraph._p.iter(qn("w:br")))


def style_name(paragraph):
    return paragraph.style.name if paragraph.style is not None else ""


def lint(path):
    doc = Document(path)
    findings = []

    def add(level, where, msg):
        findings.append({"level": level, "where": where, "message": msg})

    fonts = set()
    # Styles: fonts in use, theme bindings, default heading colour.
    used_styles = {style_name(p) for p in doc.paragraphs}
    for style in doc.styles:
        try:
            name = style.name
            font = style.font
        except (AttributeError, ValueError):
            continue
        if name not in used_styles and name != "Normal":
            continue
        if font.name:
            fonts.add(font.name)
        if font.size is not None and not HEADING_RE.match(name or "") and font.size.pt < BODY_MIN_PT:
            level = "ERROR" if name == "Normal" or font.size.pt < MIN_PT else "WARN"
            add(level, f"style '{name}'", f"style size {font.size.pt:g} pt is below the {BODY_MIN_PT} pt running-text floor")
        rpr = style.element.rPr
        rfonts = rpr.find(qn("w:rFonts")) if rpr is not None else None
        if HEADING_RE.match(name or "") and name in used_styles:
            if rfonts is not None and rfonts.get(qn("w:asciiTheme")) and font.name:
                add("WARN", f"style '{name}'",
                    f"font set to {font.name!r} but the style still points at a theme font, which wins in Word; remove w:asciiTheme/w:hAnsiTheme")
            color = rpr.find(qn("w:color")) if rpr is not None else None
            if color is not None and color.get(qn("w:themeColor"), "").startswith("accent1"):
                add("WARN", f"style '{name}'", "heading still uses the default theme accent colour; set your own ink or accent")

    paragraphs = doc.paragraphs
    words_total = 0
    empty_run = 0
    empties = 0
    last_level = None
    headings = 0
    direct_runs = runs_total = 0
    fake_headings = []
    body_texts = []
    bold_inline = 0
    list_groups = 0
    in_list = False
    max_level = 0

    try:
        normal = doc.styles["Normal"]
    except KeyError:
        normal = None
    if normal is not None:
        pf = normal.paragraph_format
        rule = str(pf.line_spacing_rule or "")
        if "AT_LEAST" in rule:
            add("WARN", "style 'Normal'", "line spacing is 'At least'; use 'Multiple' 1.03-1.24 or 'Exactly'")
        elif isinstance(pf.line_spacing, float) and not 1.0 <= pf.line_spacing <= 1.3:
            add("WARN", "style 'Normal'", f"line spacing multiple {pf.line_spacing:g}; aim for 1.03-1.24 (120-145% of the type size)")

    def check_runs(p, where, words):
        """Size floors, fonts and direct formatting for one paragraph's runs."""
        nonlocal runs_total, direct_runs
        reported = False
        for r in (r for r in p.runs if r.text.strip()):
            runs_total += 1
            if r.font.size is not None or r.font.name is not None:
                direct_runs += 1
            if r.font.name:
                fonts.add(r.font.name)
            size = r.font.size.pt if r.font.size else None
            if reported or size is None:
                continue
            if size < MIN_PT:
                add("ERROR", where, f"{size:g} pt text is below the {MIN_PT} pt floor")
                reported = True
            elif size < BODY_MIN_PT and words > 25:
                add("ERROR", where, f"{size:g} pt running text is below the {BODY_MIN_PT} pt floor")
                reported = True

    for i, p in enumerate(paragraphs, start=1):
        text = p.text.strip()
        where = f"paragraph {i}"
        level = heading_level(p)
        if not text:
            if has_page_break(p):
                empty_run = 0
                nxt = paragraphs[i] if i < len(paragraphs) else None
                if nxt is not None and heading_level(nxt) is not None:
                    add("WARN", where, "manual page break before a heading; use 'page break before' on the style or keep-with-next")
            elif not p._p.findall(".//" + qn("w:drawing")):
                empty_run += 1
                empties += 1
                if empty_run == 2:
                    add("ERROR", where, "two or more empty paragraphs in a row used as spacing; use space before/after")
            else:
                empty_run = 0  # an image paragraph breaks the run
            continue
        empty_run = 0
        words = len(text.split())
        words_total += words
        if PLACEHOLDER_RE.search(text) or FIELD_RE.search(text):
            add("ERROR", where, f"placeholder text: {text[:60]!r}")
        if MARKDOWN_RE.search(text):
            add("ERROR", where, f"leftover Markdown or chat markup: {text[:50]!r}")
        if TELL_CHARS_RE.search(text) or LEAD_SYMBOL_RE.match(text):
            add("WARN", where, "emoji, arrow bullet, warning/check symbol, box-drawing or ≈ character; use words")
        is_list = style_name(p).lower().startswith("list") or p._p.find(".//" + qn("w:numPr")) is not None
        if is_list and not in_list:
            list_groups += 1
        in_list = is_list
        if level is not None:
            if headings == 0 and level > 1:
                add("WARN", where, f"first heading is level {level}; start at Heading 1 (or Title)")
            if level and is_title_case(text):
                add("WARN", where, f"heading in Title Case ({text[:40]!r}); use sentence case")
            max_level = max(max_level, level)
            headings += 1
            if level and last_level and level > last_level + 1:
                add("WARN", where, f"heading level jumps from {last_level} to {level}")
            if level:
                last_level = level
            continue
        if BULLET_RE.match(text) and not style_name(p).lower().startswith("list"):
            add("WARN", where, "typed bullet or number; use a list style")
        runs = [r for r in p.runs if r.text.strip()]
        if runs and words <= 12 and all(r.bold or (r.bold is None and p.style is not None and p.style.font.bold) for r in runs) \
                and not text.endswith((".", ":", ";", ",")):
            nxt = next((q for q in paragraphs[i:] if q.text.strip()), None)
            if nxt is not None and heading_level(nxt) is None:
                fake_headings.append(i)
        elif any(r.bold for r in runs) and not all(r.bold for r in runs):
            bold_inline += sum(1 for r in runs if r.bold)
        body_texts.append(text)
        check_runs(p, where, words)

    # Table cells, headers and footers: placeholders, size floors and fonts (no heading logic).
    def scan_other(root, label):
        for n, p_el in enumerate(root.iter(qn("w:p")), start=1):
            other = Paragraph(p_el, None)
            text = other.text.strip()
            if not text:
                continue
            if PLACEHOLDER_RE.search(text) or FIELD_RE.search(text):
                add("ERROR", f"{label} paragraph {n}", f"placeholder text: {text[:60]!r}")
            check_runs(other, f"{label} paragraph {n}", len(text.split()))

    for t, tbl in enumerate(doc.element.body.findall(qn("w:tbl")), start=1):
        scan_other(tbl, f"table {t}")
    seen = set()
    for section in doc.sections:
        for part_name in ("header", "footer", "first_page_header", "first_page_footer"):
            part = getattr(section, part_name)
            if part.is_linked_to_previous or id(part._element) in seen:
                continue
            seen.add(id(part._element))
            scan_other(part._element, part_name.replace("_", " "))

    if fake_headings:
        level = "ERROR" if len(fake_headings) >= 3 else "WARN"
        add(level, "document", f"{len(fake_headings)} bold body line(s) acting as headings "
            f"(paragraphs {', '.join(map(str, fake_headings[:8]))}); use heading styles")
    if headings == 0 and words_total > 400:
        add("WARN", "document", f"{words_total} words and no heading styles")
    if empties > 6:
        add("WARN", "document", f"{empties} empty paragraphs; spacing belongs in paragraph styles")
    if max_level > 3:
        add("WARN", "document", f"heading level {max_level} used; three levels at most, two is better")
    body = "\n".join(body_texts)
    typewriter = {
        "straight quotes": len(STRAIGHT_QUOTE_RE.findall(body)),
        "'--' instead of a dash": body.count("--"),
        "'...' instead of an ellipsis": body.count("..."),
        "double spaces": body.count("  "),
    }
    found = {k: v for k, v in typewriter.items() if v}
    if found:
        add("WARN", "document", "typewriter habits: " + ", ".join(f"{v} {k}" for k, v in found.items()))
    if words_total >= 300:
        per10k = 10000 / words_total
        counts = {
            "bold phrases in body text": bold_inline,
            "bulleted lists": list_groups,
            "em dashes": body.count("—"),
            "groups of three": len(TRIPLET_RE.findall(body)),
        }
        for name, count in counts.items():
            rate = count * per10k
            if count >= 3 and rate > BUDGETS[name]:  # a rate from one or two hits in a short document is noise
                add("WARN", "document", f"{count} {name} in {words_total} words ({rate:.0f} per 10,000; "
                    f"human writing averages far fewer); cut most of them")
    for m in NOT_JUST_RE.finditer(body):
        add("WARN", "document", f"formula phrasing: {m.group(0)!r}")
    if runs_total >= 20 and direct_runs / runs_total > 0.5:
        add("WARN", "document", f"{direct_runs} of {runs_total} runs carry direct font formatting; define styles instead")

    for t, table in enumerate(doc.tables, start=1):
        where = f"table {t}"
        table_style = table.style.name if table.style is not None else ""
        if table_style == "Table Grid":
            add("WARN", where, "'Table Grid' draws every border; use light horizontal rules")
        if len(table.rows) > 1:
            trpr = table.rows[0]._tr.trPr
            if trpr is None or trpr.find(qn("w:tblHeader")) is None:
                add("WARN", where, "header row does not repeat on new pages (w:tblHeader)")

    pictures = [d for d in doc.element.body.iter(qn("wp:docPr"))
                if d.getparent().find(".//" + qn("pic:pic")) is not None]
    for n, doc_pr in enumerate(pictures, start=1):
        if not (doc_pr.get("descr") or "").strip():
            add("WARN", f"image {n}", "no alt text")

    families = {family(f) for f in fonts}
    if len(families) > 2:
        add("WARN", "document", f"{len(families)} font families ({', '.join(sorted(fonts))}); use two at most")

    return {
        "file": path,
        "paragraphs": len(paragraphs),
        "words": words_total,
        "headings": headings,
        "fonts": sorted(fonts),
        "errors": sum(f["level"] == "ERROR" for f in findings),
        "warnings": sum(f["level"] == "WARN" for f in findings),
        "findings": findings,
    }


def main():
    ap = argparse.ArgumentParser(description="Design lint for a .docx file")
    ap.add_argument("docx")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    try:
        report = lint(args.docx)
    except Exception as exc:  # unreadable or not a docx
        print(f"cannot read {args.docx}: {exc}", file=sys.stderr)
        sys.exit(2)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        for f in report["findings"]:
            print(f"{f['level']:5} {f['where']}: {f['message']}")
        print(f"\n{report['paragraphs']} paragraphs, {report['words']} words, {report['headings']} headings, "
              f"{report['errors']} errors, {report['warnings']} warnings. "
              f"Fonts: {', '.join(report['fonts']) or 'theme defaults'}")
    sys.exit(1 if report["errors"] else 0)


if __name__ == "__main__":
    main()
