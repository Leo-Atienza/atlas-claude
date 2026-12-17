#!/usr/bin/env node
// Freshness check for the version pins the web and app skills state in their text (systems/pins.json).
// For each pin: (1) the stated string must still be in the file, (2) the stated version must match
// the npm `latest` tag at the pin's level (major or minor). Exit 1 on any STALE or MISSING line.
// Usage: node systems/pins-check.mjs            (needs network: one `npm view` per package)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { pins } = JSON.parse(fs.readFileSync(path.join(root, 'systems', 'pins.json'), 'utf8'));
const SAFE_PKG = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/;
const latestOf = new Map();

function latest(pkg) {
  if (!SAFE_PKG.test(pkg)) throw new Error(`refusing odd package name: ${pkg}`);
  if (!latestOf.has(pkg)) {
    latestOf.set(pkg, execSync(`npm view ${pkg} version`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim());
  }
  return latestOf.get(pkg);
}

const parts = (v, level) => v.split('.').slice(0, level === 'major' ? 1 : 2).join('.');

let bad = 0;
for (const pin of pins) {
  const file = path.join(root, pin.file);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  let status;
  let detail = '';
  if (text === null || !text.includes(pin.find)) {
    status = 'MISSING';
    detail = text === null ? 'file not found' : `"${pin.find}" is no longer in the file: fix this row`;
  } else {
    let now;
    try { now = latest(pin.pkg); } catch (err) { status = 'UNKNOWN'; detail = String(err.message).split('\n')[0]; }
    if (now) {
      const same = parts(now, pin.level) === parts(pin.version, pin.level);
      status = same ? 'ok' : 'STALE';
      detail = same ? `latest ${now}` : `skill says ${pin.version}, npm latest is ${now}`;
    }
  }
  if (status === 'STALE' || status === 'MISSING') bad += 1;
  console.log(`${status.padEnd(7)} ${pin.pkg.padEnd(16)} ${pin.file}  ${detail}`);
}
console.log(`pins-check: ${pins.length - bad}/${pins.length} current${bad ? `, ${bad} need attention` : ''}`);
process.exit(bad ? 1 : 0);
