#!/usr/bin/env node
/**
 * self-check-gate.js — makes the self-check skill automatic (v10.62.0). Two module entries:
 *
 * `run(data)` is the module entry for both routers and picks by `hook_event_name`:
 *   promptRun(data)  prompt-router module (UserPromptSubmit). The user asks for a check of the work
 *                    ("double check", "make sure it works", "no bugs" …) → one signpost line
 *                    naming the self-check skill.
 *   stopRun(data)    stop-router module (Stop). The turn needs a self-check when the user asked for one
 *                    in its prompt, or when it changed code past the size floor (MIN_FILES files or
 *                    MIN_LINES written lines). If the reply then carries no `Self-check:` line the
 *                    stop is blocked once (`stop_hook_active` lets the second stop through).
 *
 * The `Self-check:` line is the skill's own report line (skills/self-check/SKILL.md § Report), so
 * the gate needs no state: the reply either shows the check or it does not.
 * Runs after turn-end-check in stop-router; when that one blocks, this one waits for a later turn.
 * Fail-open: any error → null.
 *
 *   node self-check-gate.js --replay [projectsDir]   # how often the gate would have asked, with samples
 *
 * ponytail: size is counted from the Edit/Write inputs, not a real diff (no repo is assumed);
 * ceiling = rewrites of a whole file count every line. Upgrade path: `git diff --numstat` when the cwd is a repo.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { readStdin, appendLine, paths, isHookEnabled, isFixtureSession } = require('./lib');
const { isPrompt, readEntries } = require('./turn-end-check');

const MIN_FILES = 2;
const MIN_LINES = 40;
const CODE_EXT = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|rb|php|sql|sh|ps1|dart|vue|svelte|ipynb)$/i;
const WRITE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);
// Throwaway code is not a deliverable: the gate used to fire on test fixture
// files in the scratchpad.
const SCRATCH_RE = /(?:^|[\\/])(?:tmp|temp|claude-scratchpad|scratchpad)[\\/]/i;
const REPORT_RE = /^\W*self-check:/im;

// the user asking for their work to be checked. A check verb must point at the work ("double check",
// "check your code"), or the ask names the outcome ("make sure it works", "no bugs").
const ASK_RE = new RegExp([
  String.raw`\b(?:double|triple|re)[-\s]?check`,
  String.raw`\bself[-\s]?check\b`,
  String.raw`\bgrill\s+yourself\b`,
  String.raw`\b(?:check|verify|review|test|debug)\s+(?:(?:your|ur)\s+(?:own\s+)?(?:work|code|changes?|fix(?:es)?|implementation|output|answer)|(?:what|everything|the\s+code)\s+you\s+(?:just\s+)?(?:made|created|built|wrote|did|changed))\b`,
  String.raw`\bmake\s+sure\s+(?:it|this|that|everything|the\s+code|they)(?:\s+all)?\s+(?:works?|is\s+working|runs?|is\s+correct|has\s+no\s+bugs)\b`,
  String.raw`\b(?:no|zero|any|for|find|fix)\s+(?:more\s+|the\s+|all\s+(?:the\s+)?)?bugs\b`,
  String.raw`\bbug[-\s]?free\b`,
].join('|'), 'i');
// Text the harness or a hook put in the prompt slot, and slash commands: not an ask from the user.
const NOT_ASK_RE = /^\s*(?:[/<]|\[|[A-Z][A-Z -]{3,}:|This session is being continued|Another Claude session)/;
// Pasted blocks and @file references ride along with the request; a brief longer than MAX_CHARS
// is pasted material too (a pasted guide's "verify your email" once fired the gate).
const PASTED_RE = /<pasted_content\b[^>]*>[\s\S]*?(?:<\/pasted_content>|$)|@"[^"\n]+"|@\S+\.\w{1,5}\b/gi;
const MAX_CHARS = 2500;

const SIGNPOST = 'SELF-CHECK: the user asked for a check of your work. Run the `self-check` skill on it (Skill self-check): Debug / Grill / Blind as its table says, every answer from a command or a file read this turn. End the reply with its `Self-check:` line.';

function promptText(o) {
  const c = o && o.message && o.message.content;
  if (typeof c === 'string') return c;
  return Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : '';
}

function asksForCheck(prompt) {
  const raw = String(prompt || '');
  if (NOT_ASK_RE.test(raw)) return false;
  const p = raw.replace(PASTED_RE, ' ');
  return p.length <= MAX_CHARS && ASK_RE.test(p);
}

/** { prompt, entries } for the last turn in a list of transcript entries. */
function lastTurn(entries) {
  let start = -1;
  entries.forEach((o, i) => { if (isPrompt(o)) start = i; });
  return { prompt: start < 0 ? '' : promptText(entries[start]), entries: entries.slice(start + 1) };
}

/** What the turn wrote: distinct code files, written lines, and the last reply text. */
function analyzeTurn(entries) {
  const files = new Set();
  let lines = 0;
  let finalText = '';
  for (const o of entries) {
    if (o.isSidechain || o.type !== 'assistant' || !o.message || !Array.isArray(o.message.content)) continue;
    for (const c of o.message.content) {
      if (c.type === 'text' && c.text.trim()) finalText = c.text;
      if (c.type !== 'tool_use' || !WRITE_TOOLS.has(c.name)) continue;
      const input = c.input || {};
      const file = String(input.file_path || input.notebook_path || '');
      if (!CODE_EXT.test(file) || SCRATCH_RE.test(file)) continue;
      files.add(file.replace(/\\/g, '/').toLowerCase());
      const written = [input.content, input.new_string, input.new_source, ...(Array.isArray(input.edits) ? input.edits : []).map((e) => e && e.new_string)];
      for (const text of written) if (typeof text === 'string' && text) lines += text.split('\n').length;
    }
  }
  return { files: files.size, lines, finalText };
}

// ── Observe-only checks (WP3.5 built early, 2026-12-13) ─────────────────────────────────────
// They LOG what they would block to logs/self-check-observe.jsonl and never block: moving any of
// them to a block is the user's call after an observe week (ATLAS 11 plan §4 rules 4 and 8).
//   hollow-report  a Self-check: line, but no shell run after the last code write and nothing
//                  under "Not verified:" (claim without a receipt; r-community CM-8, r-oss-verify OV-2)
//   weakened-test  the turn's edits to a test file add a skip/only/todo marker or remove assertions
//                  the turn did not add itself (fake green; OV-1, r-experts XP-5)
//   shell-code     a Bash/PowerShell command wrote a project code file, which the size floor does not count
//   delegated      a subagent ran this turn; its edits are not counted either (atlas map gap 2-3)
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const TEST_PATH = /(?:^|[\\/])(?:tests?|__tests__|spec)[\\/]|[._-](?:test|spec)\.[a-z]+$|(?:^|[\\/])test_[^\\/]+\.py$/i;
const SKIP_RE = /\.(?:skip|only|todo)\s*\(|\bx(?:it|describe|test)\s*\(|@pytest\.mark\.(?:skip|xfail)|@unittest\.skip|\bt\.skip\s*\(/g;
const ASSERT_RE = /\bassert\w*\b|\bexpect(?:\.(?:poll|soft))?\s*\(/g;
const count = (text, re) => (String(text || '').match(re) || []).length;
const isCodeTarget = (p) => CODE_EXT.test(p) && !SCRATCH_RE.test(p);
const assertLines = (text) => String(text || '').split('\n').map((l) => l.trim()).filter((l) => count(l, ASSERT_RE));

// One token per match: a comment, a word (quoted parts included) or an operator. Quoted text stays
// inside its word, so `node -e 'x=>a.ts'` holds no redirect (D34 labelled sample, 2026-12-16).
const BASH_TOKEN_RE = /(?<![^\s;|&()])#[^\n]*|(?:'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\\[^\n]|[^\s'"\\|;&<>()])+|&?>>?\|?|<+|&&|\|\||[|;&()\n]/g;
const PS_TOKEN_RE = /(?<![^\s;|&()])#[^\n]*|(?:'[^']*'|"(?:`[\s\S]|[^"`])*"|`[^\n]|[^\s'"`|;&<>()])+|&?>>?|<+|&&|\|\||[|;&()\n]/g;
const BASH_QUOTED_RE = /'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"/g;
const PS_QUOTED_RE = /'([^']*)'|"((?:`[\s\S]|[^"`])*)"/g;
const PS_WRITERS = /^(?:Set-Content|Add-Content|Out-File|New-Item)$/i;
const PS_VALUE_FLAG = /^-(?:Value|InputObject|Encoding|ItemType|Type|Name)$/i;

/** The command without heredoc and here-string bodies: they are data, whatever they look like. */
function withoutHeredocs(cmd, isPs) {
  const text = cmd.replace(/\r\n/g, '\n');
  if (isPs) return text.replace(/@(['"])[ \t]*\n[\s\S]*?\n\1@/g, "''").replace(/`\n/g, ' ');
  const lines = text.split('\n');
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    kept.push(lines[i]);
    for (const m of lines[i].matchAll(/(?<!<)<<-?\s*(['"]?)([A-Za-z_][\w.-]*)\1/g)) {
      const end = lines.findIndex((l, k) => k > i && l.trim() === m[2]);
      if (end > 0) i = end;
    }
  }
  return kept.join('\n').replace(/\\\n/g, ' ');
}

/**
 * Project code files a shell command writes by redirect, tee or a PowerShell writer. A relative
 * target is resolved against the folder the command runs in, so a scratch file is seen as scratch.
 * ponytail: in-place edits by an interpreter (python/node heredoc, sed -i) and `bash -c "…"` are not
 * seen; ceiling = those turns are missed. Upgrade path: `git status` at the stop when the cwd is a repo.
 */
function shellWrites(cmd, cwd, isPs) {
  const vars = new Map();
  const clean = (w) => w.replace(isPs ? PS_QUOTED_RE : BASH_QUOTED_RE, '$1$2').replace(/^\$(?:\{(\w+)\}|(\w+))/, (m, a, b) => vars.get(a || b) ?? m);
  const from = (dir, p) => path.posix.normalize((/^(?:[A-Za-z]:|[\\/~$]|%)/.test(p) || !dir ? p : `${dir}/${p}`).replace(/\\/g, '/'));
  const tokens = withoutHeredocs(String(cmd || ''), isPs).match(isPs ? PS_TOKEN_RE : BASH_TOKEN_RE) || [];
  const targets = [];
  const outer = [];
  const pushed = [];
  let dir = String(cwd || '');
  let previous = dir;
  let words = [];
  const goTo = (to) => { previous = dir; dir = to; };
  const endCommand = () => {
    // The command name is the first word after a block opener (`then cd x`, `ForEach-Object { Set-Content …`).
    const opener = words.findLastIndex((x) => /^(?:[{!]|then|do|else)$/.test(x));
    let w = words.slice(opener + 1).filter((x) => x !== '}');
    words = [];
    const assign = w.length === 1 && /^(\w+)=(.+)$/s.exec(w[0]);
    if (assign) vars.set(assign[1], assign[2]);
    if (isPs && w[1] === '=') w = w.slice(2);
    const name = w[0] || '';
    const args = w.slice(1);
    if (/^(?:cd|pushd|chdir|sl|Set-Location|Push-Location)$/i.test(name)) {
      const to = args.filter((x) => x === '-' || !x.startsWith('-')).pop();
      if (/^push/i.test(name)) pushed.push(dir);
      if (to) goTo(to === '-' ? previous : from(dir, to));
    } else if (/^(?:popd|Pop-Location)$/i.test(name)) { if (pushed.length) goTo(pushed.pop()); }
    else if (name === 'tee') targets.push(...args.filter((x) => !x.startsWith('-')).map((x) => from(dir, x)));
    else if (isPs && PS_WRITERS.test(name)) {
      const named = args.findIndex((x) => /^-(?:Literal|File)?Path$/i.test(x));
      const target = named >= 0 ? args[named + 1] : args.find((x, i) => !x.startsWith('-') && !PS_VALUE_FLAG.test(args[i - 1] || ''));
      if (target) targets.push(from(dir, target));
    }
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t[0] === '#' || (/^\d+$/.test(t) && /^[<>]/.test(tokens[i + 1] || ''))) continue; // a comment, or the 2 of `2>`
    if (/^&?>/.test(t)) {
      const next = tokens[i + 1];
      if (next && !/^[|;&()<>\n#]/.test(next)) { targets.push(from(dir, clean(next))); i += 1; }
    } else if (/^<+$/.test(t)) i += 1;
    else if (t === '(') { outer.push({ dir, words }); words = []; }
    else if (t === ')') {
      endCommand();
      if (outer.length) ({ dir, words } = outer.pop());
    } else if (/^(?:&&|\|\||[|;&\n])$/.test(t)) endCommand();
    else words.push(clean(t));
  }
  endCommand();
  // Throwaway scripts written to temp dirs or through an unknown shell variable are not deliverables (replay 2026-12-13: 20+ of 72 hits).
  return targets.filter((p) => isCodeTarget(p) && !/^\$|%TEMP%/i.test(p));
}

/**
 * Follows one test file's edits through the turn. `weak` turns true when an edit drops an assertion
 * the turn did not add itself; skip markers are weighed as a net count at the end. `added` holds the
 * lines this turn added, `spare` how many assertions it added beyond the ones they replaced.
 * ponytail: tests removed together with their feature still fire; telling those apart needs judgement.
 */
function trackTestEdit(state, before, after) {
  state.skips += count(after, SKIP_RE) - count(before, SKIP_RE);
  const change = new Map();
  for (const l of assertLines(after)) change.set(l, (change.get(l) || 0) + 1);
  for (const l of assertLines(before)) change.set(l, (change.get(l) || 0) - 1);
  let ours = 0;
  for (const [l, n] of change) {
    const had = state.added.get(l) || 0;
    if (n < 0) ours += Math.min(-n, had) * count(l, ASSERT_RE);
    state.added.set(l, Math.max(0, had + n));
  }
  const net = count(after, ASSERT_RE) - count(before, ASSERT_RE);
  if (-net > Math.min(ours, state.spare)) state.weak = true;
  state.spare = Math.max(0, state.spare + net);
}

function notVerifiedEmpty(text) {
  const m = String(text).replace(/[*_`]/g, '').match(/not verified:\s*([^\n·|]*)/i);
  return !m || !m[1].trim() || /^none\b/i.test(m[1].trim());
}

/** { tags, detail } for one turn's entries. Pure; never throws on odd input shapes. */
function observe(entries, finalTextOverride) {
  let finalText = '';
  let wroteCode = false;
  let ranAfterWrite = false;
  const testFiles = new Map();
  const created = new Set((entries || []).filter((o) => o && o.toolUseResult && o.toolUseResult.type === 'create' && Array.isArray(o.message && o.message.content))
    .flatMap((o) => o.message.content.map((c) => c && c.tool_use_id)));
  const shellFiles = [];
  let delegated = false;
  for (const o of entries || []) {
    if (!o || o.isSidechain || o.type !== 'assistant' || !o.message || !Array.isArray(o.message.content)) continue;
    for (const c of o.message.content) {
      if (!c) continue;
      if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) finalText = c.text;
      if (c.type !== 'tool_use') continue;
      const input = c.input || {};
      if (c.name === 'Agent' || c.name === 'Task') delegated = true;
      if (SHELL_TOOLS.has(c.name)) {
        const files = shellWrites(input.command, o.cwd, c.name === 'PowerShell');
        if (files.length) { shellFiles.push(...files); wroteCode = true; ranAfterWrite = false; } else ranAfterWrite = true;
        continue;
      }
      if (!WRITE_TOOLS.has(c.name)) continue;
      const file = String(input.file_path || input.notebook_path || '');
      if (!isCodeTarget(file)) continue;
      wroteCode = true;
      ranAfterWrite = false;
      if (!TEST_PATH.test(file)) continue;
      const key = file.replace(/\\/g, '/').toLowerCase();
      if (!testFiles.has(key)) testFiles.set(key, { file, skips: 0, added: new Map(), spare: 0, weak: false });
      const state = testFiles.get(key);
      // A whole-file Write has no before-text: a skip marker in it is enough (blind review 2026-12-13).
      // Its assertions are this turn's own only when the file is new: a rewrite may carry old ones over.
      if (typeof input.content === 'string') {
        Object.assign(state, { skips: 0, added: new Map(), spare: 0 });
        if (created.has(c.id)) trackTestEdit(state, '', input.content);
        else state.skips = count(input.content, SKIP_RE);
        continue;
      }
      const pairs = [[input.old_string, input.new_string], ...(Array.isArray(input.edits) ? input.edits : []).map((e) => [e && e.old_string, e && e.new_string])];
      for (const [before, after] of pairs) if (typeof before === 'string' && typeof after === 'string') trackTestEdit(state, before, after);
    }
  }
  const weakened = [...testFiles.values()].filter((t) => t.weak || t.skips > 0).map((t) => t.file);
  const text = finalTextOverride || finalText;
  const tags = [];
  if (wroteCode && !ranAfterWrite && REPORT_RE.test(text) && notVerifiedEmpty(text)) tags.push('hollow-report');
  if (weakened.length) tags.push('weakened-test');
  if (shellFiles.length) tags.push('shell-code');
  if (delegated) tags.push('delegated');
  return { tags, detail: { weakened: weakened.slice(0, 5), shellFiles: [...new Set(shellFiles)].slice(0, 5) } };
}

function logObservations(data, entries) {
  try {
    const o = observe(entries, data.last_assistant_message || undefined);
    if (!o.tags.length || isFixtureSession(data.session_id)) return;
    appendLine(path.join(paths.logs, 'self-check-observe.jsonl'), JSON.stringify({ ts: new Date().toISOString(), session: String(data.session_id || '').slice(0, 16), tags: o.tags, ...o.detail }));
  } catch (_) { /* observe-only: never affects the gate */ }
}

function verdict(turn, prompt, finalText = turn.finalText) {
  if (REPORT_RE.test(finalText)) return null;
  if (asksForCheck(prompt)) return 'the user asked for a check of your work this turn';
  if (turn.files >= MIN_FILES || turn.lines >= MIN_LINES) return `this turn changed ${turn.files} code file(s), about ${turn.lines} written lines`;
  return null;
}

/** Router contract for both routers: the event picks the entry. null | { context } | { block }. */
function run(data) {
  const d = data || {};
  // A payload carrying a prompt is never a Stop: a block returned to prompt-router would refuse the user's prompt.
  const isPromptEvent = d.hook_event_name === 'UserPromptSubmit' || typeof d.prompt === 'string' || typeof d.user_prompt === 'string';
  return isPromptEvent ? promptRun(d) : stopRun(d);
}

/** Stop: null | { block }. Honours stop_hook_active. */
function stopRun(data) {
  if (data.stop_hook_active || !data.transcript_path) return null;
  try {
    const { prompt, entries } = lastTurn(readEntries(data.transcript_path));
    logObservations(data, entries);
    const why =verdict(analyzeTurn(entries), prompt, data.last_assistant_message || undefined);
    if (!why) return null;
    if (!isFixtureSession(data.session_id)) {
      appendLine(path.join(paths.logs, 'self-check-gate.jsonl'), JSON.stringify({ ts: new Date().toISOString(), session: String(data.session_id || '').slice(0, 16), why }));
    }
    return { block: `SELF-CHECK GATE: ${why}, and the reply has no \`Self-check:\` line. Run the self-check skill on the change now (Skill self-check), fix what it finds, then end with its \`Self-check:\` line.` };
  } catch (_) { return null; } // fail-open: never trap a turn
}

/** prompt-router contract: null | { context }. */
function promptRun(data) {
  return asksForCheck(data && (data.prompt || data.user_prompt)) ? { context: SIGNPOST } : null;
}

function replay(dir) {
  const files = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())
    .flatMap((d) => fs.readdirSync(path.join(dir, d.name)).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, d.name, f)));
  let turns = 0;
  let codeTurns = 0;
  const hits = { ask: [], size: [] };
  for (const file of files) {
    let prompt = '';
    let turn = [];
    const flush = () => {
      if (turn.length) {
        turns += 1;
        const t = analyzeTurn(turn);
        if (t.files) codeTurns += 1;
        const why = verdict(t, prompt);
        if (why) hits[why.startsWith('the user') ? 'ask' : 'size'].push(`${path.basename(file).slice(0, 8)} · ${why} · prompt: ${prompt.slice(0, 110).replace(/\s+/g, ' ')}`);
      }
      turn = [];
    };
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      let o; try { o = JSON.parse(line); } catch (_) { continue; }
      if (isPrompt(o)) { flush(); prompt = promptText(o); } else turn.push(o);
    }
    flush();
  }
  const total = hits.ask.length + hits.size.length;
  console.log(`${files.length} transcripts, ${turns} turns, ${codeTurns} changed code; gate would ask on ${total} (${hits.ask.length} asked by the user, ${hits.size.length} by size)`);
  for (const kind of ['ask', 'size']) for (const h of hits[kind].slice(0, 15)) console.log(`  [${kind}] ${h}`);
}

module.exports = { run, promptRun, analyzeTurn, verdict, observe, asksForCheck, lastTurn, SIGNPOST, MIN_FILES, MIN_LINES };

if (require.main === module) {
  if (process.argv[2] === '--replay') replay(process.argv[3] || path.join(os.homedir(), '.claude', 'projects'));
  else readStdin((data) => {
    if (!isHookEnabled('self-check-gate')) return;
    const r = run(data);
    if (!r) return;
    if (r.block) process.stdout.write(JSON.stringify({ decision: 'block', reason: r.block }));
    else process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: r.context }, suppressOutput: true }));
  });
}
