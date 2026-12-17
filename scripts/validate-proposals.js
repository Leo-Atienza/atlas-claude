#!/usr/bin/env node
/**
 * validate-proposals.js
 *
 * Closes the "approved ≠ applied" gap found in the 2026-08-14 system audit.
 *
 * The sous-chef queue (proposals/) is the ONLY self-modification path, and its
 * lifecycle is: open → approved/rejected → applied. `approved` is a TRANSITIONAL
 * state: the user said yes, but nothing has executed the change yet. Nothing in the
 * system ever moved a proposal out of `approved`, so four of them sat there for a
 * month and silently expired — including one whose stated rollback ("re-enable in
 * settings.json") turned out not to be possible, and one whose condition had
 * already resolved itself. No validator noticed, because every other check looks
 * at files on disk rather than at commitments.
 *
 * Rules:
 *   FAIL  — status `approved` whose `expires` date has passed (a decision the user made
 *           that was never carried out or recorded).
 *   WARN  — status `approved` expiring within 7 days (act before it goes stale).
 *   WARN  — status `open` whose `expires` date has passed (missed review window).
 *
 * Terminal states (applied / rejected / expired / superseded) are never flagged.
 *
 * Exit 0 = clean. Exit 1 = stale approvals found.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const HOME = require('os').homedir();
const PROPOSALS_DIR = path.join(HOME, '.claude', 'proposals');
const DAY_MS = 86_400_000;
const WARN_WINDOW_DAYS = 7;
const NOW = Date.now();

const TERMINAL = new Set(['applied', 'rejected', 'expired', 'superseded', 'withdrawn']);

// v10.31 (audit F25): the shared reader (hooks/lib/frontmatter.js); null = no front matter.
const sharedFrontmatter = require('../hooks/lib/frontmatter').parseFrontmatter;
function parseFrontmatter(text) {
  const fm = sharedFrontmatter(text);
  return fm.found ? fm.data : null;
}

function lastResolution(text) {
  // Body carries an append-only trail: **Resolution (YYYY-MM-DD):** <verdict> — ...
  const re = /\*\*Resolution \((\d{4}-\d{2}-\d{2})\):\*\*\s*([a-z]+)/gi;
  let m, last = null;
  while ((m = re.exec(text)) !== null) last = { date: m[1], verdict: m[2].toLowerCase() };
  return last;
}

// Whole-day difference, midnight-to-midnight. Comparing a date-only `expires`
// against a mid-day NOW would round a 2-day-old expiry to "3 days ago".
function daysUntil(dateStr) {
  const t = Date.parse(dateStr);
  if (Number.isNaN(t)) return null;
  const today = Date.parse(new Date(NOW).toISOString().slice(0, 10));
  return Math.round((t - today) / DAY_MS);
}

function main() {
  if (!fs.existsSync(PROPOSALS_DIR)) {
    process.stdout.write(JSON.stringify(
      { ok: true, skipped: true, reason: 'no proposals/ directory', source: PROPOSALS_DIR }, null, 2) + '\n');
    process.exit(0);
  }

  const files = fs.readdirSync(PROPOSALS_DIR).filter(f => f.endsWith('.md'));
  const parsed = [];
  const unparseable = [];

  for (const f of files) {
    const text = fs.readFileSync(path.join(PROPOSALS_DIR, f), 'utf8');
    const fm = parseFrontmatter(text);
    if (!fm || !fm.status) { unparseable.push(f); continue; }
    parsed.push({
      file: f,
      status: fm.status.toLowerCase(),
      created: fm.created || null,
      expires: fm.expires || null,
      expires_in_days: fm.expires ? daysUntil(fm.expires) : null,
      last_resolution: lastResolution(text),
    });
  }

  const staleApproved = parsed.filter(p =>
    p.status === 'approved' && p.expires_in_days != null && p.expires_in_days < 0);

  const expiringApproved = parsed.filter(p =>
    p.status === 'approved' && p.expires_in_days != null &&
    p.expires_in_days >= 0 && p.expires_in_days <= WARN_WINDOW_DAYS);

  const staleOpen = parsed.filter(p =>
    p.status === 'open' && p.expires_in_days != null && p.expires_in_days < 0);

  const byStatus = {};
  for (const p of parsed) byStatus[p.status] = (byStatus[p.status] || 0) + 1;

  // Honesty guard (KNOWLEDGE-144 house rule): a populated proposals/ that parses to
  // zero means frontmatter drift, not a clean queue. Never trivially pass on ∅.
  const parserDrift = files.length > 0 && parsed.length === 0;

  const result = {
    ok: staleApproved.length === 0 && !parserDrift,
    warnings: expiringApproved.length + staleOpen.length + unparseable.length,
    counts: {
      total: files.length,
      parsed: parsed.length,
      stale_approved: staleApproved.length,
      expiring_approved: expiringApproved.length,
      stale_open: staleOpen.length,
      unparseable: unparseable.length,
      by_status: byStatus,
    },
    stale_approved: staleApproved.map(p => ({
      file: p.file,
      expired_days_ago: -p.expires_in_days,
      last_resolution: p.last_resolution,
    })),
    expiring_approved: expiringApproved.map(p => ({ file: p.file, expires_in_days: p.expires_in_days })),
    stale_open: staleOpen.map(p => ({ file: p.file, expired_days_ago: -p.expires_in_days })),
    unparseable,
    ...(parserDrift ? { reason: 'parsed 0 proposals from a non-empty proposals/ — frontmatter drift' } : {}),
    remedy: 'Resolve each via /review-proposals: execute and set `status: applied`, or record why it cannot be and set `rejected`/`superseded`.',
    source: PROPOSALS_DIR,
  };

  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  process.exit(result.ok ? 0 : 1);
}

main();
