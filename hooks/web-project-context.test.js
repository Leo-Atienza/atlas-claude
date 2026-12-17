// Proof harness for hooks/web-project-context.js — the SessionStart project signpost
// (web + mobile + Tauri desktop). Builds throwaway fixture projects under the OS temp
// dir, runs the REAL hook process against each with real stdin, and asserts which
// signpost fires. Layer 2 is the differential test for the it-4 Tauri fix.
//
//   node ~/.claude/hooks/web-project-context.test.js
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOK = require.resolve('./web-project-context.js');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'wpc-fixtures-'));

let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
};

/** Create a fixture project; `dirs` are extra empty directories to make (e.g. src-tauri). */
function fixture(name, deps, dirs = []) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, dependencies: deps }, null, 2));
  for (const d of dirs) fs.mkdirSync(path.join(dir, d), { recursive: true });
  return dir;
}

/** Run the real hook with real stdin and return the injected context ('' when silent). */
function signpost(cwd, rawStdin) {
  const r = spawnSync(process.execPath, [HOOK], {
    input: rawStdin !== undefined ? rawStdin : JSON.stringify({ hook_event_name: 'SessionStart', cwd }),
    encoding: 'utf8', timeout: 10000,
  });
  if (r.status !== 0) return `EXIT_${r.status}`;
  if (!r.stdout.trim()) return '';
  try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch { return 'UNPARSEABLE'; }
}
const kind = (ctx) => (ctx.startsWith('APP PROJECT') ? 'mobile'
  : ctx.startsWith('DESKTOP APP PROJECT') ? 'desktop'
    : ctx.startsWith('WEB PROJECT') ? 'web' : ctx === '' ? 'silent' : `other:${ctx.slice(0, 24)}`);

console.log('--- 1. routing ---');
// The REAL Expo Router shape: the default template ships the web target, so react-dom
// is present. The pre-it-4 mobile branch excluded react-dom and therefore never fired
// on an actual Expo app — this fixture is the regression lock for that.
const expo = fixture('expo-app', { expo: '~57.0.2', 'react-native': '0.86.0', 'react-dom': '19.2.3', 'expo-router': '57.0.3' });
const expoNoWeb = fixture('expo-no-web', { expo: '~57.0.2', 'react-native': '0.86.0' });
const rn = fixture('rn-app', { 'react-native': '0.86.0' });
// The real /new-desktop-app scaffold: `npm create tauri-app --template react-ts` +
// `npm install @tauri-apps/api`. react-dom IS present — that is the whole bug.
const tauri = fixture('tauri-app', { '@tauri-apps/api': '^2.11.1', react: '19.2.3', 'react-dom': '19.2.3' }, ['src-tauri']);
const tauriNoDep = fixture('tauri-bare', { react: '19.2.3', 'react-dom': '19.2.3' }, ['src-tauri']);
const next = fixture('next-site', { next: '16.2.10', react: '19.2.3', 'react-dom': '19.2.3' });
const vite = fixture('vite-site', { react: '19.2.3', 'react-dom': '19.2.3' });
const plain = fixture('plain-node', { chalk: '5.0.0' });

check('expo WITH react-dom (real Expo Router shape) -> mobile', kind(signpost(expo)), 'mobile');
check('expo without web target -> mobile', kind(signpost(expoNoWeb)), 'mobile');
check('bare react-native -> mobile', kind(signpost(rn)), 'mobile');
check('tauri (deps) -> desktop', kind(signpost(tauri)), 'desktop');
check('tauri (src-tauri dir only) -> desktop', kind(signpost(tauriNoDep)), 'desktop');
check('next -> web', kind(signpost(next)), 'web');
check('vite/react -> web', kind(signpost(vite)), 'web');
check('no framework -> silent', kind(signpost(plain)), 'silent');

console.log('\n--- 2. differential: the Tauri fix (it-4) ---');
// Both fixtures carry react-dom, so WEB_DEPS matches both. The ONLY difference is the
// Tauri marker. If the branch order regressed, the first assert flips to 'web'.
const tauriDeps = JSON.parse(fs.readFileSync(path.join(tauri, 'package.json'), 'utf8')).dependencies;
check('tauri fixture really does carry react-dom', 'react-dom' in tauriDeps, true);
check('  with tauri marker    -> desktop', kind(signpost(tauri)), 'desktop');
check('  without tauri marker -> web', kind(signpost(vite)), 'web');

console.log('\n--- 3. signpost contract ---');
const mob = signpost(expo), desk = signpost(tauri), web = signpost(next);
check('mobile signpost <=3 lines', mob.split('\n').length <= 3, true);
check('desktop signpost <=3 lines', desk.split('\n').length <= 3, true);
check('web signpost <=3 lines', web.split('\n').length <= 3, true);
check('mobile names the app-dev brain', mob.includes('wiki/app-dev/'), true);
check('mobile names the it-1 preflight gate', mob.includes('app-preflight.mjs'), true);
check('mobile reports the detected version', /expo@57/.test(mob), true);
check('desktop names the app-dev brain', desk.includes('wiki/app-dev/'), true);
check('desktop does NOT point at the web brain', desk.includes('wiki/web-dev/'), false);
check('desktop names tauri-mcp for proof', desk.includes('tauri-mcp'), true);
check('web still names the web brain', web.includes('wiki/web-dev/'), true);

console.log('\n--- 4. guards / fail-open ---');
check('never fires inside ~/.claude', kind(signpost(require('path').join(require('os').homedir(), '.claude'))), 'silent');
check('malformed stdin -> falls back to cwd, exits 0', signpost(null, 'not json'), '');
check('empty stdin -> exits 0', signpost(null, ''), '');
check('missing cwd dir -> silent', kind(signpost(path.join(ROOT, 'does-not-exist'))), 'silent');

fs.rmSync(ROOT, { recursive: true, force: true });   // fixtures only — created by this file
console.log(`\n${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
