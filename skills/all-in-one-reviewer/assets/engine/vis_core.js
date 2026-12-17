/* Widget core. Each <div class="vis" data-vis="kind" data-...> in the page is filled in by VIS.mount(node).
   Course widgets register with VIS.register(kind, fn(host, data)) from widgets.js, using the helpers in VIS.lib.
   Every number a widget shows that also appears in the prose must come from DATA.vis (the ledger), so the picture
   and the text cannot drift apart; a widget that recomputes a value should console.error if it disagrees, and
   qa.py fails on console errors. */
(function () {
  const V = DATA.vis || {};
  const el = (tag, attrs, ...kids) => {
    const n = tag === 'svg' ? document.createElementNS('http://www.w3.org/2000/svg', 'svg') : document.createElement(tag);
    for (const k in attrs || {}) { if (k === 'html') n.innerHTML = attrs[k]; else if (k.startsWith('on')) n.addEventListener(k.slice(2), attrs[k]); else n.setAttribute(k, attrs[k]); }
    kids.flat().forEach(c => n.append(c instanceof Node ? c : document.createTextNode(String(c))));
    return n;
  };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  /* a table of cells; opt.cls(i, j, v) -> class, opt.style(i, j, v) -> inline style, opt.cell(v, i, j) -> text */
  const gridHTML = (rows, opt = {}) => {
    const cls = opt.cls || (() => '');
    const cell = opt.cell || (v => v === null || v === undefined ? '' : v);
    return `<figure class="gridfig ${opt.fig || ''}"><table class="grid"><tbody>${rows.map((r, i) =>
      `<tr>${r.map((v, j) => `<td class="${cls(i, j, v)}" ${opt.style ? `style="${opt.style(i, j, v)}"` : ''}>${cell(v, i, j)}</td>`).join('')}</tr>`).join('')}</tbody></table>${opt.cap ? `<figcaption>${opt.cap}</figcaption>` : ''}</figure>`;
  };
  const slider = (label, min, max, val, step, on, fmtv) => {
    const id = 'sl' + Math.random().toString(36).slice(2, 8);
    const wrap = el('label', {class: 'vslider', for: id});
    const out = el('span', {class: 'vval'}, fmtv ? fmtv(val) : val);
    const inp = el('input', {type: 'range', id, min, max, value: val, step: step || 1});
    inp.addEventListener('input', () => { out.textContent = fmtv ? fmtv(+inp.value) : inp.value; on(+inp.value); });
    wrap.append(el('span', {class: 'vlab'}, label), inp, out);
    wrap.set = v => { inp.value = v; out.textContent = fmtv ? fmtv(v) : v; };
    return wrap;
  };
  const btn = (label, on, cls = 'btn') => el('button', {class: cls, type: 'button', onclick: on}, label);
  const row = (...kids) => el('div', {class: 'vrow'}, ...kids);
  const select = (options, on) => { const s = el('select', {class: 'vselect'}, ...options.map(o => el('option', {value: Array.isArray(o) ? o[0] : o}, Array.isArray(o) ? o[1] : o))); s.addEventListener('change', () => on(s.value)); return s; };
  /* a step player: Prev / Next / Play / Restart, calls render(i, stage) */
  function player(host, n, render, ms = 900) {
    let i = 0, timer = null;
    const stage = el('div', {class: 'vstage'});
    const lab = el('span', {class: 'vstep'});
    const stop = () => { if (timer) { clearInterval(timer); timer = null; play.textContent = 'Play'; } };
    const go = k => { i = (k + n) % n; lab.textContent = `Step ${i + 1} of ${n}`; render(i, stage); };
    const play = btn('Play', () => { if (timer) return stop(); play.textContent = 'Pause'; timer = setInterval(() => { if (i === n - 1) { stop(); return; } go(i + 1); }, ms); }, 'btn primary');
    host.append(stage, row(btn('Prev', () => { stop(); go(i - 1); }), btn('Next', () => { stop(); go(i + 1); }), play, btn('Restart', () => { stop(); go(0); }), lab));
    go(0);
    return go;
  }
  const gray = v => `background:rgb(${v},${v},${v});color:${v > 140 ? '#111' : '#fff'}`;

  const W = {};

  /* ---- built-in: a step player over prebuilt frames.
     <div class="vis" data-vis="steps" data-id="NAME" data-ms="1200"> reads DATA.vis.steps[NAME] =
     [{html: '<figure>…</figure>', note: 'what this step shows'}, ...]. Frames are built in Python, so the numbers
     in them come from the ledger. Good for worked examples (fill a grid cell by cell, walk a formula). */
  W.steps = (host, data) => {
    const frames = (V.steps || {})[data.id];
    if (!frames || !frames.length) { console.error('steps widget: no frames for', data.id); return; }
    player(host, frames.length, (i, stage) => {
      stage.innerHTML = frames[i].html + (frames[i].note ? `<p class="vinfo">${frames[i].note}</p>` : '');
    }, +data.ms || 1200);
  };

  /* ---- built-in: reveal-on-click list, for recall practice.
     <div class="vis" data-vis="reveal" data-id="NAME"> reads DATA.vis.reveal[NAME] = {prompt, items: [[label, detail], ...]}.
     The learner tries to recall every item, then clicks to uncover them one by one. */
  W.reveal = (host, data) => {
    const d = (V.reveal || {})[data.id];
    if (!d) { console.error('reveal widget: no data for', data.id); return; }
    let shown = 0;
    const list = el('ol', {class: 'vreveal'});
    const info = el('p', {class: 'vinfo'}, d.prompt || 'Say every item from memory, then reveal them one at a time.');
    const draw = () => {
      list.innerHTML = d.items.map((it, k) => `<li class="${k < shown ? 'on' : 'off'}"><b>${k < shown ? it[0] : '?'}</b>${k < shown && it[1] ? ' <span class="dim">' + it[1] + '</span>' : ''}</li>`).join('');
    };
    host.append(info, list, row(btn('Reveal next', () => { shown = Math.min(d.items.length, shown + 1); draw(); }, 'btn primary'), btn('Reveal all', () => { shown = d.items.length; draw(); }), btn('Hide', () => { shown = 0; draw(); })));
    draw();
  };

  window.VIS = {
    lib: {el, esc, gridHTML, slider, btn, row, select, player, gray, data: V},
    register(kind, fn) { W[kind] = fn; },
    kinds() { return Object.keys(W); },
    mount(node) {
      const kind = node.dataset.vis;
      if (!W[kind]) { console.error('unknown widget kind', kind); node.remove(); return; }
      node.classList.add('vis-ready');
      try { W[kind](node, node.dataset); } catch (e) { console.error('widget failed', kind, e); node.innerHTML = '<p class="dim">(picture unavailable)</p>'; }
    },
    mountVisible() { document.querySelectorAll('.panel:not([hidden]) .vis[data-vis]:not(.vis-ready)').forEach(n => window.VIS.mount(n)); },
  };
})();
