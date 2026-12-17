// In-page DOM walker. Playwright serializes this function, so it must stay
// self-contained (no imports, no outer variables). One walk feeds both
// `deck check` and `deck pptx`: whatever the checker passes is what exports.
//
// Idea credit (re-implemented, no code copied): Slidev's pptx-editable walker
// (raster reasons, line boxes from Range rects, opacity folded into colours).

export function snapshotSlide(index) {
  const slide = window.deck.slides[index];
  const S = slide.getBoundingClientRect();
  const nodes = [];
  const fonts = new Set();
  let stamp = 0;

  const rgba = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c || '');
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const mix = (c, under, op = 1) => { const a = c[3] * op; return [0, 1, 2].map((k) => Math.round(c[k] * a + under[k] * (1 - a))).concat(1); };
  const rel = (r) => ({ x: r.left - S.left, y: r.top - S.top, w: r.width, h: r.height });
  // One element can yield several nodes (box + text + clip); keep its first stamp.
  const mark = (el) => { if (!el.dataset.deckNode?.startsWith(`${index}-`)) el.dataset.deckNode = `${index}-${++stamp}`; return el.dataset.deckNode; };
  const probe = document.createElement('i');
  const resolve = (c) => { probe.style.color = ''; probe.style.color = c; slide.append(probe); const v = rgba(getComputedStyle(probe).color); probe.remove(); return v; };
  const isIdentity = (t) => t === 'none' || /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(t);
  const family = (f) => f.split(',')[0].trim().replace(/^["']|["']$/g, '');

  function rasterReason(el, cs) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'svg') return 'svg';
    if (['canvas', 'video', 'iframe', 'object', 'embed', 'math'].includes(tag)) return tag;
    if (el.classList.contains('katex')) return 'math';
    if (cs.backgroundImage !== 'none') return 'background-image';
    if (cs.filter !== 'none') return 'filter';
    if ((cs.backdropFilter || cs.webkitBackdropFilter || 'none') !== 'none') return 'backdrop-filter';
    if (cs.mixBlendMode !== 'normal') return 'blend-mode';
    if (cs.clipPath !== 'none') return 'clip-path';
    if ((cs.maskImage || cs.webkitMaskImage || 'none') !== 'none') return 'mask';
    if (!isIdentity(cs.transform)) return 'transform';
    if (cs.writingMode.startsWith('vertical')) return 'vertical-text';
    return null;
  }
  // These reasons only change the box behind the text, so text inside stays native.
  const BACKDROP_ONLY = new Set(['background-image', 'filter', 'backdrop-filter', 'blend-mode', 'clip-path', 'mask']);

  // Visible borders as [top, right, bottom, left]; null where a side draws nothing.
  const sidesOf = (cs) => ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({
    w: parseFloat(cs[`border${s}Width`]) || 0, c: rgba(cs[`border${s}Color`]), style: cs[`border${s}Style`],
  })).map((b) => (b.w > 0 && b.style !== 'none' && b.c && b.c[3] > 0 ? b : null));

  function boxOf(el, cs, opacity) {
    const fill = rgba(cs.backgroundColor);
    const sides = sidesOf(cs);
    const hasFill = fill && fill[3] > 0;
    if (!hasFill && !sides.some(Boolean)) return null;
    return {
      kind: 'box', node: mark(el), rect: rel(el.getBoundingClientRect()), opacity, bleed: false,
      fill: hasFill ? fill : null, sides, radius: parseFloat(cs.borderTopLeftRadius) || 0,
      shadow: cs.boxShadow !== 'none' ? cs.boxShadow : null,
    };
  }

  function runStyle(el, opacity) {
    const cs = getComputedStyle(el);
    fonts.add(family(cs.fontFamily));
    const c = rgba(cs.color) || [0, 0, 0, 1];
    return {
      font: family(cs.fontFamily), size: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 600,
      italic: cs.fontStyle === 'italic', color: [c[0], c[1], c[2], c[3] * opacity],
      underline: cs.textDecorationLine.includes('underline'), strike: cs.textDecorationLine.includes('line-through'),
      spacing: parseFloat(cs.letterSpacing) || 0, transform: cs.textTransform,
      sup: cs.verticalAlign === 'super', sub: cs.verticalAlign === 'sub',
      href: el.closest('a[href]')?.getAttribute('href') || null,
    };
  }

  function caseOf(text, t) {
    if (t === 'uppercase') return text.toUpperCase();
    if (t === 'lowercase') return text.toLowerCase();
    if (t === 'capitalize') return text.replace(/\b\w/g, (ch) => ch.toUpperCase());
    return text;
  }

  // Inline content of a group of sibling nodes -> paragraphs of runs.
  function collectRuns(list, parent, opacity, pre) {
    const paras = [[]];
    const pseudo = (el, which) => {
      const p = getComputedStyle(el, which);
      const raw = p.content;
      if (!raw || raw === 'none' || raw === 'normal' || !/^["']/.test(raw)) return;
      const text = raw.slice(1, -1);
      if (text) paras[paras.length - 1].push({ text, ...runStyle(el, opacity), font: family(p.fontFamily), size: parseFloat(p.fontSize) });
    };
    const visit = (n) => {
      if (n.nodeType === 3) {
        let t = pre ? n.textContent : n.textContent.replace(/\s+/g, ' ');
        if (!t) return;
        const st = runStyle(n.parentElement, opacity);
        t = caseOf(t, st.transform);
        const parts = pre ? t.split('\n') : [t];
        parts.forEach((part, i) => {
          if (i > 0) paras.push([]);
          if (part) paras[paras.length - 1].push({ text: part, ...st });
        });
      } else if (n.nodeType === 1) {
        if (n.tagName === 'BR') { paras.push([]); return; }
        pseudo(n, '::before');
        n.childNodes.forEach(visit);
        pseudo(n, '::after');
      }
    };
    list.forEach(visit);
    for (const p of paras) {
      if (p.length) { p[0].text = p[0].text.replace(/^ +/, ''); p[p.length - 1].text = p[p.length - 1].text.replace(/ +$/, ''); }
    }
    return paras.filter((p) => p.some((r) => r.text.trim()));
  }

  function lineBoxes(list) {
    const range = document.createRange();
    range.setStartBefore(list[0]);
    range.setEndAfter(list[list.length - 1]);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (!rects.length) return null;
    const tops = [];
    for (const r of rects.sort((a, b) => a.top - b.top)) {
      if (!tops.some((t) => Math.abs(t - r.top) < r.height / 2)) tops.push(r.top);
    }
    const u = rects.reduce((a, r) => ({ l: Math.min(a.l, r.left), t: Math.min(a.t, r.top), r: Math.max(a.r, r.right), b: Math.max(a.b, r.bottom) }),
      { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity });
    return { content: rel({ left: u.l, top: u.t, width: u.r - u.l, height: u.b - u.t }), lines: tops.length };
  }

  function emitText(list, parent, ctx) {
    const cs = getComputedStyle(parent);
    const pre = /^pre/.test(cs.whiteSpace);
    const paras = collectRuns(list, parent, ctx.opacity, pre);
    if (!paras.length) return;
    const lb = lineBoxes(list);
    if (!lb) return;
    const pr = parent.getBoundingClientRect();
    const padL = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const padR = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
    const lh = cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight);
    const li = parent.tagName === 'LI' ? parent : null;
    const listType = li && cs.listStyleType !== 'none' ? li.parentElement.tagName.toLowerCase() : null;
    const align = { start: 'left', left: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify' }[cs.textAlign] || 'left';
    const box = { x: pr.left - S.left + padL, y: lb.content.y, w: pr.width - padL - padR, h: lb.content.h };
    const words = paras.flat().map((r) => r.text).join(' ').split(/\s+/).filter(Boolean).length;
    nodes.push({
      kind: 'text', node: mark(parent), rect: box, content: lb.content, lines: lb.lines, paras, align,
      lineHeight: lh, list: listType, listStart: listType === 'ol' ? Number(li.parentElement.start || 1) + [...li.parentElement.children].indexOf(li) : null,
      marker: listType ? rgba(getComputedStyle(li, '::marker').color) : null,
      container: ctx.container, backdrop: ctx.backdrop, bleed: ctx.bleed, words, role: parent.closest('footer, small, figcaption, .source, .meta, .kicker, [data-role="meta"]') ? 'meta' : 'body',
      textOnly: ctx.textOnly,
    });
  }

  function clipCheck(el, cs) {
    if (!/(hidden|clip)/.test(cs.overflow + cs.overflowX + cs.overflowY) || el === slide) return;
    if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
      nodes.push({ kind: 'clip', node: mark(el), rect: rel(el.getBoundingClientRect()), over: Math.max(el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth) });
    }
  }

  function walk(el, ctx) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || el.classList.contains('notes') || el.id === 'deck-claims') return;
    if (['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'].includes(el.tagName)) return;
    const opacity = ctx.opacity * Number(cs.opacity);
    if (opacity <= 0.01) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height < 1 && cs.overflow === 'visible' && !el.childNodes.length) return;
    const visible = cs.visibility === 'visible';
    const reason = el === slide ? null : rasterReason(el, cs);
    let next = { ...ctx, opacity, bleed: ctx.bleed || el.hasAttribute('data-bleed') };

    if (reason && !ctx.textOnly) {
      nodes.push({ kind: 'raster', node: mark(el), rect: rel(r), reason, backdropOnly: BACKDROP_ONLY.has(reason) });
      if (!BACKDROP_ONLY.has(reason)) return;
      next = { ...next, textOnly: true, container: rel(r) };
    } else if (el.matches('figure.chart[data-chart]') && !ctx.textOnly) {
      const cr = getComputedStyle(el);
      const pal = [1, 2, 3, 4, 5, 6].map((k) => cr.getPropertyValue(`--chart-${k}`).trim()).filter(Boolean).map(resolve);
      let spec = null;
      try { spec = JSON.parse(el.dataset.chart); } catch { /* reported by check */ }
      const svg = el.querySelector(':scope > svg.chart-svg');
      fonts.add(family(cr.fontFamily));
      nodes.push({
        kind: 'chart', node: mark(el), rect: rel((svg || el).getBoundingClientRect()), spec, error: el.dataset.chartError || null,
        palette: pal.length ? pal : [rgba(cr.color)], font: family(cr.fontFamily),
        color: rgba(cr.color), source: el.dataset.source || null,
      });
      el.querySelectorAll(':scope > figcaption').forEach((c) => walk(c, next));
      return;
    } else if (el.tagName === 'IMG' && !ctx.textOnly) {
      nodes.push({
        kind: 'image', node: mark(el), rect: rel(r), bleed: next.bleed, src: el.currentSrc || el.src, fit: cs.objectFit,
        radius: parseFloat(cs.borderTopLeftRadius) || 0, ok: el.complete && el.naturalWidth > 0, alt: el.alt || '',
        natural: [el.naturalWidth, el.naturalHeight], opacity,
      });
      return;
    } else if (el.tagName === 'TABLE' && !ctx.textOnly) {
      const rows = [...el.rows].map((row) => [...row.cells].map((cell) => {
        const c = getComputedStyle(cell);
        return { rect: rel(cell.getBoundingClientRect()), text: cell.innerText.trim(), style: runStyle(cell, opacity), fill: rgba(c.backgroundColor), align: c.textAlign, colspan: cell.colSpan, rowspan: cell.rowSpan, sides: sidesOf(c) };
      }));
      nodes.push({ kind: 'table', node: mark(el), rect: rel(r), rows });
      rows.flat().forEach((c) => fonts.add(c.style.font));
      return;
    } else if (visible && el !== slide && !ctx.textOnly) {
      const b = boxOf(el, cs, opacity);
      if (b) {
        b.bleed = next.bleed; nodes.push(b); next.container = b.rect;
        if (b.fill) next.backdrop = mix(b.fill, ctx.backdrop, b.opacity);
      }
      for (const which of ['::before', '::after']) {
        const p = getComputedStyle(el, which);
        if (p.content === '""' || p.content === "''") {
          const bg = rgba(p.backgroundColor);
          if ((bg && bg[3] > 0) || p.backgroundImage !== 'none' || parseFloat(p.borderTopWidth) > 0) nodes.push({ kind: 'pseudo', node: mark(el), rect: rel(r), which });
        }
      }
    }
    clipCheck(el, cs);

    // Group consecutive inline children into one text box; recurse into blocks.
    let group = [];
    const flush = () => { if (group.some((n) => n.textContent.trim())) emitText(group, el, next); group = []; };
    for (const child of el.childNodes) {
      if (child.nodeType === 3) { if (visible) group.push(child); continue; }
      if (child.nodeType !== 1) continue;
      const isBr = child.tagName === 'BR';
      const replaced = /^(img|svg|canvas|video|iframe|table)$/i.test(child.tagName);
      const inline = isBr || (getComputedStyle(child).display === 'inline' && !replaced
        && !child.querySelector('img, svg, canvas, video, iframe, table'));
      if (inline && visible) group.push(child);
      else { flush(); walk(child, next); }
    }
    flush();
  }

  // Slide background: the first opaque colour from the slide up to <html>.
  let bgColor = null;
  for (let e = slide; e && !bgColor; e = e.parentElement) {
    const c = rgba(getComputedStyle(e).backgroundColor);
    if (c && c[3] > 0) bgColor = c;
  }
  walk(slide, { opacity: 1, container: { x: 0, y: 0, w: S.width, h: S.height }, textOnly: false, bleed: false, backdrop: bgColor || [255, 255, 255, 1] });
  const claimsEl = document.getElementById('deck-claims');
  const visibleText = nodes.filter((n) => n.kind === 'text').map((n) => n.paras.map((p) => p.map((r) => r.text).join('')).join('\n')).join('\n');
  return {
    index, id: slide.dataset.slideId || null, layout: slide.dataset.layout || null,
    title: window.deck.slideTitle(slide), takeaway: slide.dataset.takeaway || null, notes: window.deck.notesOf(slide),
    w: S.width, h: S.height, bg: { color: bgColor || [255, 255, 255, 1], image: getComputedStyle(slide).backgroundImage !== 'none' },
    nodes, fonts: [...fonts], text: visibleText, claims: index === 0 && claimsEl ? claimsEl.textContent : null,
  };
}
