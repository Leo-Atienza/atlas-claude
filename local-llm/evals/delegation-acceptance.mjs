// delegation-acceptance.mjs — end-to-end acceptance test for the delegation path.
//
// Exercises the REAL MCP server over stdio (not raw Ollama), so it covers the
// whole chain: tool schema → template loading → model routing → constrained
// decoding → self_check → logs/delegations.jsonl. Every preset in
// RULES-LOCAL-LLM.md gets one call.
//
// Why this exists: for months the system reported "delegation works" on the
// strength of the server being *connected*. Connected is not working. This asserts
// on the actual answers.
//
// Usage:  node local-llm/evals/delegation-acceptance.mjs [--vision]
//   --vision adds the vision case (~75s cold; skipped by default)

import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const SERVER = path.join(os.homedir(), ".claude", "mcp-servers", "local-agent", "index.js");
const WANT_VISION = process.argv.includes("--vision");

const CASES = [
  { name: "classifier", args: {
      task: "classify", model: "qwen3.5:2b",
      prompt: "Classify this error into exactly one category: auth, network, or syntax.\nError: 403 Forbidden: your token lacks the repo scope" },
    check: (t) => /"category"\s*:\s*"auth"/.test(t) || null },
  { name: "extractor", args: {
      model: "gemma4:e4b-it-qat",
      prompt: "Extract the FULL Ollama model tag exactly as written, including everything after the colon.\n\nText: gemma4:e4b-it-qat  15/15  6.1 GB on disk",
      format: { type: "object", additionalProperties: false, required: ["value"], properties: { value: { type: "string" } } } },
    // the delimiter trap: a half-captured tag still parses, so assert the WHOLE tag
    check: (t) => /"value"\s*:\s*"gemma4:e4b-it-qat"/.test(t) || null },
  { name: "summarizer", args: {
      task: "summarize-file", model: "gemma4:e4b-it-qat",
      prompt: "Summarize in one sentence.\n\nThe circuit breaker trips per model after 3 failures in a 5 minute window and stays open for 5 minutes, so one flapping model cannot block a healthy one." },
    check: (t) => (t.trim().length > 40 ? true : null) },
  { name: "worker(default)", args: {
      prompt: "Reply with exactly the word: ready" },
    check: (t) => /ready/i.test(t) || null },
  // v10.16 item 8: `files` read server-side. The template README names nine task
  // classes in a table — the model must have SEEN the file to answer.
  { name: "files-input", args: {
      task: "answer-doc", model: "qwen2.5:7b",
      prompt: "How many task classes does the template README list in its table? Answer with the number only.",
      files: [path.join(os.homedir(), ".claude", "local-llm", "templates", "README.md")],
      format: { type: "object", additionalProperties: false, required: ["found", "answer"], properties: { found: { type: "boolean" }, answer: { type: "string" } } } },
    check: (t) => /"answer"\s*:\s*"?(9|nine)\b/i.test(t) || null },
  // v10.16 item 1: an input past the shared default num_ctx must auto-raise
  // (num_ctx reported > default) rather than be silently truncated. ~80 KB of
  // text ≈ 27k tokens > 16384; the marker sits at the very end.
  { name: "num_ctx-auto-raise", args: {
      model: "qwen3.5:2b",
      prompt: "The secret word appears on the last line of the text below. Reply with the secret word only.\n\n" + "lorem ipsum filler line for the context probe.\n".repeat(1700) + "SECRET WORD: pelican",
      format: { type: "object", additionalProperties: false, required: ["word"], properties: { word: { type: "string" } } } },
    check: (t) => (/"num_ctx"\s*:\s*32768/.test(t) && /"input_truncated"\s*:\s*false/.test(t) && /pelican/i.test(t)) || null },
  // v10.16 item 7: `command` — passes the Bash safety gate, runs, archives, digests.
  { name: "command-digest", args: {
      command: `git -C "${path.join(os.homedir(), "Documents", "Wiki").replace(/\\/g, "/")}" log --stat -n 30`, model: "qwen3.5:2b" },
    check: (t) => (/crun digest|## crun/.test(t) && /"exit_code"\s*:\s*0/.test(t) && /"archive"\s*:\s*"/.test(t)) || null },
  // ...and a destructive command is refused by the same gate the Bash tool uses.
  { name: "command-refused", args: { command: "rm -rf /c/tmp/definitely-not-here" },
    check: (t) => /Command refused/.test(t) || null },
];

if (WANT_VISION) CASES.push({
  name: "vision", args: {
    model: "qwen3.5:4b", timeout_ms: 300000,
    prompt: "Describe this screenshot in one sentence.",
    images: [path.join(os.homedir(), ".agents", "skills", "react-native", "references", "images", "flashlight-flatlist-vs-flashlist.png")] },
  check: (t) => (t.trim().length > 30 ? true : null) });

function rpc(proc, msg) { proc.stdin.write(JSON.stringify(msg) + "\n"); }

const srv = spawn("node", [SERVER], { stdio: ["pipe", "pipe", "pipe"] });
const pending = new Map();
let buf = "";
srv.stdout.on("data", (d) => {
  buf += d;
  const lines = buf.split("\n");
  buf = lines.pop();
  for (const l of lines) {
    if (!l.trim()) continue;
    try { const m = JSON.parse(l); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } catch {}
  }
});

let id = 0;
const call = (method, params, timeoutMs = 300000) => new Promise((res, rej) => {
  const myId = ++id;
  const timer = setTimeout(() => { pending.delete(myId); rej(new Error("timeout")); }, timeoutMs);
  pending.set(myId, (m) => { clearTimeout(timer); res(m); });
  rpc(srv, { jsonrpc: "2.0", id: myId, method, params });
});

await call("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "acceptance", version: "1" } });

let pass = 0, fail = 0;
for (const c of CASES) {
  try {
    const m = await call("tools/call", { name: "local_llm_agent", arguments: c.args });
    const text = m.result?.content?.[0]?.text ?? "";
    const escalated = /"escalate_recommended"\s*:\s*true/.test(text);
    if (c.check(text)) { pass++; console.log(`  PASS  ${c.name}${escalated ? "  (self_check flagged escalation)" : ""}`); }
    else { fail++; console.log(`  FAIL  ${c.name} → ${text.split("\n")[0].slice(0, 90)}`); }
  } catch (e) { fail++; console.log(`  FAIL  ${c.name} → ${e.message}`); }
}
srv.kill();
console.log(`\n=== delegation acceptance: ${pass} passed, ${fail} failed ===`);
process.exit(fail ? 1 : 0);
