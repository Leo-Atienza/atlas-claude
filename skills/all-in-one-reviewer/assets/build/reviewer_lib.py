"""
reviewer_lib.py: helpers for writing the Review text and the Quiz bank of an all-in-one reviewer.

Import it from your course file:  from reviewer_lib import *

Review helpers (return HTML strings):
  part(pid, num, title, src, lede, body)   one topic's review section
  keep(*items)        lead-in + figure/table/code kept together (print never splits them)
  lead(text)          the sentence that introduces a figure, ends with ':'
  figs(*figures)      a row of figures
  pgrid(rows, cap, marks, cls)   a small cell grid; None = empty cell; marks {(r,c): 'new'|'hl'|'blk'|'empty'}
  table(headers, rows, cls)      a data table (cells are HTML)
  code(src) / rcode(src)         a code block (rcode fails on lines over 80 chars, so print never wraps them)
  qa(pairs)           "Quiz-ready answers": (if the exam asks, write) rows -> becomes a flashcard deck
  watch(items)        "Watch out": the mistakes that cost marks
  model(mid, title, prompt, paras, hits, extra)   one model answer for an essay-style question
  vis(kind, **attrs)  a widget placeholder <div class="vis" data-vis=kind data-...>
  e(s), n(x), lst(xs), shape(t), md(s)   escaping and small formatters

Quiz bank:
  Bank(pid, num, title, src) with .mcq .tf .multi .fill .match .list2 .explain, .qs is the list of questions.
  Each MCQ lists the right answer first (a=0); the page shuffles options. See references/question-formats.md.

Page assembly (used by build.py; also usable directly):
  deckify(html, pid)  turns the Quiz-ready table into a flashcard deck + hidden table; returns (html, rows)
  headings(html)      every h2/h3 text in an HTML fragment
  insert_at(html, anchor, snippet, where='before')   insert next to a unique anchor (asserts it is unique)
"""
import html as _html
import json
import re

try:
    from bs4 import BeautifulSoup
except ImportError:  # pragma: no cover
    BeautifulSoup = None

__all__ = ['e', 'n', 'lst', 'shape', 'md', 'part', 'keep', 'lead', 'figs', 'pgrid', 'marks_where', 'table', 'code', 'rcode',
           'qa', 'watch', 'model', 'vis', 'grid', 'qfigs', 'qcode', 'Bank', 'deckify', 'headings', 'insert_at']


# ------------------------------------------------------------------ formatting
def e(s):
    """HTML-escape."""
    return _html.escape(str(s), quote=False)


def n(x):
    """1234567 -> 1,234,567"""
    return f'{x:,}'


def lst(xs):
    """[1, 2, 3] -> [1, 2, 3] as text, floats trimmed."""
    return '[' + ', '.join(f'{v:g}' if isinstance(v, float) else str(v) for v in xs) + ']'


def shape(t):
    """(480, 640, 3) -> (480, 640, 3) as text."""
    return '(' + ', '.join(str(v) for v in t) + ')'


def md(s):
    """Tiny markup for quiz text: `code` -> <code>, **bold** -> <strong>; everything else escaped."""
    s = _html.escape(str(s), quote=False)
    s = re.sub(r'`([^`]+)`', r'<code>\1</code>', s)
    s = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', s)
    return s


# ------------------------------------------------------------------ review text
def part(pid, num, title, src, lede, body, note=''):
    """One topic's review. The h2 is visually hidden on the page (the tab header shows the title) but anchors refs."""
    nt = f'<p class="note8">{note}</p>' if note else ''
    head = f'Part {num}. {title}' if num else title
    return (f'<section class="rv part" id="{pid}"><h2>{head}</h2>'
            f'<p class="src">From {src}</p>{nt}<p class="lede">{lede}</p>{body}</section>')


def keep(*items):
    """Lead-in plus figure (or table, or code): print never splits them across pages."""
    return '<div class="keep">' + ''.join(items) + '</div>'


def lead(text):
    return f'<p class="lead">{text}</p>'


def figs(*items):
    return '<div class="grids">' + ''.join(items) + '</div>'


def pgrid(rows, cap='', marks=None, cls=''):
    """Pixel/cell grid. None draws an empty cell; marks maps (row, col) to new, hl, blk, or empty."""
    marks = marks or {}
    trs = []
    for i, r in enumerate(rows):
        tds = []
        for j, v in enumerate(r):
            c = marks.get((i, j), 'empty' if v is None else '')
            tds.append(f'<td class="{c}">{"" if v is None else v}</td>')
        trs.append('<tr>' + ''.join(tds) + '</tr>')
    c = f'<figcaption>{cap}</figcaption>' if cap else ''
    return f'<figure class="gridfig {cls}"><table class="grid"><tbody>{"".join(trs)}</tbody></table>{c}</figure>'


def marks_where(rows, test, cls):
    return {(i, j): cls for i, r in enumerate(rows) for j, v in enumerate(r) if test(i, j, v)}


def table(headers, rows, cls=''):
    """Data table. Cells are HTML (escape them yourself with e() if they come from data)."""
    th = ''.join(f'<th>{h}</th>' for h in headers)
    trs = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<div class="tbl"><table class="{cls}"><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div>'


def code(src):
    """Code block. A trailing '# comment' on a line is dimmed."""
    out = []
    for ln in src.strip('\n').split('\n'):
        m = re.match(r'^(.*?)(\s+#.*)$', ln)
        if m and not ln.lstrip().startswith('#'):
            out.append(e(m.group(1)) + f'<span class="cm">{e(m.group(2))}</span>')
        elif ln.lstrip().startswith('#'):
            out.append(f'<span class="cm">{e(ln)}</span>')
        else:
            out.append(e(ln))
    return '<pre><code>' + '\n'.join(out) + '</code></pre>'


def rcode(src):
    """code() with a width check: lines past 80 characters wrap mid-comment in print and on phones."""
    wide = [ln for ln in src.strip('\n').split('\n') if len(ln) > 80]
    assert not wide, f'code line over 80 characters: {wide[0]!r}'
    return code(src)


def qa(pairs):
    """'Quiz-ready answers' table. build.py turns it into a flashcard deck (the table stays one click away)."""
    rows = ''.join(f'<tr><td>{q}</td><td>{a}</td></tr>' for q, a in pairs)
    return ('<h3>Quiz-ready answers</h3><div class="tbl"><table class="qa"><thead><tr><th>If the exam asks</th>'
            f'<th>Write</th></tr></thead><tbody>{rows}</tbody></table></div>')


def watch(items):
    lis = ''.join(f'<li>{t}</li>' for t in items)
    return f'<h3>Watch out</h3><ul class="watch">{lis}</ul>'


def model(mid, title, prompt, paras, hits, extra=''):
    """A model answer: the prompt as the exam would word it, 2-3 paragraphs, and the points a marker looks for."""
    body = ''.join(f'<p>{x}</p>' for x in paras)
    return (f'<div class="ma" id="{mid}"><h3>{title}</h3><p class="prompt">If they ask: {prompt}</p>'
            f'{body}{extra}<p class="hits"><strong>Points to hit:</strong> {hits}</p></div>')


def vis(kind, **kw):
    """Placeholder for an interactive widget. widgets.js fills it in; the data-* attributes are read there.
    Nothing in the text may depend on it, so the review still reads correctly with scripts off."""
    attrs = ' '.join(f'data-{k}="{e(str(v))}"' for k, v in kw.items())
    return f'<div class="vis" data-vis="{kind}" {attrs}></div>'


# ------------------------------------------------------------------ quiz figures
def grid(rows, cap='', hl=(), ring=(), cls=''):
    """Small number grid for a question. hl: cells to highlight, ring: cells to outline, as (r, c)."""
    out = [f'<figure class="qf {cls}"><table class="g"><tbody>']
    for r, row in enumerate(rows):
        cells = []
        for c, v in enumerate(row):
            k = []
            if (r, c) in hl:
                k.append('hl')
            if (r, c) in ring:
                k.append('ring')
            a = f' class="{" ".join(k)}"' if k else ''
            cells.append(f'<td{a}>{e(v)}</td>')
        out.append('<tr>' + ''.join(cells) + '</tr>')
    out.append('</tbody></table>')
    if cap:
        out.append(f'<figcaption>{md(cap)}</figcaption>')
    out.append('</figure>')
    return ''.join(out)


def qfigs(*items):
    return '<div class="qfigs">' + ''.join(items) + '</div>'


def qcode(src):
    src = src.strip('\n')
    assert all(len(l) <= 64 for l in src.split('\n')), 'quiz code lines must stay short for phones'
    return f'<pre class="qc">{e(src)}</pre>'


# ------------------------------------------------------------------ quiz bank
ALL_ABOVE = re.compile(r'^(All|None) of the above', re.I)


class Bank:
    """Question builders for one topic. ids are pid-01, pid-02, ... in insertion order."""

    def __init__(self, pid, num=None, title='', src=''):
        self.pid, self.num, self.title, self.src = pid, num, title, src
        self.qs = []

    def _add(self, t, q, why, ref, fig='', **kw):
        d = dict(id=f'{self.pid}-{len(self.qs) + 1:02d}', t=t, q=md(q), why=md(why), ref=ref, fig=fig)
        d.update(kw)
        self.qs.append(d)
        return d

    def mcq(self, q, opts, why, ref, fig='', a=0):
        """opts[a] is the right answer (default: the first). 'All/None of the above' as the last option stays last."""
        assert len(opts) == len(set(opts)) and len(opts) >= 3, opts
        lock = 1 if ALL_ABOVE.match(opts[-1]) else 0
        return self._add('mcq', q, why, ref, fig, o=[md(x) for x in opts], a=a, lock=lock)

    def tf(self, q, truth, why, ref, fig=''):
        return self._add('tf', q, why, ref, fig, o=['True', 'False'], a=0 if truth else 1)

    def multi(self, q, opts, right, why, ref, fig=''):
        """right: indexes of the true options. Vary how many are true across questions (2, 3 or 4 of 5)."""
        assert len(opts) == len(set(opts)) and right and max(right) < len(opts) and len(right) >= 2
        return self._add('multi', q, why, ref, fig, o=[md(x) for x in opts], a=sorted(right))

    def fill(self, q, accept, why, ref, fig='', show=None):
        """accept: every form that should count (case, brackets, spaces, trailing period and listed prefixes are ignored)."""
        accept = [str(x) for x in accept]
        return self._add('fill', q, why, ref, fig, acc=accept, show=md(show or accept[0]))

    def match(self, q, pairs, why, ref):
        """pairs: [(left, right), ...], 3 to 8 of them; both columns must be unique and each pairing unambiguous."""
        lefts = [p[0] for p in pairs]
        rights = [p[1] for p in pairs]
        assert 3 <= len(pairs) <= 8 and len(set(lefts)) == len(lefts) and len(set(rights)) == len(rights)
        return self._add('match', q, why, ref, '', L=[md(x) for x in lefts], R=[md(x) for x in rights])

    def list2(self, q, items, why, ref, fig=''):
        """items: [(label, regex), ...]; a learner's answer counts for the first item whose regex matches it."""
        for label, rx in items:
            re.compile(rx, re.I)
            assert re.search(rx, label, re.I), f'label {label!r} does not match its own pattern {rx!r}'
        return self._add('list2', q, why, ref, fig, items=[[md(l), rx] for l, rx in items])

    def explain(self, q, model, points, ref, fig=''):
        """model: paragraphs; points: the checklist the learner ticks after comparing."""
        assert len(points) >= 2
        return self._add('explain', q, '', ref, fig, model=[md(p) for p in model], pts=[md(p) for p in points])

    def data(self):
        return dict(id=self.pid, num=self.num, title=self.title, src=self.src, qs=self.qs)


# ------------------------------------------------------------------ page assembly
def _soup(html):
    assert BeautifulSoup, 'pip install beautifulsoup4'
    return BeautifulSoup(html, 'html.parser')


def deckify(html, pid):
    """Turn the 'Quiz-ready answers' table into a flashcard deck (the table stays available as a toggle)."""
    soup = _soup(html)
    tbl = soup.select_one('table.qa')
    if not tbl:
        return html, []
    rows = [[''.join(str(x) for x in tr.find_all('td')[0].contents), ''.join(str(x) for x in tr.find_all('td')[1].contents)]
            for tr in tbl.select('tbody tr')]
    assert rows, f'{pid}: empty quiz-ready table'
    wrap = tbl.find_parent('div', class_='tbl')
    deck = soup.new_tag('div', attrs={'class': 'qa-deck', 'data-deck': pid})
    deck.append(_soup(
        '<div class="fc-tools"><button class="btn mini" data-fc-mode="cards">Cards</button>'
        '<button class="btn mini" data-fc-mode="table">Table</button>'
        '<button class="btn mini" data-fc-mode="shuffle">Shuffle</button>'
        '<button class="btn mini" data-fc-mode="reset">Reset marks</button></div>'
        '<div class="fc-box"></div>'))
    wrap.replace_with(deck)
    wrap['class'] = ['tbl', 'qa-table']
    deck.append(wrap)
    s = soup.new_tag('script', attrs={'type': 'application/json'})
    s.string = json.dumps(rows, ensure_ascii=False).replace('</', '<\\/')
    deck.append(s)
    return str(soup), rows


def headings(html):
    soup = _soup(html)
    return [h.get_text(' ', strip=True) for h in soup.find_all(['h2', 'h3'])]


def insert_at(html, anchor, snippet, where='before'):
    """Insert snippet next to anchor, which must appear exactly once (so a widget never lands in the wrong place)."""
    assert html.count(anchor) == 1, f'anchor not found exactly once: {anchor!r} ({html.count(anchor)})'
    return html.replace(anchor, snippet + anchor if where == 'before' else anchor + snippet)
