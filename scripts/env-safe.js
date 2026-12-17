#!/usr/bin/env node
// env-safe — inspect an env file without ever printing a value (ATLAS v10.25).
// The env hooks (bash-safety-gate, path-validator, cctools env hooks) point here.
// It catches a value of the wrong shape (a pk_ key in a PEM slot, a password equal
// to the namespace) without showing it.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HELP = `env-safe — inspect an env file, never printing values

  env-safe list [--status]     keys (with set/empty)
  env-safe check KEY [KEY...]  is each key present and non-empty (exit 1 if any is missing or empty)
  env-safe count               number of keys
  env-safe validate            syntax problems by line number (exit 1 if any)
  env-safe shape [KEY...]      per key: length, line count, PEM BEGIN/END lines, literal \\n count,
                               surrounding whitespace/quotes, duplicate keys, keys sharing one value
  env-safe --self-test         prove no value ever reaches stdout

  --dir <dir>     folder holding the env file (default: .)
  --variant <v>   read <dir>/.env.<v>, e.g. --variant local or --variant example
  --file <path>   exact path (the env hooks may block a command line that spells the name)
  --prefix        shape also shows the first 4 characters (public prefixes like pk_t / sk-a only)`;

function parse(text) {
  const entries = [];
  const problems = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=(.*)$/.exec(line);
    if (!m) { problems.push(`line ${i + 1}: not KEY=VALUE`); continue; }
    let [, key, value] = m;
    const lineNo = i + 1;
    const q = value.trimStart()[0];
    if (q === '"' || q === "'") {
      // Quoted values may span lines (PEM keys pasted with real newlines); text after the closing quote is ignored.
      let body = value.trimStart().slice(1);
      while (!body.includes(q) && i + 1 < lines.length) body += '\n' + lines[++i];
      const close = body.indexOf(q);
      if (close < 0) problems.push(`line ${lineNo}: ${key} has an unterminated ${q} quote`);
      value = close < 0 ? body : body.slice(0, close);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    entries.push({ key, value, line: lineNo, rawValue: m[2] });
  }
  return { entries, problems };
}

function shape(e, showPrefix) {
  const v = e.value;
  const parts = [`len=${v.length}`];
  if (v.includes('\n')) parts.push(`lines=${v.split('\n').length}`);
  const begins = (v.match(/-----BEGIN [A-Z ]+-----/g) || []).map(s => s.slice(11, -5));
  const ends = (v.match(/-----END [A-Z ]+-----/g) || []).length;
  if (begins.length || ends) parts.push(`pem=BEGIN ${begins.join('+') || '-'} / END x${ends}`);
  const esc = (v.match(/\\n/g) || []).length;
  if (esc) parts.push(`literal\\n=${esc}`);
  if (v !== v.trim()) parts.push('WARN: leading/trailing whitespace');
  if (/^["']|["']$/.test(v)) parts.push('WARN: stray quote inside value');
  if (showPrefix && v.length >= 12) parts.push(`prefix=${v.slice(0, 4)}…`);
  return parts.join('  ');
}

function run(argv, out) {
  const args = [...argv];
  const take = flag => { const i = args.indexOf(flag); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
  const has = flag => { const i = args.indexOf(flag); if (i < 0) return false; args.splice(i, 1); return true; };
  // --dir/--variant name a file without typing its name, which the env hooks block in a command line.
  const variant = take('--variant');
  const file = take('--file') || path.join(take('--dir') || '.', '.env' + (variant ? '.' + variant : ''));
  const status = has('--status');
  const showPrefix = has('--prefix');
  const [cmd, ...keys] = args;
  if (!cmd || cmd === '--help' || cmd === '-h') { out(HELP); return 0; }
  if (!fs.existsSync(file)) { out(`env-safe: no file at ${path.resolve(file)}`); return 2; }
  const { entries, problems } = parse(fs.readFileSync(file, 'utf8'));
  const byKey = new Map(entries.map(e => [e.key, e]));
  switch (cmd) {
    case 'list':
      for (const e of entries) out(status ? `${e.key}  ${e.value ? 'set' : 'EMPTY'}` : e.key);
      return 0;
    case 'count':
      out(String(entries.length));
      return 0;
    case 'check': {
      let bad = 0;
      for (const k of keys) {
        const e = byKey.get(k);
        const s = !e ? 'MISSING' : e.value ? 'set' : 'EMPTY';
        if (s !== 'set') bad++;
        out(`${k}  ${s}`);
      }
      return bad ? 1 : 0;
    }
    case 'validate': {
      const seen = new Map();
      for (const e of entries) {
        if (seen.has(e.key)) problems.push(`line ${e.line}: ${e.key} repeats line ${seen.get(e.key)} (the later one wins)`);
        else seen.set(e.key, e.line);
      }
      problems.forEach(p => out(p));
      out(problems.length ? `${problems.length} problem(s)` : 'ok');
      return problems.length ? 1 : 0;
    }
    case 'shape': {
      const pick = keys.length ? entries.filter(e => keys.includes(e.key)) : entries;
      for (const k of keys) if (!byKey.has(k)) out(`${k}  MISSING`);
      for (const e of pick) out(`${e.key}  ${shape(e, showPrefix)}`);
      const groups = new Map();
      for (const e of entries) if (e.value.length >= 4) groups.set(e.value, [...(groups.get(e.value) || []), e.key]);
      for (const ks of groups.values()) if (new Set(ks).size > 1) out(`WARN: same value in ${[...new Set(ks)].join(', ')}`);
      return 0;
    }
    default:
      out(`env-safe: unknown command "${cmd}"\n\n${HELP}`);
      return 2;
  }
}

function selfTest() {
  const secret = 'sk' + '-ant-' + 'Z'.repeat(40);
  const pem = '-----BEGIN PUBLIC KEY-----\nAAAA' + 'Q'.repeat(30) + '\n-----END PUBLIC KEY-----';
  const file = path.join(os.tmpdir(), `env-safe-selftest-${process.pid}`);
  fs.writeFileSync(file, `# c\nAPI_KEY=${secret}\nPEM="${pem}"\nNS=testnsprod\nPASS=testnsprod\nEMPTY=\nexport X='q' # note\nbad line\nAPI_KEY=dup\n`);
  const lines = [];
  const codes = ['list --status', 'check API_KEY EMPTY NOPE', 'count', 'validate', 'shape', 'shape --prefix']
    .map(c => run([...c.split(' '), '--file', file], l => lines.push(l)));
  fs.unlinkSync(file);
  const text = lines.join('\n');
  const checks = [
    ['no secret value printed', !text.includes('ZZZZZZZZ')],
    ['no PEM body printed', !text.includes('QQQQQQQQ')],
    ['no plain value printed', !text.includes('testnsprod')],
    ['prefix shows at most 4 chars', text.includes('prefix=sk-a…') && !text.includes('sk-an')],
    ['PEM shape found', /PEM {2}len=\d+ {2}lines=3 {2}pem=BEGIN PUBLIC KEY \/ END x1/.test(text)],
    ['shared value flagged', text.includes('WARN: same value in NS, PASS')],
    ['bad line + duplicate reported', text.includes('line 10: not KEY=VALUE') && text.includes('API_KEY repeats line 2')],
    ['check exit 1 on EMPTY/MISSING', codes[1] === 1 && text.includes('NOPE  MISSING') && text.includes('EMPTY  EMPTY')],
    ['count', text.split('\n').includes('7')],
  ];
  for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  return checks.every(c => c[1]) ? 0 : 1;
}

process.exitCode = process.argv[2] === '--self-test' ? selfTest() : run(process.argv.slice(2), l => console.log(l));
