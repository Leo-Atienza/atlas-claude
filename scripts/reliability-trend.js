#!/usr/bin/env node
// reliability-trend.js — one row of reliability numbers per run, and a canary on the drop (v10.55).
//
// The weekly scorecard tracked delegation, recall and corrections; nothing tracked whether the
// system itself stayed healthy from week to week. This writes one row to logs/reliability-trend.jsonl
// and compares it with the row before.
//
//   node scripts/reliability-trend.js record [--tests] [--recall]   measure and append one row
//        --tests   also run the three test suites (about 1-3 minutes)
//        --recall  also re-run the recall eval (about 20 seconds; else the last saved result is used)
//   node scripts/reliability-trend.js check [--propose]             compare the last two rows; exit 1 on a flag
//   node scripts/reliability-trend.js show [--n 8]                  the trend as a table
//
// Canary flags (check): doctor failures; a failing test or fewer passing tests than last time;
// recall hit@3 lower on the same case count, or the index canary down 5 points; a router's p95
// more than 1.5x and 100 ms above last time; session-start context more than 10% larger.
// --propose files one manual proposal for the flags through scripts/proposals.js.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { inRunFolder } = require('../hooks/lib');

const CLAUDE = path.join(os.homedir(), '.claude');
const TREND = process.env.RELIABILITY_TREND || path.join(CLAUDE, 'logs', 'reliability-trend.jsonl');
const ROUTERS = ['pre-tool-router', 'post-tool-router', 'prompt-router', 'stop-router', 'session-start-router'];

function readJsonl(file) {
  let raw; try { raw = fs.readFileSync(file, 'utf8'); } catch (_) { return []; }
  const out = [];
  for (const l of raw.split('\n')) { if (!l) continue; try { out.push(JSON.parse(l)); } catch (_) { /* torn line */ } }
  return out;
}
const pctl = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : null);

function doctor() {
  const r = spawnSync(process.execPath, [path.join(__dirname, 'system-doctor.js'), '--json'], { encoding: 'utf8', timeout: 120000 });
  try { const j = JSON.parse(r.stdout); return { failures: j.counts.failures, warnings: j.counts.warnings, validators: j.counts.total }; }
  catch (_) { return { failures: -1, warnings: 0, validators: 0 }; }
}

/** In-process duration of each router over the last `days` days (process start is not in it). */
function hookLatency(days = 7) {
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const dir = path.join(CLAUDE, 'logs');
  const by = {};
  for (const f of fs.readdirSync(dir).filter((x) => /^hook-health(-\d{4}-\d{2}-\d{2})?\.jsonl$/.test(x))) {
    if (/\d{4}/.test(f) && f.slice(12, 22) < cutoff.slice(0, 10)) continue;
    for (const r of readJsonl(path.join(dir, f))) {
      if (!ROUTERS.includes(r.hook) || !r.ts || r.ts < cutoff || typeof r.duration_ms !== 'number') continue;
      (by[r.hook] = by[r.hook] || []).push(r.duration_ms);
    }
  }
  const out = {};
  for (const h of ROUTERS) { const xs = (by[h] || []).sort((a, b) => a - b); if (xs.length) out[h] = { p50: pctl(xs, 0.5), p95: pctl(xs, 0.95), n: xs.length }; }
  return out;
}

/** Tokens in the first request of each new top-level session: what a session costs before any work. Probes (~/atlas-runs) are not counted. */
function sessionStartTokens(days = 7) {
  const cutoff = Date.now() - days * 86400000;
  const root = path.join(CLAUDE, 'projects');
  const sizes = [];
  let projects = []; try { projects = fs.readdirSync(root); } catch (_) { /* none */ }
  for (const p of projects) {
    let files = []; try { files = fs.readdirSync(path.join(root, p)).filter((f) => f.endsWith('.jsonl')); } catch (_) { continue; }
    for (const f of files) {
      const full = path.join(root, p, f);
      let st; try { st = fs.statSync(full); } catch (_) { continue; }
      if (st.mtimeMs < cutoff) continue;
      const fd = fs.openSync(full, 'r');
      const buf = Buffer.alloc(Math.min(st.size, 4 * 1024 * 1024));
      fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
      let first = null, started = null, resumed = false, cwd = null;
      for (const line of buf.toString('utf8').split('\n')) {
        let o; try { o = JSON.parse(line); } catch (_) { continue; }
        if (!started && o.timestamp) started = Date.parse(o.timestamp);
        if (!cwd && o.cwd) cwd = o.cwd;
        if (o.isCompactSummary || o.type === 'summary') resumed = true; // a continued session starts large by design
        if (o.type === 'assistant' && !o.isSidechain && o.message && o.message.usage) { first = o.message.usage; break; }
      }
      if (!first || resumed || !started || started < cutoff || inRunFolder(cwd)) continue;
      sizes.push((first.input_tokens || 0) + (first.cache_creation_input_tokens || 0) + (first.cache_read_input_tokens || 0));
    }
  }
  sizes.sort((a, b) => a - b);
  return { median_tokens: pctl(sizes, 0.5), p90_tokens: pctl(sizes, 0.9), n: sizes.length };
}

function runTests() {
  const run = (script) => spawnSync(`npm run ${script}`, { cwd: CLAUDE, shell: true, encoding: 'utf8', timeout: 480000 });
  const num = (text, re) => { const m = re.exec(text); return m ? Number(m[1]) : null; };
  const node = run('test:node'), gate = run('test:gate'), py = run('test:py');
  const nodeOut = `${node.stdout}${node.stderr}`, gateOut = `${gate.stdout}${gate.stderr}`;
  return {
    node_pass: num(nodeOut, /^ℹ pass (\d+)/m), node_fail: num(nodeOut, /^ℹ fail (\d+)/m),
    gate_pass: num(gateOut, /(\d+) passed, \d+ failed/), gate_fail: num(gateOut, /\d+ passed, (\d+) failed/),
    py_ok: py.status === 0,
  };
}

function recall(rerun) {
  if (rerun) spawnSync(process.execPath, [path.join(__dirname, 'recall-eval.js'), '--save'], { encoding: 'utf8', timeout: 300000 });
  const e2e = readJsonl(path.join(CLAUDE, 'cache', 'recall-e2e-metric.jsonl')).filter((r) => r.mode === 'default').pop();
  const canary = readJsonl(path.join(CLAUDE, 'cache', 'recall-canary-metric.jsonl')).pop();
  const v = e2e && e2e.groups && e2e.groups.vault;
  return { hit3: v ? v.hit3 : null, n: v ? v.n : null, mrr: v ? v.mrr : null, measured: e2e ? e2e.ts.slice(0, 10) : null, canary_rate: canary ? canary.rate : null };
}

function record() {
  const lessons = require('./lessons').buildReport(30);
  const proposals = require('./proposals').list(true);
  const inst = require('./instincts').readRows();
  const count = (s) => proposals.filter((p) => p.fm.status === s).length;
  const row = {
    ts: new Date().toISOString(),
    doctor: doctor(),
    tests: process.argv.includes('--tests') ? runTests() : null,
    recall: recall(process.argv.includes('--recall')),
    hooks: hookLatency(7),
    session_start: sessionStartTokens(7),
    lessons: { with_trigger: lessons.lessons_with_trigger, hits: lessons.hits_total, recurring: lessons.recurring, quiet: lessons.quiet, unrecorded_repeats: lessons.unrecorded.length },
    proposals: { open: count('open'), applied: count('applied'), expired: count('expired'), rejected: count('rejected') },
    instincts: { injected: inst.rows.filter((r) => r.confidence >= 0.7).length, candidates: inst.rows.filter((r) => r.confidence < 0.7).length, retired: inst.retired.length },
  };
  fs.mkdirSync(path.dirname(TREND), { recursive: true });
  fs.appendFileSync(TREND, JSON.stringify(row) + '\n');
  console.log(line(row));
  return 0;
}

/** Flags of `cur` against `prev`. Pure. */
function flags(cur, prev) {
  const out = [];
  if (!cur) return out;
  if (cur.doctor && cur.doctor.failures !== 0) out.push(`doctor: ${cur.doctor.failures} failure(s)`);
  const t = cur.tests, pt = prev && prev.tests;
  if (t) {
    if (t.node_fail || t.gate_fail || !t.py_ok) out.push(`tests failing: node ${t.node_fail}, gate ${t.gate_fail}, python ${t.py_ok ? 'ok' : 'FAILED'}`);
    if (pt && (t.node_pass < pt.node_pass || t.gate_pass < pt.gate_pass)) out.push(`fewer tests pass than last time: node ${pt.node_pass} -> ${t.node_pass}, gate ${pt.gate_pass} -> ${t.gate_pass}`);
  }
  const r = cur.recall, pr = prev && prev.recall;
  if (r && pr) {
    if (r.n === pr.n && r.hit3 !== null && r.hit3 < pr.hit3) out.push(`recall hit@3 fell: ${pr.hit3}/${pr.n} -> ${r.hit3}/${r.n}`);
    if (r.canary_rate !== null && pr.canary_rate !== null && pr.canary_rate - r.canary_rate >= 0.05) out.push(`recall index canary fell: ${Math.round(pr.canary_rate * 100)}% -> ${Math.round(r.canary_rate * 100)}%`);
  }
  for (const [h, v] of Object.entries(cur.hooks || {})) {
    const p = prev && prev.hooks && prev.hooks[h];
    if (p && v.p95 > p.p95 * 1.5 && v.p95 > p.p95 + 100) out.push(`${h} p95 rose: ${p.p95} ms -> ${v.p95} ms`);
  }
  const s = cur.session_start, ps = prev && prev.session_start;
  if (s && ps && s.median_tokens && ps.median_tokens && s.median_tokens > ps.median_tokens * 1.1) out.push(`session start grew: ${ps.median_tokens} -> ${s.median_tokens} tokens (median)`);
  return out;
}

function line(r) {
  const t = r.tests ? `tests node ${r.tests.node_pass}/${r.tests.node_pass + r.tests.node_fail} gate ${r.tests.gate_pass}/${r.tests.gate_pass + r.tests.gate_fail} py ${r.tests.py_ok ? 'ok' : 'FAIL'}` : 'tests not run';
  const h = (id) => (r.hooks[id] ? `${r.hooks[id].p50}/${r.hooks[id].p95}` : 'n/a');
  return `${r.ts.slice(0, 10)}  doctor ${r.doctor.failures}F/${r.doctor.warnings}W of ${r.doctor.validators}  ${t}  recall ${r.recall.hit3}/${r.recall.n} (canary ${r.recall.canary_rate === null ? 'n/a' : Math.round(r.recall.canary_rate * 100) + '%'})  ` +
    `hooks p50/p95 ms pre ${h('pre-tool-router')} post ${h('post-tool-router')} prompt ${h('prompt-router')}  session start ${r.session_start.median_tokens} tok (n=${r.session_start.n})  ` +
    `lessons ${r.lessons.with_trigger} trig/${r.lessons.recurring} recurring  proposals ${r.proposals.open} open`;
}

function latest() { const rows = readJsonl(TREND); return { cur: rows[rows.length - 1] || null, prev: rows[rows.length - 2] || null }; }

function check() {
  const { cur, prev } = latest();
  if (!cur) { console.log('CANARY: no trend row yet (run `reliability-trend.js record`)'); return 0; }
  const f = flags(cur, prev);
  if (!f.length) { console.log(`CANARY OK (${cur.ts.slice(0, 10)}${prev ? ` vs ${prev.ts.slice(0, 10)}` : ', first row'})`); return 0; }
  for (const x of f) console.log(`CANARY: ${x}`);
  if (process.argv.includes('--propose')) {
    const res = require('./proposals').addProposal('config-hygiene', `reliability canary: ${f[0].slice(0, 60)}`,
      `The reliability trend flagged ${f.length} drop(s) on ${cur.ts.slice(0, 10)}${prev ? ` against ${prev.ts.slice(0, 10)}` : ''}:\n- ${f.join('\n- ')}\nFind what changed in between (SYSTEM_CHANGELOG.md, logs/self-upgrade.jsonl) and fix or revert it.`,
      { evidence: 'node ~/.claude/scripts/reliability-trend.js show', manual: true });
    console.log(`proposal: ${res.ok ? res.slug : `not filed: ${res.reason}`}`);
  }
  return 1;
}

function show() {
  const i = process.argv.indexOf('--n');
  for (const r of readJsonl(TREND).slice(-(i > -1 ? Number(process.argv[i + 1]) : 8))) console.log(line(r));
  return 0;
}

module.exports = { flags, latest, line, sessionStartTokens, hookLatency };

if (require.main === module) {
  const fn = { record, check, show }[process.argv[2]];
  if (!fn) { console.error('usage: node scripts/reliability-trend.js record [--tests] [--recall] | check [--propose] | show [--n 8]'); process.exit(2); }
  process.exit(fn());
}
