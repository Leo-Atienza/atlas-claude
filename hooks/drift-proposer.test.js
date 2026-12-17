// Synthetic test: per-task grace override in detectScheduledTaskDrift.
// Extracts the two functions from the live hook source and evaluates them as
// expressions against a fabricated cache — no real cache touched, no proposal filed.
'use strict';
const fs = require('fs');
const src = fs.readFileSync(require.resolve('./drift-proposer.js'), 'utf8');

const extract = (name) => {
  const m = src.match(new RegExp('function ' + name + '[\\s\\S]*?\\n}'));
  if (!m) throw new Error('extract fail: ' + name);
  return m[0];
};

const HOUR_MS = 3600000;
const NOW = Date.now();
const parseTs = (s) => { const t = Date.parse(s); return Number.isNaN(t) ? null : t; };
const path = { join: (...a) => a.join('/') };
const CACHE = 'synthetic';

// morning-brief: last run 40h ago, daily window 24h -> drift 16h
//   old global grace 6h  -> would FIRE;  override grace 72h -> must be SUPPRESSED
// weekly-maintenance: last run 200h ago, weekly window 168h -> drift 32h -> fires w/ 6h grace
const fullCache = {
  refreshed_at: new Date(NOW).toISOString(),
  tasks: [
    { taskId: 'daily-morning-brief', cronExpression: '30 7 * * *', enabled: true, lastRunAt: new Date(NOW - 40 * HOUR_MS).toISOString() },
    { taskId: 'weekly-maintenance', cronExpression: '0 9 * * 1', enabled: true, lastRunAt: new Date(NOW - 200 * HOUR_MS).toISOString() },
  ],
};
let cacheUnderTest = fullCache;
const readJson = () => cacheUnderTest;

/* eslint-disable no-eval */
const parseCronWindowHours = eval('(' + extract('parseCronWindowHours') + ')');
const detectScheduledTaskDrift = eval('(' + extract('detectScheduledTaskDrift') + ')');

let pass = 0, fail = 0;
const check = (label, cond) => { console.log((cond ? 'PASS' : 'FAIL') + ': ' + label); cond ? pass++ : fail++; };

const cfgOverride = {
  scheduled_task_drift_hours: 6,
  scheduled_task_drift_hours_overrides: { 'daily-morning-brief': 72 },
  scheduled_cache_max_age_hours: 36,
};

const r1 = detectScheduledTaskDrift(cfgOverride);
check('override run picks weekly-maintenance (morning-brief suppressed by 72h)', !!r1 && r1.target === 'weekly-maintenance');
check('message names the 6h grace actually used', !!r1 && /\+ 6h grace/.test(r1.message));

cacheUnderTest = { refreshed_at: fullCache.refreshed_at, tasks: [fullCache.tasks[0]] };
check('16h-late morning-brief alone -> NO proposal under 72h override', detectScheduledTaskDrift(cfgOverride) === null);

const r2 = detectScheduledTaskDrift({ scheduled_task_drift_hours: 6, scheduled_cache_max_age_hours: 36 });
check('overrides key absent -> fallback 6h grace DOES fire (back-compat)', !!r2 && r2.target === 'daily-morning-brief' && /16h late/.test(r2.message) && /\+ 6h grace/.test(r2.message));

// ── v10.16: detectDelegationIdle (channel 7) — synthetic ledgers, no real logs read.
const DAY_MS = 86400000;
const LOGS = 'synthetic-logs';
let jsonlFixtures = {};
const readJsonl = (p) => jsonlFixtures[String(p).split('/').pop()] || null;
const detectDelegationIdle = eval('(' + extract('detectDelegationIdle') + ')');
const cfgIdle = { delegation_idle_min_candidates: 20, delegation_idle_min_delegations: 5 };
const rows = (n, kind, ageMs = 3600000) => Array.from({ length: n }, (_, i) => ({ ts: new Date(NOW - i * ageMs).toISOString(), kind, bytes: 10000, status: 'ok' }));
jsonlFixtures = { 'local-llm-candidates.jsonl': rows(5, 'read'), 'delegations.jsonl': [] };
check('delegation_idle: 5 candidates (< 20) -> silent', detectDelegationIdle(cfgIdle) === null);
jsonlFixtures = { 'local-llm-candidates.jsonl': [...rows(15, 'read'), ...rows(10, 'bash')], 'delegations.jsonl': rows(2, 'x') };
const idle = detectDelegationIdle(cfgIdle);
check('delegation_idle: 25 candidates, 2 delegations -> proposal names both counts', !!idle && idle.kind === 'delegation_idle' && /25 large outputs/.test(idle.message) && /15 reads, 10 chatty Bash/.test(idle.message) && /only 2 delegation/.test(idle.message));
jsonlFixtures = { 'local-llm-candidates.jsonl': rows(30, 'read'), 'delegations.jsonl': rows(8, 'x') };
check('delegation_idle: 30 candidates, 8 delegations -> silent (pipeline in use)', detectDelegationIdle(cfgIdle) === null);
jsonlFixtures = { 'local-llm-candidates.jsonl': rows(30, 'read', 10 * DAY_MS), 'delegations.jsonl': [] };
check('delegation_idle: candidates older than 7d do not count -> silent', detectDelegationIdle(cfgIdle) === null);
check('delegation_idle: thresholds absent -> channel disabled', detectDelegationIdle({}) === null);

// ── v10.19: per-item attempt cap (itemSnoozed)
const itemSnoozed = eval('(' + extract('itemSnoozed') + ')');
const cap = { max_attempts_per_item: 3, attempt_window_days: 14 };
const hist = (n, target, ageMs = HOUR_MS) => ({ history: Array.from({ length: n }, (_, i) => ({ kind: 'skill_unused', target, ts: NOW - (i + 1) * ageMs })) });
check('attempt cap: 2 prior proposals of the item -> not snoozed', itemSnoozed({ kind: 'skill_unused', target: 'x' }, cap, hist(2, 'x')) === false);
check('attempt cap: 3 prior proposals of the item -> snoozed', itemSnoozed({ kind: 'skill_unused', target: 'x' }, cap, hist(3, 'x')) === true);
check('attempt cap: another target of the same kind -> not snoozed', itemSnoozed({ kind: 'skill_unused', target: 'y' }, cap, hist(3, 'x')) === false);
check('attempt cap: proposals older than the window do not count', itemSnoozed({ kind: 'skill_unused', target: 'x' }, cap, hist(3, 'x', 20 * DAY_MS)) === false);
check('attempt cap: key absent -> disabled', itemSnoozed({ kind: 'skill_unused', target: 'x' }, {}, hist(9, 'x')) === false);

// ── audit 2026-11-06 F7: detectScheduledNoOutcome (channel 1b) — synthetic cache + outcomes, no real logs read.
const detectScheduledNoOutcome = eval('(' + extract('detectScheduledNoOutcome') + ')');
const ago = (ms) => new Date(NOW - ms).toISOString();
cacheUnderTest = { tasks: [
  { taskId: 'weekly-maintenance', lastRunAt: ago(100 * HOUR_MS) },
  { taskId: 'nightly-local-llm-evals', lastRunAt: ago(10 * HOUR_MS) },
  { taskId: 'daily-morning-brief', lastRunAt: ago(5 * HOUR_MS) },
] };
jsonlFixtures = { 'scheduled-outcomes.jsonl': [
  { ts: ago(30 * DAY_MS), task: 'weekly-maintenance', status: 'OK' },
  { ts: ago(30 * HOUR_MS), task: 'nightly-local-llm-evals', status: 'OK' },
  { ts: ago(5 * HOUR_MS - 60000), task: 'daily-morning-brief', status: 'OK' },
] };
const nf = detectScheduledNoOutcome({});
check('no_outcome: newest fired run without a row is the target, 2 h default grace', !!nf && nf.kind === 'scheduled_no_outcome' && nf.target === 'nightly-local-llm-evals' && /2 tasks: nightly-local-llm-evals, weekly-maintenance/.test(nf.message));
check('no_outcome: grace longer than both gaps -> silent', detectScheduledNoOutcome({ scheduled_outcome_grace_hours: 200 }) === null);
cacheUnderTest = { tasks: [{ taskId: 'daily-morning-brief', lastRunAt: ago(5 * HOUR_MS) }] };
check('no_outcome: run followed by an outcome row -> silent', detectScheduledNoOutcome({}) === null);
cacheUnderTest = { tasks: [{ taskId: 'weekly-wiki-lint', lastRunAt: ago(40 * DAY_MS) }] };
check('no_outcome: run older than the outcomes log -> skipped (predates task-outcome.js)', detectScheduledNoOutcome({}) === null);
cacheUnderTest = { tasks: [{ taskId: 'weekly-wiki-lint', lastRunAt: ago(HOUR_MS) }] };
check('no_outcome: run still inside the grace -> silent', detectScheduledNoOutcome({}) === null);
jsonlFixtures = {};
check('no_outcome: outcomes log unreadable -> silent (fail-open)', detectScheduledNoOutcome({}) === null);

console.log(pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
