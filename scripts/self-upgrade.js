#!/usr/bin/env node
// self-upgrade.js — the safety harness of the weekly self-upgrade task (v10.54).
//
// The scheduled session supplies the judgment (what a repeated failure means, how to word the
// advice); this script decides what may be applied without the user and undoes it when a check fails.
//
//   node scripts/self-upgrade.js scan [--days 30]     list this week's candidates; records the doctor baseline
//   node scripts/self-upgrade.js show <n>              the real failure rows behind candidate n
//   node scripts/self-upgrade.js add-lesson --candidate <n[,m]> --title "<title>" --tags "#a #b"
//        --body "<what goes wrong and what to do instead>" --trigger '<trigger>' [--dry-run]
//   node scripts/self-upgrade.js add-lesson --candidate <n[,m]> --existing KNOWLEDGE-NNN --trigger '<trigger>'
//        (the vault already holds the lesson and it has no trigger yet: attach one, same checks)
//   node scripts/self-upgrade.js skip <n[,m]> "<why this is not a lesson; what the user must decide>"
//   node scripts/self-upgrade.js finish                gate, roll back on red, file proposals, write the report
//   node scripts/self-upgrade.js undo <id>             take back one applied change (id from the report or `log`)
//   node scripts/self-upgrade.js log [--n 10]          the ledger, newest last
//
// What is applied automatically, and only this: a new lesson with an `error=` Trigger line in the
// vault (the same append /done and /reflect make), at most MAX_AUTO a run, when
//   - the doctor was green at scan (nothing is auto-applied on a red system),
//   - the trigger, replayed on logs/tool-failures.jsonl, matches >= MIN_MATCH rows of the candidate
//     and >= MIN_PRECISION of everything it matches belongs to the candidate,
//   - knowledge-append.js validated the vault after the write and every Trigger line still parses.
// A failed check restores the file from the copy taken before the write. `finish` runs the doctor
// again and, if it went red, takes the trigger of every lesson of this run out again.
// Everything else goes to the proposal queue (/review-proposals) or to "Waiting on you" in the
// report: CLAUDE.md, settings, hooks, scripts, skills, scheduled tasks and `command=` triggers
// (they fire before a command runs, so a wrong one nags on unrelated work).
//
// Ledger: logs/self-upgrade.jsonl, append-only, one row per change with the sha256 of the file
// before and after and the path of the copy. Report: wiki/personal/self-upgrade/YYYY-MM-DD.md.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const lessonLib = require('../hooks/lib/lessons');
const lessons = require('./lessons');
const { engineeringDir, vaultRoot } = require('../hooks/lib/paths');

const CLAUDE = path.join(os.homedir(), '.claude');
const STATE = process.env.SELF_UPGRADE_STATE || path.join(CLAUDE, 'cache', 'self-upgrade-run.json');
const SKIPS = process.env.SELF_UPGRADE_SKIPS || path.join(CLAUDE, 'cache', 'self-upgrade-skips.json');
const LEDGER = process.env.SELF_UPGRADE_LEDGER || path.join(CLAUDE, 'logs', 'self-upgrade.jsonl');
const BACKUPS = process.env.SELF_UPGRADE_BACKUPS || path.join(CLAUDE, 'backups', 'self-upgrade');
const REPORT_DIR = process.env.SELF_UPGRADE_REPORT_DIR || path.join(vaultRoot(), 'personal', 'self-upgrade');
const MAX_AUTO = 2, MIN_MATCH = 3, MIN_PRECISION = 0.8, MAX_PROPOSALS = 2;

const now = () => new Date().toISOString();
const sha = (file) => { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch (_) { return null; } };
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } };
const writeJson = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); };
const ledger = (row) => { fs.mkdirSync(path.dirname(LEDGER), { recursive: true }); fs.appendFileSync(LEDGER, JSON.stringify({ ts: now(), ...row }) + '\n'); };
function flag(name) { const i = process.argv.indexOf(name); return i > -1 && i + 1 < process.argv.length ? process.argv[i + 1] : null; }

/** {ok, failures, warnings}. SELF_UPGRADE_DOCTOR=green|red stubs it for the tests. */
function doctor() {
  if (process.env.SELF_UPGRADE_DOCTOR) return { ok: process.env.SELF_UPGRADE_DOCTOR === 'green', failures: process.env.SELF_UPGRADE_DOCTOR === 'green' ? 0 : 1, warnings: 0 };
  const r = spawnSync(process.execPath, [path.join(__dirname, 'system-doctor.js'), '--json'], { encoding: 'utf8', timeout: 120000 });
  try { const j = JSON.parse(r.stdout); return { ok: !!j.ok && j.counts.failures === 0, failures: j.counts.failures, warnings: j.counts.warnings }; }
  catch (_) { return { ok: false, failures: -1, warnings: 0, error: 'doctor gave no JSON' }; }
}

function failureRows() { return lessons.readJsonl(lessons.FAILURES); }

function scan() {
  const days = Number(flag('--days') || 30);
  const rep = lessons.buildReport(days);
  const skips = readJson(SKIPS, {});
  const candidates = [];
  for (const u of rep.unrecorded) {
    const skipped = skips[u.failure];
    candidates.push({ n: candidates.length + 1, kind: 'lesson', key: u.failure, count: u.count, sessions: u.sessions, skipped: skipped ? skipped.reason : null });
  }
  const harden = rep.rows.filter((r) => r.verdict === 'recurring').map((r) => ({ id: r.id, title: r.title, recurred: r.recurred, sessions: r.sessions, recorded: r.recorded }));
  const base = doctor();
  const run = now().replace(/[:.]/g, '-').slice(0, 23); // to the millisecond: two runs in one second must not share ids
  writeJson(STATE, { run, started: now(), days, baseline: base, candidates, harden, applied: [], lessons: { with_trigger: rep.lessons_with_trigger, hits: rep.hits_total, recurring: rep.recurring, seen: rep.seen, quiet: rep.quiet, never: rep.never, served: rep.served } });
  console.log(`SELF-UPGRADE scan ${run}: doctor ${base.ok ? 'green' : `RED (${base.failures} failure(s)): nothing will be auto-applied this run`}`);
  const open = candidates.filter((c) => !c.skipped);
  console.log(`Repeating failures with no lesson (${open.length} new, ${candidates.length - open.length} already set aside):`);
  for (const c of candidates) console.log(`  ${c.n}. ${String(c.count).padStart(3)}x in ${c.sessions} session(s)  ${c.key}${c.skipped ? `\n       set aside: ${c.skipped}` : ''}`);
  console.log(`Lessons that keep recurring after they were recorded (go to the proposal queue at finish): ${harden.length}`);
  for (const h of harden) console.log(`  ${h.id}  ${h.recurred}x in ${h.sessions} session(s)  ${h.title}`);
  console.log(`Next: for up to ${MAX_AUTO} of the new candidates, \`show <n>\`, then \`add-lesson\` or \`skip\`; then \`finish\`.`);
  return 0;
}

function state() {
  const s = readJson(STATE, null);
  if (!s) { console.error('no run in progress: run `self-upgrade.js scan` first'); process.exit(1); }
  return s;
}
function pick(s, spec) {
  const out = String(spec || '').split(',').map((x) => s.candidates.find((c) => c.n === Number(x)));
  if (!out.length || out.some((c) => !c)) { console.error(`no such candidate: ${spec} (scan lists 1-${s.candidates.length})`); process.exit(2); }
  return out;
}

function show() {
  const s = state();
  for (const c of pick(s, process.argv[3])) {
    const rows = failureRows().filter((f) => lessons.failureKey(f) === c.key);
    console.log(`${c.n}. ${c.key}\n   ${rows.length} row(s) on record, ${new Set(rows.map((r) => r.session)).size} session(s); tool: ${rows[0] ? rows[0].tool : '?'}`);
    const seen = new Set();
    for (const r of rows.slice(-12)) {
      const text = String(r.error || '').replace(/\s+/g, ' ').slice(0, 320);
      if (seen.has(text)) continue; seen.add(text);
      if (seen.size > 4) break;
      console.log(`   ${String(r.ts).slice(0, 10)}  ${text}`);
      if (r.input_summary) console.log(`               call: ${String(r.input_summary).replace(/\s+/g, ' ').slice(0, 200)}`);
    }
  }
  return 0;
}

/** {file, title, hasTrigger} of a vault entry, or null. */
function findEntry(id) {
  for (const file of lessonLib.FILES) {
    let raw; try { raw = fs.readFileSync(path.join(engineeringDir(), file), 'utf8'); } catch (_) { continue; }
    const lines = raw.split(/\r?\n/);
    const start = lines.findIndex((l) => l.startsWith(`## ${id}:`));
    if (start < 0) continue;
    let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
    if (end < 0) end = lines.length;
    return { file, title: lines[start].slice(`## ${id}:`.length).trim(), hasTrigger: lines.slice(start, end).some((l) => /^\*\*Trigger\*\*:/.test(l)) };
  }
  return null;
}

/** Replay a parsed trigger on the failure log. Pure: used by add-lesson and the tests. */
function replay(trigger, rows, keys) {
  const one = [{ id: 'CANDIDATE', kind: 'error', ...trigger }];
  let matched = 0, inGroup = 0;
  for (const f of rows) {
    if (!lessonLib.match('error', f.tool, f.error, one)) continue;
    matched++;
    if (keys.includes(lessons.failureKey(f))) inGroup++;
  }
  return { matched, inGroup, precision: matched ? inGroup / matched : 0 };
}

function addLesson() {
  const s = state();
  const dry = process.argv.includes('--dry-run');
  const refuse = (why) => { console.log(`add-lesson refused: ${why}`); return 1; };
  const cands = pick(s, flag('--candidate'));
  const existing = flag('--existing');
  const found = existing ? findEntry(existing) : null;
  if (existing && !found) return refuse(`${existing} is not an entry in ${lessonLib.FILES.join(', ')}`);
  if (found && found.hasTrigger) return refuse(`${existing} already has a Trigger line; a second one goes through \`lessons.js add\` in a session with the user`);
  const title = found ? found.title : flag('--title'), body = flag('--body'), trig = flag('--trigger'), tags = flag('--tags') || '#self-upgrade';
  if (!trig || (!found && (!title || !body))) return refuse('--trigger is required, and --title and --body unless --existing names the entry');
  if (!found && body.trim().length < 60) return refuse('the body is under 60 characters: say what goes wrong and what to do instead');
  if (!s.baseline.ok) return refuse('the doctor was red at scan; nothing is auto-applied on a red system (put it in the report with `skip`)');
  if (s.applied.filter((a) => a.outcome === 'applied').length >= MAX_AUTO) return refuse(`this run already applied ${MAX_AUTO} lessons (the cap); the rest wait for next week`);
  const parsed = lessonLib.parseTrigger(trig);
  if (parsed.error) return refuse(`trigger does not parse: ${parsed.error}`);
  if (parsed.kind !== 'error') return refuse('only error= triggers are auto-applied; a command= trigger fires before a command runs, so it goes through a proposal');
  const keys = cands.map((c) => c.key);
  const r = replay(parsed, failureRows(), keys);
  if (r.inGroup < MIN_MATCH) return refuse(`the trigger matches ${r.inGroup} of this candidate's past failures; it needs ${MIN_MATCH} (see them with \`show\`)`);
  if (r.precision < MIN_PRECISION) return refuse(`the trigger is too broad: ${r.matched} past failures match and only ${r.inGroup} are this candidate (${Math.round(r.precision * 100)}%, needs ${MIN_PRECISION * 100}%)`);
  const verdict = `matches ${r.inGroup} past failure(s) of the candidate, ${r.matched} in all (${Math.round(r.precision * 100)}% precise)`;
  if (dry) { console.log(`add-lesson dry run: would be applied; trigger ${verdict}`); return 0; }

  const file = path.join(engineeringDir(), found ? found.file : 'errors.md');
  const backupDir = path.join(BACKUPS, s.run);
  const backup = path.join(backupDir, `${s.applied.length + 1}-${path.basename(file)}`);
  fs.mkdirSync(backupDir, { recursive: true });
  fs.copyFileSync(file, backup);
  const before = sha(file);
  const restore = (why) => {
    fs.copyFileSync(backup, file);
    ledger({ run: s.run, kind: 'lesson', outcome: 'rolled_back', why, title, file, sha_before: before, backup });
    s.applied.push({ outcome: 'rolled_back', title, why }); writeJson(STATE, s);
    return refuse(`${why}; ${path.basename(file)} restored from ${backup}`);
  };
  let idMatch;
  if (found) {
    const res = lessons.addOne(existing, trig);
    if (!/trigger added/.test(res)) return sha(file) === before ? refuse(res) : restore(res);
    idMatch = [null, existing];
  } else {
    const ka = spawnSync(process.execPath, [path.join(__dirname, 'knowledge-append.js'), '--type', 'error', '--title', title, '--tags', tags],
      { input: `${body.trim()}\n\n**Trigger**: ${trig.trim()}\n`, encoding: 'utf8', timeout: 120000 });
    idMatch = /(KNOWLEDGE-\d+) -> /.exec(ka.stdout || '');
    if (ka.status !== 0 || !idMatch) {
      const why = `knowledge-append exit ${ka.status}: ${String(ka.stderr || ka.stdout).trim().split('\n').pop().slice(0, 200)}`;
      return sha(file) === before ? refuse(why) : restore(why);
    }
  }
  const bad = lessonLib.scan().bad;
  if (bad.length) return restore(`a Trigger line no longer parses (${bad[0].id}: ${bad[0].error})`);
  const id = `${s.run}#${s.applied.length + 1}`;
  const row = { id, run: s.run, kind: 'lesson', outcome: 'applied', knowledge_id: idMatch[1], title, trigger: trig.trim(), matched: r.inGroup, precision: Number(r.precision.toFixed(2)), file, sha_before: before, sha_after: sha(file), backup };
  ledger(row);
  s.applied.push({ id, outcome: 'applied', knowledge_id: idMatch[1], title, matched: r.inGroup, precision: row.precision });
  for (const c of cands) c.done = idMatch[1];
  writeJson(STATE, s);
  console.log(`applied ${id}: ${idMatch[1]} "${title}" — trigger ${verdict}. Undo: node ~/.claude/scripts/self-upgrade.js undo "${id}"`);
  return 0;
}

function skip() {
  const s = state();
  const reason = process.argv[4];
  if (!reason || reason.length < 15) { console.error('usage: self-upgrade.js skip <n[,m]> "<why this is not a lesson; what the user must decide>"'); return 2; }
  const skips = readJson(SKIPS, {});
  for (const c of pick(s, process.argv[3])) { skips[c.key] = { reason, ts: now().slice(0, 10) }; c.skipped = reason; console.log(`set aside ${c.n}: ${c.key}`); }
  writeJson(SKIPS, skips); writeJson(STATE, s);
  return 0;
}

/** Take the trigger of an applied lesson out again. The entry stays: it is ordinary knowledge. */
function neutralise(a, why, run) {
  const r = lessons.dropTriggers(a.knowledge_id);
  ledger({ id: a.id, run, kind: 'lesson', outcome: why, knowledge_id: a.knowledge_id, removed: r.removed, file: r.file });
  return r.removed;
}

function finish() {
  const s = state();
  const live = s.applied.filter((a) => a.outcome === 'applied');
  const bad = lessonLib.scan().bad;
  const after = doctor();
  let rolledBack = [];
  if (live.length && (bad.length || (s.baseline.ok && !after.ok))) {
    for (const a of live) { neutralise(a, 'rolled_back', s.run); a.outcome = 'rolled_back'; a.why = bad.length ? 'a Trigger line stopped parsing' : `doctor went red (${after.failures} failure(s))`; }
    rolledBack = live;
  }
  const { addProposal } = require('./proposals');
  const proposed = [];
  for (const h of s.harden.slice(0, MAX_PROPOSALS)) {
    const res = addProposal('config-hygiene', `lesson ${h.id} keeps recurring`,
      `${h.id} ("${h.title}") fired ${h.recurred} times in ${s.days} days across ${h.sessions} session(s) after it was recorded on ${h.recorded}. ` +
      'The advice reaches the session only after the failure. Harden it: a command= trigger that fires before the call, a hook check, or a rule in the skill or doc that causes the call.',
      { evidence: `node ~/.claude/scripts/lessons.js report --days ${s.days}`, manual: true });
    proposed.push({ id: h.id, result: res.ok ? res.slug : `not filed: ${res.reason}` });
  }
  const applied = s.applied.filter((a) => a.outcome === 'applied');
  const refused = s.applied.filter((a) => a.outcome === 'rolled_back' && !rolledBack.includes(a));
  const noise = s.candidates.filter((c) => c.skipped && /^noise\b/i.test(c.skipped));
  const waiting = s.candidates.filter((c) => c.skipped && !noise.includes(c));
  let trend = null, canary = [];
  try { const t = require('./reliability-trend'); const { cur, prev } = t.latest(); if (cur) { trend = t.line(cur); canary = t.flags(cur, prev); } } catch (_) { /* no trend yet */ }
  const untouched = s.candidates.filter((c) => !c.skipped && !c.done);
  const open = require('./proposals').list();
  const date = now().slice(0, 10);
  const L = [];
  L.push('---', `title: "Self-upgrade ${date}"`, 'type: self-upgrade-report', `updated: ${date}`, 'tags: [self-upgrade, sous-chef]', '---', '', `# Self-upgrade ${date}`, '');
  const waitingCount = waiting.length + canary.length + open.length;
  L.push(`**${applied.length} applied, ${rolledBack.length + refused.length} rolled back, ${proposed.filter((p) => !/^not filed/.test(p.result)).length} proposed, ${waitingCount} waiting on you.** ` +
    `Doctor: ${s.baseline.ok ? 'green' : 'RED'} before, ${after.ok ? 'green' : 'RED'} after.`, '');
  L.push('## Applied (a recorded mistake now answers at the moment it happens again)');
  if (!applied.length) L.push('- nothing this run');
  for (const a of applied) L.push(`- ${a.knowledge_id} "${a.title}": its trigger matches ${a.matched} past failures (${Math.round(a.precision * 100)}% precise). Undo: \`node ~/.claude/scripts/self-upgrade.js undo "${a.id}"\``);
  if (rolledBack.length || refused.length) {
    L.push('', '## Rolled back');
    for (const a of [...rolledBack, ...refused]) L.push(`- "${a.title}": ${a.why}`);
  }
  L.push('', '## Proposed (approve or reject with /review-proposals)');
  if (!proposed.length) L.push('- no recorded lesson kept recurring');
  for (const p of proposed) L.push(`- ${p.id} keeps recurring → ${p.result}`);
  L.push('', '## Waiting on you');
  for (const c of canary) L.push(`- Reliability dropped: ${c} (\`node ~/.claude/scripts/reliability-trend.js show\`)`);
  for (const c of waiting) L.push(`- ${c.count}x in ${c.sessions} session(s): ${c.key.slice(0, 110)} — ${c.skipped}`);
  L.push(`- ${open.length} open proposal(s)${open.length ? `, oldest from ${open[0].fm.created}` : ''}: /review-proposals`);
  if (untouched.length) { L.push('', '## Not handled this run'); for (const c of untouched) L.push(`- ${c.count}x in ${c.sessions} session(s): ${c.key.slice(0, 110)}`); }
  if (noise.length) { L.push('', '## Set aside as noise (no action needed)'); for (const c of noise) L.push(`- ${c.count}x: ${c.key.slice(0, 90)} — ${c.skipped}`); }
  const ls = s.lessons;
  L.push('', '## Numbers', `- Lessons with a trigger: ${ls.with_trigger + applied.length} · hits on record: ${ls.hits} · recurring ${ls.recurring}, seen ${ls.seen}, stopped ${ls.quiet}, never fired ${ls.never}, served before a command ${ls.served}`,
    `- Doctor: ${after.failures} failure(s), ${after.warnings} warning(s)`, ...(trend ? [`- Trend row: ${trend}`] : []), '');
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const reportFile = path.join(REPORT_DIR, `${date}.md`);
  fs.writeFileSync(reportFile, L.join('\n'));
  const verdict = `${applied.length} applied, ${rolledBack.length + refused.length} rolled back, ${proposed.length} proposed, ${waitingCount} waiting on the user, doctor ${after.ok ? 'green' : 'RED'}`;
  ledger({ run: s.run, kind: 'run', outcome: 'finished', verdict, report: reportFile });
  s.finished = now(); writeJson(STATE, s);
  console.log(L.slice(7).join('\n'));
  console.log(`REPORT: ${reportFile}\nVERDICT: ${verdict}`);
  return after.ok || !s.baseline.ok ? 0 : 1;
}

function undo() {
  const id = process.argv[3];
  const rows = lessons.readJsonl(LEDGER);
  const at = rows.map((r) => r.id === id && r.outcome === 'applied').lastIndexOf(true);
  if (at < 0) { console.error(`no applied change with id ${id} (see \`self-upgrade.js log\`)`); return 1; }
  const row = rows[at];
  if (rows.slice(at + 1).some((r) => r.id === id && (r.outcome === 'undone' || r.outcome === 'rolled_back'))) { console.log(`${id} was already taken back`); return 0; }
  const removed = neutralise(row, 'undone', row.run);
  console.log(`${id}: ${removed} trigger line(s) removed from ${row.knowledge_id}; the entry stays in the vault and no longer fires`);
  return removed ? 0 : 1;
}

function log() {
  const rows = lessons.readJsonl(LEDGER).slice(-Number(flag('--n') || 10));
  if (!rows.length) console.log('(ledger is empty)');
  for (const r of rows) console.log(`${String(r.ts).slice(0, 16)}  ${String(r.outcome).padEnd(11)} ${r.kind === 'run' ? r.verdict : `${r.id || ''} ${r.knowledge_id || ''} ${r.title || r.why || ''}`}`);
  return 0;
}

module.exports = { replay, MIN_MATCH, MIN_PRECISION, MAX_AUTO };

if (require.main === module) {
  const fn = { scan, show, 'add-lesson': addLesson, skip, finish, undo, log }[process.argv[2]];
  if (!fn) { console.error('usage: node scripts/self-upgrade.js scan|show|add-lesson|skip|finish|undo|log (see the header)'); process.exit(2); }
  process.exit(fn());
}
