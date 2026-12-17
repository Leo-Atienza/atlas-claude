#!/usr/bin/env node
/**
 * mcp-startup-probe.js — time each user-scope MCP server's cold start.
 *
 * Reads `mcpServers` from ~/.claude.json, spawns every stdio server exactly as
 * Claude Code would, sends `initialize`, and records the wall time to the first
 * JSON-RPC response (or the failure). HTTP servers are recorded as `http` with
 * a single unauthenticated GET timing (the OAuth exchange is the client's).
 * Every child is killed (with its process tree on Windows) before the next
 * server starts, so the numbers do not overlap.
 *
 * This is ATLAS v10.16 item 6 — measurement only. It decides nothing; it prints
 * the table the decision is made from. Never prints env values (a server's env
 * block can carry keys); only the env KEY NAMES are shown.
 *
 * Usage: node scripts/mcp-startup-probe.js [--timeout-ms=90000] [--json] [name ...]
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const CFG = path.join(os.homedir(), '.claude.json');
const argv = process.argv.slice(2);
const timeoutMs = Number((argv.find((a) => a.startsWith('--timeout-ms=')) || '').split('=')[1] || 90000);
const asJson = argv.includes('--json');
const only = argv.filter((a) => !a.startsWith('--'));

function killTree(child) {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch { /* already gone */ }
}

function probeStdio(name, srv) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let child;
    try {
      // npx/uvx are .cmd shims on Windows, so a shell is needed there — but the
      // shell then parses args: `--with mcp<2` (obsidian) became a redirect from a
      // file named "2" and the server "exited 1" in the first run of this probe.
      // Quote every arg carrying shell metacharacters; Claude Code itself spawns
      // without a shell, so this is the closest faithful reproduction.
      const useShell = process.platform === 'win32';
      const quote = (a) => (useShell && /[\s<>|&^()"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
      child = spawn(srv.command, (srv.args || []).map(quote), {
        env: { ...process.env, ...(srv.env || {}) },
        stdio: ['pipe', 'pipe', 'pipe'],
        shell: useShell,
        windowsHide: true,
      });
    } catch (e) {
      return resolve({ name, kind: 'stdio', ok: false, ms: Date.now() - t0, error: `spawn: ${e.message}` });
    }
    let out = '', err = '', done = false;
    const finish = (res) => { if (done) return; done = true; clearTimeout(timer); killTree(child); resolve(res); };
    const timer = setTimeout(() => finish({ name, kind: 'stdio', ok: false, ms: Date.now() - t0, error: `timeout after ${timeoutMs} ms`, stderr: err.slice(-300) }), timeoutMs);
    child.stdout.on('data', (d) => {
      out += d;
      for (const line of out.split('\n')) {
        if (!line.trim()) continue;
        try {
          const m = JSON.parse(line);
          if (m.id === 1) {
            const tools = m.result && m.result.capabilities && m.result.capabilities.tools ? 'tools' : '';
            return finish({ name, kind: 'stdio', ok: !m.error, ms: Date.now() - t0, server: m.result && m.result.serverInfo ? `${m.result.serverInfo.name} ${m.result.serverInfo.version || ''}`.trim() : null, error: m.error ? JSON.stringify(m.error).slice(0, 200) : null, note: tools });
          }
        } catch { /* partial line */ }
      }
    });
    child.stderr.on('data', (d) => { err += d; });
    child.on('exit', (code) => finish({ name, kind: 'stdio', ok: false, ms: Date.now() - t0, error: `exited ${code} before initialize`, stderr: err.slice(-300) }));
    child.on('error', (e) => finish({ name, kind: 'stdio', ok: false, ms: Date.now() - t0, error: e.message }));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'atlas-mcp-startup-probe', version: '1' } } }) + '\n');
  });
}

async function probeHttp(name, srv) {
  const t0 = Date.now();
  try {
    const r = await fetch(srv.url, { method: 'GET', signal: AbortSignal.timeout(Math.min(timeoutMs, 15000)) });
    return { name, kind: 'http', ok: true, ms: Date.now() - t0, note: `GET ${r.status} (auth handled by the client)` };
  } catch (e) {
    return { name, kind: 'http', ok: false, ms: Date.now() - t0, error: e.message };
  }
}

(async () => {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch (e) { console.error(`cannot read ${CFG}: ${e.message}`); process.exit(1); }
  const servers = Object.entries(cfg.mcpServers || {}).filter(([n]) => !only.length || only.includes(n));
  const rows = [];
  for (const [name, srv] of servers) {
    const row = srv.type === 'http' || srv.url ? await probeHttp(name, srv) : await probeStdio(name, srv);
    row.command = srv.url || [srv.command, ...(srv.args || [])].join(' ');
    row.env_keys = Object.keys(srv.env || {});
    rows.push(row);
    if (!asJson) console.log(`${row.ok ? 'OK  ' : 'FAIL'} ${String(row.ms).padStart(6)} ms  ${name.padEnd(18)} ${row.server || row.error || ''}${row.env_keys.length ? `  [env: ${row.env_keys.join(', ')}]` : ''}`);
  }
  if (asJson) console.log(JSON.stringify(rows, null, 2));
  else {
    const total = rows.reduce((s, r) => s + r.ms, 0);
    console.log(`\n${rows.length} servers · summed cold start ${(total / 1000).toFixed(1)} s (the client starts them in parallel; the slowest gates readiness: ${rows.slice().sort((a, b) => b.ms - a.ms)[0]?.name})`);
  }
})();
