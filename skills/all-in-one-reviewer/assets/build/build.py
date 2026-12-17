#!/usr/bin/env python3
"""
build.py: assemble an all-in-one reviewer page (tabs per topic, each with Review + Quiz) from a course file.

  python3 build.py path/to/course.py [--out DIR]

The course file is a Python module (see templates/course_template.py) that defines:
  META     page settings: key, title, brand, exam, strip, mock, no_slide_numbers, extra_css (a .css file next to the course file), ...
  TOPICS   list of topic dicts: id, num, title, src, parts, html, qs, (group, hue, fnrows, fnq, fnwhy, fnref, mock)
           group: tabs with the same group share one soft colour family (tab, header band, headings, cards, quiz).
           Tabs without a group each get the next colour. hue: 0-5 to pick the colour directly.
  HOME     the Home tab: exam_rows, scope, plan, techniques, extra_sections
  VIS      numbers the widgets draw from (DATA.vis), optional
  WIDGETS_JS   path to the course's widgets.js, optional
or a function course() that returns a dict with those keys.

Outputs (in --out, default ./out next to the course file):
  index.html      complete page, fonts embedded: the file to send
  artifact.html   the same page without the <html>/<head> skeleton: the file to publish as an artifact
  qa.html         index.html without fonts, for fast QA runs
  data.json       DATA as the page sees it
  headings.json   every topic's h2/h3 list (what quiz refs may point to)
  bank.md         every question with its key, readable, for the independent audit

Gates (the build stops on any of these, because each one has cost a learner a mark before):
  every question id is unique across primary topics (a tab marked derived=True may reuse ids: Essays, Cram...)
  every quiz ref names a tab prefix (a topic's `parts`) and a heading that exists in that tab
  every "Weekday, Month D[, YYYY]" in Home or the review text is a real calendar date with the right weekday
  no question text depends on a slide or session number the learner cannot see (META.no_slide_numbers)
  mcq/multi keys in range, multi has at least 2 true options, list2 labels match their own regex
  every flashcard table parsed, every widget kind in the page is registered in widgets.js or built in
Warnings (printed, not fatal): select-all questions that all have the same number of true options,
  a topic with no quiz-ready answers, a topic with no questions.
"""
import argparse, base64, importlib.util, json, re, sys
from collections import Counter
from html import escape
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent / 'engine'
sys.path.insert(0, str(HERE))
from reviewer_lib import deckify, headings  # noqa: E402

HUES = 6  # colour families defined in page.css

DEFAULT_TECHNIQUES = [
    ('Practice testing (retrieval practice)', 'Pulling an answer out of your head is what makes it stick; rereading only makes it look familiar. Every tab has a quiz, and the flashcards ask you to say the answer before you flip. Rated the highest-utility technique in the Dunlosky review.'),
    ('Spaced practice', 'A second pass a day later beats a longer first pass. The plan revisits each part the next day, and the "Again" cards come back around.'),
    ('Interleaving', 'Mixing topics in one sitting feels harder and works better. The mock exam draws from every part at once.'),
    ('Elaboration: ask why', 'After every answer the quiz gives a one-line reason. Read it even when you were right, and say it back in your own words.'),
    ('Concrete examples and dual coding', 'Every rule here comes with a worked example and a picture or animation beside the words. Play the steppers; then redo one by hand.'),
    ('Teach it back (the Feynman technique)', 'For essays, write your explanation first as if to a classmate, then compare with the model and tick the points you hit. Gaps you find this way are the ones worth another ten minutes.'),
]
DEFAULT_TECH_NOTE = ('What to skip: rereading, highlighting, and copying out notes. The same review rated them low utility. Sources: J. Dunlosky et al., '
                     '"Improving Students\' Learning With Effective Learning Techniques", <em>Psychological Science in the Public Interest</em> (2013), summary at '
                     '<a href="https://www.psychologicalscience.org/news/releases/which-study-strategies-make-the-grade.html">psychologicalscience.org</a>; '
                     'The Learning Scientists, <a href="https://www.learningscientists.org/blog/2017/9/14-1">six strategies for effective learning</a>; '
                     'University of Toronto Scarborough, <a href="https://www.utsc.utoronto.ca/learningstrategies/6-most-effective-learning-strategies">6 most effective learning strategies</a>.')
DEFAULT_MOCK_HTML = '''<section class="rv" id="mockinfo"><h2>The mock exam</h2>
<p class="lede">The mock copies the real paper's shape and draws from every topic. Each run is a new paper.</p>
<p>Do it like the real thing: no notes, write the essay answers in full before you open the model answer, and time yourself. Then open every missed question's "In the reviewer" link and reread that section before you retake.</p>
<p>Mixing topics in one sitting is harder than one topic at a time, and that difficulty is the point: the real paper will mix them too.</p>
</section>'''
SLIDE_PAT = re.compile(r'\b(slide|session|lecture|week|page)s?\s+\d', re.I)


def load_course(path):
    path = Path(path).resolve()
    sys.path.insert(0, str(path.parent))
    spec = importlib.util.spec_from_file_location(path.stem, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if hasattr(mod, 'course'):
        c = mod.course()
    else:
        c = {k.lower(): getattr(mod, k) for k in ('META', 'TOPICS', 'HOME', 'VIS', 'WIDGETS_JS') if hasattr(mod, k)}
    for k in ('meta', 'topics', 'home'):
        assert k in c, f'course file must define {k.upper()}'
    c.setdefault('vis', {})
    c.setdefault('widgets_js', None)
    return c, path.parent


def fonts_css():
    fdir = ENGINE / 'fonts'
    faces = [('Atkinson Hyperlegible Next', 'atkinson-hyperlegible-next-latin-400-normal.woff2', 400, 'normal'),
             ('Atkinson Hyperlegible Next', 'atkinson-hyperlegible-next-latin-700-normal.woff2', 700, 'normal'),
             ('Atkinson Hyperlegible Next', 'atkinson-hyperlegible-next-latin-400-italic.woff2', 400, 'italic'),
             ('Atkinson Hyperlegible Mono', 'atkinson-hyperlegible-mono-latin-400-normal.woff2', 400, 'normal'),
             ('Atkinson Hyperlegible Mono', 'atkinson-hyperlegible-mono-latin-700-normal.woff2', 700, 'normal')]
    if not all((fdir / f).exists() for _, f, _, _ in faces):
        print('note: fonts not found in', fdir, '- using the system font stack (run fonts.sh to embed Atkinson Hyperlegible)')
        return ''
    out = ''
    for fam, f, w, st in faces:
        b64 = base64.b64encode((fdir / f).read_bytes()).decode()
        out += (f'@font-face{{font-family:"{fam}";font-style:{st};font-weight:{w};font-display:swap;'
                f'src:url(data:font/woff2;base64,{b64}) format("woff2");}}\n')
    return out


def ref_resolves(want, heads):
    want = want.strip().lower()
    if not want:
        return True
    return any(h.startswith(want) or h.startswith(want.split(' (')[0]) or h.endswith(want) for h in heads)


def check_bank(topics, meta):
    """A derived topic (t['derived'] = True: Essays, Cram sheet, Samples...) shows questions that already live in a
    primary topic; its qs are filters over the bank, so the same id may appear there. Everything else must be unique."""
    primary = [q for t in topics if not t.get('derived') for q in t['qs']]
    ids = [q['id'] for q in primary]
    dup = [k for k, v in Counter(ids).items() if v > 1]
    assert not dup, f'duplicate question ids: {dup} (if a tab reuses questions from another tab, mark it derived=True)'
    known = set(ids)
    all_qs = list(primary)
    for t in topics:
        if t.get('derived'):
            for q in t['qs']:
                if q['id'] not in known:
                    known.add(q['id']); all_qs.append(q)
            dup = [k for k, v in Counter(q['id'] for q in t['qs']).items() if v > 1]
            assert not dup, f'{t["id"]}: the same question listed twice: {dup}'
    tab_of = {p: t['id'] for t in topics for p in t.get('parts', [])}
    heads = {t['id']: [h.lower() for h in headings(t['html'])] for t in topics}
    prefixes = sorted(tab_of, key=len, reverse=True)
    rx = re.compile(r'^(' + '|'.join(re.escape(p) for p in prefixes) + r')[,.]\s*(.*)$') if prefixes else None
    bad = []
    for q in all_qs:
        ref = q.get('ref', '')
        if not ref:
            bad.append((q['id'], ref, 'no ref'))
            continue
        m = rx.match(ref) if rx else None
        if not m:
            if ref in tab_of:
                continue
            bad.append((q['id'], ref, 'no tab prefix (use "<part>, <heading>")'))
            continue
        if not ref_resolves(m.group(2), heads[tab_of[m.group(1)]]):
            bad.append((q['id'], ref, 'no heading'))
    assert not bad, 'refs that point nowhere:\n' + '\n'.join(map(str, bad))
    multi_counts = Counter()
    for q in all_qs:
        blob = ' '.join([q['q']] + q.get('o', []) + q.get('model', []) + q.get('pts', []) + [q.get('why', '') or ''] + q.get('L', []) + q.get('R', []) + [q.get('fig', '') or ''])
        if meta.get('no_slide_numbers', True):
            assert not SLIDE_PAT.search(blob), f'{q["id"]} depends on a slide/session number the learner cannot see: {SLIDE_PAT.search(blob).group(0)!r}'
        if q['t'] == 'mcq':
            assert 0 <= q['a'] < len(q['o']), q['id']
        if q['t'] == 'multi':
            assert all(0 <= a < len(q['o']) for a in q['a']) and len(q['a']) >= 2, q['id']
            multi_counts[(len(q['a']), len(q['o']))] += 1
        if q['t'] == 'fill':
            assert q['acc'], q['id']
        if q['t'] == 'match':
            assert len(q['L']) == len(q['R']) >= 3, q['id']
        if q['t'] == 'list2':
            plain = [re.sub('<[^>]+>', '', label) for label, _ in q['items']]
            for k, (label, pat) in enumerate(q['items']):
                assert re.search(pat, plain[k], re.I), f'{q["id"]}: label {label!r} does not match its own pattern {pat!r}'
                others = [plain[j] for j in range(len(plain)) if j != k and re.search(pat, plain[j], re.I)]
                assert not others, f'{q["id"]}: pattern {pat!r} for {label!r} also matches {others} (two answers would merge)'
        if q['t'] == 'explain':
            assert q['model'] and len(q['pts']) >= 2, q['id']
    if len(multi_counts) == 1 and sum(multi_counts.values()) >= 4:
        print('warning: every select-all question has the same number of true options; vary it so "always tick N" does not work')
    return all_qs


DATE_PAT = re.compile(r'\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?,?\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?', re.I)
MONTHS = {m: i for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], 1)}
DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']


def check_dates(home, topics, year_hint=None):
    """Every 'Weekday, Month D[, YYYY]' in the Home tab and the review text must be a real calendar date.
    A dated study plan with the wrong weekday is the kind of error a learner trusts and then misses a day over."""
    import datetime
    text = json.dumps(home, ensure_ascii=False) + ' '.join(t['html'] for t in topics)
    year = year_hint or datetime.date.today().year
    bad = []
    for m in DATE_PAT.finditer(re.sub('<[^>]+>', ' ', text)):
        wd, mon, day, yr = m.group(1).lower()[:3], MONTHS[m.group(2).lower()[:3]], int(m.group(3)), int(m.group(4) or year)
        try:
            real = DAYS[datetime.date(yr, mon, day).weekday()]
        except ValueError:
            bad.append((m.group(0), 'not a date')); continue
        if real != wd:
            bad.append((m.group(0), f'that is a {real.title()}'))
    assert not bad, 'weekday does not match the date (years without one assume the current year):\n' + '\n'.join(map(str, bad))


def bank_md(topics):
    out = ['# Question bank (for audit)\n']
    for t in topics:
        if not t['qs']:
            continue
        out.append(f'\n## {t["title"]} ({t["id"]}, {len(t["qs"])} questions)\n')
        for q in t['qs']:
            strip = lambda s: re.sub('<[^>]+>', '', str(s))
            out.append(f'\n### {q["id"]} [{q["t"]}] {strip(q["q"])}')
            if q['t'] in ('mcq', 'tf'):
                for k, o in enumerate(q['o']):
                    out.append(f'- {"[x]" if k == q["a"] else "[ ]"} {strip(o)}')
            elif q['t'] == 'multi':
                for k, o in enumerate(q['o']):
                    out.append(f'- {"[x]" if k in q["a"] else "[ ]"} {strip(o)}')
            elif q['t'] == 'fill':
                out.append(f'- accept: {q["acc"]}')
            elif q['t'] == 'match':
                for l, r in zip(q['L'], q['R']):
                    out.append(f'- {strip(l)} -> {strip(r)}')
            elif q['t'] == 'list2':
                for l, rx in q['items']:
                    out.append(f'- {strip(l)}  /{rx}/')
            elif q['t'] == 'explain':
                out.append('- model: ' + ' '.join(strip(p) for p in q['model']))
                out.append('- points: ' + '; '.join(strip(p) for p in q['pts']))
            if q.get('why'):
                out.append(f'- why: {strip(q["why"])}')
            out.append(f'- ref: {q["ref"]}')
    return '\n'.join(out) + '\n'


def home_html(meta, home, topics, flash):
    exam_rows = ''.join(f'<tr><th>{a}</th><td>{b}</td></tr>' for a, b in home.get('exam_rows', []))
    exam_note = f'<p class="dim">{home["exam_note"]}</p>' if home.get('exam_note') else ''
    scope = ''
    if home.get('scope'):
        sc = home['scope']
        scope = (f'<h3>{sc.get("title", "What is covered")}</h3>' + (f'<p>{sc["intro"]}</p>' if sc.get('intro') else '') +
                 '<div class="tbl"><table><thead><tr>' + ''.join(f'<th>{h}</th>' for h in sc['headers']) + '</tr></thead><tbody>' +
                 ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in sc['rows']) + '</tbody></table></div>')
    plan_html = ''.join(f'<div class="hcard"><h3>{day}</h3><ul class="plan">' + ''.join(
        f'<li><input type="checkbox" id="plan-{k}" data-plan="{k}"><label class="pl" for="plan-{k}">{txt}</label></li>' for k, txt in items) + '</ul></div>'
        for day, items in home.get('plan', {}).items())
    techs = home.get('techniques') or DEFAULT_TECHNIQUES
    tech_html = ''.join(f'<li><strong>{t}.</strong> {d}</li>' for t, d in techs)
    prog_rows = ''.join(
        f'<tr data-progress="{t["id"]}" data-hue="{t["hue"]}"><td><a href="#" data-goto="{t["id"]}">{("Part " + str(t["num"]) + ". ") if t.get("num") else ""}{escape(t["title"])}</a></td>'
        f'<td><input type="checkbox" aria-label="Review read"></td><td class="pg-cards">{"" if t["id"] in flash else "—"}</td><td class="pg-quiz"></td></tr>'
        for t in topics)
    sections = [f'''<div class="phead"><p class="eyebrow">{meta.get("eyebrow", "")}</p><h1>{meta.get("h1", meta["title"])}</h1>
<p class="src">{meta.get("subtitle", "")} <span id="countdown" class="count"></span></p></div>''']
    if exam_rows or scope:
        sections.append(f'''<section class="rv" id="home-exam"><h2>{home.get("exam_title", "How the exam works")}</h2>
{"<div class=\"tbl\"><table>" + exam_rows + "</table></div>" if exam_rows else ""}{exam_note}{scope}</section>''')
    if plan_html:
        sections.append(f'''<section class="rv" id="home-plan"><h2>{home.get("plan_title", "The plan")}</h2>
{"<p class=\"lede\">" + home["plan_lede"] + "</p>" if home.get("plan_lede") else ""}<div class="home-grid">{plan_html}</div></section>''')
    sections.append(f'''<section class="rv" id="home-how"><h2>How to study with this page</h2>
<p class="lede">{home.get("techniques_lede", "The page is built around the techniques that research rates as most useful, and it skips the ones that feel productive but aren't.")}</p>
<ol class="tech">{tech_html}</ol>
<p class="dim">{home.get("techniques_note", DEFAULT_TECH_NOTE)}</p></section>''')
    sections.extend(home.get('extra_sections', []))
    sections.append(f'''<section class="rv" id="home-progress"><h2>Progress</h2>
<p>Saved on this device only. Tick "read" yourself; cards and quiz scores fill in on their own.</p>
<div class="tbl"><table class="pgt"><thead><tr><th>Tab</th><th>Read</th><th>Flashcards</th><th>Quiz</th></tr></thead><tbody>{prog_rows}</tbody></table></div>
<p><button class="btn mini" id="reset-all" type="button">Clear all progress on this device</button></p></section>''')
    return '\n'.join(sections)


def tab_label(t):
    if t.get('num'):
        return f'<span class="tn">{t["num"]}</span>{escape(t["title"])}'
    return escape(t['title'])


def panel(t):
    eyebrow = f'Part {t["num"]} · {t.get("src", "")}' if t.get('num') else t.get('src', '')
    return f'''<section class="panel" data-panel="{t['id']}" data-hue="{t['hue']}" hidden>
<div class="phead"><p class="eyebrow">{eyebrow}</p><h1>{escape(t['title'])}</h1></div>
<div class="subtabs" role="tablist"><button class="subtab" data-sub="review" aria-selected="true">Review</button><button class="subtab" data-sub="quiz" aria-selected="false">Quiz</button></div>
<div class="subpanel" data-sub="review">{t['html']}</div>
<div class="subpanel" data-sub="quiz" hidden><div class="quizbox" id="quiz-{t['id']}"></div></div>
</section>'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('course')
    ap.add_argument('--out', default=None)
    args = ap.parse_args()
    course, cdir = load_course(args.course)
    meta, topics, home, vis_data = course['meta'], course['topics'], course['home'], course['vis']
    out = Path(args.out) if args.out else cdir / 'out'
    out.mkdir(parents=True, exist_ok=True)
    assert re.fullmatch(r'[a-z0-9][a-z0-9-]*', meta['key']), 'META.key must be kebab-case (it prefixes localStorage keys)'
    for t in topics:
        for k in ('id', 'title', 'html'):
            assert k in t, f'topic missing {k}: {t.get("id")}'
        assert re.fullmatch(r'[a-z0-9]+', t['id']), f'topic id must be [a-z0-9]+ (deep links): {t["id"]}'
        t.setdefault('qs', [])
        t.setdefault('parts', [t['title']])
        t.setdefault('src', '')
    # mock tab: add one when META.mock has a shape and no topic is flagged
    mock = meta.get('mock') or {}
    if mock.get('shape') and not any(t.get('mock') for t in topics):
        topics.append({'id': 'mock', 'num': None, 'title': mock.get('title', 'Mock exam'), 'src': mock.get('src', 'a paper in the real exam shape, new every time'),
                       'parts': ['Mock'], 'html': mock.get('html', DEFAULT_MOCK_HTML), 'qs': [], 'mock': True, 'group': mock.get('group')})
    ids = [t['id'] for t in topics]
    assert len(ids) == len(set(ids)) and 'home' not in ids, 'topic ids must be unique and not "home"'
    # colour families (page.css [data-hue]): tabs in one group share a hue, so the colour tells the learner where they are
    groups = {}
    for t in topics:
        if t.get('hue') is None:
            key = ('group', t['group']) if t.get('group') else ('tab', t['id'])  # a group named like a tab id stays separate
            t['hue'] = groups.setdefault(key, len(groups)) % HUES
        assert t['hue'] in range(HUES), f'hue must be 0-{HUES - 1}: {t["id"]}'

    # flashcards
    flash = {}
    for t in topics:
        t['html'], rows = deckify(t['html'], t['id'])
        if rows:
            flash[t['id']] = rows
        elif not t.get('mock'):
            print(f'note: {t["id"]} has no "Quiz-ready answers" table, so no flashcards')
        if not t['qs'] and not t.get('mock') and not t.get('fnrows'):
            print(f'warning: {t["id"]} has no quiz questions')

    all_qs = check_bank(topics, meta)
    exam_when = (meta.get('exam') or {}).get('when') or ''
    check_dates(home, topics, int(exam_when[:4]) if re.match(r'\d{4}', exam_when) else None)
    if mock.get('shape'):
        pool = Counter(q['t'] for t in topics if not t.get('mock') and not t.get('derived') for q in t['qs'])
        mt = next((t for t in topics if t['id'] == mock.get('match_topic')), None)
        if mt and mt.get('fnrows'):
            pool['match'] += len(mt['fnrows']) // 5
        short = [(k, n_, pool[k]) for k, n_ in mock['shape'] if pool[k] < n_]
        if short:
            print('warning: the bank cannot fill the mock shape; (type, wanted, available):', short)

    # widgets: every kind in the page must exist
    widgets_js = ''
    if course['widgets_js']:
        widgets_js = Path(cdir / course['widgets_js']).read_text()
    kinds_used = set(re.findall(r'data-vis="([a-z0-9_-]+)"', ''.join(t['html'] for t in topics)))
    kinds_known = {'steps', 'reveal'} | set(re.findall(r"register\(\s*['\"]([a-z0-9_-]+)['\"]", widgets_js))
    missing = kinds_used - kinds_known
    assert not missing, f'widget kinds used in the page but not registered in widgets.js: {sorted(missing)}'
    for kind in kinds_used & {'steps', 'reveal'}:
        for m in re.finditer(rf'data-vis="{kind}"[^>]*data-id="([^"]+)"', ''.join(t['html'] for t in topics)):
            assert m.group(1) in (vis_data.get(kind) or {}), f'{kind} widget "{m.group(1)}" has no entry in VIS["{kind}"]'

    data = {
        'meta': {'key': meta['key'], 'exam': meta.get('exam'), 'strip': meta.get('strip', []),
                 'mock': {'shape': mock.get('shape', []), 'matchTopic': mock.get('match_topic'), 'note': mock.get('note', '')}},
        'topics': [{'id': t['id'], 'num': t.get('num'), 'title': t['title'], 'src': t.get('src', ''), 'parts': t['parts'], 'qs': t['qs'],
                    **({'mock': True} if t.get('mock') else {}), **({'derived': True} if t.get('derived') else {}),
                    **({k: t[k] for k in ('fnrows', 'fnq', 'fnwhy', 'fnref') if t.get(k)})} for t in topics],
        'vis': vis_data,
    }
    counts = {t['id']: (sum(n_ for _, n_ in mock['shape']) if t.get('mock') else len(t['qs']) + (len(t['fnrows']) // 5 if t.get('fnrows') else 0)) for t in topics}
    print('questions per tab:', counts, 'distinct:', len(all_qs), 'flashcards:', sum(len(v) for v in flash.values()))

    css = (ENGINE / 'page.css').read_text()
    if meta.get('extra_css'):
        css += '\n' + (cdir / meta['extra_css']).read_text(encoding='utf-8')  # course overrides load after the engine's rules
    tabs_html = '<button class="tab" role="tab" data-tab="home" aria-selected="true">Home</button>' + ''.join(
        f'<button class="tab" role="tab" data-tab="{t["id"]}" data-hue="{t["hue"]}" aria-selected="false">{tab_label(t)}</button>' for t in topics)
    panels_html = f'<section class="panel" data-panel="home">{home_html(meta, home, topics, flash)}</section>' + ''.join(panel(t) for t in topics)
    data_js = json.dumps(data, ensure_ascii=False).replace('</', '<\\/')
    scripts = [(ENGINE / 'quiz_engine.js').read_text(), (ENGINE / 'vis_core.js').read_text()]
    if widgets_js:
        scripts.append(widgets_js)
    scripts.append((ENGINE / 'app.js').read_text())

    def body(fonts):
        return (f'<title>{escape(meta["title"])}</title>\n<style>{fonts}{css}</style>\n'
                f'<header class="topbar"><div class="topbar-in">\n<div class="brand">{meta.get("brand", escape(meta["title"]))} <small>{meta.get("brand_small", "")}</small></div>\n'
                f'<nav class="tabs" role="tablist" aria-label="Topics">{tabs_html}</nav>\n</div></header>\n<main class="page">\n{panels_html}\n</main>\n'
                f'<script>const DATA = {data_js};</script>\n' + ''.join(f'<script>{s}</script>\n' for s in scripts))

    def page(fonts):
        return ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
                f'<meta name="description" content="{escape(meta.get("description", meta["title"]))}">\n'
                '<style>[hidden]{display:none!important}</style>\n</head>\n<body>\n' + body(fonts) + '\n</body>\n</html>')

    fonts = fonts_css()
    (out / 'index.html').write_text(page(fonts))
    (out / 'artifact.html').write_text(body(fonts))
    (out / 'qa.html').write_text(page(''))
    (out / 'data.json').write_text(json.dumps(data, ensure_ascii=False, indent=1))
    (out / 'headings.json').write_text(json.dumps({t['id']: {'title': t['title'], 'parts': t['parts'], 'headings': headings(t['html'])} for t in topics}, indent=1))
    (out / 'bank.md').write_text(bank_md(topics))
    sz = (out / 'index.html').stat().st_size
    print(f'wrote {out / "index.html"} ({sz / 1024:.0f} KB), {len(topics)} topic tabs + Home')


if __name__ == '__main__':
    main()
