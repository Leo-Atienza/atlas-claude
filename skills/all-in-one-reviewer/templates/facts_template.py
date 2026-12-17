#!/usr/bin/env python3
"""
facts_template.py: the fact ledger. Compute every number the reviewer will print, by running the real thing
(the library, the formula, the dataset), and write them to facts.json. The course file reads them as G.

Why a ledger: a reviewer teaches numbers (worked examples, exact outputs, counts). If a number is typed by hand it
can be wrong and nobody notices until the exam. If it is computed here, printed from G, and asserted where the prose
restates it, the page cannot drift from the truth. Keep facts.py small and boring: one function per fact group,
plain Python, no prose.

Run:  python3 facts.py   -> facts.json next to it. Re-run after any change; build.py does not run it for you.
Pin versions in the output (G['env']) so a later rebuild can tell when a library changed a behavior.

Replace the example below with your course's facts.
"""
import json, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
G = {'env': {'python': sys.version.split()[0]}}

# ---- example: the brightness/contrast gap table
a, b = 100, 120
G['gap'] = [b - a, (b + 50) - (a + 50), int(b * 1.5) - int(a * 1.5), int(b * 0.5) - int(a * 0.5)]
assert G['gap'] == [20, 20, 30, 10]

# ---- example of a library-backed fact (uncomment and adapt):
# import numpy as np
# x = np.uint8([250]) + np.uint8([10])
# G['uint8_wrap'] = int(x[0])          # 4: NumPy wraps around
# G['env']['numpy'] = np.__version__

json.dump(G, open(HERE / 'facts.json', 'w'), indent=1)
print('wrote facts.json with', len(G) - 1, 'fact groups')
