#!/usr/bin/env node
// Routing regression check for the web and app sub-systems.
// Reads systems/route-scenarios.json and scores each prompt with the live router
// (hooks/capability-router.js scoreRows over config/capability-index.json), with no
// session system, so the result does not depend on the folder it runs from.
// Exit 0 = every scenario routes; exit 1 = at least one miss (printed with the top rows).
//   node systems/route-check.mjs            # summary + misses
//   node systems/route-check.mjs --verbose  # top 3 for every scenario
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const root = path.join(os.homedir(), '.claude');
const router = require(path.join(root, 'hooks', 'capability-router.js'));
const index = JSON.parse(fs.readFileSync(path.join(root, 'config', 'capability-index.json'), 'utf8'));
const { scenarios } = JSON.parse(fs.readFileSync(path.join(root, 'systems', 'route-scenarios.json'), 'utf8'));
const verbose = process.argv.includes('--verbose');

const TOP_N = 3;
// Rows that count as a web/app suggestion for the `none` scenarios.
const WEB_APP = /^(skill:(impeccable|tactile|gsap|threejs|design-check|ship-verify|clone-website|better-auth|drizzle-neon|vercel-ai-sdk|next-upgrade|tailwind-setup|vitest-testing|deploy-to-vercel|eas-release|fastlane|app-store-review)|command:new-(web|mobile-app|desktop-app)|mcp:(mobile|tauri-mcp)|system:SYS-(WEB|APP|DSGN))$/;

let failed = 0;
for (const s of scenarios) {
  const veto = router.vetoed(s.prompt);
  const top = veto ? [] : router.scoreRows(s.prompt, index.rows, null, null)
    .filter((r) => r.score >= router.THRESHOLD)
    .slice(0, TOP_N);
  const ids = top.map((r) => r.row.id);
  let ok;
  let why = '';
  if (s.none) {
    const hit = ids.filter((id) => WEB_APP.test(id));
    ok = hit.length === 0;
    if (!ok) why = `unwanted ${hit.join(', ')}`;
  } else {
    ok = s.expect.some((id) => ids.includes(id));
    if (!ok) why = `wanted one of ${s.expect.join(' | ')}`;
    const bad = (s.not || []).filter((id) => ids.includes(id));
    if (bad.length) { ok = false; why = `${why ? why + '; ' : ''}unwanted ${bad.join(', ')}`; }
  }
  if (!ok) failed += 1;
  if (!ok || verbose) {
    const shown = top.map((r) => `${r.row.id} ${r.score.toFixed(1)}`).join(' · ') || (veto ? `vetoed: ${veto}` : 'no row scored');
    console.log(`${ok ? 'ok  ' : 'MISS'} [${s.system}] "${s.prompt}"\n      got: ${shown}${why ? `\n      ${why}` : ''}`);
  }
}
console.log(`route-check: ${scenarios.length - failed}/${scenarios.length} scenarios route${failed ? `, ${failed} MISS` : ''}`);
process.exit(failed ? 1 : 0);
