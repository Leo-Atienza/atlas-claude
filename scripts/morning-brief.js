#!/usr/bin/env node
/**
 * morning-brief.js — A8 (proposal revived + approved 2026-07-16). Daily 07:30 brief
 * written into wiki/personal/suggestions.md as a SELF-REPLACING block between
 * <!-- morning-brief:start/end --> markers, placed ABOVE the suggestions.js-managed
 * marker so inbox rewrites (add/expire) never drop it. One brief exists at a time;
 * it consumes none of the 5/week suggestion budget.
 *
 * Local-LLM only (Ollama, ATLAS_OLLAMA_DEEP_MODEL || qwen2.5:7b). Circuit breaker:
 * any gather/compose failure degrades to a deterministic plain brief — never blocks,
 * never throws, exit 0 unless the inbox itself is unwritable.
 *
 *   node morning-brief.js          # gather -> compose -> write
 *   node morning-brief.js --dry    # print the brief, do not write
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const HOME = os.homedir();
const INBOX = path.join(HOME, 'Documents', 'Wiki', 'wiki', 'personal', 'suggestions.md');
const TASK_CACHE = path.join(HOME, '.claude', 'cache', 'scheduled-tasks-latest.json');
// v10.22: each task's last step writes its outcome here (scripts/task-outcome.js).
const OUTCOMES = path.join(HOME, '.claude', 'logs', 'scheduled-outcomes.jsonl');
const SELF = 'daily-morning-brief'; // still running while it gathers: no outcome yet
const HOT = path.join(HOME, 'Documents', 'Wiki', 'wiki', 'hot.md');
const INGEST_SCRIPT = path.join(HOME, '.claude', 'scripts', 'wiki-ingest-pending.js');
const OLLAMA_BASE = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const MODEL = process.env.ATLAS_OLLAMA_DEEP_MODEL || 'qwen2.5:7b';
// v10.16: same num_ctx / keep_alive as every other caller (Ollama reloads the
// model on any num_ctx change — config/local-llm.default.json is the one value).
let LLM_CFG = { num_ctx: 16384, keep_alive: '60m' };
try { LLM_CFG = require('../hooks/lib/local-llm-config').loadLocalLlmConfig(); } catch { /* fallback literals */ }
const DRY = process.argv.includes('--dry');
const START = '<!-- morning-brief:start -->';
const END = '<!-- morning-brief:end -->';
const MANAGED = '<!-- managed by scripts/suggestions.js';
const MAX_LLM_LINES = 14;

function today() { return new Date().toISOString().slice(0, 10); }

// Latest outcome row per task; a missing or unreadable log means no outcomes.
function lastOutcomes() {
  const last = {};
  try {
    for (const l of fs.readFileSync(OUTCOMES, 'utf8').split('\n')) {
      try { const o = JSON.parse(l); last[o.task] = o; } catch {}
    }
  } catch {}
  return last;
}

function gather() {
  const g = { overnight: [], ingest: 'unknown', openSuggestions: 0, recentWiki: [] };
  try {
    const j = JSON.parse(fs.readFileSync(TASK_CACHE, 'utf8'));
    const cutoff = Date.now() - 24 * 3600 * 1000;
    const last = lastOutcomes();
    for (const t of j.tasks || []) {
      if (t.taskId === SELF || !t.lastRunAt || Date.parse(t.lastRunAt) <= cutoff) continue;
      // An outcome older than the run belongs to an earlier run: this one never reported.
      const o = last[t.taskId];
      g.overnight.push(o && Date.parse(o.ts) >= Date.parse(t.lastRunAt)
        ? `${t.taskId} ${o.status}${o.why ? ` (${o.why})` : ''}`
        : `${t.taskId} NO OUTCOME (ran, recorded no result)`);
    }
    g.overnight.sort((a, b) => / (FAILED|NO OUTCOME)/.test(b) - / (FAILED|NO OUTCOME)/.test(a));
  } catch {}
  try {
    g.ingest = execFileSync('node', [INGEST_SCRIPT], { timeout: 15000 }).toString().split('\n')[0].trim();
  } catch {}
  try {
    const raw = fs.readFileSync(INBOX, 'utf8');
    const body = raw.slice(raw.indexOf(MANAGED));
    g.openSuggestions = (body.match(/^- \[/gm) || []).length;
  } catch {}
  try {
    g.recentWiki = fs.readFileSync(HOT, 'utf8').split('\n').filter((l) => l.startsWith('| ')).slice(-5);
  } catch {}
  return g;
}

async function composeLLM(g) {
  const prompt = `You are the ATLAS sous-chef writing the user's morning brief. Output PLAIN TEXT bullet lines only ("- " prefix), max ${MAX_LLM_LINES} lines total, no markdown headers, no preamble, no closing line. Three sections in order, each introduced by a single bullet: overnight results, ingest backlog, suggested focus for today (1-2 concrete items inferred from the recent wiki activity). For overnight results, give every task in the order given, with its status word exactly as in the data (OK, SKIPPED, FAILED, NO OUTCOME) and its reason. Be terse and specific. Data: ${JSON.stringify(g)}`;
  const res = await fetch(`${OLLAMA_BASE}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt, stream: false, keep_alive: LLM_CFG.keep_alive, options: { temperature: 0.3, num_predict: 320, num_ctx: LLM_CFG.num_ctx } }),
    // 90s, not 25s: this runs unattended at 07:30 when the model is COLD. Loading
    // qwen2.5:7b (~4.7GB) off disk and generating routinely exceeded 25s, so the
    // brief silently fell back to plain text every morning while Ollama was fine
    // (warm run: ~12s). Nothing is waiting on this task, so the timeout is cheap.
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) throw new Error(`ollama http ${res.status}`);
  const text = ((await res.json()).response || '').replace(/—/g, '-').replace(/```[\s\S]*?```/g, '');
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('- ')).slice(0, MAX_LLM_LINES);
  if (!lines.length) throw new Error('empty ollama response');
  return lines;
}

function composeFallback(g, reason) {
  return [
    `- Overnight: ${g.overnight.length ? g.overnight.join(', ') : 'no scheduled tasks ran in the last 24h'}`,
    `- ${g.ingest}`,
    `- Open suggestions in inbox: ${g.openSuggestions}`,
    // Name the reason. A bare "Ollama unavailable" hid a plain timeout for weeks.
    `- (Ollama unavailable: ${reason || 'unknown'} - plain fallback brief)`,
  ];
}

function writeBrief(lines) {
  const block = [START, `**Morning brief — ${today()}**`, ...lines, END].join('\n');
  let raw = fs.readFileSync(INBOX, 'utf8');
  const s = raw.indexOf(START), e = raw.indexOf(END);
  if (s > -1 && e > s) raw = raw.slice(0, s) + block + raw.slice(e + END.length);
  else {
    const m = raw.indexOf(MANAGED);
    if (m === -1) throw new Error('suggestions.md managed marker not found');
    raw = raw.slice(0, m) + block + '\n\n' + raw.slice(m);
  }
  fs.writeFileSync(INBOX, raw);
}

(async () => {
  const g = gather();
  let lines, mode = 'ollama';
  try { lines = await composeLLM(g); } catch (e) { lines = composeFallback(g, e && e.message); mode = 'fallback'; }
  if (DRY) { console.log([`**Morning brief — ${today()}** (${mode}, dry run)`, ...lines].join('\n')); return; }
  writeBrief(lines);
  console.log(`brief written (${mode}, ${lines.length} lines)`);
})().catch((e) => { console.error(`morning-brief failed: ${e.message}`); process.exit(1); });
