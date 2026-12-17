#!/usr/bin/env node
/**
 * proposals.js — A4 (ATLAS v9 Wave 4). The ONE self-modification path. Everything
 * self-generated that would change behavior lands here as a reviewable proposal;
 * nothing is auto-applied. Generalizes the drift-proposer into the system-wide
 * governance primitive. Reviewed via /review-proposals (with the user).
 *
 * Proposal files: ~/.claude/proposals/YYYY-MM-DD-<slug>.md
 *   frontmatter: {type, status, created, expires(+30d), evidence, rollback,
 *                 manual_spec}  — proposals touching CLAUDE.md/hooks are SPECS
 *                 (manual_spec:true), applied by a session with the user, never scripted.
 *
 * Guardrails: hard cap 5 OPEN (oldest auto-expires); per-type acceptance tracked in
 * cache/proposal-stats.json — a type under 30% acceptance (min 4 resolved) is MUTED
 * (stops generating). Approve/reject/defer all leave an audit trail.
 *
 *   node proposals.js add <type> "<title>" "<spec>" [--manual] [--force] [--evidence "..."] [--rollback "..."]
 *     (a title or target that was rejected, or expired unreviewed 3 times, is refused; --force overrides)
 *   node proposals.js list [--all]
 *   node proposals.js resolve <slug> approve|reject|defer ["reason"]
 *   node proposals.js expire
 *   node proposals.js stats
 *   node proposals.js eval <slug> baseline|candidate|verdict
 * Exported: addProposal() for other sous-chef scripts.
 *
 * Eval gate (v10.4, idea from codejunkie99/agentic-stack's evolve.py): a proposal
 * whose effect is measurable carries `eval_cmd:` (add --eval "<cmd>"). The command's
 * LAST stdout line must be JSON {scores:[n,…]} in a fixed case order, e.g.
 * `node ~/.claude/local-llm/evals/run-evals.mjs --scores classify`. Run `baseline`
 * before applying, `candidate` after, then `verdict`: a paired comparison per case.
 * Mean drop → REGRESSED (exit 1, roll back). Paired t ≥ 1.96 → IMPROVED. Otherwise
 * NO-CHANGE (keep only if the change has value beyond the metric). Small golden
 * sets rarely reach t ≥ 1.96; the hard gate is "never worse". v10.22: a candidate
 * that changed the eval harness itself (eval_cmd's scripts or their golden/) is ERROR.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = os.homedir();
const DIR = process.env.PROPOSALS_DIR || path.join(HOME, '.claude', 'proposals');
const STATS = process.env.PROPOSAL_STATS || path.join(HOME, '.claude', 'cache', 'proposal-stats.json');
const CAP_OPEN = 5, EXPIRE_DAYS = 30, MUTE_BELOW = 0.30, MUTE_MIN_RESOLVED = 4;
const TODAY = process.env.BASELINE_DATE || new Date().toISOString().slice(0, 10);
const MANUAL_TYPES = new Set(['rule-change', 'hook-change']); // touch CLAUDE.md/hooks → spec-only

function addDays(d, n) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'proposal'; }
function ensureDir() { fs.mkdirSync(DIR, { recursive: true }); }

function list(all = false) {
  ensureDir();
  const out = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.md'))) {
    const raw = fs.readFileSync(path.join(DIR, f), 'utf8');
    const fm = {}; const m = raw.match(/^---\n([\s\S]*?)\n---/); if (m) for (const l of m[1].split('\n')) { const mm = l.match(/^([a-z_]+):\s*(.*)$/i); if (mm) fm[mm[1]] = mm[2]; }
    if (all || fm.status === 'open') out.push({ file: path.join(DIR, f), slug: f.replace(/\.md$/, ''), fm, raw });
  }
  return out.sort((a, b) => (a.fm.created || '').localeCompare(b.fm.created || ''));
}

function loadStats() { try { return JSON.parse(fs.readFileSync(STATS, 'utf8')); } catch { return {}; } }
function saveStats(s) { try { fs.mkdirSync(path.dirname(STATS), { recursive: true }); fs.writeFileSync(STATS, JSON.stringify(s, null, 2)); } catch {} }
function isMuted(type) { const s = loadStats()[type]; if (!s) return false; const resolved = s.approved + s.rejected; return resolved >= MUTE_MIN_RESOLVED && s.approved / resolved < MUTE_BELOW; }

// The title lives in the "## Proposal:" heading; the frontmatter has no title key, so the old
// `p.fm.title` dedup never matched and the same proposal came back every run (2026-10-19:
// "Recurring workflow: Skill → Bash → Bash" filed 5 times after it was rejected).
function titleOf(p) { return p.fm.title || ((p.raw.match(/^## Proposal: (.+)$/m) || [])[1] || '').trim(); }

// A title that expired unreviewed this many times stops coming back and is listed once as
// stuck (loop-engineering failure-modes.md, MIT, 2026-10-19).
const STUCK_AFTER = 3;
function markStuck(type, title, expired) {
  const s = loadStats();
  s.stuck = s.stuck || [];
  if (!s.stuck.some((x) => x.title === title)) { s.stuck.push({ title, type, expired, ts: TODAY }); saveStats(s); }
}

// Which open proposal makes room when the queue is at its cap (v10.54). Before: always the
// oldest, so a noisy detector could push out a decision that only the user can make. Now a manual
// spec is evicted only by another manual spec; among the rest, the type the user approves least
// goes first (unknown type = 0.5), then the oldest. `open` is sorted oldest first.
function pickEviction(open, stats, incomingManual) {
  const rate = (t) => { const s = stats[t]; const n = s ? s.approved + s.rejected : 0; return n ? s.approved / n : 0.5; };
  const detector = open.filter((p) => p.fm.manual_spec !== 'true');
  if (detector.length) return detector.reduce((a, b) => (rate(b.fm.type) < rate(a.fm.type) ? b : a));
  return incomingManual ? open[0] : null;
}

function addProposal(type, title, spec, opts = {}) {
  ensureDir();
  if (isMuted(type)) return { ok: false, reason: `type '${type}' is muted (acceptance < ${MUTE_BELOW * 100}%)` };
  const all = list(true);
  const same = all.filter((p) => titleOf(p) === title || (opts.target && p.fm.target === opts.target));
  if (same.some((p) => p.fm.status === 'open')) return { ok: false, reason: 'duplicate open proposal' };
  // Prior rejection: a rejected title or target is not proposed again by a detector. A person
  // can re-propose it with --force when the facts changed (mattpocock triage OUT-OF-SCOPE.md).
  const rejected = same.find((p) => p.fm.status === 'rejected');
  if (rejected && !opts.force) return { ok: false, reason: `rejected before (${rejected.slug}); re-propose with --force only if the facts changed` };
  const expired = same.filter((p) => p.fm.status === 'expired').length;
  if (expired >= STUCK_AFTER && !opts.force) {
    markStuck(type, title, expired);
    return { ok: false, reason: `stuck: expired ${expired} times without a review; listed by \`proposals.js stats\`` };
  }
  const open = all.filter((p) => p.fm.status === 'open');
  if (open.length >= CAP_OPEN) {
    const manual = !!(opts.manual || MANUAL_TYPES.has(type));
    const victim = pickEviction(open, loadStats(), manual);
    if (!victim) return { ok: false, reason: `queue full: all ${open.length} open proposals are decisions waiting on the user (/review-proposals)` };
    setStatus(victim, 'expired', 'auto-expired: queue cap reached');
  }
  const slug = `${TODAY}-${slugify(title)}`;
  const manual = opts.manual || MANUAL_TYPES.has(type);
  const body = `---
type: ${type}
status: open
created: ${TODAY}
expires: ${addDays(TODAY, EXPIRE_DAYS)}
manual_spec: ${manual}${opts.target ? `\ntarget: ${opts.target}` : ''}${opts.eval ? `\neval_cmd: ${JSON.stringify(opts.eval)}` : ''}
evidence: ${JSON.stringify(opts.evidence ? [opts.evidence] : [])}
rollback: "${(opts.rollback || 'n/a').replace(/"/g, "'")}"
tags: [proposal, sous-chef]
---

## Proposal: ${title}

**Type:** ${type}${manual ? '  ·  ⚠ MANUAL SPEC — applied by a session with the user present, never scripted (touches CLAUDE.md/hooks).' : ''}

${spec}

**Evidence:** ${opts.evidence || '(none)'}
**Rollback:** ${opts.rollback || 'n/a'}

> Review with \`/review-proposals\` → approve / reject / defer. Auto-expires ${addDays(TODAY, EXPIRE_DAYS)}.
`;
  fs.writeFileSync(path.join(DIR, `${slug}.md`), body);
  return { ok: true, slug };
}

function setStatus(p, status, reason) {
  const raw = fs.readFileSync(p.file, 'utf8').replace(/^status:\s*.*$/m, `status: ${status}`);
  const withNote = reason ? raw.replace(/(\n> Review with[\s\S]*)$/, `\n**Resolution (${TODAY}):** ${status} — ${reason}\n$1`) : raw;
  fs.writeFileSync(p.file, withNote);
}

function resolve(slug, action, reason) {
  const all = list(true);
  const p = all.find((x) => x.slug === slug || x.slug.endsWith(slug));
  if (!p) return { ok: false, reason: 'not found' };
  const status = { approve: 'approved', reject: 'rejected', defer: 'open' }[action];
  if (!status) return { ok: false, reason: 'action must be approve|reject|defer' };
  setStatus(p, action === 'defer' ? 'open' : status, reason || (action === 'defer' ? 'deferred' : ''));
  if (action !== 'defer') {
    const s = loadStats(); const t = p.fm.type || 'unknown'; s[t] = s[t] || { approved: 0, rejected: 0 };
    s[t][action === 'approve' ? 'approved' : 'rejected']++;
    // Per-target decline-memory (v10 U1-3, KNOWLEDGE-144): a rejected proposal
    // with a `target:` records it so detectors never re-propose the same thing.
    if (action === 'reject' && p.fm.target) {
      s.declined_targets = s.declined_targets || [];
      if (!s.declined_targets.some((d) => d.target === p.fm.target)) {
        s.declined_targets.push({ target: p.fm.target, type: t, ts: TODAY });
      }
    }
    saveStats(s);
  }
  return { ok: true, status, manual: p.fm.manual_spec === 'true' };
}

const EVAL_DIR = process.env.PROPOSAL_EVAL_DIR || path.join(HOME, '.claude', 'cache', 'proposal-evals');

// Paired comparison of two equal-length score vectors (candidate − baseline).
function pairedVerdict(base, cand) {
  if (!Array.isArray(base) || !Array.isArray(cand) || base.length !== cand.length || !base.length) {
    return { verdict: 'ERROR', reason: `score vectors differ or are empty (${base?.length} vs ${cand?.length})` };
  }
  const d = cand.map((c, i) => c - base[i]);
  const n = d.length;
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const t = sd === 0 ? (mean > 0 ? Infinity : mean < 0 ? -Infinity : 0) : mean / (sd / Math.sqrt(n));
  const verdict = mean < 0 ? 'REGRESSED' : t >= 1.96 ? 'IMPROVED' : 'NO-CHANGE';
  return { verdict, n, mean_delta: Number(mean.toFixed(4)), t: Number.isFinite(t) ? Number(t.toFixed(2)) : t, worse_cases: d.filter((x) => x < 0).length, better_cases: d.filter((x) => x > 0).length };
}

// The evaluator is off-limits to the candidate (v10.22, harvest finding 37; idea from
// karpathy/autoresearch's program.md, where the eval code is read-only ground truth —
// no LICENSE file upstream, so nothing copied). Every script named in eval_cmd, plus the
// golden/ folder beside it, is hashed at baseline and candidate; a change is an ERROR.
function harnessHashes(cmd) {
  const crypto = require('crypto');
  const files = [];
  for (const tok of String(cmd).split(/\s+/)) {
    const p = tok.replace(/^["']|["']$/g, '').replace(/^~(?=[\\/])/, HOME);
    if (!/\.(m?js|cjs|py|sh)$/.test(p) || !fs.existsSync(p)) continue;
    files.push(p);
    const golden = path.join(path.dirname(p), 'golden');
    if (fs.existsSync(golden)) for (const f of fs.readdirSync(golden).sort()) files.push(path.join(golden, f));
  }
  return Object.fromEntries(files.map((f) => [f, crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 12)]));
}

function runEval(slug, phase) {
  const p = list(true).find((x) => x.slug === slug || x.slug.endsWith(slug));
  if (!p) return { ok: false, reason: 'not found' };
  const file = path.join(EVAL_DIR, `${p.slug}.json`);
  let rec = {}; try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (phase === 'verdict') {
    if (!rec.baseline || !rec.candidate) return { ok: false, reason: 'run both baseline and candidate first' };
    const hb = rec.baseline.harness || {}, hc = rec.candidate.harness || {};
    const moved = [...new Set([...Object.keys(hb), ...Object.keys(hc)])].filter((f) => hb[f] !== hc[f]);
    rec.verdict = moved.length
      ? { verdict: 'ERROR', reason: `the eval harness changed between baseline and candidate: ${moved.join(', ')}` }
      : pairedVerdict(rec.baseline.scores, rec.candidate.scores);
  } else if (phase === 'baseline' || phase === 'candidate') {
    let cmd = p.fm.eval_cmd;
    if (!cmd) return { ok: false, reason: 'proposal has no eval_cmd (add it with --eval)' };
    try { cmd = JSON.parse(cmd); } catch { /* plain string */ }
    const r = require('child_process').spawnSync(cmd, { shell: true, encoding: 'utf8', timeout: 30 * 60 * 1000 });
    const last = (r.stdout || '').trim().split('\n').pop() || '';
    let parsed; try { parsed = JSON.parse(last); } catch { return { ok: false, reason: `eval_cmd's last stdout line is not JSON (exit ${r.status}): ${last.slice(0, 160)}` }; }
    if (!Array.isArray(parsed.scores)) return { ok: false, reason: 'eval_cmd JSON has no scores array' };
    rec[phase] = { ...parsed, ts: new Date().toISOString(), harness: harnessHashes(cmd) };
  } else return { ok: false, reason: 'phase must be baseline|candidate|verdict' };
  fs.mkdirSync(EVAL_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(rec, null, 2));
  return { ok: true, rec, file };
}

function expire() {
  let n = 0;
  for (const p of list()) if ((p.fm.expires || '9999') < TODAY) { setStatus(p, 'expired', 'past expiry'); n++; }
  return n;
}

// ── Auto-apply (v10.31, audit F31) ──────────────────────────────────────────
// 36 of 52 proposals expired unreviewed and the same inventory archives were re-filed
// after every expiry (app-store-review ×5, better-auth ×3, android-development ×3).
// An "archive unused skill <name>" proposal that has expired AUTO_APPLY_AFTER times with
// no open / rejected / applied sibling and no declined-target memory is applied here:
//   mv skills/<name> → skills/_archived/<name>   (never deleted; rollback = mv back)
//   its rows / bullets leave ACTIVE-DIRECTORY.md + ACTIVE-PAGE-*.md, the active total
//   drops by the rows removed from ACTIVE-DIRECTORY.md, an "Auto-archived" section in
//   ARCHIVE-DIRECTORY.md names the slug (archive-counts reads slugs anywhere in that file),
//   counts propagate with sync-counts --regen, then system-doctor runs: anything red →
//   every file is restored byte-for-byte and the dir moves back. Each outcome is one row
//   in logs/proposals-auto-apply.jsonl and `proposal-stats.json.auto_applied`.
const AUTO_APPLY_AFTER = 2;
const SKILLS_DIR = path.join(HOME, '.claude', 'skills');
const ARCHIVE_SECTION = '## Auto-archived inventory proposals (proposal expired twice unreviewed)';
const AUTO_APPLY_LOG = path.join(HOME, '.claude', 'logs', 'proposals-auto-apply.jsonl');

// v10.36 (audit 2026-11-06 #3): two guards, both ending in a HOLD that /review-proposals shows instead of a retry.
// (1) A failed attempt is final: before this, every rolled-back archive was re-tried on every 6-hourly pass
//     (11 attempts on 2026-11-06), each one rewriting the registry docs and count surfaces for ~2 min.
// (2) "Unused" counts invocations, not dependants: a skill that a command, a system manifest or a rule file names is
//     load-bearing (/db-schema → drizzle-neon, /new-web → better-auth) and is never auto-archived.
function rolledBackTargets() {
  try {
    return new Set(fs.readFileSync(AUTO_APPLY_LOG, 'utf8').split('\n').filter(Boolean)
      .map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((r) => r && r.outcome === 'rolled-back').map((r) => r.target));
  } catch { return new Set(); }
}

function liveReferences(name) {
  const root = path.join(HOME, '.claude');
  const mdIn = (dir) => { try { return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => path.join(dir, f)); } catch { return []; } };
  let systems = [];
  try { systems = fs.readdirSync(path.join(root, 'systems')).map((d) => path.join(root, 'systems', d, 'SYSTEM.md')); } catch { /* no systems dir */ }
  const files = [...mdIn(path.join(root, 'commands')), ...systems, path.join(root, 'CLAUDE.md'),
    ...mdIn(SKILLS_DIR).filter((f) => /^RULES-.*\.md$/.test(path.basename(f)))];
  const re = new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
  return files.filter((f) => { try { return re.test(fs.readFileSync(f, 'utf8')); } catch { return false; } })
    .map((f) => path.relative(root, f).replace(/\\/g, '/'));
}

function archiveCandidates({ withHeld = false } = {}) {
  const all = list(true);
  const byTitle = new Map();
  for (const p of all) { const t = titleOf(p); if (!byTitle.has(t)) byTitle.set(t, []); byTitle.get(t).push(p); }
  const declined = new Set(((loadStats().declined_targets) || []).map((d) => d.target));
  const rolledBack = rolledBackTargets();
  const out = [];
  const held = [];
  for (const [title, ps] of byTitle) {
    const m = title.match(/^archive unused skill ([A-Za-z0-9][\w.-]*)$/);
    if (!m) continue;
    const name = m[1];
    const statuses = ps.map((p) => p.fm.status);
    const expired = statuses.filter((s) => s === 'expired').length;
    if (expired < AUTO_APPLY_AFTER) continue;
    if (statuses.some((s) => s === 'open' || s === 'rejected' || s === 'applied' || s === 'approved')) continue;
    if (declined.has(name)) continue;
    if (!fs.existsSync(path.join(SKILLS_DIR, name, 'SKILL.md'))) continue;
    if (fs.existsSync(path.join(SKILLS_DIR, '_archived', name))) continue;
    if (rolledBack.has(name)) { held.push({ name, reason: 'an earlier auto-apply was rolled back (doctor red)' }); continue; }
    const refs = liveReferences(name);
    if (refs.length) { held.push({ name, reason: `named by ${refs.slice(0, 2).join(', ')}${refs.length > 2 ? ` +${refs.length - 2}` : ''}` }); continue; }
    out.push({ name, expired, latest: ps.map((p) => p.slug).sort().pop() });
  }
  return withHeld ? { candidates: out, held } : out;
}

function activeDocFiles() {
  return fs.readdirSync(SKILLS_DIR).filter((f) => /^ACTIVE-(DIRECTORY|PAGE-\d+.*)\.md$/.test(f)).map((f) => path.join(SKILLS_DIR, f));
}

// Remove the skill's table rows and bullet lines; return { text, removedRows, ids }.
// A row goes when it holds the skill's path, when its name cell slugifies to the skill (ACTIVE-DIRECTORY rows carry
// no path — the 2026-11-06 better-auth archive left its SK-131 row behind), or when its id is in `knownIds`
// (an id found on any page removes that id's row everywhere).
function stripSkillFromDoc(text, name, knownIds = new Set()) {
  const pathRe = new RegExp(`skills/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`);
  const bulletRe = new RegExp(`^- \`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\`\\s+[—-]`);
  const ids = new Set();
  let removedRows = 0;
  const kept = [];
  for (const line of text.split('\n')) {
    const id = line.startsWith('|') ? (line.match(/^\|\s*((?:SK|FS|CE|SC|DV|CP)-\d+)\s*\|/) || [])[1] : undefined;
    if (line.startsWith('|') && (pathRe.test(line) || (id && (knownIds.has(id) || slugify(line.split('|')[2] || '') === name)))) {
      if (id) ids.add(id);
      removedRows++;
      continue;
    }
    if (bulletRe.test(line)) { removedRows++; continue; }
    kept.push(line);
  }
  return { text: kept.join('\n'), removedRows, ids };
}

function runNode(script, args = []) {
  const r = require('child_process').spawnSync(process.execPath, [path.join(HOME, '.claude', 'scripts', script), ...args], { encoding: 'utf8', timeout: 180000 });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

function autoApplyStuckArchives({ dryRun = false } = {}) {
  const candidates = archiveCandidates();
  const result = { candidates: candidates.map((c) => c.name), applied: [], rolled_back: [], dryRun };
  if (!candidates.length || dryRun) return result;
  const logFile = path.join(HOME, '.claude', 'logs', 'proposals-auto-apply.jsonl');
  const log = (row) => { try { fs.mkdirSync(path.dirname(logFile), { recursive: true }); fs.appendFileSync(logFile, JSON.stringify({ ts: new Date().toISOString(), ...row }) + '\n'); } catch {} };
  const archiveDoc = path.join(SKILLS_DIR, 'ARCHIVE-DIRECTORY.md');

  for (const c of candidates) {
    const from = path.join(SKILLS_DIR, c.name), to = path.join(SKILLS_DIR, '_archived', c.name);
    const docs = [...activeDocFiles(), archiveDoc];
    const before = new Map(docs.map((f) => [f, fs.readFileSync(f, 'utf8')]));
    const rollback = () => {
      for (const [f, t] of before) { try { fs.writeFileSync(f, t); } catch {} }
      try { if (fs.existsSync(to) && !fs.existsSync(from)) fs.renameSync(to, from); } catch {}
      runNode('sync-counts.js', ['--regen']);
    };
    try {
      fs.renameSync(from, to);
      let totalDrop = 0; const ids = new Set();
      const knownIds = new Set();
      for (const f of activeDocFiles()) stripSkillFromDoc(before.get(f), c.name).ids.forEach((id) => knownIds.add(id));
      for (const f of activeDocFiles()) {
        const r = stripSkillFromDoc(before.get(f), c.name, knownIds);
        if (!r.removedRows) continue;
        let text = r.text;
        r.ids.forEach((id) => ids.add(id));
        if (path.basename(f) === 'ACTIVE-DIRECTORY.md') {
          const rows = [...text.matchAll(/^\|\s*(?:SK|FS|CE|SC|DV|CP)-\d+\s*\|/gm)].length;
          const beforeRows = [...before.get(f).matchAll(/^\|\s*(?:SK|FS|CE|SC|DV|CP)-\d+\s*\|/gm)].length;
          totalDrop = beforeRows - rows;
          text = text.replace(/Total active skills: \*\*(\d+)\*\* \((\d+) Core \+ (\d+) Available\)/, (m0, t, core, avail) =>
            `Total active skills: **${Number(t) - totalDrop}** (${core} Core + ${Number(avail) - totalDrop} Available)`);
        }
        fs.writeFileSync(f, text);
      }
      let arch = before.get(archiveDoc);
      if (!arch.includes(ARCHIVE_SECTION)) arch = `${arch.replace(/\s*$/, '')}\n\n${ARCHIVE_SECTION}\n\nSlugs moved to \`skills/_archived/\` by \`scripts/proposals.js auto-apply\` (session-start-router → lib/proposals-surface). Rollback for each: \`mv skills/_archived/<slug> skills/<slug>\` and restore its ACTIVE-DIRECTORY row from \`backups/\`.\n`;
      arch = `${arch.replace(/\s*$/, '')}\n- ${c.name}${ids.size ? ` (${[...ids].join(', ')})` : ''} — archived ${TODAY} after the inventory proposal expired ${c.expired}× unreviewed (last: ${c.latest}); rollback: \`mv skills/_archived/${c.name} skills/${c.name}\`\n`;
      fs.writeFileSync(archiveDoc, arch);
      const sync = runNode('sync-counts.js', ['--regen']);
      const doctor = runNode('system-doctor.js');
      if (sync.code !== 0 || doctor.code !== 0) {
        rollback();
        result.rolled_back.push(c.name);
        log({ target: c.name, outcome: 'rolled-back', sync_exit: sync.code, doctor_exit: doctor.code, doctor_tail: doctor.out.split('\n').filter((l) => /✗|FAIL|red/.test(l)).slice(0, 5) });
        continue;
      }
      result.applied.push(c.name);
      const s = loadStats(); s.auto_applied = s.auto_applied || []; s.auto_applied.push({ target: c.name, type: 'inventory', expired: c.expired, ts: TODAY }); saveStats(s);
      log({ target: c.name, outcome: 'applied', expired: c.expired, ids: [...ids], active_total_drop: totalDrop, rollback: `mv skills/_archived/${c.name} skills/${c.name}` });
    } catch (e) {
      rollback();
      result.rolled_back.push(c.name);
      log({ target: c.name, outcome: 'rolled-back', error: String(e && e.message || e) });
    }
  }
  return result;
}

if (require.main === module) {
  const args = process.argv.slice(2); const cmd = args[0];
  const flag = (name) => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : null; };
  if (cmd === 'add') { const r = addProposal(args[1], args[2], args[3] || '', { manual: args.includes('--manual'), force: args.includes('--force'), evidence: flag('--evidence'), rollback: flag('--rollback'), target: flag('--target'), eval: flag('--eval') }); console.log(r.ok ? `added ${r.slug}` : `not added: ${r.reason}`); }
  else if (cmd === 'eval') {
    const r = runEval(args[1], args[2]);
    if (!r.ok) { console.error(`error: ${r.reason}`); process.exit(2); }
    if (args[2] === 'verdict') { console.log(JSON.stringify(r.rec.verdict)); if (r.rec.verdict.verdict === 'REGRESSED' || r.rec.verdict.verdict === 'ERROR') process.exit(1); }
    else console.log(`${args[2]} recorded: ${r.rec[args[2]].scores.length} cases, mean ${(r.rec[args[2]].scores.reduce((a, b) => a + b, 0) / r.rec[args[2]].scores.length).toFixed(3)} → ${r.file}`);
  }
  else if (cmd === 'list') { const ps = list(args.includes('--all')); if (!ps.length) console.log('(no open proposals)'); ps.forEach((p) => console.log(`- [${p.fm.status}] ${p.slug}  (${p.fm.type}${p.fm.manual_spec === 'true' ? ', manual-spec' : ''}, expires ${p.fm.expires})\n    ${(p.fm.title || (p.raw.match(/## Proposal: (.+)/) || [])[1] || '').slice(0, 80)}`)); }
  else if (cmd === 'resolve') { const r = resolve(args[1], args[2], args.slice(3).join(' ')); console.log(r.ok ? `${args[1]} → ${r.status}${r.manual ? ' (MANUAL SPEC — apply with the user)' : ''}` : `error: ${r.reason}`); }
  else if (cmd === 'expire') { console.log(`expired ${expire()} proposal(s)`); }
  else if (cmd === 'auto-apply') { const r = autoApplyStuckArchives({ dryRun: args.includes('--dry-run') }); console.log(JSON.stringify({ ...r, held: archiveCandidates({ withHeld: true }).held })); }
  else if (cmd === 'stats') { const s = loadStats(); for (const [t, v] of Object.entries(s)) { if (!v || typeof v.approved !== 'number') continue; /* declined_targets is decline-memory, not a type */ const res = v.approved + v.rejected; console.log(`${t}: ${v.approved}/${res} approved (${res ? Math.round(v.approved / res * 100) : 0}%)${isMuted(t) ? ' — MUTED' : ''}`); } for (const x of s.stuck || []) console.log(`STUCK (expired ${x.expired}× unreviewed, no longer proposed): [${x.type}] ${x.title}`); if (!Object.keys(s).length) console.log('(no resolved proposals yet)'); }
  else { console.error('usage: proposals.js add|list|resolve|expire|auto-apply [--dry-run]|stats'); process.exit(1); }
}

module.exports = { pickEviction, addProposal, list, resolve, expire, autoApplyStuckArchives, archiveCandidates, liveReferences, stripSkillFromDoc, isMuted, pairedVerdict, runEval };
