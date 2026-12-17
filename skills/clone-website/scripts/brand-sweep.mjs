#!/usr/bin/env node
/**
 * brand-sweep.mjs — find leftovers of the ORIGINAL site in a rebranded clone.
 *
 * Run before shipping any clone that is meant to become its own product.
 * Exit 1 if anything is found, so it can gate a deploy. Exit 2 on bad usage.
 *
 *   node brand-sweep.mjs <dir> --avoid "Acme,Acme Inc" [--domains acme.com] [--colors "#006bff,#0ae"]
 *   node brand-sweep.mjs <dir> --config brand.json   ({"avoid":[], "domains":[], "colors":[]})
 *   add --json for machine output
 *
 * Names match case-insensitively anywhere, including inside identifiers
 * (AcmeButton, acme_sync, acme-logo.svg), because those ship too. Multi-word
 * names also match joined/dashed/underscored. Colours match in any case and
 * short form (#06f == #0066ff). File and folder names are checked, not just
 * contents. Skipped: node_modules, .git, build output, lock files, binaries,
 * and docs/research/ (the clone specs, where the original's name belongs).
 *
 * Adapted from Jakeschincariol/replica-skill replica-brand/sweep.py (MIT),
 * rewritten in Node, 2026-10-19.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const SKIP_DIRS = new Set(['.git', 'node_modules', '.next', '.nuxt', '.svelte-kit', 'dist', 'build',
  'out', '.vercel', '.turbo', '.cache', 'coverage', '__pycache__', '.venv', 'venv', '.expo']);
const SKIP_FILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.avif', '.pdf', '.zip',
  '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp4', '.webm', '.mov', '.mp3', '.wav']);
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z])/gi;

const args = process.argv.slice(2);
const opt = (f) => { const i = args.indexOf(f); return i !== -1 ? args[i + 1] : undefined; };
const die = (m) => { console.error(`brand-sweep: ${m}`); process.exit(2); };
const root = args[0] && !args[0].startsWith('--') ? args[0] : die('usage: brand-sweep.mjs <dir> --avoid "Name" [--domains d] [--colors "#hex"] [--config f] [--json]');
const list = (s) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);

let cfg = { avoid: list(opt('--avoid')), domains: list(opt('--domains')), colors: list(opt('--colors')) };
if (opt('--config')) {
  try { const c = JSON.parse(readFileSync(opt('--config'), 'utf8')); cfg = { avoid: c.avoid ?? [], domains: c.domains ?? [], colors: c.colors ?? [] }; }
  catch (e) { die(`cannot read --config: ${e.message}`); }
}
if (!cfg.avoid.length && !cfg.domains.length && !cfg.colors.length) die('give at least one of --avoid, --domains, --colors');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normHex = (h) => { h = h.toLowerCase().replace('#', ''); return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h); };
const names = cfg.avoid.map((n) => ({ label: n, rx: new RegExp(n.split(/[\s_-]+/).map(esc).join('[\\s_-]?'), 'i') }));
const domains = cfg.domains.map((d) => ({ label: d, rx: new RegExp(esc(d), 'i') }));
const colors = new Set(cfg.colors.filter((c) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)).map(normHex));

const hits = [];
const isBinary = (p, buf) => BINARY_EXT.has(extname(p).toLowerCase()) || buf.subarray(0, 4096).includes(0);

function walk(dir) {
  for (const ent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, ent.name);
    const rel = relative(root, full).replaceAll('\\', '/');
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name) || rel === 'docs/research') continue;
      for (const n of names) if (n.rx.test(ent.name)) hits.push({ kind: 'path', match: n.label, loc: rel + '/', text: 'folder name' });
      walk(full);
      continue;
    }
    if (!ent.isFile() || SKIP_FILES.has(ent.name)) continue;
    for (const n of names) if (n.rx.test(ent.name)) hits.push({ kind: 'path', match: n.label, loc: rel, text: 'file name' });
    if (statSync(full).size > 2_000_000) continue;
    const buf = readFileSync(full);
    if (isBinary(full, buf)) continue;
    buf.toString('utf8').split(/\r?\n/).forEach((line, i) => {
      const loc = `${rel}:${i + 1}`, text = line.trim().slice(0, 160);
      for (const n of names) if (n.rx.test(line)) hits.push({ kind: 'name', match: n.label, loc, text });
      for (const d of domains) if (d.rx.test(line)) hits.push({ kind: 'domain', match: d.label, loc, text });
      if (colors.size) for (const m of line.matchAll(HEX)) if (colors.has(normHex(m[0]))) hits.push({ kind: 'color', match: normHex(m[0]), loc, text });
    });
  }
}

try { walk(root); } catch (e) { die(e.message); }

if (args.includes('--json')) console.log(JSON.stringify({ clean: !hits.length, hits }, null, 2));
else if (!hits.length) console.log("Clean. Nothing of the original's name, domain or colours found.");
else {
  for (const h of hits) console.log(`${h.kind.padEnd(7)}${h.match.slice(0, 18).padEnd(19)}${h.loc}  ${h.text}`);
  console.log(`\n${hits.length} hit(s). Replace every one before shipping.`);
}
process.exit(hits.length ? 1 : 0);
