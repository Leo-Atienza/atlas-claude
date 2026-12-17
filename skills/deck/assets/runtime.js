/* deck runtime v1: stage scaling, navigation, presenter window, native-chart drawing.
   Public surface for the exporter: window.deck = { count, index, go(i), slides }. */
(() => {
  const W = 1920, H = 1080;
  const root = document.querySelector('.deck');
  if (!root) return;
  const slides = [...root.querySelectorAll(':scope > .slide')];
  const presenter = new URLSearchParams(location.search).has('presenter');
  let index = 0, peer = presenter ? window.opener : null, startedAt = Date.now();

  function fit() {
    const availH = presenter ? innerHeight * 0.62 : innerHeight;
    const s = Math.min(innerWidth / W, availH / H);
    root.style.transform = `translate(${(innerWidth - W * s) / 2}px, ${(availH - H * s) / 2}px) scale(${s})`;
  }

  function slideTitle(slide) {
    if (!slide) return '';
    const h = slide.dataset.title || slide.querySelector('h1, h2, h3')?.textContent || '';
    return h.replace(/\s+/g, ' ').trim();
  }

  function notesOf(slide) {
    const n = slide.querySelector(':scope > .notes');
    return n ? n.textContent.replace(/^[ \t]+/gm, '').trim() : '';
  }

  function go(i, { tell = true } = {}) {
    index = Math.max(0, Math.min(slides.length - 1, i));
    slides.forEach((s, k) => {
      const on = k === index;
      s.classList.toggle('is-active', on);
      s.setAttribute('aria-hidden', String(!on));
      s.inert = !on;
    });
    if (location.hash !== `#${index + 1}`) history.replaceState(null, '', `#${index + 1}`);
    if (tell && peer && !peer.closed) peer.postMessage({ deck: 'go', index }, '*');
    if (presenter) renderPresenter();
    dispatchEvent(new CustomEvent('slidechange', { detail: { index } }));
  }

  // ---- presenter: a second window of the same file, synced by postMessage
  // with an explicit source check (no origin to check on file://).
  function openPresenter() {
    const url = `${location.href.split('#')[0].split('?')[0]}?presenter#${index + 1}`;
    peer = window.open(url, 'deck-presenter', 'width=1280,height=900');
  }

  function renderPresenter() {
    let panel = document.querySelector('.deck-presenter');
    if (!panel) {
      panel = document.createElement('div');
      panel.className = 'deck-presenter';
      panel.innerHTML = '<div class="p-notes"></div><div class="p-meta"><div class="p-clock" title="Click to reset"></div><div class="p-count"></div><div class="p-next"></div></div>';
      panel.querySelector('.p-clock').addEventListener('click', () => { startedAt = Date.now(); });
      document.body.append(panel);
      setInterval(tick, 1000);
    }
    panel.querySelector('.p-notes').textContent = notesOf(slides[index]) || '(no notes)';
    panel.querySelector('.p-count').textContent = `${index + 1} / ${slides.length}`;
    const next = slideTitle(slides[index + 1]);
    panel.querySelector('.p-next').textContent = next ? `Next: ${next}` : 'Last slide';
    tick();
  }

  function tick() {
    const clock = document.querySelector('.deck-presenter .p-clock');
    if (!clock) return;
    const sec = Math.floor((Date.now() - startedAt) / 1000);
    clock.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }

  addEventListener('message', (e) => {
    if (!peer || e.source !== peer || e.data?.deck !== 'go') return;
    go(Number(e.data.index) || 0, { tell: false });
  });

  // ---- input
  const NEXT = new Set(['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter']);
  const PREV = new Set(['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace']);
  addEventListener('keydown', (e) => {
    const t = e.target;
    if (e.ctrlKey || e.metaKey || e.altKey || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (NEXT.has(e.key)) go(index + 1);
    else if (PREV.has(e.key)) go(index - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(slides.length - 1);
    else if (e.key === 'f' || e.key === 'F') document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    else if ((e.key === 'p' || e.key === 'P') && !presenter) openPresenter();
    else if (e.key === 'b' || e.key === 'B' || e.key === '.') document.documentElement.classList.toggle('deck-blank');
    else return;
    e.preventDefault();
  });
  addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch' || e.target.closest('a, button, input, textarea, select')) return;
    go(index + (e.clientX < innerWidth / 3 ? -1 : 1));
  });
  addEventListener('hashchange', () => {
    const m = /^#(\d+)$/.exec(location.hash);
    if (m && Number(m[1]) - 1 !== index) go(Number(m[1]) - 1);
  });
  addEventListener('resize', fit);

  // ---- charts: <figure class="chart" data-chart='{"type":"bar","labels":[],"series":[{"name":"","values":[]}]}'>
  // drawn as SVG here; the PPTX exporter rebuilds the same spec as a native, editable chart.
  const NS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  }
  function palette(fig) {
    const cs = getComputedStyle(fig);
    return [1, 2, 3, 4, 5, 6].map((k) => cs.getPropertyValue(`--chart-${k}`).trim()).filter(Boolean)
      .concat(['currentColor']);
  }
  function fmt(v, unit) { return `${Number.isInteger(v) ? v : v.toFixed(1)}${unit || ''}`; }

  function drawBarOrLine(svg, spec, w, h, colors) {
    const top = 48, bottom = 64, plotH = h - top - bottom;
    const all = spec.series.flatMap((s) => s.values);
    const max = spec.max ?? (Math.max(...all, 0) || 1);
    const n = spec.labels.length, band = w / n;
    const y = (v) => top + plotH - (Math.max(v, 0) / max) * plotH;
    spec.labels.forEach((label, i) => {
      svg.append(el('text', { x: band * i + band / 2, y: h - 20, 'text-anchor': 'middle', class: 'chart-label' }, label));
    });
    if (spec.type === 'line') {
      spec.series.forEach((s, si) => {
        const pts = s.values.map((v, i) => `${band * i + band / 2},${y(v)}`).join(' ');
        svg.append(el('polyline', { points: pts, fill: 'none', stroke: colors[si % colors.length], 'stroke-width': 5, 'stroke-linejoin': 'round' }));
        s.values.forEach((v, i) => {
          svg.append(el('circle', { cx: band * i + band / 2, cy: y(v), r: 8, fill: colors[si % colors.length] }));
          svg.append(el('text', { x: band * i + band / 2, y: y(v) - 18, 'text-anchor': 'middle', class: 'chart-value' }, fmt(v, spec.unit)));
        });
      });
    } else {
      const k = spec.series.length, inner = band * 0.72, bw = inner / k;
      spec.series.forEach((s, si) => s.values.forEach((v, i) => {
        const x = band * i + (band - inner) / 2 + si * bw;
        svg.append(el('rect', { x: x + 3, y: y(v), width: Math.max(bw - 6, 1), height: top + plotH - y(v), fill: colors[si % colors.length] }));
        svg.append(el('text', { x: x + bw / 2, y: y(v) - 14, 'text-anchor': 'middle', class: 'chart-value' }, fmt(v, spec.unit)));
      }));
    }
    svg.append(el('line', { x1: 0, x2: w, y1: top + plotH, y2: top + plotH, stroke: 'currentColor', 'stroke-opacity': 0.35, 'stroke-width': 2 }));
  }

  function drawPie(svg, spec, w, h, colors) {
    const values = spec.series[0].values, total = values.reduce((a, b) => a + b, 0) || 1;
    const r = Math.min(h / 2 - 8, w * 0.28), cx = r + 8, cy = h / 2, hole = spec.type === 'doughnut' ? r * 0.58 : 0;
    let a0 = -Math.PI / 2;
    values.forEach((v, i) => {
      const a1 = a0 + (v / total) * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, a) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
      const d = hole
        ? `M${p(r, a0)}A${r},${r} 0 ${large} 1 ${p(r, a1)}L${p(hole, a1)}A${hole},${hole} 0 ${large} 0 ${p(hole, a0)}Z`
        : `M${cx},${cy}L${p(r, a0)}A${r},${r} 0 ${large} 1 ${p(r, a1)}Z`;
      svg.append(el('path', { d, fill: colors[i % colors.length] }));
      const ly = cy - (values.length * 52) / 2 + i * 52 + 26;
      svg.append(el('rect', { x: cx + r + 48, y: ly - 14, width: 24, height: 24, fill: colors[i % colors.length] }));
      svg.append(el('text', { x: cx + r + 88, y: ly + 8, class: 'chart-label' }, `${spec.labels[i]}  ${fmt((v / total) * 100, '%')}`));
      a0 = a1;
    });
  }

  function drawChart(fig) {
    let spec;
    try { spec = JSON.parse(fig.dataset.chart); } catch { fig.dataset.chartError = 'invalid JSON'; return; }
    if (!spec?.labels?.length || !spec?.series?.length) { fig.dataset.chartError = 'needs labels and series'; return; }
    fig.querySelector(':scope > svg.chart-svg')?.remove();
    const w = fig.clientWidth, h = fig.clientHeight - (fig.querySelector(':scope > figcaption')?.offsetHeight || 0);
    const svg = el('svg', { class: 'chart-svg', viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': fig.getAttribute('aria-label') || 'Chart' });
    (spec.type === 'pie' || spec.type === 'doughnut' ? drawPie : drawBarOrLine)(svg, spec, w, h, palette(fig));
    fig.prepend(svg);
  }

  document.querySelectorAll('figure.chart[data-chart]').forEach(drawChart);
  window.deck = { get index() { return index; }, count: slides.length, go, slides, notesOf, slideTitle };
  if (presenter) document.documentElement.classList.add('is-presenter');
  fit();
  const m = /^#(\d+)$/.exec(location.hash);
  go(m ? Number(m[1]) - 1 : 0, { tell: false });
})();
