#!/usr/bin/env node
/**
 * validate-cli-version.js — is the installed Claude Code CLI the latest release? (WP0.3, CM-17)
 *
 * Status, as the doctor shows it:
 *   current   installed = latest. The only green one.
 *   behind    a newer release is out. A WARNING, never a failure: releases land about once a day
 *             (44 in the 60 days to 2026-12-17), so a failure would keep the doctor red most of the
 *             time. A red doctor stops self-upgrade.js, rolls back proposals.js auto-apply and files a
 *             canary proposal. Updating the CLI is the user's step; nothing here starts it.
 *   ahead     newer than the channel serves: a withdrawn release, or a switch to the stable channel.
 *   unknown   offline, timeout, odd answer, or a `claude` that gives no version. Never green.
 *   missing   no `claude` on PATH or at the native launcher path. The only failure: it is a local
 *             fault, and every headless job breaks with it.
 *
 * Source: the file the native installer itself reads (https://claude.ai/install.ps1), one per
 * channel. npm is a separate system and can differ. The request carries no user data: no query, no
 * cookies, no User-Agent.
 *
 * Callers run the doctor with a 120 s limit and give each validator 30 s; both lookups here run
 * side by side and stop at TIMEOUT_MS. No hook waits for the doctor.
 *
 * Exit 0 = not missing (read `status`). Exit 1 = missing.
 */
'use strict';

const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const RELEASES = 'https://downloads.claude.ai/claude-code-releases';
const TIMEOUT_MS = 5000; // measured 2026-12-17: `claude --version` 95-197 ms, the request 190-270 ms

/** 'stable' when settings.json says so, else 'latest' (Claude Code's own default). */
function releaseChannel(file = path.join(os.homedir(), '.claude', 'settings.json')) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).autoUpdatesChannel === 'stable' ? 'stable' : 'latest'; }
  catch { return 'latest'; }
}

/** [command] for the installed CLI: PATH first, then the native launcher, else null. */
// ponytail: an npm install on Windows is a claude.cmd, which execFile can't start, so it shows as unknown. Run it through a shell if this machine ever moves to npm.
function findClaude(pathVar = process.env.PATH || '', home = os.homedir()) {
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const dirs = [...pathVar.split(path.delimiter).filter(Boolean), path.join(home, '.local', 'bin')];
  const found = dirs.flatMap((d) => names.map((n) => path.join(d, n))).find((f) => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  return found ? [found] : null;
}

function installedVersion([cmd, ...args], timeoutMs) {
  return new Promise((resolve, reject) => {
    // The switch is for this one child process: a version check must never start an update.
    const env = { ...process.env, DISABLE_AUTOUPDATER: '1' };
    execFile(cmd, [...args, '--version'], { timeout: timeoutMs, windowsHide: true, env }, (err, stdout) => {
      const m = /^(\d+\.\d+\.\d+)(?=\s|$)/.exec(stdout || ''); // "2.1.351-beta.1" is not 2.1.351
      if (err || !m) reject(new Error(`\`claude --version\` ${err?.killed ? `gave no answer in ${timeoutMs} ms` : err ? 'failed' : 'printed no version'}`));
      else resolve(m[1]);
    });
  });
}

function latestVersion(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(timeoutMs); // covers DNS, connect and the whole body
    const fail = (e) => reject(new Error(signal.aborted ? `no answer from the release server in ${timeoutMs} ms`
      : e.message || e.code || 'the request failed')); // no message when every address of the host refuses
    const req = (url.startsWith('http:') ? http : https).get(url, { signal, agent: false }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`the release server answered HTTP ${res.statusCode}`));
        req.destroy();
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('error', fail);
      res.on('data', (chunk) => { body += chunk; if (body.length > 64) req.destroy(new Error('the release server sent something that is not a version')); });
      res.on('end', () => {
        const version = body.trim();
        if (!/^\d+\.\d+\.\d+$/.test(version)) reject(new Error('the release server sent something that is not a version'));
        else resolve(version);
      });
    });
    req.on('error', fail);
  });
}

/** < 0 when a is older than b. */
function compare(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

async function check({ claude = findClaude(), base = RELEASES, channel = releaseChannel(), timeoutMs = TIMEOUT_MS } = {}) {
  const url = `${base}/${channel}`;
  const result = (status, rest) => ({
    ok: status !== 'missing', status, installed: null, latest: null, channel,
    warnings: ['behind', 'ahead', 'unknown'].includes(status) ? 1 : 0, ...rest, source: url,
  });
  if (!claude) return result('missing', { reason: '`claude` not found on PATH or in ~/.local/bin' });

  const [inst, late] = await Promise.allSettled([installedVersion(claude, timeoutMs), latestVersion(url, timeoutMs)]);
  const versions = { installed: inst.value ?? null, latest: late.value ?? null };
  const failed = [inst, late].filter((r) => r.status === 'rejected');
  if (failed.length) return result('unknown', { ...versions, reason: failed.map((r) => r.reason.message).join('; ') });

  const diff = compare(inst.value, late.value);
  return result(diff === 0 ? 'current' : diff < 0 ? 'behind' : 'ahead', versions);
}

module.exports = { check, findClaude, releaseChannel };

if (require.main === module) {
  // ATLAS_CLI_RELEASES: tests only, points the lookup at a local server.
  check({ base: process.env.ATLAS_CLI_RELEASES || RELEASES }).then((r) => {
    // exit() and not exitCode: a DNS lookup still pending after the timeout would hold the process open
    process.stdout.write(JSON.stringify(r, null, 2) + '\n', () => process.exit(r.ok ? 0 : 1));
  });
}
