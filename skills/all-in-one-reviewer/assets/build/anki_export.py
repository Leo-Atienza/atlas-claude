#!/usr/bin/env python3
"""Export a built reviewer page's flashcards to Anki.

    python anki_export.py <reviewer.html> [--out cards.txt] [--deck "My course"]
        -> a tab-separated file Anki imports natively (File > Import), one deck per tab
    python anki_export.py <reviewer.html> --push [--deck "My course"] [--yes]
        -> adds the cards through the AnkiConnect add-on (Anki must be running).
           Without --yes it only previews: how many cards would be added, how many
           are duplicates. Re-run with --yes to add them.

Cards come from each tab's "Quiz-ready answers" deck (the JSON that build.py's deckify()
embeds next to every `.qa-deck`), so the export always matches the page.
AnkiConnect use (preflight with canAddNotesWithErrorDetail, one `multi` call, confirm before
any change) follows intellectronica/agent-skills skills/anki-connect @9b0e00ad (CC0-1.0); code is new.
"""
import argparse
import html
import json
import re
import sys
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

ANKI_URL = 'http://127.0.0.1:8765'


class DeckParser(HTMLParser):
    """Collect (deck_id, rows) from <div class="qa-deck" data-deck=…> … <script type="application/json">."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.decks, self.title, self.tab_names = [], '', {}
        self._deck, self._in_json, self._in_title, self._buf = None, False, False, []
        self._tab, self._in_tn, self._tab_buf = None, False, []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'button' and 'tab' in (a.get('class') or '').split() and a.get('data-tab'):
            self._tab, self._tab_buf = a['data-tab'], []
        elif tag == 'span' and self._tab and 'tn' in (a.get('class') or '').split():
            self._in_tn = True
        elif tag == 'div' and 'qa-deck' in (a.get('class') or '').split():
            self._deck = a.get('data-deck') or f'deck{len(self.decks) + 1}'
        elif tag == 'script' and self._deck and a.get('type') == 'application/json':
            self._in_json, self._buf = True, []
        elif tag == 'title':
            self._in_title = True

    def handle_endtag(self, tag):
        if tag == 'span' and self._in_tn:
            self._in_tn = False
        elif tag == 'button' and self._tab:
            self.tab_names[self._tab] = ' '.join(''.join(self._tab_buf).split())
            self._tab = None
        elif tag == 'script' and self._in_json:
            self._in_json = False
            rows = json.loads(''.join(self._buf))
            self.decks.append((self._deck, rows))
            self._deck = None
        elif tag == 'title':
            self._in_title = False

    def handle_data(self, data):
        if self._in_json:
            self._buf.append(data)
        elif self._in_title:
            self.title += data
        elif self._tab and not self._in_tn:
            self._tab_buf.append(data)


def read_decks(page: Path):
    """Return (page title, [(deck name, rows)]); a deck is named "NN Tab title" when the tab bar has one."""
    p = DeckParser()
    p.feed(page.read_text(encoding='utf-8'))
    if not p.decks:
        raise SystemExit(f'no flashcard decks found in {page} (is it a built all-in-one reviewer?)')
    named = []
    for n, (deck_id, rows) in enumerate(p.decks, 1):
        name = p.tab_names.get(deck_id)
        label = f'{n:02d} {name}' if name else deck_id
        named.append((label.replace('::', ' '), rows))
    return p.title.strip(), named


def clean(cell: str) -> str:
    """Keep simple inline HTML (Anki renders it); drop line breaks and tabs that would break the TSV."""
    return re.sub(r'[\t\r\n]+', ' ', cell).strip()


def tag_of(deck_label: str) -> str:
    """Short tag from the deck label's number ("03 Value chain" -> topic03)."""
    m = re.match(r'(\d+)\s', deck_label)
    return f'topic{m.group(1)}' if m else (re.sub(r'[^A-Za-z0-9_-]+', '_', deck_label).strip('_') or 'deck')


def write_tsv(out: Path, deck_root: str, decks):
    lines = ['#separator:tab', '#html:true', '#notetype:Basic', '#deck column:3', '#tags column:4']
    n = 0
    for deck_id, rows in decks:
        for front, back in rows:
            lines.append('\t'.join([clean(front), clean(back), f'{deck_root}::{deck_id}', f'reviewer {tag_of(deck_id)}']))
            n += 1
    out.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return n


def anki(action, **params):
    body = json.dumps({'action': action, 'version': 6, 'params': params}).encode()
    req = urllib.request.Request(ANKI_URL, body, {'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            res = json.loads(r.read())
    except urllib.error.URLError as e:
        raise SystemExit(f'AnkiConnect not reachable at {ANKI_URL} ({e.reason}). Open Anki with the AnkiConnect add-on, or use the .txt export.')
    if res.get('error'):
        raise SystemExit(f'AnkiConnect {action}: {res["error"]}')
    return res['result']


def push(deck_root: str, decks, yes: bool):
    notes = [{'deckName': f'{deck_root}::{deck_id}', 'modelName': 'Basic',
              'fields': {'Front': clean(f), 'Back': clean(b)},
              'tags': ['reviewer', tag_of(deck_id)],
              'options': {'allowDuplicate': False, 'duplicateScope': 'deck'}}
             for deck_id, rows in decks for f, b in rows]
    checks = anki('canAddNotesWithErrorDetail', notes=notes)
    ok = [n for n, c in zip(notes, checks) if c.get('canAdd')]
    skipped = [(n['fields']['Front'][:60], c.get('error')) for n, c in zip(notes, checks) if not c.get('canAdd')]
    target_decks = sorted({n['deckName'] for n in ok})
    print(f'{len(ok)} new card(s) into {len(target_decks)} deck(s) under "{deck_root}"; {len(skipped)} skipped (already there or invalid).')
    for front, err in skipped[:5]:
        print(f'  skip: {html.unescape(front)!r}: {err}')
    if not ok:
        return
    if not yes:
        print('Preview only. Nothing was added. Re-run with --yes to add these cards.')
        return
    actions = [{'action': 'createDeck', 'params': {'deck': d}} for d in target_decks]
    actions.append({'action': 'addNotes', 'params': {'notes': ok}})
    results = anki('multi', actions=actions)
    added = results[-1] if isinstance(results[-1], list) else results[-1].get('result', [])
    print(f'added {sum(1 for x in added if x)} card(s).')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('page', type=Path)
    ap.add_argument('--out', type=Path)
    ap.add_argument('--deck', help='root deck name (default: the page title)')
    ap.add_argument('--push', action='store_true', help='add through AnkiConnect instead of writing a file')
    ap.add_argument('--yes', action='store_true', help='with --push: actually add (default is a preview)')
    a = ap.parse_args()
    title, decks = read_decks(a.page)
    root = (a.deck or title or a.page.stem).replace('::', ' ').strip()
    if a.push:
        push(root, decks, a.yes)
        return
    out = a.out or a.page.with_suffix('.anki.txt')
    n = write_tsv(out, root, decks)
    print(f'{n} card(s) from {len(decks)} deck(s) -> {out}  (Anki: File > Import, defaults are read from the file header)')


if __name__ == '__main__':
    sys.exit(main())
