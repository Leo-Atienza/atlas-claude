#!/usr/bin/env node
/**
 * shell-policy.js — ATLAS shell rules the ported safety gate does not have (2026-11-13, audit
 * findings #4 #23 #24 #25 #26). bash-safety-gate.js stays a verbatim port with a Python oracle;
 * local policy lives here so that parity suite is untouched. Runs right after the gate in
 * pre-tool-router.js (`always`, `failClosed`), for the Bash and PowerShell tools.
 *
 *   1. Windows deletes   Remove-Item / ri / del / erase / rd -Recurse / Clear-Content, the .NET
 *                        Delete calls, robocopy /MIR — in the PowerShell tool and inside
 *                        `cmd /c "…"`, `powershell -Command "…"`, `pwsh -c "…"` from Bash.  → deny
 *   2. Secret files      readers the gate's verb list misses (sort, xxd, base64, Get-Content,
 *                        Select-String, git show …) on a `.env` path, `< .env`,
 *                        inline code naming a `.env` file, a `.env` read chained behind
 *                        `git commit` / `git tag` / `gh pr create` (the gate returns early on those),
 *                        and SSH keys / cloud credential files.                             → deny
 *   3. git               `git -C <dir> …` / `git -c k=v …` are checked as plain `git …` by the gate's
 *                        own rules; --no-verify, force-push, clean -f, reset --hard, stash
 *                        clear/drop, branch -D, restore, rm ask first.                      → ask
 *   4. Vault             push / remote add / set-url / gh repo create touching ~/Documents/Wiki:
 *                        the vault is local-only and its pre-push hook is skipped by --no-verify. → deny
 *   5. Keys in commands  any provider key from lib/leak-patterns.json.                      → deny
 *
 * Rule list for (1) borrowed from destructive_command_guard's `windows.filesystem` pack, which
 * also keys Windows rules on the tool label or a cmd/PowerShell wrapper. Quote-blind like the
 * gate: a verb right after `;` `|` `&` `(` `{` or a newline counts even inside quotes
 * (`python -c "x=1; del x"` in PowerShell is denied — run such code from a file).
 * Not seen: an interpreter fed by a heredoc or a pipe, a script file that deletes or reads.
 * Allowed on purpose: commands that LOAD a .env without printing it (`. ./.env.ci`, `source .env`,
 * `node --env-file=.env`, `docker run --env-file .env`) — a 60-day replay of 6,008 real commands
 * had 45 such loads and denying them would break the test workflows that rely on them.
 * BYPASS_SAFETY_HOOKS=1 switches this off together with the gate.
 */
'use strict';

const gate = require('./bash-safety-gate');
const { logDenial } = require('./lib');
const { KEY_PATTERNS, secretHits } = require('./lib/leak-patterns');

// ── pieces: every command the text runs, with its program name ───────
const PIECE_SPLIT = /\$\(|[;|&\n`{}()]/u;
const WINDOWS_SHELLS = new Set(['cmd', 'powershell', 'pwsh']);
const SHELL_VALUE_FLAGS = /(?:^|\s)-(?:ExecutionPolicy|ep|ex|WindowStyle|w|Version|v|InputFormat|if|OutputFormat|of|WorkingDirectory|wd)\s+\S+/giu;
const PS_ASSIGNMENT = /^\s*\$[\w:]+\s*[+-]?=\s*/u;
const MAX_NEST = 4;
const bare = (token) => token.replace(/["']/gu, '');
const progName = (token) => bare(token).replace(/^\(+/u, '').split(/[\\/]/u).pop().replace(/\.exe$/iu, '').toLowerCase();

function pieces(text, windows, depth = 0) {
  const out = [];
  for (const raw of text.split(PIECE_SPLIT)) {
    if (!raw) continue;
    const piece = raw.replace(PS_ASSIGNMENT, '');
    const tokens = gate.pySplit(piece);
    const r = gate.resolveProgram(tokens);
    if (!r) continue;
    const name = progName(tokens[tokens.length - r.args.length - 1]);
    if (WINDOWS_SHELLS.has(name) && depth < MAX_NEST) {
      // `cmd //c "rd /s /q x"`, `powershell -NoProfile -Command "Remove-Item x"`: the rest is a Windows script
      const words = r.args.join(' ').replace(SHELL_VALUE_FLAGS, ' ').split(/\s+/u).filter(Boolean);
      while (words.length && /^(?:\/{1,2}[a-z]|-[a-z]+)$/iu.test(words[0])) words.shift();   // /c, -NoProfile, -Command
      const script = words.join(' ').replace(/^["']+|["']+$/gu, '');
      out.push(...pieces(script, true, depth + 1));
      windows = true;   // quote-blind: the script's later `|` / `;` pieces were split off above and follow here
      continue;
    }
    out.push({ name, args: r.args.map(bare), text: piece, windows });
  }
  return out;
}

// ── 1. Windows deletes ───────────────────────────────────────────────
const WIN_DELETE = new Set(['remove-item', 'ri', 'del', 'erase', 'clear-content', 'clc', 'clear-recyclebin']);
const DOTNET_DELETE = /\[(?:System\.)?IO\.(?:File|Directory)\]::Delete\b/iu;
const DELETE_REASON =
  'Blocked: this command deletes files (Remove-Item / del / erase / rd -Recurse / Clear-Content / .NET Delete / robocopy /MIR).\n\n' +
  'Never delete. MOVE the path to the trash instead:\n' +
  '  PowerShell: Move-Item <path> "C:\\tmp\\trash\\$(Split-Path <path> -Leaf)-$([DateTimeOffset]::Now.ToUnixTimeSeconds())"\n' +
  '  Bash:       mv <path> /c/tmp/trash/$(basename <path>)-$(date +%s)\n\n' +
  '`rmdir <dir>` without -Recurse (an empty directory, or a junction link) is not blocked.';

function windowsDelete(ps, command) {
  return DOTNET_DELETE.test(command) || ps.some((p) =>
    (p.name === 'robocopy' && p.args.some((a) => /^\/(?:mir|purge)$/iu.test(a))) ||
    (p.windows && (WIN_DELETE.has(p.name) ||
      ((p.name === 'rd' || p.name === 'rmdir') && p.args.some((a) => /^(?:\/s|-r\w*)$/iu.test(a))))));
}

// ── 2. Secret files ──────────────────────────────────────────────────
// Programs that print, copy or upload what they are pointed at. The gate's own verbs are listed
// too, because the key-file rule below has no other owner.
const READERS = new Set(`cat less more head tail grep egrep fgrep rg ag ack cp mv tee
  sort nl xxd od hexdump base64 strings dd cut tac awk gawk sed diff cmp paste uniq bat batcat
  rev fold fmt column tr jq yq curl wget scp rsync tar zip 7z gzip
  get-content gc type select-string sls copy-item cpi copy move-item mi move set-content add-content
  out-file import-csv convertfrom-stringdata findstr format-hex`.split(/\s+/u));
const GIT_DUMP = new Set(['diff', 'show', 'grep', 'blame', 'cat-file']);
const EXCLUDE_ARG = /(?:--exclude(?:-from|-dir)?|--ignore|--glob|--iglob|-g|-x)(?:=|\s+)\S+/giu;   // names a file to SKIP
// A backslash counts as a path separator only after a path character (`proj\.env`, `.\.env`):
// `"\.env"` is a regex escape in a search pattern.
const ENV_TOKEN = /(?:^|[\s'"=/(@:<]|(?<=[\w.])\\)\.env(?:\.[\w-]+)?(?=$|[\s'"|;&<>)/\\,])/iu;
const INPUT_REDIRECT = /<\s*["']?(?:[^\s"'<>]*[\\/])?\.env(?:\.[\w-]+)?(?=$|[\s'"|;&<>)])/iu;
const DOTNET_FILE = /\[(?:System\.)?IO\.File\]::(?:Read|Open|Copy|Move|WriteAll|AppendAll)\w*\(/iu;
const INLINE_LAUNCH = /\b(?:node(?:js)?|bun|python[\d.]*|py|ruby|perl|php)(?:\.exe)?["']?\s+(?:-\w+\s+)*(?:-e|--eval|-p|--print|-pe|-r|-[a-zA-Z]*c)\b|\bdeno\s+eval\b/iu;
const ENV_LITERAL = /['"`](?:[^'"`\n]*[\\/])?\.env(?:\.[\w-]+)?['"`]/iu;
const KEY_FILE = new RegExp([
  '(?:^|[\\s\'"=/\\\\@<])id_(?:rsa|ed25519|ecdsa|dsa)(?!\\.pub|[\\w.-])',   // private SSH keys, not .pub
  '\\.aws[\\\\/]credentials\\b',
  '(?:^|[\\s\'"=/\\\\@<])\\.(?:credentials\\.json|netrc|git-credentials)(?![\\w.-])',
  '[\\w.-]\\.(?:pem|key|p12|pfx|jks|keystore|ppk|ovpn|kdbx)(?![\\w.-])',
  // Any ~/.ssh file except the known public ones: a key saved under a custom name
  // has no extension to match on. The bare directory (`grep -r x ~/.ssh`,
  // `tar … ~/.ssh`) and globs (`~/.ssh/*`) count too; a glob that ends in `.pub` stays public.
  // Any first character after the separator counts (a `$var` name too). A backslash before `.ssh` is a
  // separator only after a path character, as in ENV_TOKEN: `"\.ssh"` in a search pattern is an escape.
  '(?:^|[\\s\'"=/@<~]|(?<=[\\w.~%}])\\\\)\\.ssh(?:[\\\\/]*(?=$|[\\s\'"|;&)<>,])|[\\\\/]+' +
    '(?!(?:[\\w.*-]+\\.pub|known_hosts(?:\\.old)?|config|authorized_keys)(?=$|[\\s\'"|;&)<>,]))' +
    '[^\\s\'"|;&)<>,\\\\/])',
].join('|'), 'iu');

const SAFE_PREFIX = /^\s*(?:git\s+(?:commit|tag)|gh\s+(?:pr|issue|release)\s+create)\b/iu;   // the gate's ENV_SAFE_COMMANDS
const FIRST_COMMAND = /^[^;&|\n]*(?:&&|\|\||[;&|\n])/u;

const ENV_REASON =
  'Blocked: this command reads, copies or uploads a .env file.\n\n' +
  'Inspect it without values: `env-safe list`, `env-safe check KEY_NAME`, `env-safe shape` ' +
  '(`--dir app --variant local` reads app/.env.local without naming it).\n' +
  'To view or edit a .env file, do it manually outside Claude Code.';
const KEY_FILE_REASON =
  'Blocked: this command reads a credential or private-key file (SSH key, .aws/credentials, .credentials.json, ' +
  '.netrc, *.pem / *.key / *.p12 / *.ppk / *.ovpn / *.kdbx, or a non-public ~/.ssh file).\n\n' +
  'To inspect it, do so manually outside Claude Code.';

function secretFile(ps, command) {
  for (const p of ps) {
    const scanned = gate.stripTextArgs(p.text).replace(EXCLUDE_ARG, ' ');
    const env = ENV_TOKEN.test(scanned);
    if (INPUT_REDIRECT.test(p.text)) return ENV_REASON;
    if (READERS.has(p.name)) {
      if (env) return ENV_REASON;
      if (KEY_FILE.test(scanned)) return KEY_FILE_REASON;
    }
    if (env && p.name === 'git' && GIT_DUMP.has(p.args[0])) return ENV_REASON;
  }
  // whole-command rules: the piece split cuts a call at its parentheses
  if ((INLINE_LAUNCH.test(command) || DOTNET_FILE.test(command)) && ENV_LITERAL.test(command)) return ENV_REASON;
  // The gate approves a whole command that STARTS with `git commit` / `git tag` / `gh pr create`
  // (their messages may mention .env); what is chained behind it must still be checked.
  let rest = command;
  while (SAFE_PREFIX.test(rest)) {
    const next = rest.replace(FIRST_COMMAND, '');
    if (next === rest) break;
    rest = next;
    if (gate.checkEnvFileAccess(rest)[0]) return ENV_REASON;
  }
  return null;
}

// ── 3. git ───────────────────────────────────────────────────────────
const GIT_VALUE = `(?:"[^"]*"|'[^']*'|\\S+)`;
const GIT_GLOBAL_OPTS = new RegExp(
  `\\bgit(?:\\.exe)?((?:\\s+(?:-C\\s*${GIT_VALUE}|-c\\s+${GIT_VALUE}|--(?:git-dir|work-tree|namespace)(?:=|\\s+)${GIT_VALUE}|--no-pager|--paginate|-[pP]|--no-optional-locks|--bare))+)(?=\\s)`, 'gu');
const GIT_DASH_C = new RegExp(`\\bgit(?:\\.exe)?\\s+-C\\s*(${GIT_VALUE})`, 'gu');
const canonicalGit = (command) => command.replace(GIT_GLOBAL_OPTS, 'git');

function gitAsk(p) {
  if (p.name !== 'git') return null;
  const [sub, ...rest] = p.args;
  const has = (re) => rest.some((a) => re.test(a));
  if (has(/^--no-verify$/u)) return '`--no-verify` skips the commit/push hooks.';
  if (sub === 'push' && has(/^(?:--force(?:-with-lease.*|-if-includes)?|-[a-zA-Z]*f[a-zA-Z]*|--mirror|\+.+)$/u)) return 'Force-push rewrites the remote branch.';
  if (sub === 'clean' && has(/^(?:-[a-zA-Z]*f[a-zA-Z]*|--force)$/u)) return '`git clean -f` deletes untracked files for good.';
  if (sub === 'reset' && has(/^--hard$/u)) return '`git reset --hard` discards uncommitted work.';
  if (sub === 'stash' && /^(?:clear|drop)$/u.test(rest[0] || '')) return '`git stash clear/drop` deletes stashed work.';
  if (sub === 'branch' && (has(/^-[a-zA-Z]*D[a-zA-Z]*$/u) || (has(/^--delete$/u) && has(/^--force$/u)))) return '`git branch -D` deletes an unmerged branch.';
  if (sub === 'restore' && !(has(/^(?:--staged|-S)$/u) && !has(/^(?:--worktree|-W)$/u))) return '`git restore` discards uncommitted changes in the working tree.';
  if (sub === 'rm' && !has(/^--cached$/u)) return '`git rm` deletes the files from the working tree.';
  return null;
}

// ── 3b. GitHub CLI: forms that change something other people see ─────
// `Bash(gh repo:*)` and `Bash(gh api:*)` are allow-listed, which also approved a visibility flip, a
// repo delete and any API write (audit #27). Reads, `gh pr …`, and a GraphQL query stay silent.
function ghAsk(p) {
  if (p.name !== 'gh') return null;
  const [area, verb] = p.args;
  const has = (re) => p.args.some((a) => re.test(a));
  if (area === 'repo') {
    if (verb === 'delete') return '`gh repo delete` removes the repository.';
    if (/^(?:archive|unarchive|rename|transfer)$/u.test(verb || '')) return `\`gh repo ${verb}\` changes the repository for everyone who uses it.`;
    if (verb === 'edit' && has(/^--visibility/u)) return '`gh repo edit --visibility` changes who can see the repository.';
    if (verb === 'create' && has(/^--public$/u)) return '`gh repo create --public` publishes a new public repository.';
  }
  if (area === 'api') {
    const i = p.args.findIndex((a) => /^(?:-X|--method)$/u.test(a));
    const inline = p.args.map((a) => /^(?:-X|--method=)(.+)$/u.exec(a)).find(Boolean);
    const method = (i >= 0 ? p.args[i + 1] : inline ? inline[1] : '').toUpperCase();
    const fields = has(/^(?:-f|-F|--field|--raw-field|--input)(?:=|$)/u); // fields with no method = POST
    const write = method ? method !== 'GET' : fields;
    const graphqlQuery = verb === 'graphql' && !/\bmutation\b/u.test(p.args.join(' '));
    if (write && !graphqlQuery) return `\`gh api\` ${method || 'POST'} writes to GitHub.`;
  }
  return null;
}

// ── 4. Vault ─────────────────────────────────────────────────────────
const VAULT = /Documents[\\/]+Wiki(?![\w-])/iu;
const VAULT_REASON =
  'Blocked: the Obsidian vault (~/Documents/Wiki) is local-only. Never add a remote to it and never push it ' +
  '(CLAUDE.md § Safety, Vault git). Commit locally only.';
function vaultPublish(p) {
  const [a, b] = p.args;
  if (p.name === 'gh') return a === 'repo' && b === 'create';
  if (p.name !== 'git') return false;
  return a === 'push' || (a === 'remote' && /^(?:add|set-url)$/u.test(b || '')) ||
    (a === 'config' && p.args.some((x) => /^remote\..+\.(?:push)?url$/iu.test(x)));
}

// ── decide ───────────────────────────────────────────────────────────
// Pure. { deny } | { ask } | null for one shell command.
function decide({ tool, command, cwd, sessionId }) {
  const windows = tool === 'PowerShell';
  const canonical = canonicalGit(command);
  const ps = pieces(canonical, windows);

  if (windowsDelete(ps, canonical)) return { deny: DELETE_REASON };
  const secret = secretFile(ps, canonical);
  if (secret) return { deny: secret };
  if ((VAULT.test(command) || VAULT.test(cwd || '')) && ps.some(vaultPublish)) return { deny: VAULT_REASON };
  const keys = secretHits(command, KEY_PATTERNS);
  if (keys.length) {
    return { deny: `Blocked: the command contains a credential (${keys.join(', ')}). Never put a secret in a command: read it from an environment variable.` };
  }

  // `git -C <dir> add -A` and `git -c k=v commit` skipped every git rule: hand the gate the plain form.
  // Its commit ask is not applied to the vault: the weekly checkpoint (`git -C ~/Documents/Wiki add
  // wiki/ && git -C ~/Documents/Wiki commit -m … | tail`) runs unattended, where a prompt hangs the task.
  if (canonical !== command) {
    const hso = gate.decide({ tool_name: tool, session_id: sessionId, tool_input: { command: canonical } }).output.hookSpecificOutput;
    if (hso && hso.permissionDecision === 'deny') return { deny: hso.permissionDecisionReason };
    const dirs = [...command.matchAll(GIT_DASH_C)].map((m) => m[1]);
    const vaultOnly = dirs.length > 0 && dirs.every((d) => VAULT.test(d));
    if (hso && hso.permissionDecision === 'ask' && !vaultOnly) return { ask: hso.permissionDecisionReason };
  }
  const asks = [...new Set(ps.flatMap((p) => [gitAsk(p), ghAsk(p)]).filter(Boolean))];
  return asks.length ? { ask: `Approval required: ${asks.join(' ')}` } : null;
}

/** pre-tool-router contract: null | { deny } | { ask } */
function run(data) {
  if (process.env.BYPASS_SAFETY_HOOKS === '1') return null;   // the gate logs the bypass row
  const command = data && data.tool_input && data.tool_input.command;
  if (typeof command !== 'string' || !command) return null;
  const result = decide({ tool: data.tool_name, command, cwd: data.cwd, sessionId: data.session_id });
  if (result && result.deny) logDenial('shell-policy', data.tool_name, result.deny, { command, session_id: data.session_id });
  return result;
}

module.exports = { run, decide, pieces, canonicalGit };
