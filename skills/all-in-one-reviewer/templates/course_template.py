#!/usr/bin/env python3
"""
course_template.py: copy this next to your facts.py and fill it in. Then:

  python3 <skill>/assets/build/build.py course.py && python3 <skill>/assets/build/qa.py out/index.html

Shape of the work (keep this order; it is what keeps the pages honest):
  1. facts.py computes every number that will appear in the text and writes facts.json. Run it first.
  2. This file reads facts.json as G and writes the Review text + the quiz bank. Numbers in prose come from G,
     never typed by hand; when a sentence states a derived value, assert it against G right there.
  3. build.py assembles the page and runs the gates. qa.py drives it in a browser.

Everything below is a small worked example (two topics) so the file builds as is. Replace it.
"""
import json
from pathlib import Path
from reviewer_lib import *   # part, keep, lead, figs, pgrid, table, rcode, qa, watch, model, vis, Bank, e, n, lst, shape, md

HERE = Path(__file__).resolve().parent
G = json.load(open(HERE / 'facts.json')) if (HERE / 'facts.json').exists() else {}

# ------------------------------------------------------------------ META: page settings
META = {
    'key': 'course-exam',                           # kebab-case; prefixes localStorage keys, so unique per page
    'title': 'COURSE Exam Reviewer',                 # browser tab
    'brand': 'COURSE Exam', 'brand_small': 'Tue Jan 1 · 9:00 AM · on paper',
    'eyebrow': 'COURSE · Course name · School', 'h1': 'Exam reviewer and quiz',
    'subtitle': 'Sessions 1 to N. Every number checked by running the code.',
    'description': 'Reviewer, flashcards and quizzes for the COURSE exam.',
    'exam': {'when': '2030-01-01T09:00:00+00:00', 'label': 'Tue 9:00 AM'},   # None to hide the countdown
    'strip': [],                                     # prefixes ignored when grading fill-ins, e.g. ['cv2.', 'np.']
    'mock': {                                        # omit (or no 'shape') for no Mock tab
        'shape': [['mcq', 4], ['tf', 2], ['multi', 1], ['fill', 1], ['match', 1], ['list2', 1], ['explain', 2]],
        'match_topic': None,                          # topic id whose fnrows feed the matching question, or None
        'note': '',                                   # text on the mock's start screen; built from the shape if empty
        'group': 'drill',                             # colour group for the Mock tab (share it with other practice tabs)
    },
    'no_slide_numbers': True,                         # gate: no "slide 12" / "session 3" in any question
    # 'extra_css': 'page.css',                       # optional: this page's own CSS file, loaded after the engine's
}

# ------------------------------------------------------------------ TOPICS: one tab each
TOPICS = []


def add_topic(tid, num, title, src, html, qs, parts=None, **extra):
    """parts: the prefixes quiz refs use for this tab ("Part 3, Heading"). Default ["Part <num>"] or [title].
    extra: group='data' (tabs in one group share a soft colour), hue=0-5 (pick the colour), derived=True, ..."""
    TOPICS.append({'id': tid, 'num': num, 'title': title, 'src': src, 'html': html, 'qs': qs,
                   'parts': parts or ([f'Part {num}'] if num else [title]), **extra})


# ---- Part 1 (example)
p1 = Bank('p1', 1, 'Example topic', 'Session1.pdf')
p1.mcq('Which statement describes a point operator?',
       ['Each output pixel depends only on the same input pixel', 'Each output pixel depends on its neighbors',
        'It changes the image size', 'It only works on color images'],
       'A point operator looks at one pixel at a time; neighbors do not count.', 'Part 1, Two kinds of operator')
p1.tf('A neighborhood operator can change the output at more than one pixel when you change one input pixel.', True,
      'Each output pixel reads the input pixel and the ones around it, so one change spreads.', 'Part 1, Two kinds of operator')
p1.fill('Adding the same number to every pixel changes the image\'s ____.', ['brightness'],
        'Adding shifts every value by the same amount: brightness. Multiplying changes contrast.', 'Part 1, Brightness and contrast')
p1.list2('List two examples of a point operator.',
         [('brightness', r'bright'), ('contrast', r'contrast'), ('thresholding', r'thresh'), ('negative image', r'negativ|invert')],
         'Any operation that reads one pixel and writes one pixel.', 'Part 1, Two kinds of operator')
p1.match('Match each operation with its kind.',
         [('Brightness', 'point: adds a constant'), ('Threshold', 'point: compares with one value'),
          ('3 × 3 mean blur', 'neighborhood: averages a window'), ('Edge detection', 'neighborhood: compares with neighbors')],
         'Point operators read one pixel; neighborhood operators read a window.', 'Part 1, Two kinds of operator')
p1.explain('Explain point operators and neighborhood operators with an example of each.',
           ['A point operator works out each output pixel from the same input pixel only, so every pixel is processed on its own. Brightness, contrast and thresholding are point operations.',
            'A neighborhood operator works out each output pixel from the input pixel and the pixels around it, usually by sliding a kernel. Blurring and edge detection are neighborhood operations.'],
           ['what a point operator is', 'one point example', 'what a neighborhood operator is', 'one neighborhood example'],
           'Part 1, Two kinds of operator')

gap = G.get('gap', [20, 20, 30, 10])   # from facts.py in a real course
add_topic('p1', 1, 'Example topic', 'Session1.pdf (Sep 10)', part('p1', 1, 'Example topic', 'Session1.pdf (Sep 10)',
    'A point operator changes each pixel on its own. A neighborhood operator looks at the pixels around it too.', f'''
<h3>Two kinds of operator</h3>
<p>A <strong>point operator</strong> works out each output pixel from the same input pixel only. A <strong>neighborhood
operator</strong> reads the pixel and the pixels around it.</p>
{keep(lead('Change one input pixel and count how many output pixels change:'), table(['Operation', 'Output pixels changed', 'Kind'], [
    ['Add 40 (brightness)', 1, 'point'], ['Threshold at 127', 1, 'point'], ['3 × 3 mean blur', 9, 'neighborhood']]))}
<h3>Brightness and contrast</h3>
<p>Brightness adds the same number to every pixel. Contrast multiplies.</p>
{keep(lead(f'Two pixels, 100 and 120, are {gap[0]} apart:'), table(['Change', 'Result', 'Gap'], [
    ['Add 50', '[150, 170]', gap[1]], ['Multiply by 1.5', '[150, 180]', gap[2]], ['Multiply by 0.5', '[50, 60]', gap[3]]]))}
{keep(lead('Step through the same idea as a picture:'), vis('steps', id='gap'))}
{qa([
    ('What is a point operator?', 'Each output pixel depends only on the same input pixel.'),
    ('What is a neighborhood operator?', 'Each output pixel depends on the pixel and its neighbors.'),
    ('Adding a constant to all pixels increases…', 'brightness.'),
    ('Multiplying all pixels by 1.5 increases…', 'contrast.'),
])}
{watch([
    'Brightness and contrast change values, never the image size.',
    'Say which kind an operation is before you say what it does; that is how the marker checks you.'])}'''), p1.qs)

# ---- Part 2 (example, shows a "which function" table that also feeds matching rounds)
fn_rows = [['<code>add()</code>', 'adds, stopping at the maximum'], ['<code>blur()</code>', 'mean filter'],
           ['<code>threshold()</code>', 'grayscale to binary'], ['<code>resize()</code>', 'changes width and height'],
           ['<code>flip()</code>', 'mirrors the image'], ['<code>split()</code>', 'separates the channels']]
p2 = Bank('p2', 2, 'Function guide', 'all sessions')
p2.mcq('Which function turns a grayscale image into a binary one?', ['`threshold()`', '`blur()`', '`resize()`', '`split()`'],
       'threshold compares each value with one cut-off.', 'Part 2, Function guide')
add_topic('p2', 2, 'Function guide', 'all sessions · for the matching question', part('p2', 2, 'Function guide', 'all sessions',
    'The matching question pairs functions with what they do. Learn the right-hand column.', f'''
<h3>Function guide</h3>
{table(['Function', 'What it does'], fn_rows, 'fnguide')}
{qa([('What does <code>threshold()</code> do?', 'Grayscale to binary.'), ('What does <code>blur()</code> do?', 'Mean filter.')])}'''),
    p2.qs, fnrows=fn_rows, fnq='Match each function with what it does.', fnwhy='Learn the right-hand column of the function guide.',
    fnref='Part 2, Function guide')

# ---- Derived tabs: filters over the bank, not second copies. derived=True tells build.py the ids are shared on
# purpose and tells the mock not to draw from this tab twice. Essays = every explain question; a Cram tab = every
# tf + fill; a Samples tab = the posted paper's questions (filter on a marker in `why`).
all_qs = [q for t in TOPICS for q in t['qs']]
essays_html = ('<section class="rv" id="essays"><h2>Model answers for explain questions</h2>'
               '<p class="lede">Write your own answer first (the Quiz tab does this), then compare.</p>'
               + model('m1', 'Point vs neighborhood operators', 'Explain point operators and neighborhood operators with an example of each.',
                       ['A point operator works out each output pixel from the same input pixel only.',
                        'A neighborhood operator reads the pixel and the pixels around it, usually by sliding a kernel.'],
                       'one definition and one example of each kind.') + '</section>')
add_topic('essays', None, 'Essays', 'model answers for every explain question', essays_html,
          [q for q in all_qs if q['t'] == 'explain'], parts=['Essays'], derived=True)

# ------------------------------------------------------------------ HOME tab
HOME = {
    'exam_rows': [
        ('When', '<strong>Tuesday, October 13, 2026, 3:30 PM.</strong> 70 minutes.'),
        ('Format', 'On paper: multiple choice, select all that apply, matching, essays.'),
        ('Topics', 'Sessions 1 to N.'),
        ('Bring', 'Photo ID.'),
    ],
    'exam_note': 'From the instructor\'s announcement (date) and the syllabus.',
    'scope': {'title': 'Which class is where', 'headers': ['Folder', 'Deck', 'Tab here'],
              'rows': [['Session 1', 'Session1.pdf', 'Part 1'], ['Session 2', 'Session2.pdf', 'Part 2']]},
    'plan_lede': 'Two evenings and a morning. Each topic gets touched twice, a day apart, and the mock exam mixes everything.',
    'plan': {
        'Tonight': [('s1', 'Part 1: Review, flashcards, Quiz.'), ('s2', 'Part 2: Review, flashcards, Quiz.')],
        'Tomorrow': [('m1', 'Retake every quiz under 80%.'), ('m2', 'Mock exam, timed, no notes. Open every missed "In the reviewer" link.')],
        'Exam day': [('t1', 'Flashcards: everything not yet marked known.'), ('t2', 'Photo ID. Be seated 10 minutes early.')],
    },
    # 'techniques': None -> the default six (retrieval, spacing, interleaving, elaboration, dual coding, Feynman) with sources
    'extra_sections': [],
}

# ------------------------------------------------------------------ VIS: numbers for widgets (DATA.vis)
VIS = {
    'steps': {
        'gap': [
            {'html': pgrid([[100, 120]], 'start: 20 apart'), 'note': 'Two pixels, 100 and 120.'},
            {'html': pgrid([[150, 170]], 'add 50: still 20 apart', {(0, 0): 'new', (0, 1): 'new'}), 'note': 'Brightness adds the same number to both, so the gap stays.'},
            {'html': pgrid([[150, 180]], 'multiply by 1.5: 30 apart', {(0, 0): 'new', (0, 1): 'new'}), 'note': 'Contrast multiplies, so the gap stretches.'},
        ],
    },
}
WIDGETS_JS = None   # e.g. 'widgets.js' next to this file, for course-written widgets (see templates/widgets_template.js)
