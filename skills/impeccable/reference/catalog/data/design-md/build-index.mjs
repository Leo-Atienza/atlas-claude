// Builds INDEX.md for the vendored DESIGN.md corpus by parsing the upstream
// README's Collection section (categories + curated one-liners) and joining it
// against the files actually on disk. Fails loudly on any mismatch rather than
// silently emitting a partial index.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const README = process.argv[2];
const DIR = process.argv[3];
const OUT = join(DIR, 'INDEX.md');

const readme = readFileSync(README, 'utf8');
const onDisk = new Set(
  readdirSync(DIR).filter((f) => f.endsWith('.md') && f !== 'INDEX.md').map((f) => f.slice(0, -3))
);

// Collection section only: from "## Collection" to the next "## " heading.
const start = readme.indexOf('## Collection');
if (start === -1) throw new Error('README: "## Collection" not found');
const rest = readme.slice(start + 3);
const end = rest.indexOf('\n## ');
const body = end === -1 ? rest : rest.slice(0, end);

// Upstream rows deliberately not vendored (v10.22): 1win is a betting brand.
const SKIP = new Set(['1win']);

const entries = [];
let category = null;
for (const line of body.split('\n')) {
  const cat = line.match(/^###\s+(.+?)\s*$/);
  if (cat) { category = cat[1]; continue; }
  // - [**Name**](https://getdesign.md/<slug>/design-md) - description
  const row = line.match(/^-\s*\[\*\*(.+?)\*\*\]\((https?:\/\/[^)]*?getdesign\.md\/([^/)]+)\/design-md)\)\s*-\s*(.+?)\s*$/);
  if (row && !SKIP.has(row[3])) entries.push({ name: row[1], slug: row[3], desc: row[4], category });
}

// Files upstream ships without a README row (its badge says 73; 74 dirs exist).
// Described from the file's own frontmatter rather than invented.
const EXTRAS = [
  {
    name: 'Slack',
    slug: 'slack',
    category: 'Productivity & SaaS',
    desc: 'Workplace messaging. Deep aubergine primary, cream-lavender hero gradients, pill CTAs. Upstream labels this an "inspired interpretation", not a direct extraction',
  },
];
for (const x of EXTRAS) if (!entries.some((e) => e.slug === x.slug)) entries.push(x);

const seen = new Set(entries.map((e) => e.slug));
const missingFile = entries.filter((e) => !onDisk.has(e.slug));
const missingIndex = [...onDisk].filter((s) => !seen.has(s));

console.log(`parsed ${entries.length} README entries; ${onDisk.size} files on disk`);
if (missingFile.length) console.log('  README entry with NO file:', missingFile.map((e) => e.slug).join(', '));
if (missingIndex.length) console.log('  file with NO README entry:', missingIndex.join(', '));

// Group, preserving README category order.
const order = [];
const groups = new Map();
for (const e of entries) {
  if (!onDisk.has(e.slug)) continue; // never index a file that isn't here
  if (!groups.has(e.category)) { groups.set(e.category, []); order.push(e.category); }
  groups.get(e.category).push(e);
}

let indexed = 0;
const lines = [];
lines.push('# DESIGN.md corpus — index');
lines.push('');
lines.push('Real design systems extracted from public sites, one file per site. Each file carries a full token');
lines.push('set: named colors with roles, a complete type hierarchy (size/weight/leading/tracking), component');
lines.push('states, spacing scale, elevation, and do/don\'t guardrails.');
lines.push('');
lines.push('**Read a file only after picking it from this index** — they average ~30 KB, so loading several');
lines.push('blind is pure context burn. Grep the index, open one, take what you need.');
lines.push('');
lines.push('```bash');
lines.push('# find candidates by feel, then open exactly one');
lines.push('rg -i "editorial|dark|monochrome" ~/.claude/skills/ui-ux-catalog/data/design-md/INDEX.md');
lines.push('sed -n "1,60p"  ~/.claude/skills/ui-ux-catalog/data/design-md/linear.app.md   # frontmatter = colors + type');
lines.push('```');
lines.push('');
lines.push('> **Layer-2 precedence applies, and it is not optional.** These are *reference vocabulary*, never');
lines.push('> clone targets — every one is a live trademarked identity. impeccable\'s font ban-filter and absolute');
lines.push('> bans still win, and palette hexes are adapted into OKLCH per `reference/color-and-contrast.md`,');
lines.push('> never pasted raw. Use them to answer "what does a *serious* fintech type scale look like", not to');
lines.push('> reproduce Stripe.');
lines.push('');
for (const cat of order) {
  lines.push(`## ${cat}`);
  lines.push('');
  lines.push('| Site | File | Character |');
  lines.push('|---|---|---|');
  for (const e of groups.get(cat)) {
    lines.push(`| ${e.name} | \`${e.slug}.md\` | ${e.desc.replace(/\|/g, '\\|')} |`);
    indexed++;
  }
  lines.push('');
}
writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log(`wrote ${OUT}: ${indexed} sites across ${order.length} categories`);
if (indexed !== onDisk.size) {
  console.log(`WARNING: indexed ${indexed} but ${onDisk.size} files on disk — mismatch`);
  process.exit(1);
}
