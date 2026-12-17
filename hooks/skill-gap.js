#!/usr/bin/env node
/**
 * skill-gap.js — "we need a skill we don't have" → look it up on skills.sh (v10.33, 2026-11-06).
 *
 * prompt-router.js awaits gapLookup(data) in its async step, in parallel with the local intent
 * classifier. Deterministic, no model, silent unless all of this holds:
 *   1. capability-router's vetoes pass (not short, conversational, injected, a slash/toggle, pasted).
 *   2. Gap word: a prompt word that skills.sh's public skill-name vocabulary carries in ≥ MIN_SKILLS
 *      names (lib/skills-sh.js builds it from the sitemap), that ATLAS does not cover (no capability
 *      name, description or trigger; no plugin, synced or MCP name) and that is not a structural word
 *      (GENERIC). Most skill names wins. Only such a word ever leaves the machine — never the prompt.
 *   3. One cached search for it (BUDGET_MS cap; MAX_LOOKUPS network calls per session).
 *   4. Results whose name carries the word, with ≥ MIN_INSTALLS installs, not already installed.
 * Then ONE line:
 *   SKILL GAP (skills.sh, unvetted): nothing installed covers "roblox" — a/b@roblox-dev 12K · … → …
 * A word is looked up once per session. Every lookup → logs/skill-gap.jsonl. Fail-open, never blocks.
 * The vocab refreshes weekly in the background (startRun, session-start-router).
 *
 * Doors: echo '{"prompt":"..."}' | node hooks/skill-gap.js · node hooks/skill-gap.js --explain "<prompt>"
 */

'use strict';

const path = require('path');
const { paths, readStdin, isHookEnabled, isFixtureSession, appendLine, readJsonSafe, writeJsonSafe } = require('./lib');
const { stem, STOPWORDS } = require('./lib/capability-text');
const sh = require('./lib/skills-sh');
const { vetoed } = require('./capability-router');

const HOOK_ID = 'skill-gap';
const LOG = path.join(paths.logs, 'skill-gap.jsonl');
const STATE_KEY = 'skill-gap';
// A fresh process pays DNS + TLS on every lookup: 0.6–1.5 s measured 2026-11-06. Paid only on a cache
// miss for a gap word (1.4% of 139 replayed real prompts); the classifier runs in parallel.
const BUDGET_MS = Number(process.env.ATLAS_SKILL_GAP_BUDGET_MS || 2000);
const MIN_SKILLS = 3;
const MIN_HEADS = 3;     // a topic word leads ≥ 3 skill names…
const HEAD_RATIO = 0.5;  // …and leads at least half of the names that carry it (roblox 0.94, governance 0.10)
const MIN_INSTALLS = 1000;
const TOP_N = 3;
const MAX_LOOKUPS = 6;
const LINE_MAX = 320;

// Quoted replies (`> …` lines, `<!-- reply 1 -->` markers), code, URLs, paths and pasted blocks ride
// along with a request; they are not its topic.
const QUOTE_RE = /<!--[\s\S]*?-->|^[ \t]*>.*$/gm;
const NOISE_RE = /<pasted_content\b[^>]*>[\s\S]*?(<\/pasted_content>|$)|```[\s\S]*?(```|$)|`[^`\n]*`|https?:\/\/\S+|\b[a-z]:[\\/]\S*|@\S+|\S*[\\/]\S+|\S+\.(?:md|txt|json|jsx?|tsx?|py|pdf|png|jpe?g|css|html?|ya?ml|csv|log|sh|ps1)\b/gi;

// Skill-name words that say what a skill IS (a "writer", a "toolkit"), not what it is ABOUT, plus
// everyday request words. Picked from the 2026-11-06 vocab's most frequent uncovered tokens.
const GENERIC = new Set([
  'agent', 'agentic', 'writer', 'designer', 'creator', 'creation', 'generator', 'generate', 'generation', 'builder',
  'build', 'maker', 'helper', 'assistant', 'advisor', 'expert', 'master', 'mastery', 'pro', 'basic', 'basics', 'guide',
  'toolkit', 'kit', 'starter', 'quickstart', 'started', 'getting', 'template', 'boilerplate', 'awesome', 'best',
  'practice', 'pattern', 'principle', 'rule', 'tip', 'workflow', 'automation', 'automate', 'auto', 'planner', 'plan',
  'manager', 'management', 'manage', 'coordinator', 'orchestrator', 'executor', 'analyzer', 'analysis', 'auditor',
  'checker', 'reviewer', 'studio', 'hub', 'lab', 'engine', 'framework', 'system', 'platform', 'service', 'program',
  'project', 'experience', 'theme', 'scenario', 'admin', 'ops', 'gen', 'init', 'max', 'premium', 'explain', 'fit',
  'lean', 'offer', 'contact', 'send', 'sent', 'world', 'digital', 'grid', 'nature', 'creative', 'content', 'strategy',
  'development', 'developer', 'dev', 'engineering', 'modeling', 'spec', 'report', 'context', 'memory', 'find',
  'finder', 'search', 'issue', 'loop', 'train', 'recipe', 'querying', 'query', 'launch', 'updated', 'update',
  'upgrade', 'integration', 'configure', 'config', 'setup', 'install', 'flow', 'pipeline', 'product', 'business',
  'growth', 'data', 'event', 'monitor', 'advanced', 'simple', 'quick', 'smart', 'ultimate', 'super', 'official',
  'custom', 'personal', 'team', 'local', 'open', 'free', 'plus', 'mini', 'lite', 'core', 'common', 'general', 'base',
  'sample', 'demo', 'example', 'idea', 'mode', 'style', 'page', 'site', 'component', 'new', 'old', 'first', 'last',
  'next', 'time', 'list', 'name', 'number', 'text', 'word', 'line', 'part', 'step', 'view', 'show', 'look', 'run',
  'stop', 'close', 'save', 'load', 'put', 'move', 'copy', 'delete', 'remove', 'keep', 'try', 'change', 'add', 'fix',
  'create', 'write', 'stuff', 'question', 'answer', 'problem', 'better', 'good', 'great', 'nice', 'cool', 'real',
  'actual', 'actually', 'really', 'maybe', 'think', 'check', 'review', 'test', 'tests', 'code', 'app', 'tool', 'api',
  'cli', 'sdk', 'mcp', 'web', 'online', 'story', 'job', 'chat', 'message', 'skill', 'claude', 'atlas', 'session',
  // English words (and two first names) that lead ≥ 3 skill names without naming a topic — from the
  // 2026-11-06 review of every word that could pass the head-ratio rule. Topic nouns (podcast, tax,
  // legal, invoice, anime, weather…) stay eligible on purpose.
  'startup', 'persona', 'nano', 'viral', 'cold', 'deal', 'retro', 'forge', 'replica', 'oss', 'council', 'transition',
  'orchestrate', 'vip', 'editorial', 'serve', 'photo', 'corporate', 'terminal', 'indicator', 'webapp', 'fullstack',
  'partnership', 'systematic', 'referral', 'paid', 'continuous', 'simplify', 'assembly', 'pay', 'intent', 'second',
  'founder', 'wizard', 'finishing', 'clarify', 'signup', 'conventional', 'autopilot', 'category', 'active', 'sector',
  'cinematic', 'synthetic', 'margin', 'matter', 'questionnaire', 'minimalist', 'enhance', 'contribute', 'bulk',
  'heuristic', 'dialogue', 'house', 'retrieve', 'turbo', 'equity', 'adopt', 'fund', 'physical', 'retail', 'feat',
  'hive', 'ace', 'colorize', 'delight', 'seeker', 'dogfood', 'finalize', 'ability', 'arc', 'macro', 'grow', 'modular',
  'exploratory', 'ray', 'handover', 'circle', 'nerd', 'runway', 'industrial', 'wind', 'adapt', 'quieter', 'proactive',
  'arena', 'influence', 'influencer', 'easy', 'cookie', 'bright', 'crisis', 'agile', 'spatial', 'four', 'reg', 'edu',
  'bro', 'hindsight', 'mosaic', 'alchemy', 'hairy', 'efecto', 'ketchup', 'avatar', 'subscription', 'saas', 'gpt',
  'mac', 'arch', 'rev', 'iii', 'ito', 'tao', 'wot', 'omc', 'hsb', 'rea', 'pua', 'ima', 'jev', 'ara', 'amc', 'yyl',
  'gog', 'ctx', 'ecc', 'ast', 'matt', 'alan',
].map(stem));

// Covered without a file on disk naming it: claude.ai-side connectors, and sources the user already vetted
// and wove into CLAUDE.md or the skills (superpowers plugin, caveman, karpathy rules).
// ponytail: static list; upgrade path = read the session's connector list if a hook input ever carries it.
const EXTRA_COVERED = new Set(['firecrawl', 'gmail', 'canva', 'figma', 'stitch', 'heygen', 'hyperframes', 'docs', 'superpowers', 'caveman', 'karpathy'].map(stem));

const fmtInstalls = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : String(n));

/** Raw candidate words of a prompt, noise stripped, in order, deduplicated. */
function promptWords(prompt) {
  const seen = new Set();
  const out = [];
  for (const w of String(prompt || '').replace(QUOTE_RE, ' ').replace(NOISE_RE, ' ').toLowerCase().split(/[^a-z0-9]+/)) {
    if (w.length < 3 || /^\d+$/.test(w) || STOPWORDS.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

/**
 * Covered by ATLAS, allowing for spellings the stemmer keeps apart: `nextjs` ~ next, `scraper` ~ scrape,
 * `tailwindcss` ~ tailwind, `react19` ~ react.
 */
function isCovered(word, s, covered) {
  const has = (w) => w.length >= 3 && (covered.has(stem(w)) || EXTRA_COVERED.has(stem(w)));
  if (covered.has(s) || EXTRA_COVERED.has(s)) return true;
  if (word.length > 4 && word.endsWith('js') && has(word.slice(0, -2))) return true;
  if (word.length > 5 && word.endsWith('css') && has(word.slice(0, -3))) return true;
  if (word.length > 5 && word.endsWith('er') && (has(word.slice(0, -2)) || has(word.slice(0, -1)))) return true;
  if (/\d+$/.test(word) && has(word.replace(/\d+$/, ''))) return true;
  return false;
}

/** Why a vocab token can never be a gap word, or null when it can (shared by pickGapWord and --universe). */
function rejectReason(word, s, v, covered) {
  if (!v) return 'not a skills.sh word';
  if (v[1] < MIN_SKILLS) return `in < ${MIN_SKILLS} skill names`;
  const heads = v[3] || 0;
  if (heads < MIN_HEADS || heads / v[1] < HEAD_RATIO) return `modifier, leads ${heads}/${v[1]} names`;
  if (GENERIC.has(s)) return 'generic';
  if (isCovered(word, s, covered)) return 'ATLAS covers it';
  return null;
}

/**
 * Score every prompt word. → { pick: {word, stem, query, n, rank} | null, rows: [{word, stem, n, why}] }
 * `why` is the first reason a word is out (for --explain), or 'candidate'.
 */
function pickGapWord(prompt, vocab, covered) {
  const rows = [];
  for (const word of promptWords(prompt)) {
    const s = stem(word);
    const v = vocab.tokens[s];
    const why = rejectReason(word, s, v, covered) || 'candidate';
    rows.push({ word, stem: s, query: v ? v[0] : word, n: v ? v[1] : 0, rank: v ? v[2] : Infinity, why });
  }
  const cands = rows.filter((r) => r.why === 'candidate').sort((a, b) => b.n - a.n || a.rank - b.rank);
  return { pick: cands[0] || null, rows };
}

/** Results worth showing: the name carries the word, popular enough, not something the user already has. */
function filterResults(results, pick, installed) {
  return (results || [])
    .filter((r) => r.installs >= MIN_INSTALLS)
    .filter((r) => r.name.toLowerCase().split(/[^a-z0-9]+/).some((t) => stem(t) === pick.stem))
    .filter((r) => !installed.has(r.name.toLowerCase()))
    .sort((a, b) => b.installs - a.installs)
    .slice(0, TOP_N);
}

function formatLine(word, picked) {
  const parts = picked.map((r) => `${r.source}@${r.name} ${fmtInstalls(r.installs)}`);
  const tail = ' → if the task needs one, vet it with find-skills (Add) before using it.';
  let line = `SKILL GAP (skills.sh, unvetted): nothing installed covers "${word}" — ${parts.join(' · ')}${tail}`;
  while (line.length > LINE_MAX && parts.length > 1) {
    parts.pop();
    line = `SKILL GAP (skills.sh, unvetted): nothing installed covers "${word}" — ${parts.join(' · ')}${tail}`;
  }
  return line;
}

// ── per-session state, in the shared session-reminders file (pruned by cleanup) ──
const statePath = (sid) => path.join(paths.cache, `session-reminders-${sid}.json`);

/**
 * prompt-router async module: Promise<string|null>.
 * opts (tests): { fetchImpl, cacheFile, now, vocab, rows }. Fixture sessions never touch the network
 * unless a fetchImpl is injected, and never write the log.
 */
async function gapLookup(data, opts = {}) {
  const prompt = String((data && (data.prompt || data.user_prompt)) || '');
  if (vetoed(prompt)) return null;
  const vocab = opts.vocab || sh.loadVocab();
  if (!vocab) return null;
  const { covered, installed } = sh.atlasCoverage(opts.rows || sh.loadIndexRows() || [], vocab);
  const { pick } = pickGapWord(prompt, vocab, covered);
  if (!pick) return null;

  const sid = data && typeof data.session_id === 'string' ? data.session_id : '';
  const fixture = isFixtureSession(sid);
  const state = sid ? readJsonSafe(statePath(sid), {}) : {};
  const st = state[STATE_KEY] && typeof state[STATE_KEY] === 'object' ? state[STATE_KEY] : { lookups: 0, words: [] };
  if (st.words.includes(pick.stem)) return null;

  const noNetwork = (fixture && !opts.fetchImpl) || st.lookups >= MAX_LOOKUPS;
  const r = await sh.search(pick.query, { timeoutMs: BUDGET_MS, fetchImpl: opts.fetchImpl, cacheFile: opts.cacheFile, now: opts.now, noNetwork });
  if (sid) {
    st.words.push(pick.stem);
    if (!r.cached && !noNetwork) st.lookups += 1;
    state[STATE_KEY] = st;
    writeJsonSafe(statePath(sid), state, 0);
  }
  const shown = r.results ? filterResults(r.results, pick, installed) : [];
  if (!fixture) {
    appendLine(LOG, JSON.stringify({
      ts: new Date().toISOString(), session_id: sid || null, word: pick.query, n_skills: pick.n,
      cached: r.cached, ms: r.ms, results: r.results ? r.results.length : null,
      emitted: shown.map((x) => `${x.source}@${x.name}`), skipped: noNetwork && !r.cached ? 'no-network' : undefined,
    }));
  }
  return shown.length ? formatLine(pick.query, shown) : null;
}

/** session-start-router module: kicks off the weekly vocab rebuild in the background; prints nothing. */
function startRun() {
  sh.refreshVocabInBackground();
  return null;
}

function explain(prompt) {
  const vocab = sh.loadVocab();
  if (!vocab) return 'no vocab — run: node hooks/lib/skills-sh.js --build-vocab';
  const { covered } = sh.atlasCoverage(sh.loadIndexRows() || [], vocab);
  const { pick, rows } = pickGapWord(prompt, vocab, covered);
  return [
    `veto: ${vetoed(prompt) || 'none'} · vocab: ${vocab.skills} skills, built ${vocab.built_at}${sh.vocabStale() ? ' (STALE)' : ''}`,
    ...rows.map((r) => `${pick && r.word === pick.word ? '*' : ' '} ${String(r.n).padStart(4)}  ${r.word.padEnd(18)} ${r.why}`),
    pick ? `→ would search skills.sh for "${pick.query}"` : '→ silent (no gap word)',
  ].join('\n');
}

module.exports = { gapLookup, startRun, explain, pickGapWord, filterResults, formatLine, promptWords, HOOK_ID, MIN_INSTALLS, MAX_LOOKUPS };

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args[0] === '--explain') {
    console.log(explain(args.slice(1).join(' ')));
  } else {
    if (!isHookEnabled(HOOK_ID)) process.exit(0);
    readStdin(async (data) => {
      try {
        const ctx = await gapLookup(data || {});
        if (ctx) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx }, suppressOutput: true }));
      } catch { /* fail-open */ }
    });
  }
}
