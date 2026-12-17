#!/usr/bin/env python3
"""
qa.py: drive the built page with Playwright and fail on anything a learner would hit.

  python3 qa.py path/to/out/index.html [--wrong p3,fn,mock] [--shots DIR]

Checks, at 360 px (phone: the learner's phone is 360 x 780) and 1100 px (desktop):
  every tab renders; every widget mounts and draws something; no horizontal overflow; no console errors or warnings
  phone only: body text 16px or more, and every visible tab, button and quiz option at least 44px tall
  flashcards flip, mark, and toggle to the table
  every question of every topic scores 1 when answered with its key, and the topic ends at 100%
  a sample of topics (--wrong, default: the first two with questions plus the mock) scores 0 with wrong answers
  scores land in localStorage under <key>-scores-v1
Screenshots of the first tabs at phone width go to --shots (default: <out>/shots) for a visual pass.
Exit code 1 and a list of problems on failure.
"""
import argparse, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

errors = []
PHONE = 360
TAPS = '''() => [...document.querySelectorAll('.tab, .panel:not([hidden]) .subtab, .panel:not([hidden]) .btn, .panel:not([hidden]) .opt')]
  .filter(e => e.offsetParent !== null).map(e => [e.className.split(' ')[0] + ' "' + e.textContent.trim().slice(0, 24) + '"', Math.round(e.getBoundingClientRect().height)])
  .filter(([, h]) => h > 0 && h < 44)'''


def run(page_uri, width, shots, n_shots=4):
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': width, 'height': 900})
        pg.on('console', lambda m: errors.append((width, m.type, m.text)) if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: errors.append((width, 'pageerror', str(e))))
        pg.goto(page_uri)
        pg.wait_for_timeout(500)
        tabs = pg.eval_on_selector_all('.tab[data-tab]', 'els => els.map(e => e.dataset.tab)')
        print(width, 'tabs:', tabs)
        if width == PHONE:
            fs = pg.evaluate('parseFloat(getComputedStyle(document.body).fontSize)')
            if fs < 16:
                errors.append((width, 'small text', f'body font {fs}px, want 16px or more'))
        shot_i = 0
        for t in tabs:
            pg.click(f'.tab[data-tab="{t}"]')
            pg.wait_for_timeout(250)
            vis = pg.eval_on_selector_all(f'.panel[data-panel="{t}"] .vis', 'els => els.map(e => [e.dataset.vis, e.classList.contains("vis-ready"), e.children.length])')
            for kind, ready, n in vis:
                if not (ready and n > 0):
                    errors.append((width, 'widget', f'{t} {kind} ready={ready} children={n}'))
            ov = pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
            if ov > 2:
                who = pg.evaluate('''() => { const w = document.documentElement.clientWidth; const out = []; document.querySelectorAll('.panel:not([hidden]) *').forEach(e => { const r = e.getBoundingClientRect(); if (r.right > w + 2 && r.width > 40) out.push(e.tagName + '.' + e.className + ' ' + Math.round(r.right)); }); return out.slice(0, 5); }''')
                errors.append((width, 'overflow', f'{t} review: {ov}px {who}'))
            if width == PHONE:
                for who, h in pg.evaluate(TAPS)[:3]:
                    errors.append((width, 'tap target', f'{t} review: {who} is {h}px tall, want 44px'))
            if width == PHONE and (shot_i < n_shots or vis):
                pg.screenshot(path=str(shots / f'{t}-review-{width}.png'), full_page=False)
                shot_i += 1
            # poke players, buttons and sliders
            pg.evaluate('''() => { document.querySelectorAll('.panel:not([hidden]) .vis button').forEach(b => { if (!/Prev|Restart|Pause/i.test(b.textContent)) b.click(); }); document.querySelectorAll('.panel:not([hidden]) .vis input[type=range]').forEach(s => { s.value = s.max; s.dispatchEvent(new Event('input')); }); }''')
            pg.wait_for_timeout(150)
            if pg.query_selector(f'.panel[data-panel="{t}"] .fc'):
                pg.click(f'.panel[data-panel="{t}"] .fc')
                pg.wait_for_timeout(100)
                pg.click(f'.panel[data-panel="{t}"] [data-fc="got"]')
                pg.click(f'.panel[data-panel="{t}"] [data-fc-mode="table"]')
                pg.click(f'.panel[data-panel="{t}"] [data-fc-mode="cards"]')
            if t == 'home':
                continue
            pg.click(f'.panel[data-panel="{t}"] .subtab[data-sub="quiz"]')
            pg.wait_for_timeout(150)
            ov = pg.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
            if ov > 2:
                errors.append((width, 'overflow', f'{t} quiz start: {ov}px'))
            if width == PHONE:
                for who, h in pg.evaluate(TAPS)[:3]:
                    errors.append((width, 'tap target', f'{t} quiz: {who} is {h}px tall, want 44px'))
        b.close()


def answer_all(page_uri, width=PHONE, right=True, topics=None):
    """Answer every question of every topic correctly (right=True) or wrongly, and check the score."""
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': width, 'height': 900})
        pg.on('console', lambda m: errors.append((width, m.type, m.text)) if m.type in ('error',) else None)
        pg.on('pageerror', lambda e: errors.append((width, 'pageerror', str(e))))
        pg.goto(page_uri)
        pg.wait_for_timeout(300)
        data = pg.evaluate('DATA')
        key = data['meta']['key'] + '-scores-v1'
        results = {}
        for t in data['topics']:
            tid = t['id']
            if topics and tid not in topics:
                continue
            if not t['qs'] and not t.get('fnrows') and not t.get('mock'):
                continue
            pg.evaluate(f'APP.showTab("{tid}", "quiz")')
            pg.wait_for_timeout(100)
            pg.click(f'#quiz-{tid} [data-start]')
            pg.wait_for_timeout(100)
            n = pg.evaluate('S.list.length')
            for i in range(n):
                q = pg.evaluate('S.list[S.i].q')
                r = pg.evaluate('({perm: S.list[S.i].perm, lperm: S.list[S.i].lperm, rperm: S.list[S.i].rperm})')
                box = f'#quiz-{tid} '
                if q['t'] in ('mcq', 'tf'):
                    k = q['a'] if right else next(j for j in range(len(q['o'])) if j != q['a'])
                    pg.click(box + f'.opt[data-k="{k}"] input')
                elif q['t'] == 'multi':
                    ks = q['a'] if right else [j for j in range(len(q['o'])) if j not in q['a']][:1] or [q['a'][0]]
                    for k in ks:
                        pg.click(box + f'.opt[data-k="{k}"] input')
                elif q['t'] == 'fill':
                    pg.fill(box + '#fill', q['acc'][0] if right else 'zzz-wrong')
                elif q['t'] == 'match':
                    for p_, li in enumerate(r['lperm']):
                        pg.select_option(box + f'#m-{p_}', str(li) if right else str(r['lperm'][(p_ + 1) % len(r['lperm'])]))
                elif q['t'] == 'list2':
                    import re
                    plain = lambda s: re.sub('<[^>]+>', '', s)
                    pg.fill(box + '#l2-0', plain(q['items'][0][0]) if right else 'zzz')
                    pg.fill(box + '#l2-1', plain(q['items'][1][0]) if right else 'yyy')
                elif q['t'] == 'explain':
                    pg.fill(box + '#exp', 'my answer')
                pg.click(box + '#check')
                pg.wait_for_timeout(30)
                if q['t'] == 'explain':
                    if right:
                        pg.evaluate(f'document.querySelectorAll("{box}.pts input").forEach(c => c.checked = true)')
                    pg.click(box + '#scoreit')
                    pg.wait_for_timeout(30)
                pts = pg.evaluate('S.pts[S.i]')
                if right and pts != 1:
                    errors.append((width, 'grading', f'{tid} {q["id"]} {q["t"]} scored {pts} with the key'))
                if not right and pts != 0:
                    errors.append((width, 'grading', f'{tid} {q["id"]} {q["t"]} scored {pts} with a wrong answer'))
                pg.click(box + '#next')
                pg.wait_for_timeout(20)
            pct = pg.evaluate(f'(JSON.parse(localStorage.getItem("{key}"))["{tid}"] || {{}}).last')
            results[tid] = (n, pct)
        b.close()
        return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('page')
    ap.add_argument('--wrong', default=None, help='comma-separated topic ids to answer wrongly (default: first two + mock)')
    ap.add_argument('--shots', default=None)
    args = ap.parse_args()
    page = Path(args.page).resolve()
    uri = page.as_uri()
    shots = Path(args.shots) if args.shots else page.parent / 'shots'
    shots.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    run(uri, PHONE, shots)
    run(uri, 1100, shots)
    res = answer_all(uri, right=True)
    print('answered right:', res)
    bad = {k: v for k, v in res.items() if v[1] != 100}
    if bad:
        errors.append((PHONE, 'score', f'topics not at 100% with the key: {bad}'))
    if args.wrong:
        wrong = args.wrong.split(',')
    else:
        wrong = [k for k in res if k != 'mock'][:2] + (['mock'] if 'mock' in res else [])
    res2 = answer_all(uri, right=False, topics=wrong)
    print('answered wrong:', res2)
    for k, v in res2.items():
        if v[1] != 0:
            errors.append((PHONE, 'score', f'{k} not at 0% with wrong answers: {v}'))
    if errors:
        print('ERRORS:')
        for e in errors:
            print(' ', e)
        sys.exit(1)
    print(f'qa ok in {time.time() - t0:.0f}s; screenshots in {shots}')


if __name__ == '__main__':
    main()
