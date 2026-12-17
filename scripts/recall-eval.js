#!/usr/bin/env node
/**
 * recall-eval.js — end-to-end eval of scripts/recall.js ranking (2026-11-13, audit #35).
 *
 *   node scripts/recall-eval.js [--no-semantic|--semantic-only] [--save] [--misses]
 *
 * Runs every case of local-llm/evals/recall-e2e.json through the real CLI and reports
 * hit@1 / hit@3 / hit@8 and MRR per group. recall-canary-check.js only measures the embedding
 * index; this measures what /recall actually returns. `--save` appends the row to
 * cache/recall-e2e-metric.jsonl. A ranking change must not lower hit@3 or MRR.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const mode = argv.filter((a) => a === '--no-semantic' || a === '--semantic-only').slice(0, 1);
const { cases } = JSON.parse(fs.readFileSync(path.join(ROOT, 'local-llm', 'evals', 'recall-e2e.json'), 'utf8'));

const groups = {};
const misses = [];
const t0 = Date.now();
for (const c of cases) {
  const r = spawnSync('node', [path.join(ROOT, 'scripts', 'recall.js'), '--json', ...mode, c.query], { encoding: 'utf8', timeout: 30000 });
  let results = [];
  try { results = JSON.parse(r.stdout).results || []; } catch (_) { /* no output counts as a miss */ }
  const rank = results.findIndex((x) => String(x.display || x.target || '').includes(c.expect)) + 1;   // 0 = not found
  const g = (groups[c.group] = groups[c.group] || { n: 0, h1: 0, h3: 0, h8: 0, rr: 0 });
  g.n++;
  if (rank === 1) g.h1++;
  if (rank && rank <= 3) g.h3++;
  if (rank && rank <= 8) g.h8++;
  if (rank) g.rr += 1 / rank;
  if (!rank || rank > 3) misses.push(`${rank || '-'}  ${c.expect}  ← ${c.query}`);
}
const row = { ts: new Date().toISOString(), mode: mode[0] || 'default', ms: Date.now() - t0, groups: {} };
for (const [name, g] of Object.entries(groups)) {
  row.groups[name] = { n: g.n, hit1: g.h1, hit3: g.h3, hit8: g.h8, mrr: Math.round((g.rr / g.n) * 1000) / 1000 };
  console.log(`${name.padEnd(8)} n=${g.n}  hit@1 ${g.h1}  hit@3 ${g.h3}  hit@8 ${g.h8}  MRR ${row.groups[name].mrr}`);
}
console.log(`mode=${row.mode}  ${row.ms} ms for ${cases.length} queries`);
if (argv.includes('--misses')) for (const m of misses) console.log('  miss@3: ' + m);
if (argv.includes('--save')) fs.appendFileSync(path.join(ROOT, 'cache', 'recall-e2e-metric.jsonl'), JSON.stringify(row) + '\n');
