#!/usr/bin/env node
/**
 * fetch-cascade-router.js — UserPromptSubmit module (runs inside
 * prompt-router.js; standalone entry kept for direct invocation).
 *
 * Fires ONLY when the user's prompt contains a URL. Injects the fetch cascade
 * (crwl → Firecrawl MCP → WebFetch) with the literal command, BEFORE the first
 * retrieval attempt is made.
 *
 * Origin: 2026-08-14, a Reddit link (KNOWLEDGE-231). Four fetch routes failed
 * and "the site is unreachable" went to the user, while `crwl` — which reads that
 * page in one call — was never tried. The cascade existed in CLAUDE.md prose,
 * and prose only fires if it happens to be recalled at the right moment.
 *
 * Two hooks now cover this, deliberately:
 *   - this one   → PROACTIVE: names the strongest rung before the weakest is tried
 *   - tool-failure-handler.js → REACTIVE: names it again at the moment of failure
 * The proactive one prevents the wasted attempts; the reactive one is the net
 * for URLs that arrive mid-task rather than in the prompt.
 *
 * Modeled on preview-health-gate.js, which does exactly this for the visual
 * -verification ladder (and is why preview failures degrade gracefully while
 * fetch failures did not).
 *
 * Self-scoping: the injected text tells Claude to act only if it is actually
 * going to read the URL, so a pasted-for-context link costs nothing.
 * Fail-open: any error → silent exit 0. Never blocks.
 */

'use strict';

const { readStdin, injectContext, isHookEnabled } = require('./lib');

// Matches http(s) URLs and bare domains like `reddit.com/r/x`. Deliberately
// loose — a false positive costs one short paragraph of context, a false
// negative costs the failure this hook exists to prevent.
const URL_RE = /\bhttps?:\/\/\S+|\b[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*/i;

const MESSAGE =
  'FETCH PREFLIGHT (a URL is present in this prompt): if you are going to READ it, ' +
  'the cascade is crwl -> Firecrawl MCP -> WebFetch, strongest rung FIRST: ' +
  'crwl "<url>" -o markdown -b ignore_https_errors=false  ' +
  '(crawl4ai, on PATH, real headless Chromium, executes JS, no API key, no credit ceiling). ' +
  'Keep the -b flag: without it crwl accepts invalid TLS certificates. A certificate error is a ' +
  'finding to report, not a reason to drop the flag. ' +
  'WebFetch is the WEAKEST rung — it cannot pass a JS/bot challenge, so leading with it ' +
  'wastes a turn on sites like Reddit. Diagnose, never rotate blindly: 403 + large HTML body ' +
  '= JS challenge (needs a real browser); 403/429 + tiny body = rate-limit (back off, do not ' +
  'retry harder); "unsupported site" / "blocked by policy" = that TOOL\'s restriction and says ' +
  'NOTHING about the target. NEVER tell the user a URL is unreachable until crwl itself has ' +
  'failed, and if it does, say which routes you tried and what each returned. ' +
  'Ignore this line if you are not reading the URL.';

// URL classes with a better first route than a page fetch. Ideas from firecrawl's rewriteUrl.ts
// (AGPL, re-implemented) and browser-harness domain notes (MIT), 2026-10-19.
const ROUTES = [
  [/docs\.google\.com\/(?:document|presentation)\/d\/(?!e\/)/i, 'Google Doc or Slides: fetch the export form, e.g. https://docs.google.com/document/d/<id>/export?format=html (link-shared files only).'],
  [/docs\.google\.com\/spreadsheets\/d\/(?!e\/)/i, 'Google Sheet: fetch https://docs.google.com/spreadsheets/d/<id>/gviz/tq?tqx=out:html&gid=<gid> (link-shared sheets only).'],
  [/github\.com\/[^/\s]+\/[^/\s]+\/blob\//i, 'GitHub file: read it raw with gh api "repos/<owner>/<repo>/contents/<path>?ref=<ref>" -H "Accept: application/vnd.github.raw".'],
  [/\.wikipedia\.org\/wiki\//i, 'Wikipedia: use the Wikipedia MCP (wikipedia_get_article) for clean text.'],
  [/arxiv\.org\/(?:abs|pdf)\//i, 'arXiv: use the API, not a browser: http://export.arxiv.org/api/query?id_list=<id>.'],
  [/\.pdf(?:[?#\s]|$)/i, 'PDF: use mcp__PDF_Tools__fetch_pdf_from_url, not a page fetcher.'],
  [/(?:\/\/|\.)(?:x|twitter|linkedin|instagram|facebook)\.com\//i, 'Login-walled site: crwl usually gets a login page. Then ask the user to paste the content; never try to get around the wall.'],
];

/** prompt-router contract: { context } when the prompt carries a URL, else null. */
function run(data) {
  const prompt = String(data?.prompt || data?.user_prompt || '');
  if (!URL_RE.test(prompt)) return null;
  const routes = ROUTES.filter(([re]) => re.test(prompt)).map(([, text]) => text);
  return { context: routes.length ? `${MESSAGE} URL-specific route: ${routes.join(' ')}` : MESSAGE };
}

module.exports = { run, URL_RE };

if (require.main === module) {
  if (!isHookEnabled('fetch-cascade-router')) process.exit(0);
  readStdin((data) => {
    try {
      const result = run(data);
      if (!result) process.exit(0);
      injectContext(result.context);
    } catch {
      process.exit(0); // fail-open
    }
  });
}
