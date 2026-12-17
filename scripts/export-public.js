#!/usr/bin/env node
/**
 * export-public.js — copy the publishable part of a live ~/.claude into an empty staging folder.
 *
 *   node scripts/export-public.js <live .claude dir> <empty staging dir>
 *
 * Allowlist, not blocklist: a file ships only when SHIP names its folder. Anything new in the live
 * install stays private until someone adds it here. Links are never followed, so skills that are
 * junctions into ~/.agents/skills cannot be vendored by accident.
 *
 * Next steps after this: sanitize-for-public.js <staging>, then the same with --check.
 * Paths whose NAMES are personal are listed in sanitize-identity.json (`excludePaths`), not here.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const SHIP_FILES = ['ARCHITECTURE.md', 'REFERENCE.md', 'CLAUDE.md', 'SYSTEM_VERSION.md', '.mcp.json'];

const SHIP_DIRS = [
  'agents', 'commands', 'design-system', 'hooks', 'rules', 'scripts', 'systems', 'templates', 'workflows',
  'config', 'local-llm', 'mcp-servers/local-agent', 'bin',
  ...['atlas-kg-sync', 'monthly-evolution-report', 'nightly-local-llm-evals', 'weekly-graph-sync', 'weekly-maintenance',
    'weekly-mcp-health', 'weekly-self-upgrade', 'weekly-validator-sweep', 'weekly-wiki-lint'].map((t) => `scheduled-tasks/${t}`),
];

// Skills that are written here, or vendored under a licence that allows it (the licence or NOTICE travels along).
const SHIP_SKILLS = [
  'app-store-review', 'better-auth', 'cctools', 'claude-real-video', 'clone-website', 'compound-engineering', 'deck',
  'demo-reel', 'design-check', 'diagram-design', 'doc-craft', 'dream', 'drizzle-neon', 'eas-release', 'fastlane',
  'find-skills', 'fullstack-dev', 'github-actions', 'graphify', 'gsap', 'handoff', 'hyperframes', 'image-editing',
  'impeccable', 'make-video', 'mascot', 'next-upgrade', 'ponytail', 'pptx-to-pdf', 'project-tutor',
  'react-native-brownfield-migration', 'scrapepipe', 'self-check', 'self-evolve', 'session-digest', 'ship-verify',
  'skill-creator', 'slide-craft', 'speaker-script', 'svg-backgrounds', 'tactile', 'tailwind-setup', 'templates', 'threejs',
  'trailofbits-security', 'upgrade-pack', 'upgrading-react-native', 'vercel-ai-sdk', 'vitest-testing', 'wiki-manage',
];
const SHIP_SKILL_DOCS = [
  'ACTIVE-DIRECTORY.md', 'ACTIVE-PAGE-1-web-frontend.md', 'ACTIVE-PAGE-2-backend-tools.md',
  'ACTIVE-PAGE-3-native-crossplatform.md', 'RULES-CODE-MODE.md', 'RULES-GIT.md', 'RULES-LOCAL-LLM.md',
  'RULES-OPERATIONS.md', 'RULES-SESSION-SCOPE.md',
];
// Own skills that run from the claude.ai account, so their source sits outside skills/ in the live install.
const SHIP_SKILL_SOURCES = ['ghost', 'all-in-one-reviewer'];

const SKIP_DIR = new Set(['.git', 'node_modules', '__pycache__', '_archived', '.trash', 'TRASH', 'golden']);
const SKIP_NAME = /\.(pyc|log|tmp|bak)$|\.(bak|tmp)[-.]|\.tmp\.|^\.env(\.|$)/i;
const SKIP_PATH = new Set([
  'bin/claudio',                                  // third-party binary
  'config/history-exceptions.json',               // hashes of one machine's history
  'config/capability-index.json',                 // generated: scripts/build-capability-index.js
  'local-llm/evals/recall-canary.json', 'local-llm/evals/recall-e2e.json',   // questions about a private vault
  'local-llm/evals/recall-eval-results.json', 'local-llm/evals/results.json',
  'skills/demo-reel/assets/vendor/gsap.min.js',    // free to use, not open source: downloaded on the first build
  'skills/impeccable/reference/option-boards.md',  // hand-kept here: written fresh for the public copy
  'skills/threejs/NOTICE-imperative.md',           // hand-kept here: records the licence upstream added later
]);

const here = __dirname;
const [live, out] = process.argv.slice(2).map((p) => path.resolve(p));
if (!live || !out) { console.error('usage: export-public.js <live .claude dir> <empty staging dir>'); process.exit(2); }
if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error(`refusing: ${out} is not empty`); process.exit(2); }

const identity = path.join(here, 'sanitize-identity.json');
if (!fs.existsSync(identity)) { console.error('refusing: scripts/sanitize-identity.json is missing (see the .example file)'); process.exit(2); }
const { excludePaths = [], heldSkills = [] } = JSON.parse(fs.readFileSync(identity, 'utf8'));
const privatePaths = excludePaths.map((p) => p.replace(/\/$/, ''));

let copied = 0;
const skippedLinks = [];

function copy(relSrc, relDst = relSrc) {
  const src = path.join(live, relSrc);
  const st = fs.lstatSync(src, { throwIfNoEntry: false });
  if (!st) throw new Error(`SHIP names ${relSrc}, which the live install does not have`);
  if (SKIP_PATH.has(relDst) || privatePaths.includes(relDst)) return;
  if (st.isSymbolicLink()) { skippedLinks.push(relSrc); return; }
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(src)) {
      if (SKIP_DIR.has(name) || SKIP_NAME.test(name)) continue;
      copy(`${relSrc}/${name}`, `${relDst}/${name}`);
    }
    return;
  }
  const dst = path.join(out, relDst);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}

/** settings.json is rebuilt from named keys: permission history and folder lists are personal by nature. */
function exportSettings() {
  const s = JSON.parse(fs.readFileSync(path.join(live, 'settings.json'), 'utf8'));
  const keep = (o, keys) => Object.fromEntries(keys.filter((k) => o && k in o).map((k) => [k, o[k]]));
  const toHome = (cmd) => cmd.replace(/^[A-Za-z]:[\\/]Users[\\/][^\\/]+[\\/]\.claude[\\/]/, '~/.claude/');
  const hooks = {};
  for (const [event, groups] of Object.entries(s.hooks)) {
    if (event === 'Notification') continue;       // third-party sound binary, not shipped
    hooks[event] = groups.map((g) => ({
      ...g,
      // Exec-form args do not expand ~, so the public copy uses the shell form.
      hooks: g.hooks.map(({ args, ...h }) => (args ? { ...h, command: [h.command, ...args.map(toHome)].join(' ') } : h)),
    }));
  }
  const bare = (list) => (list || []).filter((r) => /^[A-Za-z]+$/.test(r));
  const settings = {
    env: keep(s.env, ['ENABLE_TOOL_SEARCH', 'ATLAS_HOOK_PROFILE', 'ATLAS_DISABLED_HOOKS', 'PYTHONUTF8', 'MCP_TIMEOUT']),
    attribution: s.attribution,
    permissions: {
      allow: bare(s.permissions.allow),
      deny: s.permissions.deny.filter((r) => r.startsWith('Read(')),
    },
    ...keep(s, ['skillListingMaxDescChars', 'skillListingBudgetFraction']),
    hooks,
    statusLine: s.statusLine,
  };
  fs.writeFileSync(path.join(out, 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  copied++;
}

function exportMcp() {
  const m = JSON.parse(fs.readFileSync(path.join(live, '.mcp.json'), 'utf8'));
  if (Object.keys(m.mcpServers).length) throw new Error('.mcp.json has servers now: review them by hand before shipping');
  fs.writeFileSync(path.join(out, '.mcp.json'), '{\n  "mcpServers": {}\n}\n');
  copied++;
}

function exportPackage() {
  const p = JSON.parse(fs.readFileSync(path.join(live, 'package.json'), 'utf8'));
  const shipped = (f) => !/\.(test\.)?m?js$/.test(f) || fs.existsSync(path.join(out, f));
  const scripts = Object.fromEntries(Object.entries(p.scripts).map(([k, v]) => [k, v.split(' ').filter(shipped).join(' ')]));
  const pub = { name: 'atlas-claude', version: versionOf(), private: true, description: p.description, type: p.type, scripts, engines: p.engines, license: p.license };
  fs.writeFileSync(path.join(out, 'package.json'), `${JSON.stringify(pub, null, 2)}\n`);
  copied++;
}

const outFile = (rel) => path.join(out, rel);
const readOut = (rel) => fs.readFileSync(outFile(rel), 'utf8');

/** Indexes and registries must not name skills or systems that stay private. */
function dropHeldEntries() {
  const heldRow = new RegExp(`skills/(?:${heldSkills.join('|')})/SKILL\\.md`);
  const docs = SHIP_SKILL_DOCS.filter((d) => d.startsWith('ACTIVE-'));
  const lines = (f) => readOut(`skills/${f}`).split('\n');
  const rowId = (l) => (/^\| (SK-\d+) \|/.exec(l) || [])[1];
  const heldIds = new Set(docs.flatMap(lines).filter((l) => heldRow.test(l)).map(rowId).filter(Boolean));
  for (const f of docs) {
    fs.writeFileSync(outFile(`skills/${f}`), lines(f).filter((l) => !(l.startsWith('|') && (heldRow.test(l) || heldIds.has(rowId(l))))).join('\n'));
  }
  const dir = readOut('skills/ACTIVE-DIRECTORY.md');
  const rows = (from, to) => dir.slice(dir.indexOf(from), to ? dir.indexOf(to) : undefined).split('\n').filter((l) => /^\| SK-\d+/.test(l)).length;
  const core = rows('## Core Skills', '## Available Skills');
  const available = rows('## Available Skills');
  fs.writeFileSync(outFile('skills/ACTIVE-DIRECTORY.md'), dir.replace(/\*\*\d+\*\* \(\d+ Core \+ \d+ Available\)/, `**${core + available}** (${core} Core + ${available} Available)`));

  const isHeld = (s) => typeof s === 'string' && heldSkills.includes(s.replace(/^skill:/, ''));
  const prune = (v) => {
    if (Array.isArray(v)) return v.filter((x) => !isHeld(x)).map(prune);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k, x]) => !isHeld(k) && !isHeld(x)).map(([k, x]) => [k, prune(x)]));
    return v;
  };
  const rewrite = (rel, fn) => fs.writeFileSync(outFile(rel), `${JSON.stringify(fn(JSON.parse(readOut(rel))), null, 2)}\n`);
  rewrite('config/capability-extras.json', prune);
  rewrite('systems/registry.json', (r) => ({ ...r, systems: Object.fromEntries(Object.entries(r.systems).filter(([, s]) => fs.existsSync(outFile(s.manifest)))) }));
}

/** SYSTEM_VERSION.md keeps the version and the rows sync-counts.js refreshes; the rest is one install's history. */
function exportVersionFile() {
  const text = readOut('SYSTEM_VERSION.md');
  const updated = /\*\*last_updated: ([\d-]+)\*\*/.exec(text)[1];
  const auto = text.split('\n').filter((l) => l.startsWith('|') && (l.includes('auto: `sync-counts.js`') || l.startsWith('| Scheduled tasks (filesystem dirs)')))
    .map((l) => (l.startsWith('| Scheduled') ? `| Scheduled tasks (filesystem dirs) | ${fs.readdirSync(outFile('scheduled-tasks')).length} | auto: \`sync-counts.js\` |` : l));
  const types = text.split('\n').filter((l) => /^\| .*\(type: \w+\)/.test(l)).map((l) => l.replace(/\| \d+ \|/, '| 0 |'));
  fs.writeFileSync(outFile('SYSTEM_VERSION.md'), `# ATLAS System Version

> Counts are written by \`scripts/sync-counts.js\` (run by \`/health\`). They describe the install this copy was exported from until you run it once.

**version: ${versionOf()}**

**last_updated: ${updated}**

## Component Counts

| Component | Count | Last Updated |
|-----------|-------|-------------|
${auto.join('\n').replace(/(\| Knowledge entries[^|]*\|) \d+ \|/, '$1 0 |')}

## Knowledge Breakdown

| Category | Count | Vault file |
|----------|-------|-----------|
${types.join('\n')}

## Metadata

| Key | Value |
|-----|-------|
| last_health_check | ${updated} (\`/health\` updates this) |
| brain | Obsidian vault at \`~/Documents/Wiki/wiki/\` (optional; local-only git, never push) |
`);
}

function versionOf() {
  return /\*\*version: ([\d.]+)\*\*/.exec(fs.readFileSync(path.join(live, 'SYSTEM_VERSION.md'), 'utf8'))[1];
}

fs.mkdirSync(out, { recursive: true });
for (const f of SHIP_FILES) if (f !== '.mcp.json') copy(f);
for (const d of SHIP_DIRS) copy(d);
for (const s of SHIP_SKILLS) copy(`skills/${s}`);
for (const f of SHIP_SKILL_DOCS) copy(`skills/${f}`);
for (const s of SHIP_SKILL_SOURCES) copy(`skill-sources/${s}`, `skills/${s}`);
exportSettings();
exportMcp();
exportPackage();
dropHeldEntries();
exportVersionFile();
console.log(`exported ${copied} files (v${versionOf()}) to ${out}; links skipped: ${skippedLinks.length ? skippedLinks.join(', ') : 'none'}`);
