// Snapshot IR -> editable PPTX through pptxgenjs. Text, boxes, borders, tables
// and charts stay native; only nodes with a raster reason (or a whole slide past
// RASTER_LIMIT) become pictures. Returns a loss report naming every compromise.
//
// Idea credits (re-implemented): Slidev pptx-editable (wrap headroom, raster
// reasons, 60% whole-slide fallback, loss report); dashi (text kept native over
// a rastered backdrop).
import PptxGenJS from 'pptxgenjs';

export const PX_PER_IN = 144; // 1920 px stage = 13.333 in LAYOUT_WIDE
export const RASTER_LIMIT = 0.6;
const OFFICE_FONTS = new Set(['aptos', 'calibri', 'cambria', 'candara', 'consolas', 'constantia', 'corbel', 'georgia',
  'segoe ui', 'arial', 'times new roman', 'verdana', 'tahoma', 'trebuchet ms', 'bahnschrift', 'garamond', 'century gothic',
  'gill sans mt', 'rockwell', 'franklin gothic medium', 'courier new', 'sitka text', 'arial black', 'impact']);
const GENERIC = { 'sans-serif': 'Segoe UI', serif: 'Georgia', monospace: 'Consolas', 'system-ui': 'Segoe UI', cursive: 'Segoe Script' };

const inch = (px) => +(px / PX_PER_IN).toFixed(4);
const pt = (px) => +(px / 2).toFixed(2);
export const hex = (c) => (c ? c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase() : '000000');
const transparency = (a) => Math.round((1 - a) * 100);
const fontFace = (f) => GENERIC[f] || f;
export const mixOver = (c, under) => [0, 1, 2].map((k) => Math.round(c[k] * c[3] + under[k] * (1 - c[3]))).concat(1);

/** Share of the slide covered by raster nodes (backdrop rasters included). */
export function rasterShare(snap) {
  const area = snap.nodes.filter((n) => n.kind === 'raster').reduce((a, n) => {
    const w = Math.max(0, Math.min(n.rect.x + n.rect.w, snap.w) - Math.max(n.rect.x, 0));
    const h = Math.max(0, Math.min(n.rect.y + n.rect.h, snap.h) - Math.max(n.rect.y, 0));
    return a + w * h;
  }, 0);
  return Math.min(1, area / (snap.w * snap.h));
}

/** Should this slide ship as one picture? Returns the reason or null. */
export function fallbackReason(snap, forced) {
  if (forced) return 'data-pptx="image"';
  const share = rasterShare(snap);
  if (share > RASTER_LIMIT) return `${Math.round(share * 100)}% of the slide is raster`;
  const hasText = snap.nodes.some((n) => n.kind === 'text' || n.kind === 'table' || n.kind === 'chart');
  if (!hasText && snap.nodes.some((n) => n.kind === 'raster')) return 'no native text to keep';
  return null;
}

/** PowerPoint sets text a little wider than Chromium: widen boxes by 2% (min 4px) away from the alignment edge. */
export function textBox(n) {
  const extra = Math.max(4, n.rect.w * 0.02);
  const x = n.align === 'center' ? n.rect.x - extra / 2 : n.align === 'right' ? n.rect.x - extra : n.rect.x;
  return { x, y: n.content.y, w: n.rect.w + extra, h: Math.max(n.content.h, n.lineHeight) + 2 };
}

function runOptions(r, n, paraOpts) {
  const color = r.color[3] < 0.99 ? mixOver(r.color, n.backdrop || [255, 255, 255, 1]) : r.color;
  return {
    ...paraOpts, fontFace: fontFace(r.font), fontSize: pt(r.size), bold: r.bold, italic: r.italic, color: hex(color),
    ...(r.underline ? { underline: { style: 'sng' } } : {}), ...(r.strike ? { strike: 'sngStrike' } : {}),
    ...(r.spacing ? { charSpacing: pt(r.spacing) } : {}), ...(r.sup ? { superscript: true } : {}), ...(r.sub ? { subscript: true } : {}),
    ...(r.href && /^https?:|^mailto:/.test(r.href) ? { hyperlink: { url: r.href } } : {}),
  };
}

export function textRuns(n) {
  const indentPx = Math.round((n.paras[0]?.[0]?.size || 32) * 1.2);
  const bullet = n.list === 'ul' ? { indent: pt(indentPx) } : n.list === 'ol' ? { type: 'number', startAt: n.listStart || 1, indent: pt(indentPx) } : null;
  const paraOpts = { align: n.align, lineSpacing: pt(n.lineHeight), ...(bullet ? { bullet } : {}) };
  const out = [];
  n.paras.forEach((p, pi) => p.forEach((r, ri) => {
    out.push({ text: r.text, options: { ...runOptions(r, n, paraOpts), ...(ri === p.length - 1 && pi < n.paras.length - 1 ? { breakLine: true } : {}) } });
  }));
  return { runs: out, indentPx: bullet ? indentPx : 0 };
}

export function parseShadow(css) {
  const m = /rgba?\(([^)]+)\)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(css || '');
  if (!m || /inset/.test(css)) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  const [dx, dy, blur] = [Number(m[2]), Number(m[3]), Number(m[4])];
  return {
    type: 'outer', color: hex(p), opacity: +(p.length > 3 ? p[3] : 1).toFixed(2), blur: pt(blur),
    offset: pt(Math.hypot(dx, dy)), angle: Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360),
  };
}

function addBox(pres, slide, n) {
  const { x, y, w, h } = n.rect;
  const uniform = n.sides.every((s) => s && n.sides[0] && s.w === n.sides[0].w && hex(s.c) === hex(n.sides[0].c));
  const radius = Math.min(n.radius, w / 2, h / 2);
  const shadow = parseShadow(n.shadow);
  slide.addShape(radius > 0.5 ? pres.ShapeType.roundRect : pres.ShapeType.rect, {
    x: inch(x), y: inch(y), w: inch(w), h: inch(h),
    fill: n.fill ? { color: hex(n.fill), transparency: transparency(n.fill[3] * n.opacity) } : { type: 'none' },
    line: uniform ? { color: hex(n.sides[0].c), width: pt(n.sides[0].w), transparency: transparency(n.sides[0].c[3]) } : { type: 'none' },
    ...(radius > 0.5 ? { rectRadius: inch(radius) } : {}), ...(shadow ? { shadow } : {}),
  });
  if (uniform) return;
  const rects = [{ x, y, w, h: 0 }, { x: x + w, y, w: 0, h }, { x, y: y + h, w, h: 0 }, { x, y, w: 0, h }];
  n.sides.forEach((s, i) => {
    if (!s) return;
    const r = rects[i], thick = s.w;
    const box = i % 2 ? { x: i === 1 ? r.x - thick : r.x, y: r.y, w: thick, h: r.h } : { x: r.x, y: i === 2 ? r.y - thick : r.y, w: r.w, h: thick };
    slide.addShape(pres.ShapeType.rect, { x: inch(box.x), y: inch(box.y), w: inch(box.w), h: inch(box.h), fill: { color: hex(s.c), transparency: transparency(s.c[3] * n.opacity) }, line: { type: 'none' } });
  });
}

function addText(slide, n) {
  const b = textBox(n);
  const { runs, indentPx } = textRuns(n);
  slide.addText(runs, {
    x: inch(b.x - indentPx), y: inch(b.y), w: inch(b.w + indentPx), h: inch(b.h), margin: 0, valign: 'top',
    wrap: n.lines > 1, fit: 'none', isTextBox: true,
  });
}

function addChart(pres, slide, n, loss) {
  const s = n.spec;
  if (!s?.labels?.length || !s?.series?.length) { loss.push({ slide: n.slide, kind: 'chart-skipped', detail: 'invalid chart spec' }); return; }
  const type = { bar: pres.ChartType.bar, line: pres.ChartType.line, pie: pres.ChartType.pie, doughnut: pres.ChartType.doughnut }[s.type] || pres.ChartType.bar;
  const round = s.type === 'pie' || s.type === 'doughnut';
  const ink = hex(n.color || [0, 0, 0, 1]);
  slide.addChart(type, s.series.map((ser) => ({ name: ser.name || '', labels: s.labels, values: ser.values })), {
    x: inch(n.rect.x), y: inch(n.rect.y), w: inch(n.rect.w), h: inch(n.rect.h),
    // One series: PowerPoint colours each point from the list, so give it one colour (the HTML draws one).
    chartColors: (round || s.series.length > 1 ? n.palette : n.palette.slice(0, 1)).map(hex), showValue: !round,
    catAxisMajorTickMark: 'none', catAxisMinorTickMark: 'none', catAxisLineColor: ink, showPercent: round, showLegend: round || s.series.length > 1,
    legendPos: round ? 'r' : 't', legendFontFace: fontFace(n.font), legendFontSize: 12, legendColor: ink,
    dataLabelColor: ink, dataLabelFontFace: fontFace(n.font), dataLabelFontSize: 12, dataLabelPosition: round ? 'bestFit' : 'outEnd',
    ...(s.unit && !round ? { dataLabelFormatCode: `0.#"${s.unit.replace(/"/g, '')}"` } : {}),
    catAxisLabelColor: ink, catAxisLabelFontFace: fontFace(n.font), catAxisLabelFontSize: 12,
    valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' }, valAxisLineShow: false,
    barGapWidthPct: 40, holeSize: s.type === 'doughnut' ? 58 : undefined, lineSize: 3, lineDataSymbolSize: 9,
    ...(s.max ? { valAxisMaxVal: s.max } : {}),
  });
}

function addTable(slide, n) {
  const widest = n.rows.reduce((a, r) => (r.length > a.length ? r : a), []);
  const rows = n.rows.map((row) => row.map((c) => ({
    text: c.text,
    options: {
      fontFace: fontFace(c.style.font), fontSize: pt(c.style.size), bold: c.style.bold, color: hex(c.style.color),
      fill: c.fill && c.fill[3] > 0 ? { color: hex(c.fill) } : undefined, align: c.align === 'center' ? 'center' : /right|end/.test(c.align) ? 'right' : 'left',
      valign: 'middle', margin: 6, ...(c.colspan > 1 ? { colspan: c.colspan } : {}), ...(c.rowspan > 1 ? { rowspan: c.rowspan } : {}),
      border: (c.sides || [null, null, null, null]).map((s) => (s ? { type: 'solid', pt: pt(s.w), color: hex(s.c) } : { type: 'none' })),
    },
  })));
  slide.addTable(rows, {
    x: inch(n.rect.x), y: inch(n.rect.y), w: inch(n.rect.w), colW: widest.map((c) => inch(c.rect.w)),
    rowH: n.rows.map((r) => inch(r[0]?.rect.h || 40)),
  });
}

/**
 * Build the deck. `slides` = [{ snap, pics: { [node]: base64png }, full: base64png|null, bg: base64png|null, fallback: reason|null }].
 * Writes `out` and returns { loss, fonts, fallbackSlides }.
 */
export async function buildPptx(slides, { out, title = 'Deck', author = '' }) {
  const pres = new PptxGenJS();
  pres.layout = 'LAYOUT_WIDE';
  pres.title = title;
  if (author) pres.author = author;
  const loss = [];
  const fonts = new Set();
  for (const { snap, pics, full, bg, fallback } of slides) {
    const slide = pres.addSlide();
    const no = snap.index + 1;
    if (snap.notes) slide.addNotes(snap.notes);
    if (fallback) {
      slide.addImage({ data: `image/png;base64,${full}`, x: 0, y: 0, w: inch(snap.w), h: inch(snap.h), altText: snap.title || `Slide ${no}` });
      loss.push({ slide: no, kind: 'whole-slide-image', detail: fallback });
      continue;
    }
    slide.background = bg ? { data: `image/png;base64,${bg}` } : { color: hex(snap.bg.color) };
    if (bg) loss.push({ slide: no, kind: 'raster', detail: 'slide background-image' });
    for (const n of snap.nodes) {
      n.slide = no;
      if (n.kind === 'box') {
        addBox(pres, slide, n);
        if (n.shadow && !parseShadow(n.shadow)) loss.push({ slide: no, kind: 'dropped', detail: `box-shadow "${n.shadow.slice(0, 40)}"` });
      } else if (n.kind === 'text') {
        addText(slide, n);
        n.paras.flat().forEach((r) => fonts.add(fontFace(r.font)));
        if (n.marker && hex(n.marker) !== hex(n.paras[0][0].color)) loss.push({ slide: no, kind: 'approximated', detail: 'list marker colour (PowerPoint bullets take the text colour)' });
      }
      else if (n.kind === 'chart') addChart(pres, slide, n, loss);
      else if (n.kind === 'table') addTable(slide, n);
      else if ((n.kind === 'image' || n.kind === 'raster') && pics[n.node]) {
        slide.addImage({ data: `image/png;base64,${pics[n.node]}`, x: inch(n.rect.x), y: inch(n.rect.y), w: inch(n.rect.w), h: inch(n.rect.h), altText: n.alt || n.reason || '' });
        if (n.kind === 'raster') loss.push({ slide: no, kind: 'raster', detail: n.reason });
      } else if (n.kind === 'pseudo') loss.push({ slide: no, kind: 'dropped', detail: `${n.which} decoration` });
    }
  }
  await pres.writeFile({ fileName: out });
  const fontList = [...fonts].map((f) => ({ font: f, office: OFFICE_FONTS.has(f.toLowerCase()) }));
  const seen = new Set();
  const unique = loss.filter((l) => { const k = `${l.slide}|${l.kind}|${l.detail}`; return !seen.has(k) && seen.add(k); });
  return { loss: unique, fonts: fontList, fallbackSlides: unique.filter((l) => l.kind === 'whole-slide-image').map((l) => l.slide) };
}
