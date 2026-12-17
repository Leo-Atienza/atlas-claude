#!/usr/bin/env node
// lessons.js — manage and measure the vault lessons that fire at the point of use (v10.52).
// The matching itself is hooks/lib/lessons.js; this is the tool around it.
//
//   node scripts/lessons.js check                      every **Trigger** line parses; exit 1 if one does not
//   node scripts/lessons.js add KNOWLEDGE-NNN "<trigger>"   insert a Trigger line into that entry
//        <trigger> = [tool=<regex> ]error|command=/<regex>/[flags] :: <one line of advice>
//        (--file <path> instead: one `KNOWLEDGE-NNN<TAB><trigger>` per line; use it when the
//        regex has backslashes, since a quoted shell argument is easy to get wrong)
//   node scripts/lessons.js drop KNOWLEDGE-NNN             take the Trigger line(s) out; the entry stays
//   node scripts/lessons.js test [--kind error|command] [--tool <name>] "<text>"   which lesson fires
//   node scripts/lessons.js replay [--failures <jsonl>] [--commands <jsonl>]       precision check on real data
//   node scripts/lessons.js report [--days 30] [--json] [--propose]                did each lesson recur or stop
//
// report verdicts for an error trigger: `recurring` (>= 3 hits in the window: the advice is not
// changing behaviour, harden it into a hook or rule), `seen` (1-2), `quiet` (fired before, not in
// the window: the mistake stopped), `never` (no hit yet). --propose files one proposal per
// recurring lesson (at most 2 a run) through scripts/proposals.js, the only self-modification path.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const lessons = require('../hooks/lib/lessons');
const { engineeringDir } = require('../hooks/lib/paths');

const CLAUDE = path.join(os.homedir(), '.claude');
const FAILURES = process.env.LESSON_FAILURES || path.join(CLAUDE, 'logs', 'tool-failures.jsonl');
const RECUR_AT = 3;

function readJsonl(file) {
  let raw; try { raw = fs.readFileSync(file, 'utf8'); } catch (_) { return []; }
  const out = [];
  for (const line of raw.split('\n')) { if (!line) continue; try { out.push(JSON.parse(line)); } catch (_) { /* torn line */ } }
  return out;
}
function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}

function check() {
  const { triggers, bad } = lessons.scan();
  const ids = new Set(triggers.map((t) => t.id));
  console.log(`lesson triggers: ${triggers.length} on ${ids.size} lesson(s) ` +
    `(${triggers.filter((t) => t.kind === 'error').length} error, ${triggers.filter((t) => t.kind === 'command').length} command), ${bad.length} bad`);
  for (const b of bad) console.log(`  BAD ${b.id} (${b.file}): ${b.error}\n      ${b.line}`);
  return bad.length ? 1 : 0;
}

// Insert `**Trigger**: <body>` into the entry, before its **Related** line (else at the entry's
// end, before the `---` separator). Keeps the file's own line endings.
function addOne(id, body) {
  const p = lessons.parseTrigger(body);
  if (p.error) return `${id}: refused, ${p.error}`;
  for (const file of lessons.FILES) {
    const full = path.join(engineeringDir(), file);
    let raw; try { raw = fs.readFileSync(full, 'utf8'); } catch (_) { continue; }
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(/\r?\n/);
    const start = lines.findIndex((l) => new RegExp(`^## ${id}:`).test(l));
    if (start < 0) continue;
    let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
    if (end < 0) end = lines.length;
    const line = `**Trigger**: ${body.trim()}`;
    if (lines.slice(start, end).some((l) => l.trim() === line)) return `${id}: already has this trigger`;
    let at = lines.findIndex((l, i) => i > start && i < end && /^\*\*Related\*\*:/.test(l));
    if (at < 0) { at = end; while (at > start + 1 && /^(---)?\s*$/.test(lines[at - 1])) at--; }
    lines.splice(at, 0, line, '');
    fs.writeFileSync(full, lines.join(eol));
    return `${id}: trigger added to ${file}`;
  }
  return `${id}: no such entry in ${lessons.FILES.join(', ')}`;
}

function add() {
  const file = arg('--file');
  const pairs = [];
  if (file) {
    for (const l of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^(KNOWLEDGE-\d+)\t(.+)$/.exec(l);
      if (m) pairs.push([m[1], m[2]]); else if (l.trim() && !l.startsWith('#')) { console.log(`skipped (not ID<TAB>trigger): ${l.slice(0, 80)}`); }
    }
  } else {
    const [id, body] = process.argv.slice(3);
    if (!/^KNOWLEDGE-\d+$/.test(id || '') || !body) { console.error('usage: lessons.js add KNOWLEDGE-NNN "<trigger>" | --file <path>'); return 2; }
    pairs.push([id, body]);
  }
  let failed = 0;
  for (const [id, body] of pairs) { const r = addOne(id, body); if (!/added|already/.test(r)) failed++; console.log(r); }
  return failed ? 1 : check();
}

function test() {
  const kind = arg('--kind', 'error');
  const text = process.argv[process.argv.length - 1];
  const t = lessons.match(kind, arg('--tool', ''), text);
  console.log(t ? `${t.id} [${t.kind}] ${t.title}\n  -> ${t.advice}` : 'no lesson fires');
  return 0;
}

// Precision check: which real failure rows / commands each trigger would have fired on.
function replay() {
  const triggers = lessons.scan().triggers;
  const fails = readJsonl(arg('--failures', FAILURES));
  const cmdFile = arg('--commands');
  const cmds = cmdFile ? readJsonl(cmdFile) : [];
  const stat = new Map();
  const bump = (t, sample) => { const s = stat.get(t) || { n: 0, samples: [] }; s.n++; if (s.samples.length < 3 && !s.samples.includes(sample)) s.samples.push(sample); stat.set(t, s); };
  for (const r of fails) {
    const t = lessons.match('error', r.tool, r.error, triggers);
    if (t) bump(t, `${r.tool}: ${String(r.error).replace(/\s+/g, ' ').slice(0, 120)}`);
  }
  for (const c of cmds) {
    const t = lessons.match('command', c.tool, c.cmd, triggers);
    if (t) bump(t, String(c.cmd).replace(/\s+/g, ' ').slice(0, 120));
  }
  console.log(`replay: ${triggers.length} trigger(s) against ${fails.length} failure row(s) and ${cmds.length} command(s)`);
  for (const t of triggers) {
    const s = stat.get(t) || { n: 0, samples: [] };
    console.log(`${String(s.n).padStart(4)}x ${t.id} ${t.kind}=/${t.source}/${t.flags}${t.tool ? ` tool=${t.tool}` : ''}`);
    for (const x of s.samples) console.log(`        ${x}`);
  }
  return 0;
}

// The group a failure row belongs to, or null when the text names no mistake: "Exit code 1" and a
// bare traceback header would only group unrelated runs.
function failureKey(f) {
  const text = String(f.error || '').replace(/\s+/g, ' ').replace(/^Exit code \d+\s*/, '')
    .replace(/^Traceback \(most recent call last\):\s*File "<string>", line \d+(, in <module>)?\s*/, '').replace(/\d+/g, 'N');
  return text.length < 20 ? null : `${f.tool}: ${text.slice(0, 70)}`;
}

// Take the Trigger line(s) out of one entry: the lesson stays in the vault, it just stops firing.
function dropTriggers(id) {
  for (const file of lessons.FILES) {
    const full = path.join(engineeringDir(), file);
    let raw; try { raw = fs.readFileSync(full, 'utf8'); } catch (_) { continue; }
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(/\r?\n/);
    const start = lines.findIndex((l) => new RegExp(`^## ${id}:`).test(l));
    if (start < 0) continue;
    let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
    if (end < 0) end = lines.length;
    let removed = 0;
    for (let i = end - 1; i > start; i--) {
      if (!/^\*\*Trigger\*\*:/.test(lines[i])) continue;
      lines.splice(i, lines[i + 1] === '' && lines[i - 1] === '' ? 2 : 1); removed++;
    }
    if (removed) fs.writeFileSync(full, lines.join(eol));
    return { file, removed };
  }
  return { file: null, removed: 0 };
}

function drop() {
  const id = process.argv[3];
  if (!/^KNOWLEDGE-\d+$/.test(id || '')) { console.error('usage: lessons.js drop KNOWLEDGE-NNN'); return 2; }
  const r = dropTriggers(id);
  console.log(r.file ? `${id}: ${r.removed} trigger line(s) removed from ${r.file}; the entry stays` : `${id}: no such entry`);
  return r.removed ? check() : 1;
}

function buildReport(days) {
  const cutoff = new Date(Date.now() - days * 86400000).toISOString();
  const triggers = lessons.scan().triggers;
  const hits = lessons.readHits();
  const byId = new Map();
  for (const t of triggers) {
    if (!byId.has(t.id)) byId.set(t.id, { id: t.id, title: t.title, date: t.date, kinds: new Set(), error_hits: 0, error_hits_window: 0, command_hits_window: 0, sessions: new Set(), last: null });
    byId.get(t.id).kinds.add(t.kind);
  }
  for (const h of hits) {
    const r = byId.get(h.id);
    if (!r) continue;
    const inWindow = h.ts >= cutoff;
    if (h.kind === 'error') { r.error_hits++; if (inWindow) r.error_hits_window++; }
    else if (inWindow) r.command_hits_window++;
    if (inWindow && h.session) r.sessions.add(h.session);
    if (!r.last || h.ts > r.last) r.last = h.ts;
  }
  const rows = [...byId.values()].map((r) => ({
    id: r.id, title: r.title, recorded: r.date, kinds: [...r.kinds],
    recurred: r.error_hits_window, served_before_run: r.command_hits_window, sessions: r.sessions.size, last_hit: r.last,
    verdict: !r.kinds.has('error') ? (r.command_hits_window ? 'served' : 'never')
      : r.error_hits_window >= RECUR_AT ? 'recurring' : r.error_hits_window ? 'seen' : r.error_hits ? 'quiet' : 'never',
  }));
  // Failures that keep happening and have no lesson: the next ones worth recording.
  const groups = new Map();
  for (const f of readJsonl(FAILURES)) {
    if (!f.ts || f.ts < cutoff) continue;
    if (lessons.match('error', f.tool, f.error, triggers)) continue;
    const key = failureKey(f);
    if (!key) continue;
    const g = groups.get(key) || { key, n: 0, sessions: new Set() };
    g.n++; g.sessions.add(f.session); groups.set(key, g);
  }
  const unrecorded = [...groups.values()].filter((g) => g.n >= RECUR_AT && g.sessions.size >= 2)
    .sort((a, b) => b.n - a.n).slice(0, 8).map((g) => ({ failure: g.key, count: g.n, sessions: g.sessions.size }));
  const count = (v) => rows.filter((r) => r.verdict === v).length;
  return {
    days, lessons_with_trigger: rows.length, triggers: triggers.length, hits_total: hits.length,
    recurring: count('recurring'), seen: count('seen'), quiet: count('quiet'), never: count('never'), served: count('served'),
    rows: rows.sort((a, b) => b.recurred - a.recurred || b.served_before_run - a.served_before_run), unrecorded,
  };
}

function report() {
  const rep = buildReport(Number(arg('--days', 30)));
  if (process.argv.includes('--json')) { console.log(JSON.stringify(rep)); return 0; }
  console.log(`LESSONS (${rep.days}d): ${rep.lessons_with_trigger} lesson(s) with a trigger, ${rep.hits_total} hit(s) on record — ` +
    `recurring ${rep.recurring}, seen ${rep.seen}, quiet ${rep.quiet}, never fired ${rep.never}, served before a command ${rep.served}`);
  for (const r of rep.rows) {
    if (r.verdict === 'never') continue;
    console.log(`  ${r.verdict.padEnd(9)} ${r.id}  recurred ${r.recurred}x, served ${r.served_before_run}x, ${r.sessions} session(s)  ${r.title.slice(0, 70)}`);
  }
  if (rep.unrecorded.length) {
    console.log('  Repeating failures with no lesson (record one with a Trigger line):');
    for (const u of rep.unrecorded) console.log(`    ${String(u.count).padStart(3)}x in ${u.sessions} session(s)  ${u.failure}`);
  }
  if (process.argv.includes('--propose')) {
    const { addProposal } = require('./proposals');
    let filed = 0;
    for (const r of rep.rows.filter((x) => x.verdict === 'recurring').slice(0, 2)) {
      const res = addProposal('config-hygiene', `lesson ${r.id} keeps recurring`,
        `${r.id} ("${r.title}") fired ${r.recurred} times in ${rep.days} days across ${r.sessions} session(s) after it was recorded on ${r.recorded}. ` +
        'The advice reaches the session only after the failure. Harden it: a command= trigger that fires before the call, a hook check, or a rule in the skill or doc that causes the call.',
        { evidence: `node ~/.claude/scripts/lessons.js report --days ${rep.days}`, manual: true });
      console.log(`  proposal for ${r.id}: ${res && (res.slug || res.reason || JSON.stringify(res))}`);
      filed++;
    }
    if (!filed) console.log('  no recurring lesson: nothing proposed');
  }
  return 0;
}

module.exports = { buildReport, addOne, dropTriggers, failureKey, readJsonl, FAILURES };

if (require.main === module) {
  const cmd = process.argv[2];
  const fn = { check, add, drop, test, replay, report }[cmd];
  if (!fn) { console.error('usage: node scripts/lessons.js check|add|drop|test|replay|report (see the header)'); process.exit(2); }
  process.exit(fn());
}
