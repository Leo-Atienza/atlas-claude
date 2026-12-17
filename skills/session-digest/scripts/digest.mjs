#!/usr/bin/env node
// Condense Claude Code session transcripts (JSONL) into small readable digests, with secrets redacted.
// Keeps: user turns, Claude's text, tool errors, and Skill/Agent/Write/Edit markers. Drops tool output.
// In one project 659 MB of transcripts became 1.6 MB of digests.
//
//   node digest.mjs --out <dir> [--last N] [--since YYYY-MM-DD] [--grep <text>] <project-dir-or-jsonl> ...
//   node digest.mjs --self-test
//
// A project dir is ~/.claude/projects/<cwd with :\ and \ replaced by ->. Worktree sessions live in sibling
// dirs whose names start with the same slug plus "--claude-worktrees-".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const SECRETS = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g,
  /sk[_-](live|test|proj)[_-][A-Za-z0-9]{8,}/g,
  /pk_(live|test)_[A-Za-z0-9]{8,}/g,
  /(?<![A-Za-z0-9])sm-[A-Za-z0-9_]{20,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
export function redact(s) {
  let hits = 0;
  for (const re of SECRETS) s = s.replace(re, () => (hits++, '[REDACTED-SECRET]'));
  return [s, hits];
}

const clip = (s, n) => (s.length > n ? s.slice(0, n) + ' …[clipped]' : s);

export async function digestFile(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  const out = [];
  let title = '', first = '', last = '';
  for await (const line of rl) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'summary' && e.summary) title = e.summary;
    if (e.isSidechain) continue;
    const ts = e.timestamp ? e.timestamp.slice(0, 16) : '';
    if (ts) { first ||= ts; last = ts; }
    const c = e.message?.content;
    if (e.type === 'user') {
      if (typeof c === 'string') {
        // '<' marks harness turns (notifications, reminders); '<!--' is a desktop quote-reply, which is the user's own.
        if (!c.startsWith('<') || c.startsWith('<!--') || c.includes('<pasted_content')) out.push(`\n## USER ${ts}\n${clip(c, 3000)}`);
      } else if (Array.isArray(c)) {
        for (const b of c) {
          if (b.type === 'text' && !b.text.startsWith('<system-reminder>')) out.push(`\n## USER ${ts}\n${clip(b.text, 3000)}`);
          if (b.type === 'tool_result' && b.is_error) {
            const t = typeof b.content === 'string' ? b.content : (b.content || []).map(x => x.text || '').join(' ');
            out.push(`[TOOL ERROR] ${clip(t.replace(/\s+/g, ' '), 400)}`);
          }
        }
      }
    } else if (e.type === 'assistant' && Array.isArray(c)) {
      for (const b of c) {
        if (b.type === 'text' && b.text.trim()) out.push(`\n## CLAUDE ${ts}\n${clip(b.text, 2500)}`);
        if (b.type === 'tool_use' && ['Skill', 'Agent', 'Write', 'Edit'].includes(b.name)) {
          const i = b.input || {};
          out.push(`[${b.name}] ${clip(String(i.skill || i.description || i.file_path || ''), 200)}`);
        }
      }
    }
  }
  const id = path.basename(file, '.jsonl');
  const [body, hits] = redact(`# ${id} ${title}\n${first} → ${last}\n${out.join('\n')}`);
  return { id, first, last, turns: out.length, body, hits };
}

function jsonlFiles(target) {
  if (target.endsWith('.jsonl')) return [target];
  return fs.readdirSync(target).filter(f => f.endsWith('.jsonl')).map(f => path.join(target, f));
}

async function main(argv) {
  const args = [...argv];
  const opt = name => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outDir = opt('--out');
  const lastN = Number(opt('--last') || 0);
  const since = opt('--since');
  const needle = opt('--grep');
  if (!outDir || !args.length) { console.error('usage: digest.mjs --out <dir> [--last N] [--since YYYY-MM-DD] [--grep text] <project-dir|file.jsonl> ...'); return 2; }
  let files = args.flatMap(jsonlFiles).map(f => ({ f, m: fs.statSync(f).mtimeMs })).sort((a, b) => a.m - b.m);
  if (since) files = files.filter(x => x.m >= Date.parse(since));
  if (lastN) files = files.slice(-lastN);
  fs.mkdirSync(outDir, { recursive: true });
  let total = 0, secrets = 0;
  for (const { f } of files) {
    const d = await digestFile(f);
    if (needle && !d.body.toLowerCase().includes(needle.toLowerCase())) continue;
    const name = `${d.first.slice(0, 10) || 'undated'}_${d.id.slice(0, 8)}.md`;
    fs.writeFileSync(path.join(outDir, name), d.body);
    total += d.body.length; secrets += d.hits;
    console.log(`${name}\t${d.first} → ${d.last}\t${d.turns} turns\t${(d.body.length / 1024).toFixed(0)} KB${d.hits ? `\t${d.hits} secret(s) redacted` : ''}`);
  }
  console.log(`\n${(total / 1024).toFixed(0)} KB of digests in ${outDir}${secrets ? `; ${secrets} secret(s) redacted — tell the user once which session held a pasted key and advise rotation` : ''}`);
  return 0;
}

async function selfTest() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'digest-selftest-'));
  const key = 'sk' + '-ant-' + 'k'.repeat(30);
  const rows = [
    { type: 'user', timestamp: '2026-10-20T10:00:00Z', message: { content: `here is my key ${key}` } },
    { type: 'assistant', timestamp: '2026-10-20T10:01:00Z', message: { content: [{ type: 'text', text: 'Thanks, never paste keys.' }, { type: 'tool_use', name: 'Skill', input: { skill: 'done' } }] } },
    { type: 'user', timestamp: '2026-10-20T10:02:00Z', message: { content: [{ type: 'tool_result', is_error: true, content: 'boom failed' }] } },
    { type: 'user', isSidechain: true, timestamp: '2026-10-20T10:03:00Z', message: { content: 'subagent chatter' } },
    { type: 'user', timestamp: '2026-10-20T10:03:30Z', message: { content: '<!-- reply 2 -->\n> Which copy to keep?\n\nkeep the account one' } },
    { type: 'user', timestamp: '2026-10-20T10:03:45Z', message: { content: '<task-notification>\n<task-id>t1</task-id>\nharness ping</task-notification>' } },
    { type: 'user', timestamp: '2026-10-20T10:04:00Z', message: { content: 'see https://example.org/political-extremism-supported-illusion-understanding' } },
  ];
  const f = path.join(dir, 'abcdef12-0000.jsonl');
  fs.writeFileSync(f, rows.map(r => JSON.stringify(r)).join('\n') + '\nnot json\n');
  const d = await digestFile(f);
  fs.rmSync(dir, { recursive: true });
  const checks = [
    ['key redacted', !d.body.includes('kkkkkkkk') && d.hits === 1],
    ['user + claude turns kept', d.body.includes('## USER') && d.body.includes('Thanks, never paste keys.')],
    ['tool error kept', d.body.includes('[TOOL ERROR] boom failed')],
    ['skill marker kept', d.body.includes('[Skill] done')],
    ['sidechain dropped', !d.body.includes('subagent chatter')],
    ['desktop quote-reply kept', d.body.includes('keep the account one')],
    ['harness notification dropped', !d.body.includes('harness ping')],
    ['url not mistaken for a key', d.body.includes('extremism-supported-illusion')],
    ['time range', d.first === '2026-10-20T10:00' && d.last === '2026-10-20T10:04'],
  ];
  for (const [n, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`);
  return checks.every(c => c[1]) ? 0 : 1;
}

if (import.meta.main ?? process.argv[1]?.endsWith('digest.mjs')) {
  process.exitCode = process.argv[2] === '--self-test' ? await selfTest() : await main(process.argv.slice(2));
}
