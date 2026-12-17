// make.mjs — one command from a study episode's episode.mjs to a checked, mastered MP4.
//   node make.mjs <episodeDir> [--from STAGE] [--deliver "Name.mp4"] [--deliver-anyway]
// Stages, in order: script → voice → build → check → render → master → qc → deliver.
//   --from STAGE        start there (later stages reuse what earlier runs left on disk)
//   --deliver NAME      copy the mastered MP4 to ~/Downloads/NAME (an older copy is moved to <drive>/tmp/trash first)
//   --deliver-anyway    deliver even when raea check reports a P0/P1 you judged a false positive (say why)
// Each stage stops the run on failure with what to fix. HyperFrames runs through the project's own npm scripts, so
// its pinned version is used. Narration needs Kokoro's Python: HYPERFRAMES_PYTHON, else ~/.venvs/kokoro.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loudnorm } from './voice.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';
export const STAGES = ['script', 'voice', 'build', 'check', 'render', 'master', 'qc', 'deliver'];

export function parseArgs(argv) {
  const a = { dir: null, from: 'script', deliver: null, deliverAnyway: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--from') a.from = argv[++i];
    else if (v === '--deliver') a.deliver = argv[++i];
    else if (v === '--deliver-anyway') a.deliverAnyway = true;
    else if (v.startsWith('--')) throw new Error(`unknown flag ${v}`);
    else if (!a.dir) a.dir = v;
    else throw new Error(`unexpected argument ${v}`);
  }
  if (!a.dir) throw new Error('usage: node make.mjs <episodeDir> [--from STAGE] [--deliver "Name.mp4"] [--deliver-anyway]');
  if (!STAGES.includes(a.from)) throw new Error(`--from must be one of ${STAGES.join(', ')}; got "${a.from}"`);
  if (a.deliver !== null && (!a.deliver || /[\\/]/.test(a.deliver) || !a.deliver.endsWith('.mp4'))) {
    throw new Error(`--deliver takes a file name ending in .mp4, no folders; got "${a.deliver}"`);
  }
  return a;
}

// The newest HyperFrames render (project_<date>.mp4) among a renders folder's file names, or null.
export function newestRender(names, mtimeOf) {
  const renders = names.filter((n) => /^project_.*\.mp4$/.test(n) && !n.endsWith('-mastered.mp4'));
  return renders.length ? renders.reduce((a, b) => (mtimeOf(b) > mtimeOf(a) ? b : a)) : null;
}

function step(name, cmd, args, opts) {
  console.log(`\n== ${name}: ${cmd} ${args.join(' ')}`);
  // npm and npx are .cmd shims on Windows, which only spawn through a shell; every argument here is a fixed word.
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: WIN && /^(npm|npx)$/.test(cmd), ...opts });
  if (r.status !== 0) throw new Error(`${name} failed (exit ${r.status ?? r.signal})`);
}

function raeaBin() {
  const own = process.env.RAEA_BIN || path.join(os.homedir(), '.raea', 'bin', WIN ? 'raea.exe' : 'raea');
  return existsSync(own) ? own : null;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const dir = path.resolve(a.dir);
  const proj = path.join(dir, 'project');
  const renders = path.join(proj, 'renders');
  if (!existsSync(path.join(dir, 'episode.mjs'))) throw new Error(`no episode.mjs in ${dir}`);
  const todo = new Set(STAGES.slice(STAGES.indexOf(a.from)));
  const env = { ...process.env };
  if (!env.HYPERFRAMES_PYTHON) {
    const venv = path.join(os.homedir(), '.venvs', 'kokoro', WIN ? 'Scripts/python.exe' : 'bin/python');
    if (existsSync(venv)) env.HYPERFRAMES_PYTHON = venv;
  }

  if (todo.has('script')) step('script', 'node', ['episode.mjs', 'script'], { cwd: dir });
  if (todo.has('voice')) {
    console.log('\n== voice');
    const r = spawnSync('node', [path.join(HERE, 'voice.mjs'), 'script.json'], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (r.status !== 0) throw new Error('voice failed (Kokoro: is HYPERFRAMES_PYTHON set?)');
    const out = JSON.parse(r.stdout);
    console.log(`${out.seconds}s, ${out.lines} lines, unheard words: ${out.unheard_words.length}`);
    if (out.pace_flags.length) {
      throw new Error(`pace outside 120-170 wpm: ${out.pace_flags.map((p) => `${p.scene} ${p.wpm} ${p.flag}`).join('; ')}. Cut words or tune speeds, then --from voice`);
    }
  }
  if (todo.has('build')) step('build', 'node', ['episode.mjs', 'build'], { cwd: dir });
  if (todo.has('check')) step('check', 'npm', ['run', 'check'], { cwd: proj });
  if (todo.has('render')) step('render', 'npm', ['run', 'render'], { cwd: proj });

  const render = existsSync(renders) ? newestRender(readdirSync(renders), (n) => statSync(path.join(renders, n)).mtimeMs) : null;
  if (!render) throw new Error(`no project_*.mp4 in ${renders}: run --from render`);
  const mastered = path.join(renders, render.replace(/\.mp4$/, '-mastered.mp4'));
  if (todo.has('master')) {
    console.log(`\n== master: ${render} → ${path.basename(mastered)}`);
    const m = loudnorm(path.join(renders, render), mastered, ['-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart']);
    console.log(`render was ${m.input_i} LUFS, now -14`);
  }
  if (!existsSync(mastered)) throw new Error(`${path.basename(mastered)} is missing: run --from master`);

  let qcOk = true;
  if (todo.has('qc')) {
    const bin = raeaBin();
    if (!bin) {
      console.log('\n== qc: SKIPPED, raea is not installed (set RAEA_BIN or install to ~/.raea). Loudness and frozen frames are unchecked.');
    } else {
      console.log('\n== qc: raea check');
      const r = spawnSync(bin, ['check', mastered, '--shape', '16:9', '-o', mastered.replace(/\.mp4$/, '.check.json')], { stdio: 'inherit' });
      qcOk = r.status === 0;
      if (!qcOk) console.log('raea check found a P0/P1. Fix it and run --from build (or --from master), or judge it a false positive and use --deliver-anyway.');
    }
  }
  if (todo.has('deliver') && a.deliver) {
    if (!qcOk && !a.deliverAnyway) throw new Error('not delivered: raea check failed');
    const dest = path.join(os.homedir(), 'Downloads', a.deliver);
    if (existsSync(dest)) {
      const trash = path.join(path.parse(dest).root, 'tmp', 'trash');
      mkdirSync(trash, { recursive: true });
      renameSync(dest, path.join(trash, `${a.deliver.replace(/\.mp4$/, '')}-prev-${Date.now()}.mp4`));
    }
    copyFileSync(mastered, dest);
    console.log(`\n== deliver: ${dest}`);
  }
  console.log(`\nmake.mjs done: ${mastered}${qcOk ? '' : ' (raea check: P0/P1 open)'}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (e) { console.error(`make.mjs: ${e.message}`); process.exit(1); }
}
