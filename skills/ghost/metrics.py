#!/usr/bin/env python3
"""ghost metrics, v3.4. Called by verify.sh; stdlib only, Python 3.6+.

verify.sh hands this script text it has already filtered (fenced code, inline code,
URLs, and labeled Before:/After: lines removed), so both tools scan the same words.

Checks:
  M1 opener repeat      same first two words in 3 of any 5 sentences (list items skipped)
  M2 no contractions    email or message with 0 contractions and 2+ full forms (I am, do not)
  M3 voice drift        --voice: sentence length or short-sentence share moved away from the user's draft
  M4 fact dropped       --voice: a name, number, or number word from the user's draft is gone
  M5 kept from source   rewrite mode: most sentences are copies of the Claude draft being rewritten
                        (fails under --strict; only warns with --keep; skipped when --shorter's
                        60 percent target is met)
  L1 over limit         --max-words / --max-chars
  L4 long message       kind message, no --max-words, no --voice: more than MESSAGE_WORDS words
                        (fails under --strict)
  L2 not short enough   --shorter: output keeps more than 60 percent of the source words
                        (cut mode rewrites and "shorter" redos)
  L3 got longer         --not-longer: output has more words than the source
Facts added (names, numbers, number words not in the source) are listed as info for the
user to veto. They never fail on their own because the user may have given them in chat.

Last line is machine-readable for verify.sh:  METRICS A=<n> B=<n> FAIL=<n>
"""

import argparse
import difflib
import re
import sys

TITLE_ABBR = {"mr", "mrs", "ms", "dr", "prof", "st", "jr", "sr"}
OTHER_ABBR = {"e.g", "i.e", "etc", "vs", "approx", "no", "fig", "inc", "ltd", "co", "a.m", "p.m", "u.s"}

CONTRACTION = re.compile(
    r"\b(?:i'm|i've|i'll|i'd|(?:you|we|they)'(?:re|ve|ll|d)|"
    r"(?:he|she|it|that|there|here|what|who|where|how)'s|let's|won't|can't|"
    r"(?:is|are|was|were|do|does|did|could|would|should|have|has|had|must|need)n't)\b"
)
FULL_FORM = re.compile(
    r"\b(?:i am|you are|we are|they are|it is|that is|there is|i will|we will|you will|"
    r"they will|i would|we would|do not|does not|did not|is not|are not|was not|were not|"
    r"cannot|can not|could not|would not|should not|will not|have not|has not|had not)\b"
)
NUMBER_WORDS = set(
    "zero two three four five six seven eight nine ten eleven twelve thirteen fourteen "
    "fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy "
    "eighty ninety hundred thousand million billion first second third fourth fifth sixth "
    "seventh eighth ninth tenth dozen".split()
)
# Capitalized mid-sentence words that are not facts.
NOT_NAMES = {"i", "i'm", "i've", "i'll", "i'd", "ok", "okay", "tl", "dr"}

FOUR_SPACE = "    "
# A chat or group message past this many words reads as an email (one heads-up went
# out at 157 words; the version that was kept had 62). Override per piece with --max-words.
MESSAGE_WORDS = 100


def norm_quotes(text):
    return text.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')


def split_sentences(s):
    """Split one paragraph into sentences. Boundary = . ! ? then space, before a capital,
    a digit, an opening quote or bracket, or a lowercase 'i' used as a pronoun."""
    parts, start = [], 0
    for m in re.finditer(r"[.!?]+[\"')\]*]*(\s+|$)", s):
        end = m.end()
        before = s[start:m.start()]
        w = re.search(r"([A-Za-z.]+)$", before)
        tok = w.group(1).lower().rstrip(".") if w else ""
        rest = s[end:]
        if m.group(0).startswith("."):
            if tok in TITLE_ABBR:
                continue
            if tok in OTHER_ABBR and rest[:1] and not rest[:1].isupper():
                continue
        if rest:
            first = re.match(r"\S+", rest)
            word = first.group(0) if first else ""
            ok = word[:1].isupper() or word[:1].isdigit() or word[:1] in "\"'([" or word == "i" or word.startswith("i'")
            if not ok:
                continue
        parts.append(s[start:end].strip())
        start = end
    if start < len(s):
        parts.append(s[start:].strip())
    return [p for p in parts if p]


def units(text):
    """Return (unit, kind) pairs, kind in p / item / head. Paragraphs split on blank lines;
    list items and headings are their own units; other lines in a paragraph are joined."""
    out = []
    for para in re.split(r"\n\s*\n", text):
        buf = []
        for line in para.split("\n"):
            raw = line.strip()
            if not raw:
                continue
            item = re.match(r"^([-*+]\s+|\d+[.)]\s+)", raw)
            head = re.match(r"^#{1,6}\s+", raw)
            body = re.sub(r"^(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)", "", raw)
            if item or head:
                if buf:
                    out.extend((x, "p") for x in split_sentences(" ".join(buf)))
                    buf = []
                out.extend((x, "item" if item else "head") for x in split_sentences(body))
            else:
                buf.append(body)
        if buf:
            out.extend((x, "p") for x in split_sentences(" ".join(buf)))
    return out


def words(text):
    return re.findall(r"[A-Za-z0-9]+(?:'[A-Za-z]+)*", text)


def is_sentence(u):
    return bool(re.search(r"[.!?][\"')\]*]*$", u)) and len(words(u)) >= 2


class Stats(object):
    def __init__(self, text):
        self.text = norm_quotes(text)
        self.units = units(self.text)
        self.sentences = [u for u, k in self.units if is_sentence(u) and k != "head"]
        self.prose = [u for u, k in self.units if is_sentence(u) and k == "p"]
        self.words = len(words(self.text))
        lens = [len(words(s)) for s in self.sentences]
        self.avg = (sum(lens) / float(len(lens))) if lens else 0.0
        self.short = (sum(1 for n in lens if n < 10) / float(len(lens))) if lens else 0.0
        low = self.text.lower()
        self.contractions = len(CONTRACTION.findall(low))
        self.full_forms = FULL_FORM.findall(low)

    def line(self):
        return "words %d, sentences %d, avg %.1f words, under 10 words %d%%, contractions %d, full forms %d" % (
            self.words, len(self.sentences), self.avg, round(self.short * 100), self.contractions, len(self.full_forms))


def tokens(s):
    return re.findall(r"[a-z0-9']+", norm_quotes(s).lower())


def opener(s):
    t = tokens(s)
    return " ".join(t[:2]) if len(t) >= 2 else None


def flat(text):
    """Lowercase, apostrophes dropped, whitespace squeezed: for fact presence checks."""
    t = norm_quotes(text).lower().replace("'", "")
    return " " + re.sub(r"\s+", " ", t) + " "


CONNECT = {"and", "of", "&", "for", "the", "de"}


def clean_tok(t):
    t = t.strip("'")
    if t.lower().endswith("'s"):
        t = t[:-2]
    return t


def is_cap(t):
    return bool(t) and t[:1].isupper() and t.lower() not in NOT_NAMES


def name_runs(stats):
    """Capitalized runs ("Acme Support", "Data and Analysis").
    Returns (mid, start): runs found mid-sentence, runs that open a sentence."""
    mid, start = [], []
    for u, k in stats.units:
        if k == "head":
            continue
        # Runs never cross punctuation, so "Best,\nLeo" stays two words.
        for ci, chunk in enumerate(re.split(r"[,;:()\[\]\"!?.]", u)):
            toks = [clean_tok(t) for t in re.findall(r"[A-Za-z][A-Za-z'&]*", chunk)]
            i = 0
            while i < len(toks):
                if not is_cap(toks[i]):
                    i += 1
                    continue
                run, j = [toks[i]], i + 1
                while j < len(toks):
                    if is_cap(toks[j]):
                        run.append(toks[j])
                        j += 1
                    elif toks[j].lower() in CONNECT and j + 1 < len(toks) and is_cap(toks[j + 1]):
                        run.append(toks[j])
                        j += 1
                    else:
                        break
                (start if (ci == 0 and i == 0) else mid).append(" ".join(run))
                i = j
    return mid, start


def facts(stats, seen_mid):
    t = stats.text
    # Standalone numbers only: "4" inside "GPT-4o" is part of a name, not a number fact.
    nums = {n.rstrip(",.") for n in re.findall(r"(?<![A-Za-z0-9.])\$?\d[\d,]*(?:\.\d+)?%?(?=s?(?![A-Za-z0-9]))", t) if n.rstrip(",.")}
    numw = {w.lower() for w in words(t) if w.lower() in NUMBER_WORDS}
    mid, start = name_runs(stats)
    names = set(mid)
    for r in start:
        if len(r.split()) > 1 or r in seen_mid or (len(r) >= 2 and r.isupper()):
            names.add(r)
    quoted = set(re.findall(r'"([^"]{2,60})"', t))
    return nums | numw | names | quoted


def present(item, flat_text):
    key = flat(item).strip()
    if not key:
        return True
    pat = r"(?<![a-z0-9])" + re.escape(key) + r"s?(?![a-z0-9])"
    return re.search(pat, flat_text) is not None


def fact_diff(src, out):
    seen_mid = set()
    for st in (src, out):
        for r in name_runs(st)[0]:
            seen_mid.update(r.split())
    s_f, o_f = facts(src, seen_mid), facts(out, seen_mid)
    fs, fo = flat(src.text), flat(out.text)
    added = sorted({x for x in o_f if not present(x, fs)}, key=str.lower)
    dropped = sorted({x for x in s_f if not present(x, fo)}, key=str.lower)
    return added, dropped


def classify(src, out):
    """Label each output sentence kept / edited / new against the source sentences."""
    s_toks = [tokens(s) for s in src.sentences]
    result = []
    for s in out.sentences:
        t = tokens(s)
        best = 0.0
        for st in s_toks:
            r = difflib.SequenceMatcher(None, t, st, autojunk=False).ratio()
            if r > best:
                best = r
        label = "kept" if best >= 0.9 else "edited" if best >= 0.5 else "new"
        result.append((s, label, best))
    return result


def opener_repeats(stats, labels=None):
    """Return [(opener, [sentence numbers])] where one opener starts 3 of any 5 prose sentences.
    With labels (voice mode), skip repeats made only of sentences kept from the user's draft."""
    sents = stats.prose
    ops = [opener(s) for s in sents]
    found = {}
    for i in range(len(sents)):
        window = range(i, min(i + 5, len(sents)))
        counts = {}
        for j in window:
            if ops[j]:
                counts.setdefault(ops[j], []).append(j)
        for op, idx in counts.items():
            if len(idx) >= 3:
                found.setdefault(op, set()).update(idx)
    out = []
    for op, idx in sorted(found.items()):
        idx = sorted(idx)
        if labels is not None and all(labels.get(sents[j]) == "kept" for j in idx):
            continue
        out.append((op, [j + 1 for j in idx]))
    return out


def clip(s, n=110):
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= n else s[: n - 3] + "..."


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="filtered output text")
    ap.add_argument("--raw", help="raw output file, for --max-chars")
    ap.add_argument("--source", help="filtered source text")
    ap.add_argument("--voice", action="store_true", help="source is the user's own draft")
    ap.add_argument("--kind", default="doc")
    ap.add_argument("--formal", action="store_true", help="formal register asked for: skip M2")
    ap.add_argument("--shorter", action="store_true")
    ap.add_argument("--not-longer", dest="not_longer", action="store_true")
    ap.add_argument("--keep", action="store_true", help="keep mode (reference doc, timed script): M5 only warns")
    ap.add_argument("--max-words", dest="max_words", type=int)
    ap.add_argument("--max-chars", dest="max_chars", type=int)
    a = ap.parse_args()

    with open(a.out, encoding="utf-8") as fh:
        out = Stats(fh.read())
    src = None
    if a.source:
        with open(a.source, encoding="utf-8") as fh:
            src = Stats(fh.read())

    na = nb = nfail = 0
    sent_as_person = a.kind in ("email", "message", "personal")

    print("-- metrics (kind: %s)" % a.kind)
    print("  " + out.line())

    labels = None
    classified = None
    if src is not None:
        classified = classify(src, out)
        labels = {s: lab for s, lab, r in classified}

    for op, idx in opener_repeats(out, labels if a.voice else None):
        sev = "A" if sent_as_person else "B"
        print('  [M1 opener repeat] "%s" opens sentences %s; vary the openers or merge them' % (op, ", ".join(map(str, idx))))
        if sev == "A":
            na += 1
        else:
            nb += 1

    if a.kind in ("email", "message") and not a.formal and out.words >= 30 and out.contractions == 0 and len(out.full_forms) >= 2:
        print("  [M2 no contractions] 0 contractions and %d full forms (%s); use I'm, don't, it's" % (
            len(out.full_forms), ", ".join(sorted(set(out.full_forms)))))
        na += 1

    if a.max_words is not None and out.words > a.max_words:
        print("  [L1 over limit] %d words, limit %d" % (out.words, a.max_words))
        nfail += 1
    elif a.max_words is None and a.kind == "message" and not a.voice and out.words > MESSAGE_WORDS:
        print("  [L4 long message] %d words; a chat or group message keeps the asks and drops the detail (about %d words), or pass --max-words N" % (
            out.words, MESSAGE_WORDS))
        na += 1
    if a.max_chars is not None:
        raw_text = ""
        if a.raw:
            with open(a.raw, encoding="utf-8") as fh:
                raw_text = fh.read().strip()
        n = len(raw_text)
        if n > a.max_chars:
            print("  [L1 over limit] %d characters, limit %d" % (n, a.max_chars))
            nfail += 1
        else:
            print("  %d characters, limit %d" % (n, a.max_chars))

    if src is not None:
        mode = "voice" if a.voice else "rewrite"
        print("-- source diff (%s mode)" % mode)
        print("  source: " + src.line())
        ratio = (out.words / float(src.words)) if src.words else 0.0
        print("  length: %d -> %d words (%+d%%)" % (src.words, out.words, round((ratio - 1) * 100)))
        kept = sum(1 for s, lab, r in classified if lab == "kept")
        edited = sum(1 for s, lab, r in classified if lab == "edited")
        new = [s for s, lab, r in classified if lab == "new"]
        print("  sentences: %d kept, %d edited, %d new" % (kept, edited, len(new)))
        for s in new[:8]:
            print('    new: "%s"' % clip(s))

        if a.shorter and ratio > 0.6:
            print("  [L2 not short enough] kept %d%% of the words; cut mode and shorter redos keep 60%% or less: name the point and cut to it" % round(ratio * 100))
            nfail += 1
        if a.not_longer and out.words > src.words:
            print("  [L3 got longer] %d -> %d words; a casual or simpler pass can't add length" % (src.words, out.words))
            nfail += 1

        if a.voice:
            if len(src.sentences) >= 4 and len(out.sentences) >= 4 and src.avg > 0:
                d_avg = (out.avg - src.avg) / src.avg
                d_short = out.short - src.short
                if abs(d_avg) > 0.25 or abs(d_short) > 0.10:
                    print("  [M3 voice drift] avg sentence %.1f -> %.1f words, under 10 words %d%% -> %d%%; keep their sentences" % (
                        src.avg, out.avg, round(src.short * 100), round(out.short * 100)))
                    na += 1
        # A cut that already meets the 60 percent target isn't a light pass, even when the
        # sentences that survive are unchanged ("shorter" may cut whole sentences).
        elif (len(out.sentences) >= 4 and kept / float(len(out.sentences)) > 0.5
              and not (a.shorter and ratio <= 0.6)):
            print("  [M5 kept from source] %d of %d sentences unchanged; on Claude-written text that's a light pass, rewrite around the point" % (
                kept, len(out.sentences)))
            if a.keep:
                nb += 1
            else:
                na += 1

        added, dropped = fact_diff(src, out)
        if added:
            print("  facts added (tell the user in one line so they can veto): %s" % ", ".join(added))
        if dropped:
            if a.voice and not a.shorter:
                print("  [M4 fact dropped] %s; keep the user's facts unless they asked to cut" % ", ".join(dropped))
                na += 1
            else:
                print("  facts dropped (confirm each cut was meant): %s" % ", ".join(dropped))

    print("METRICS A=%d B=%d FAIL=%d" % (na, nb, nfail))
    return 0


if __name__ == "__main__":
    sys.exit(main())
