"""Check a speaker-script page before it ships.

Usage:
  python check_page.py page.html [--source script.md] [--guide-out guide.md] [--say-out say.md]

Checks the page's structure (the <style> block exactly as in template.html, title, legend,
Before and After sections, a time pill and an h2 in every section, a label over every block,
unique ids, jump links that land, no em or en dashes). With --source, every Say block must
appear word for word in the source script: spoken lines borrowed from a group script stay
exactly as the group wrote them. With --guide-out, writes the guidance text (everything
except Say and Type blocks) to a file for the ghost check:
bash ~/.claude/skills/ghost/verify.sh --strict guide.md. With --say-out, writes the Say
blocks to a file, so new spoken lines get the same check.

Exit code 1 when anything fails, with one line per problem.
"""

import argparse
import html
import re
import sys
from pathlib import Path

def cls(*names):
    """Regex for a class attribute holding one of these class names, alongside any others."""
    return r'class="(?:[^"]* )?(?:' + "|".join(names) + r')(?: [^"]*)?"'


def div(*names):
    """Regex for an opening <div> with one of these classes, whatever its other attributes."""
    return r"<div\b[^>]*\b" + cls(*names) + r"[^>]*>"


BLOCK = re.compile(div("say", "do", "cmd", "cue", "warn"))
TEMPLATE = Path(__file__).resolve().parent.parent / "template.html"


def style_block(page):
    """The page's <style> contents, skipping any <style> named inside a comment."""
    found = re.search(r"<style\b[^>]*>(.*?)</style>", re.sub(r"<!--.*?-->", "", page, flags=re.S), re.S)
    return found.group(1) if found else None


def words(fragment):
    return html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split()


def visible(page):
    return re.sub(r"<style>.*?</style>|<!--.*?-->", "", page, flags=re.S)


def say_blocks(page):
    return [" ".join(words(m)) for m in re.findall(div("say") + "(.*?)</div>", visible(page), re.S)]


def source_words(src):
    """A script as one run of words: blockquote marks, speaker tags (**the user:**) and emphasis dropped."""
    text = re.sub(r"^[ \t]*>[ \t]?", "", src, flags=re.M)
    text = re.sub(r"\*\*[^*\n]+:\*\*", " ", text)
    text = re.sub(r"(?<!\w)[*_]+|[*_]+(?!\w)", " ", text)
    return " ".join(text.split())


def problems(page, source=None):
    found = []
    body = visible(page)
    if style_block(page) != style_block(TEMPLATE.read_text(encoding="utf-8")):
        found.append("the <style> block differs from template.html, which holds the look")
    if not re.search(r"<title>[^<\[]+</title>", body):
        found.append("no <title> (or it still has a [placeholder])")
    if not re.search(cls("legend"), body):
        found.append("no legend")
    if not re.search(r'<section\b[^>]*\bid="before', body):
        found.append('no Before section (<section id="before">)')
    if not re.search(r'<section\b[^>]*\bid="after', body):
        found.append('no After section (<section id="after...">)')
    for i, sec in enumerate(re.findall(r"<section\b.*?</section>", body, re.S), 1):
        head = re.search(r"<h2\b[^>]*>(.*?)</h2>", sec, re.S)
        name = " ".join(words(head.group(1))) if head else f"section {i}"
        if not head:
            found.append(f"{name}: no <h2>")
        if not re.search(cls("time"), sec):
            found.append(f"{name}: no time pill")
        blocks, labels = len(BLOCK.findall(sec)), len(re.findall(cls("label"), sec))
        if blocks != labels:
            found.append(f"{name}: {blocks} blocks but {labels} labels (each block gets one label above it)")
    ids = re.findall(r'(?<![\w-])id="([^"]+)"', body)
    for dup in sorted({i for i in ids if ids.count(i) > 1}):
        found.append(f'id "{dup}" is used more than once')
    for target in re.findall(r'href="#([^"]+)"', body):
        if target not in ids:
            found.append(f'jump link #{target} has no matching id')
    for ch, name in (("—", "em dash"), ("–", "en dash")):
        if ch in html.unescape(body):
            found.append(f"page text has an {name}")
    if source is not None:
        script = source_words(source)
        for line in say_blocks(page):
            if f" {line} " not in f" {script} ":  # whole words only: "is our project" isn't in "this is our projects"
                found.append(f'Say block not word for word in the source: "{line[:70]}"')
    return found


def guide_text(page):
    rest = re.sub(div("say", "cmd") + ".*?</div>", "", visible(page), flags=re.S)
    pieces = re.split(r"</(?:div|li|p|h1|h2|td|th|span|label)>", rest)
    return "\n\n".join(" ".join(words(p)) for p in pieces if words(p)) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("page")
    ap.add_argument("--source", help="script the spoken lines were copied from")
    ap.add_argument("--guide-out", help="write the guidance text here for the ghost check")
    ap.add_argument("--say-out", help="write the spoken lines here for the ghost check")
    a = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")  # a Windows pipe is cp1252: report odd characters, don't crash on them
    page = Path(a.page).read_text(encoding="utf-8")
    source = Path(a.source).read_text(encoding="utf-8") if a.source else None
    if a.guide_out:
        Path(a.guide_out).write_text(guide_text(page), encoding="utf-8")
    if a.say_out:
        Path(a.say_out).write_text("\n\n".join(say_blocks(page)) + "\n", encoding="utf-8")
    found = problems(page, source)
    says = len(say_blocks(page))
    for p in found:
        print("FAIL:", p)
    print(f"{says} Say blocks; {len(found)} problem(s)" + (" (lines checked against the source)" if source is not None else ""))
    sys.exit(1 if found else 0)


if __name__ == "__main__":
    main()
