'use strict';
// md-sections.js — split a vault page into its "## " sections (v10.20, harvest #27). The
// engineering/*.md logs keep one KNOWLEDGE entry per section with a "**Date**: YYYY-MM-DD" line,
// and errors.md alone is ~200 KB, so recall embeds and points at a section there, not the file.
// Used by scripts/recall-embed-index.js (one vector per section) and scripts/recall.js (which
// section a lexical hit is in, and its age).

const SECTIONED = /^engineering\/[^/]+\.md$/;
const DATE_RE = /\*\*Date\*\*:\s*(\d{4}-\d{2}-\d{2})/;

/** Sections of a page body: [{ heading, start, end, date, text }], start/end = 0-based line indexes. */
function splitSections(body) {
  // CRLF pages (errors.md was 96% CRLF) hid every heading: '.' does not match '\r'.
  const lines = String(body || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let cur = null;
  lines.forEach((line, i) => {
    const h = /^## (.+)$/.exec(line);
    if (h) {
      cur = { heading: h[1].trim(), start: i, end: i, date: null };
      out.push(cur);
    } else if (cur) {
      cur.end = i;
      const d = cur.date ? null : DATE_RE.exec(line);
      if (d) cur.date = d[1];
    }
  });
  for (const s of out) s.text = lines.slice(s.start, s.end + 1).join('\n');
  return out;
}

module.exports = { SECTIONED, splitSections };
