#!/usr/bin/env node
/**
 * dream-apply.js — applies the operations dream-memory.js proposed. The dream itself
 * changes nothing; this is the only writer, and it writes MEMORY.md indexes only
 * (two operation types: index-add, index-remove). Fact files are never touched.
 *
 * Safety, in order:
 *   1. Dry run by default: prints what each operation would do. --apply writes.
 *   2. Every operation is re-checked against the disk NOW (the ops file can be days
 *      old): an index-remove needs its target still missing and its line still present
 *      verbatim; an index-add needs the file still present and still unlinked.
 *   3. Route check (the recall eval; idea: hov-stack memory-dream, MIT): every fact
 *      file the index reached before must still be reached after. A lost route aborts
 *      that index.
 *   4. No other line may change, and the result must fit the 200-line / 25KB read limit.
 *   5. The old index is copied to cache/dream/snapshots/<time>/<slug>/MEMORY.md first.
 *      Nothing is deleted.
 *
 * Usage: node scripts/dream-apply.js <YYYY-MM-DD | path/to/ops.json> [--apply] [--only id,id]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { normalizeNewlines } = require('../hooks/lib/frontmatter');
const { linkedFiles, INDEX, MAX_LINES, MAX_BYTES, PROJECTS, OPS_DIR } = require('./dream-memory');

/**
 * Plan one index. Pure: reads the dir, returns the new text and a verdict per op.
 * @returns {{ text: string|null, results: {id, status, why}[], error: string|null }}
 */
function planIndex(dir, ops) {
  const file = path.join(dir, INDEX);
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const before = normalizeNewlines(raw).split('\n');
  const exists = (f) => fs.existsSync(path.join(dir, f));
  const routes = (lines) => new Set([...linkedFiles(lines.join('\n'))].filter(exists));
  const routesBefore = routes(before);

  let lines = before.slice();
  const results = [];
  const removed = [], added = [];
  for (const op of ops) {
    const skip = (why) => results.push({ id: op.id, status: 'skipped', why });
    if (op.type === 'index-remove') {
      if (exists(op.file)) { skip('target is on disk again'); continue; }
      const at = lines.indexOf(op.line);
      if (at === -1) { skip('index line changed since the dream'); continue; }
      lines.splice(at, 1); removed.push(op.line);
    } else if (op.type === 'index-add') {
      if (!exists(op.file)) { skip('fact file is gone'); continue; }
      if (linkedFiles(lines.join('\n')).has(op.file)) { skip('already in the index'); continue; }
      // keep one trailing blank line at the end of the file where there was one
      const tail = lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
      lines.splice(tail, 0, op.line); added.push(op.line);
    } else { skip(`unknown operation type ${op.type}`); continue; }
    results.push({ id: op.id, status: 'ok', why: op.type });
  }
  if (!removed.length && !added.length) return { text: null, results, error: null };

  const fail = (error) => ({ text: null, results: results.map((r) => (r.status === 'ok' ? { ...r, status: 'aborted', why: error } : r)), error });
  const routesAfter = routes(lines);
  const lost = [...routesBefore].filter((f) => !routesAfter.has(f));
  if (lost.length) return fail(`route check failed: ${lost.join(', ')} would no longer be linked`);
  const untouchedBefore = before.filter((l) => !removed.includes(l)).join('\n');
  const untouchedAfter = lines.filter((l) => !added.includes(l)).join('\n');
  if (untouchedBefore !== untouchedAfter) return fail('a line outside the operations would change');
  const text = lines.join(eol);
  if (lines.length > MAX_LINES || Buffer.byteLength(text) > MAX_BYTES) return fail(`result would pass the ${MAX_LINES}-line / ${MAX_BYTES}-byte read limit; shorten the index first`);
  return { text, results, error: null };
}

function main() {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith('--'));
  if (!target) { console.error('usage: dream-apply.js <YYYY-MM-DD | ops.json> [--apply] [--only id,id]'); process.exitCode = 2; return; }
  const APPLY = args.includes('--apply');
  const onlyAt = args.indexOf('--only');
  const only = onlyAt === -1 ? null : new Set(String(args[onlyAt + 1] || '').split(',').filter(Boolean));
  const opsFile = /^\d{4}-\d{2}-\d{2}$/.test(target) ? path.join(OPS_DIR, `ops-${target}.json`) : target;
  let doc;
  try { doc = JSON.parse(fs.readFileSync(opsFile, 'utf8')); } catch (e) { console.error(`cannot read ${opsFile}: ${e.message}`); process.exitCode = 2; return; }
  const ops = (doc.ops || []).filter((o) => !only || only.has(o.id));
  if (!ops.length) { console.log('dream-apply: no operations to apply'); return; }

  const bySlug = new Map();
  for (const op of ops) bySlug.set(op.slug, [...(bySlug.get(op.slug) || []), op]);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let wrote = 0, failed = 0;
  for (const [slug, group] of bySlug) {
    // The slug comes from a JSON file: keep it to one path segment under the projects dir.
    if (slug !== path.basename(slug)) { console.log(`✗ ${slug}: not a project folder name`); failed++; continue; }
    const dir = path.join(doc.projects || PROJECTS, slug, 'memory');
    let plan;
    try { plan = planIndex(dir, group); } catch (e) { console.log(`✗ ${slug}: ${e.message}`); failed++; continue; }
    for (const r of plan.results) console.log(`${r.status === 'ok' ? '✓' : '·'} ${r.id} — ${r.status}${r.why ? ` (${r.why})` : ''}`);
    if (plan.error) { console.log(`✗ ${slug}: ${plan.error}`); failed++; continue; }
    if (!plan.text || !APPLY) continue;
    const snap = path.join(OPS_DIR, 'snapshots', stamp, slug);
    fs.mkdirSync(snap, { recursive: true });
    fs.copyFileSync(path.join(dir, INDEX), path.join(snap, INDEX));
    fs.writeFileSync(path.join(dir, INDEX), plan.text);
    console.log(`  wrote ${path.join(dir, INDEX)}\n  snapshot (copy back to undo): ${path.join(snap, INDEX)}`);
    wrote++;
  }
  console.log(APPLY ? `dream-apply: ${wrote} index(es) written, ${failed} aborted` : 'dream-apply: dry run — nothing written. Re-run with --apply to write.');
  if (failed) process.exitCode = 1;
}

module.exports = { planIndex };
if (require.main === module) main();
