# Widgets (interactive pictures)

A widget is a `<div class="vis" data-vis="KIND" data-…>` in the review HTML, written with `vis('KIND', id=…)` in
Python, and filled in by JavaScript when its tab opens. The prose must read correctly without it; the widget is
the "play with it" layer on top of a worked example that is already in the text.

## Two built-ins (no JavaScript to write)

**steps**: a Prev / Next / Play player over frames built in Python.

```python
# in course.py
VIS = {'steps': {'bilinear': [
    {'html': figs(pgrid(stage1, '2 × 2 → 4 × 4')), 'note': 'Step 1: put the four inputs in the corners.'},
    {'html': figs(pgrid(stage2, '', newm(stage2))), 'note': 'Step 2: fill the top and bottom rows: (2/3) × 10 + (1/3) × 20 = 13.3.'},
]}}
# in the review text
keep(lead('Play the bilinear steps:'), vis('steps', id='bilinear', ms=1600))
```
Because the frames are Python, every number in them comes from the ledger for free. Use this for anything that is
"watch the grid fill in" or "walk the formula".

**reveal**: recall practice. `VIS['reveal'][id] = {'prompt': '…', 'items': [[label, detail], ...]}`; the learner names
the items from memory, then uncovers them one at a time.

## Course widgets (widgets.js)

For sliders, drags, presets or live tables, write a function in `widgets.js` (start from
`templates/widgets_template.js`) and set `WIDGETS_JS = 'widgets.js'` in course.py.

```js
VIS.register('thresh', (host, data) => {
  const {el, gridHTML, slider, btn, row, select, player, gray, data: V} = VIS.lib;
  // build DOM into host; read numbers from V (= DATA.vis)
});
```

`VIS.lib` gives you: `el` (element factory, `'svg'` makes an SVG element), `gridHTML` (same look as `pgrid`),
`slider` (returns a label with `.set(v)`), `btn`, `row`, `select`, `player(host, n, render(i, stage), ms)`, `gray(v)`,
and `data`, which is `DATA.vis`.

**`DATA.vis` is the `VIS` dict in course.py, not facts.json.** facts.json never reaches the browser. Copy the
slices your widgets need into `VIS` yourself (`VIS['growth'] = G['growth']`, `VIS['pad'] = G['pad']`), so the
widget and the prose read the same numbers from the same ledger. CSS classes to lean on: `.vrow .vcol .vslider .vselect .vinfo .vstage .vsvg .vsvg.wide
.vgrids .swatch .vbars .vbar .vtrack .vfill .vcards .vcard .steps3 .step3 .vtable tr.near`.

Three patterns that worked: a select + replayed animation (`border`), a
step player with presets (`conv`), and a draggable SVG point with a slider and a live table (`knn`).

## Rules that kept the pictures honest

1. **Ledger check.** If the widget recomputes a value the prose also states, compare with `V` and `console.error`
   on a mismatch. qa.py treats any console error as a failed build, so a drifted picture cannot ship.
2. **Short text inside, explanation outside.** The `.vinfo` line says what you are looking at; the teaching is in
   the paragraph next to the widget.
3. **Phone first.** Max SVG width 360 px (`.vsvg`) or 560 px (`.vsvg.wide`); sliders stack in a `.vcol`; nothing
   wider than the panel (qa.py fails on horizontal overflow at 360 px).
4. **Mount on demand.** app.js mounts a tab's widgets when the tab opens; do nothing at load. Don't rely on
   `setTimeout` for layout.
5. **Never block reading.** A widget that throws shows "(picture unavailable)" and logs the error; the text around
   it still teaches the point.
6. **Register every kind you use.** build.py refuses a page that uses a `data-vis` kind that is neither built in
   nor registered in widgets.js, so a typo cannot leave an empty box on the page.
