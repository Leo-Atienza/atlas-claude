// Pure deck checks over walker snapshots (lib/snapshot.js). No browser here, so
// every rule is unit-testable. Sizes are stage px on the 1920x1080 canvas
// (1 stage px = 0.5 pt in the 13.33 in wide PPTX).
//
// Idea credits (re-implemented): measured overflow + fix-by-size ladder (guizang),
// copy budgets and leftover-placeholder detection (dashi), numbers that never
// appear in the source (slides_maker trace_composed), talk time at ~140 wpm.

export const LIMITS = {
  fontError: { body: 22, meta: 18 },
  fontWarn: { body: 28, meta: 20 },
  words: { speaker: { warn: 45, error: 90 }, reading: { warn: 130, error: 200 } },
  safeMargin: 40,
  tolerance: 2,
  contrast: { normal: 4.5, large: 3, largeAt: 40 },
  wpm: 140,
  repeatRun: 3,
};

const PLACEHOLDER = /\b(lorem|ipsum|todo|tbd|fixme|placeholder|your (?:title|text|name|logo) here|insert (?:text|image|logo|chart)|x{2,}%?)\b|\[(?:add|insert|todo|tbd)[^\]]*\]/i;
const STAT = /(?:[$€£¥]\s?\d[\d,.]*(?:\s?(?:k|m|bn|b|million|billion|trillion|thousand))?\b)|(?:\b\d[\d,.]*\s?(?:%|percent\b|x\b|×|k\b|m\b|bn\b|million\b|billion\b|trillion\b|thousand\b))|(?:\b\d{1,3}(?:,\d{3})+\b)|(?:\b\d+\.\d+\b)/gi;

export const norm = (s) => String(s).toLowerCase().replace(/[\s,]/g, '').replace(/×/g, 'x');

/** Figures that need a source: money, percents, multipliers, magnitudes, decimals, grouped thousands. */
export function statTokens(text) {
  return [...new Set((String(text).match(STAT) || []).map((t) => t.trim()))];
}

export function parseClaims(raw) {
  if (raw == null) return { claims: [], error: null };
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return { claims: [], error: 'deck-claims must be a JSON array' };
    return { claims: v.map((c) => ({ claim: String(c?.claim ?? ''), source: String(c?.source ?? '').trim() })), error: null };
  } catch (e) {
    return { claims: [], error: `deck-claims is not valid JSON: ${e.message}` };
  }
}

export function fixHint(px) {
  if (px <= 40) return `nudge: trim padding or gaps by ~${Math.ceil(px)}px`;
  if (px <= 120) return 'tighten: smaller gaps, or one step down in type size (stay above the floor)';
  return 'restructure: split the slide or switch layout; never shrink body text below the floor';
}

// ---- colour
export function luminance([r, g, b]) {
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
export function contrastNeed(sizePx, bold) {
  const L = LIMITS.contrast;
  return sizePx >= L.largeAt || (bold && sizePx >= L.largeAt * 0.75) ? L.large : L.normal;
}

// ---- geometry
const right = (r) => r.x + r.w;
const bottom = (r) => r.y + r.h;
export function overlap(a, b) {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return w > LIMITS.tolerance && h > LIMITS.tolerance ? { w, h } : null;
}
/** How far `inner` sticks out of `outer` (max over the four sides), 0 when inside. */
export function escape(inner, outer) {
  return Math.max(0, outer.x - inner.x, inner.y < outer.y ? outer.y - inner.y : 0, right(inner) - right(outer), bottom(inner) - bottom(outer));
}

const sample = (n) => n.paras.flat().map((r) => r.text).join('').replace(/\s+/g, ' ').trim().slice(0, 60);

function textIssues(snap, texts, add) {
  const T = LIMITS.tolerance;
  for (const t of texts) {
    const out = escape(t.content, t.container);
    const isSlide = t.container.w >= snap.w - 1 && t.container.h >= snap.h - 1;
    if (out > T && !t.bleed) add('error', isSlide ? 'OFF_SLIDE' : 'TEXT_ESCAPES_BOX', `"${sample(t)}" sticks out ${Math.ceil(out)}px`, t, out);
    const runs = t.paras.flat();
    const min = Math.min(...runs.map((r) => r.size));
    const lvl = min < LIMITS.fontError[t.role] ? 'error' : min < LIMITS.fontWarn[t.role] ? 'warn' : null;
    if (lvl) add(lvl, 'FONT_TOO_SMALL', `${min}px text (${t.role} floor ${LIMITS.fontWarn[t.role]}px): "${sample(t)}"`, t);
    const m = LIMITS.safeMargin, c = t.content;
    if (!t.bleed && (c.x < m || c.y < m || right(c) > snap.w - m || bottom(c) > snap.h - m) && out <= T) {
      add('warn', 'EDGE_CROWD', `"${sample(t)}" is within ${m}px of the slide edge`, t);
    }
    const ph = runs.map((r) => r.text).join('').match(PLACEHOLDER);
    if (ph) add('error', 'PLACEHOLDER', `leftover placeholder "${ph[0]}" in "${sample(t)}"`, t);
  }
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const o = overlap(texts[i].content, texts[j].content);
      if (o) add('error', 'TEXT_OVERLAP', `"${sample(texts[i])}" overlaps "${sample(texts[j])}" (${Math.ceil(o.w)}x${Math.ceil(o.h)}px)`, texts[i], Math.min(o.w, o.h));
    }
  }
}

function otherIssues(snap, add) {
  const texts = snap.nodes.filter((n) => n.kind === 'text');
  for (const n of snap.nodes) {
    if (n.kind === 'clip') {
      const cut = texts.filter((t) => overlap(t.content, n.rect)).map((t) => escape(t.content, n.rect)).filter((px) => px > LIMITS.tolerance);
      if (cut.length) add('error', 'CLIPPED', `text cut off by an overflow:hidden box (${Math.ceil(Math.max(...cut))}px hidden)`, n, Math.max(...cut));
    } else if (n.kind === 'image' && !n.ok) add('error', 'BROKEN_IMAGE', `image failed to load: ${n.src}`, n);
    else if (n.kind === 'image' && !n.alt) add('warn', 'NO_ALT', `image has no alt text: ${String(n.src).slice(-60)}`, n);
    else if (n.kind === 'chart') {
      if (n.error || !n.spec) add('error', 'CHART_ERROR', `chart spec: ${n.error || 'invalid JSON'}`, n);
      if (!n.source) add('error', 'UNSOURCED_CHART', 'chart has no data-source attribute', n);
    } else if (n.kind === 'pseudo') add('warn', 'PSEUDO_DECOR', `${n.which} decoration will not export to PPTX; use a real element`, n);
    else if (n.kind === 'raster') add('info', 'RASTER', `exports to PPTX as a picture (${n.reason})`, n);
    if ((n.kind === 'box' || n.kind === 'image') && !n.bleed) {
      const out = escape(n.rect, { x: 0, y: 0, w: snap.w, h: snap.h });
      if (out > LIMITS.tolerance) add('warn', 'OFF_SLIDE', `${n.kind} extends ${Math.ceil(out)}px past the slide (add data-bleed if intended)`, n, out);
    }
  }
}

/** Issues for one slide snapshot. `density` is "speaker" or "reading". */
export function checkSlide(snap, { density = 'speaker' } = {}) {
  const issues = [];
  const add = (level, code, msg, n, px) => issues.push({
    level, code, slide: snap.index + 1, id: snap.id, msg, node: n?.node ?? null,
    ...(px ? { px: Math.ceil(px), hint: fixHint(px) } : {}),
  });
  const texts = snap.nodes.filter((n) => n.kind === 'text');
  textIssues(snap, texts, add);
  otherIssues(snap, add);
  const words = texts.filter((t) => t.role === 'body').reduce((a, t) => a + t.words, 0);
  const budget = LIMITS.words[density] || LIMITS.words.speaker;
  if (words > budget.error) add('error', 'TOO_DENSE', `${words} words (${density} budget ${budget.warn}); split the slide or move detail to notes`);
  else if (words > budget.warn) add('warn', 'DENSE', `${words} words (${density} budget ${budget.warn})`);
  if (density === 'speaker' && !snap.notes) add('warn', 'NO_NOTES', 'no speaker notes (<aside class="notes">)');
  return { issues, words };
}

/** Whole-deck pass: per-slide issues plus ids, rhythm, claims and talk time. */
export function checkDeck(snaps, { density = 'speaker', minutes = null, claimsRaw = null } = {}) {
  const issues = [];
  const deckAdd = (level, code, msg, slide = null) => issues.push({ level, code, slide, id: null, msg });
  let totalWords = 0;
  for (const s of snaps) {
    const r = checkSlide(s, { density });
    issues.push(...r.issues);
    totalWords += s.notes ? s.notes.split(/\s+/).filter(Boolean).length : r.words;
  }
  const ids = snaps.map((s) => s.id);
  ids.forEach((id, i) => {
    if (!id) deckAdd('warn', 'NO_SLIDE_ID', 'slide has no data-slide-id (notes and reviews key on it)', i + 1);
    else if (ids.indexOf(id) !== i) deckAdd('error', 'DUPLICATE_ID', `data-slide-id "${id}" repeats slide ${ids.indexOf(id) + 1}`, i + 1);
  });
  for (let i = LIMITS.repeatRun - 1; i < snaps.length; i++) {
    const run = snaps.slice(i - LIMITS.repeatRun + 1, i + 1).map((s) => s.layout);
    if (run[0] && run.every((l) => l === run[0])) deckAdd('warn', 'LAYOUT_REPEAT', `${LIMITS.repeatRun} slides in a row use layout "${run[0]}"`, i + 1);
  }
  const { claims, error } = parseClaims(claimsRaw);
  if (error) deckAdd('error', 'CLAIMS_INVALID', error);
  claims.filter((c) => !c.source).forEach((c) => deckAdd('error', 'CLAIM_NO_SOURCE', `claim "${c.claim}" has an empty source`));
  claims.filter((c) => PLACEHOLDER.test(c.claim + c.source)).forEach((c) => deckAdd('error', 'PLACEHOLDER', `claims ledger entry "${c.claim}" still holds a placeholder`));
  const ledger = claims.filter((c) => c.source).map((c) => norm(c.claim));
  for (const s of snaps) {
    for (const tok of statTokens(s.text)) {
      if (!ledger.some((c) => c.includes(norm(tok)))) deckAdd('error', 'UNSOURCED_FIGURE', `"${tok}" is not in the claims ledger (#deck-claims)`, s.index + 1);
    }
  }
  if (minutes) {
    const est = totalWords / LIMITS.wpm;
    if (est > minutes) deckAdd('warn', 'OVER_TIME', `~${est.toFixed(1)} min of speech for a ${minutes} min slot`);
    else if (est < minutes * 0.55) deckAdd('warn', 'UNDER_TIME', `~${est.toFixed(1)} min of speech for a ${minutes} min slot`);
  }
  const count = (lvl) => issues.filter((i) => i.level === lvl).length;
  return { ok: count('error') === 0, errors: count('error'), warnings: count('warn'), issues, claims: claims.length };
}
