/* widgets.js: course-written interactive pictures. Set WIDGETS_JS = 'widgets.js' in course.py.
   Each widget is VIS.register(kind, (host, data) => { ... }); host is the <div class="vis"> and data its data-*
   attributes. Helpers from VIS.lib:
     el(tag, attrs, ...kids)   make an element ('svg' makes an SVG element); attrs.html sets innerHTML, attrs.onclick wires a listener
     gridHTML(rows, {cls, style, cell, cap})   a cell grid, same look as pgrid() in Python
     slider(label, min, max, val, step, onChange, fmt)   returns a <label>; .set(v) moves it
     btn(label, onClick, cls='btn')  row(...kids)  select([[value, label], ...], onChange)
     player(host, nSteps, render(i, stage), ms)   Prev / Next / Play / Restart over your render function
     gray(v)   inline style for a gray cell 0..255
     data      DATA.vis, the ledger
   Rules that keep the widgets honest:
     - Every number the widget shows that the prose also states comes from VIS.lib.data. If the widget recomputes it,
       compare and console.error on a mismatch; qa.py fails the build on console errors.
     - Text in the widget stays short and plain; the explanation lives in the review prose next to it.
     - Keep SVGs under 560 px wide and use touch-action: none on draggable ones (class vsvg does both). */
(function () {
  const {el, gridHTML, slider, btn, row, select, player, gray, data: V} = VIS.lib;

  /* example: a slider that shows a value wrapping vs saturating at 255 */
  VIS.register('wrap', host => {
    let v = 250, a = 10;
    const bars = el('div', {class: 'vbars'});
    const info = el('p', {class: 'vinfo'});
    const bar = (label, val, note) => `<div class="vbar"><span class="vlab">${label}</span><span class="vtrack"><span class="vfill" style="width:${val / 255 * 100}%"></span></span><span><b>${val}</b> <span class="dim">${note}</span></span></div>`;
    const upd = () => {
      const raw = v + a, wrap = ((raw % 256) + 256) % 256, sat = Math.max(0, Math.min(255, raw));
      if (V.wrap_example && v === 250 && a === 10 && wrap !== V.wrap_example) console.error('wrap widget disagrees with the ledger');
      bars.innerHTML = bar('exact', sat, raw > 255 ? `(${raw}, past the end)` : '') + bar('wraps', wrap, raw > 255 ? 'wrapped around' : '') + bar('saturates', sat, raw > 255 ? 'stopped at 255' : '');
      info.innerHTML = raw > 255 ? `${v} + ${a} = ${raw}. An 8-bit value holds 0 to 255, so wrapping gives <b>${wrap}</b> and saturating gives <b>255</b>.` : `${v} + ${a} = ${raw}: inside 0 to 255, so both agree.`;
    };
    host.append(row(slider('value', 0, 255, v, 1, x => { v = x; upd(); }), slider('add', -255, 255, a, 1, x => { a = x; upd(); })), bars, info);
    upd();
  });

  /* example: a step player over a computed grid (prefer the built-in 'steps' widget when frames can be built in Python) */
  VIS.register('fillgrid', host => {
    const rows = [[1, 2, 3], [4, 5, 6]], cells = [];
    rows.forEach((r, i) => r.forEach((_, j) => cells.push([i, j])));
    player(host, cells.length + 1, (k, stage) => {
      const g = rows.map((r, i) => r.map((v, j) => cells.findIndex(c => c[0] === i && c[1] === j) < k ? v : null));
      const cur = k < cells.length ? cells[k] : null;
      stage.innerHTML = gridHTML(g, {cls: (i, j, v) => cur && cur[0] === i && cur[1] === j ? 'hl empty' : v === null ? 'empty' : 'new', cap: 'fill in reading order'}) +
        `<p class="vinfo">${cur ? `Cell (${cur[0]}, ${cur[1]}) is next.` : 'Done.'}</p>`;
    }, 700);
  });
})();
