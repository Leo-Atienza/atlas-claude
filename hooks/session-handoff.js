#!/usr/bin/env node
/**
 * SessionEnd hook — dated, persistent session handoff.
 *
 * Complements session-stop.sh (which writes a terse OVERWRITING per-CWD
 * snapshot to ~/.claude/handoffs/<slug>.md on every Stop). This fires once at
 * true session end and writes a DATED, non-overwriting handoff so every session
 * leaves a durable record:
 *   ~/.claude/handoffs/<slug>/<ISO-timestamp>.md
 *
 * Content = deterministic git/state snapshot + (optional) a local-LLM narrative
 * of the session transcript via Ollama (zero-cost, ATLAS-native). The narrative
 * is best-effort: if Ollama isn't running or anything fails, it's skipped and
 * the deterministic snapshot still writes.
 *
 * v10.31 (audit 2026-11-05, F28) — 119 of 192 handoffs were the stub "No narrative
 * (transcript absent or local LLM offline)" while local-LLM success was 99.3%. Probe:
 * the transcript WAS there (15 MB) and Ollama WAS up; the 7B model needed 17.6 s for the
 * 12 KB prompt against a 15 s budget, and a sub-20 s timeout is never recorded as a
 * failure (lib/ollama SELF_TIMEOUT_FLOOR_MS), so nothing ever showed it. Now: a 9 KB
 * prompt, a 25 s budget (inside the 30 s SessionEnd timeout in settings.json, above the
 * floor so a real timeout trips the breaker), and the stub names WHICH leg failed.
 * `end_reason: other` is the harness's own value ("Other exit reasons", e.g. the desktop
 * app closing a session — code.claude.com/docs/en/hooks#sessionend), so the hook now adds
 * what the transcript shows: the ritual that ended it and whether a Verified / Not
 * verified block (the /ship-verify shape) was ever written. A session without one is
 * flagged — that is the mechanism behind CLAUDE.md § "never claim done without naming
 * what you could NOT verify".
 *
 * FAIL-OPEN by design: any error -> exit 0. A handoff writer must never break
 * the session it's summarizing.
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
// Shared libs (2026-06-09): slug/git/ollama unified — see hooks/lib/.
const { cwdSlug } = require("./lib/slug");
const { getGitState } = require("./lib/git");
const { ollamaGenerate, breakerState, MODELS } = require("./lib/ollama");

const NARRATIVE_BUDGET_CHARS = 9000; // measured 2026-11-06: 12.6 KB → 17.6 s warm on qwen2.5:7b; 9 KB fits the budget below
const NARRATIVE_TIMEOUT_MS = 25000;  // ≥ lib/ollama SELF_TIMEOUT_FLOOR_MS (20 s) so a timeout IS a recorded failure; < settings.json SessionEnd timeout (30 s)
const RITUAL_RE = /(?:^|\s)\/(done|handoff|ship-verify)\b/;
const VERIFIED_LINE_RE = /^\s*(?:\*\*)?Verified(?:\*\*)?:/m;
const NOT_VERIFIED_LINE_RE = /^\s*(?:\*\*)?Not verified(?:\*\*)?:/m;

// Extract readable conversation turns from the JSONL transcript. Feeding raw
// JSONL to the 7B model produced garbage narratives (audit 2026-06-09: 38/40
// handoffs empty, the other 2 off-language filler) — the model needs prose.
// Returns the newest turns first-to-last within `budget` chars, as
// { role, text } (full text, so the ritual/verified scan sees more than the
// 1500-char slice the model is shown).
function extractTurns(transcriptPath, budget = NARRATIVE_BUDGET_CHARS) {
  let lines;
  try {
    lines = fs.readFileSync(transcriptPath, "utf8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
  const turns = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0 && used < budget; i--) {
    let o;
    try {
      o = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const msg = o && o.message;
    if (!msg || !msg.role) continue;
    let text = "";
    if (typeof msg.content === "string") text = msg.content;
    else if (Array.isArray(msg.content)) {
      text = msg.content
        .filter((b) => b && b.type === "text" && typeof b.text === "string")
        .map((b) => b.text)
        .join("\n");
    }
    text = text.trim();
    if (!text || text.startsWith("<system-reminder>") || text.startsWith("<task-notification>")) continue;
    turns.push({ role: msg.role, text });
    used += Math.min(text.length, 1500) + msg.role.length + 2;
  }
  return turns.reverse();
}

const conversationOf = (turns) => turns.map((t) => `${t.role.toUpperCase()}: ${t.text.slice(0, 1500)}`).join("\n\n");

// What the transcript says about HOW the session ended: the ritual command, if any, and
// whether a Verified / Not verified block was written (the /ship-verify shape; see
// skills/ship-verify/SKILL.md § Step 2 and commands/done.md § Step 1b).
function endingSignals(turns) {
  let ritual = null;
  for (const t of turns) {
    if (t.role !== "user") continue;
    const m = RITUAL_RE.exec(t.text) || /<command-name>\/(done|handoff|ship-verify)<\/command-name>/.exec(t.text);
    if (m) ritual = `/${m[1]}`;
  }
  let block = null;
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.role !== "assistant" || !VERIFIED_LINE_RE.test(t.text)) continue;
    const start = t.text.search(VERIFIED_LINE_RE);
    block = t.text.slice(start).split("\n").slice(0, 12).join("\n").trim();
    break;
  }
  const hasNotVerified = block ? NOT_VERIFIED_LINE_RE.test(block) : false;
  return { ritual, block, hasNotVerified };
}

async function summarize(conversation) {
  const prompt =
    "You are writing a terse engineering session handoff for the NEXT session. " +
    "From this conversation, output 4-8 markdown bullets: what was done, " +
    "key decisions, and the single most important next step. Be concrete — name files, " +
    "commands, decisions. No preamble, no headers, bullets only.\n\nCONVERSATION:\n" + conversation;
  const t0 = Date.now();
  let text = "";
  try {
    text = (await ollamaGenerate({ prompt, timeoutMs: NARRATIVE_TIMEOUT_MS, forceEnglish: true })) || "";
  } catch {
    text = "";
  }
  return { text, ms: Date.now() - t0 };
}

module.exports = { extractTurns, conversationOf, endingSignals, summarize, NARRATIVE_BUDGET_CHARS, NARRATIVE_TIMEOUT_MS };

if (require.main === module) (async () => {
  try {
    let input = "";
    try { input = fs.readFileSync(0, "utf8"); } catch {}
    let data = {};
    try { data = JSON.parse(input || "{}"); } catch {}

    const cwd = data.cwd || process.cwd();
    const sessionId = data.session_id || "unknown";
    const reason = data.reason || "";
    // The payload's transcript_path is authoritative (the harness knows the project-dir
    // slug); the fallback only exists for hand-run probes without one.
    const transcriptPath = data.transcript_path
      || path.join(os.homedir(), ".claude", "projects", String(cwd).replace(/[^A-Za-z0-9-]/g, "-"), `${sessionId}.jsonl`);

    const git = getGitState(cwd);
    const { branch, statusRaw } = git;
    const commits = git.commits.join("\n");
    const changed = git.changedCount;

    let workflow = "none";
    if (fs.existsSync(path.join(cwd, ".flow", "state.yaml"))) workflow = "flow (active)";
    else if (fs.existsSync(path.join(cwd, ".hackathon", "scope.md"))) workflow = "hackathon (scope locked)";
    else if (fs.existsSync(path.join(cwd, ".hackathon"))) workflow = "hackathon";

    // Narrative + the reason it is missing, when it is (F28: the old stub blamed
    // "transcript absent or local LLM offline" for every miss; the probe showed neither).
    let narrative = "";
    let narrativeStatus;
    let signals = { ritual: null, block: null, hasNotVerified: false };
    if (!fs.existsSync(transcriptPath)) {
      narrativeStatus = `missing — transcript absent at ${transcriptPath}`;
    } else {
      const turns = extractTurns(transcriptPath);
      signals = endingSignals(turns);
      const conversation = conversationOf(turns);
      if (!conversation) {
        narrativeStatus = "missing — transcript has no text turns";
      } else {
        const state = breakerState(MODELS.deep);
        if (state === "open") {
          narrativeStatus = `missing — breaker OPEN for ${MODELS.deep} (local LLM failing); run /reflect or /handoff for a narrative`;
        } else {
          const r = await summarize(conversation);
          if (process.env.ATLAS_HANDOFF_DEBUG) console.error(`[session-handoff] ${turns.length} turns, ${conversation.length} chars → ${MODELS.deep} in ${r.ms} ms, ${r.text.length} chars out`);
          narrative = r.text;
          narrativeStatus = narrative
            ? `ok (${MODELS.deep}, ${(r.ms / 1000).toFixed(1)} s, ${conversation.length} chars in)`
            : `missing — ${MODELS.deep} returned nothing in ${(r.ms / 1000).toFixed(1)} s (budget ${NARRATIVE_TIMEOUT_MS / 1000} s; breaker was ${state}); run /reflect or /handoff for a narrative`;
        }
      }
    }

    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const dir = path.join(os.homedir(), ".claude", "handoffs", cwdSlug(cwd));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, stamp + ".md");

    const L = [];
    L.push(`# Session handoff — ${now.toISOString()}`);
    L.push("");
    L.push(`- cwd: \`${cwd}\``);
    L.push(`- session_id: ${sessionId}`);
    L.push(`- branch: ${branch || "(not a git repo)"}`);
    L.push(`- uncommitted_changes: ${changed}`);
    L.push(`- workflow_state: ${workflow}`);
    if (reason) {
      // "other" is the harness's catch-all (desktop-app close/archive, timeouts) — say so,
      // and let the transcript-derived lines below carry the real ending.
      L.push(`- end_reason: ${reason}${reason === "other" ? " (harness catch-all: not /clear, /resume, logout or prompt-exit — typically the desktop app closing the session)" : ""}`);
    }
    L.push(`- ended_via: ${signals.ritual || "no /done, /handoff or /ship-verify in the transcript tail"}`);
    if (signals.block && signals.hasNotVerified) L.push("- verified_block: present (quoted below)");
    else if (signals.block) L.push("- verified_block: INCOMPLETE — a `Verified:` line without `Not verified:` (write `Not verified: nothing` explicitly; skills/ship-verify/SKILL.md § Step 2)");
    else L.push("- verified_block: MISSING — the session ended without `Verified:` / `Not verified:` lines (CLAUDE.md § Deliver: never claim done without naming what you could NOT verify; /done Step 1b writes them)");
    L.push(`- narrative: ${narrativeStatus}`);
    L.push("");
    if (narrative) {
      L.push("## What happened (local-LLM summary — verify before trusting)");
      L.push(narrative);
      L.push("");
    } else {
      L.push(`> No narrative: ${narrativeStatus}.`);
      L.push("");
    }
    if (signals.block) {
      L.push("## Verified / Not verified (as written in the session)");
      L.push("```");
      L.push(signals.block);
      L.push("```");
      L.push("");
    }
    if (commits) {
      L.push("## Recent commits");
      L.push("```");
      L.push(commits);
      L.push("```");
      L.push("");
    }
    if (statusRaw) {
      L.push("## Uncommitted at session end");
      L.push("```");
      L.push(statusRaw.slice(0, 4000));
      L.push("```");
      L.push("");
    }

    fs.writeFileSync(file, L.join("\n"));
    process.exit(0);
  } catch {
    process.exit(0);
  }
})();
