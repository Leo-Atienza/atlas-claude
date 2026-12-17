<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark) and (min-width: 1012px)" srcset="assets/atlas-banner-dark.svg">
    <source media="(prefers-color-scheme: light) and (min-width: 1012px)" srcset="assets/atlas-banner-light.svg">
    <source media="(prefers-color-scheme: dark)" srcset="assets/atlas-banner-dark-phone.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/atlas-banner-light-phone.svg">
    <img alt="ATLAS: skills, guardrails and memory for Claude Code. A star chart turns to the tool that answers each request: 48 skills, 53 hooks, 27 commands and 21 agents." src="assets/atlas-banner-light.svg" width="1280">
  </picture>
</p>

<p align="center">
  <a href="#what-it-is">What it is</a> &nbsp;·&nbsp;
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#copy-one-piece">Copy one piece</a> &nbsp;·&nbsp;
  <a href="#whats-in-here">What's in here</a> &nbsp;·&nbsp;
  <a href="#the-entry-points">Commands</a> &nbsp;·&nbsp;
  <a href="#under-the-hood">Under the hood</a> &nbsp;·&nbsp;
  <a href="#making-it-yours">Make it yours</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-10.76.3-D23B28?style=flat-square" alt="Version 10.76.3">
  <img src="https://img.shields.io/badge/for-Claude_Code-14213D?style=flat-square" alt="For Claude Code">
  <img src="https://img.shields.io/badge/skills-48_active-3F4A66?style=flat-square" alt="Active skills">
  <img src="https://img.shields.io/badge/hooks-53_active-3F4A66?style=flat-square" alt="Active hooks">
  <img src="https://img.shields.io/badge/commands-27-3F4A66?style=flat-square" alt="Commands">
  <img src="https://img.shields.io/badge/agents-21-3F4A66?style=flat-square" alt="21 agents">
  <img src="https://img.shields.io/badge/license-MIT-3C9560?style=flat-square" alt="MIT license">
</p>

---

## What it is

Most Claude Code setups are a `CLAUDE.md` with some rules in it. **ATLAS is the layer underneath**: hooks that run on their own, a skill library, a set of agents, two kinds of memory, and checks that notice when the setup itself is drifting.

It is one person's working setup, published so you can install it whole or take the parts you like.

<table>
<tr>
<td width="52%" valign="top">

**You type this**

```
build a REST API for user management
```

**It does this**

1. **Recalls** earlier work on the topic first
2. **Loads** the skills that match the stack
3. **Plans** at the right depth: a sentence, or a plan file for bigger work
4. **Builds** in small waves and checks between them
5. **Uses several agents** only when the work really splits
6. **Scans** for security problems before saying "done"
7. **Records** what was new, so next time is cheaper

</td>
<td width="48%" valign="top">

```
        ┌───────────────────────────┐
        │  plain words  ·  /task    │  you
        └─────────────┬─────────────┘
                      │
          ┌───────────┴───────────┐
          ▼                       ▼
   ┌─────────────┐         ┌─────────────┐
   │  Workflow   │         │   Council   │
   │  fan-out    │         │  judgment   │
   └──────┬──────┘         └──────┬──────┘
          └───────────┬───────────┘
                      ▼
        ┌───────────────────────────┐
        │  48 Skills · 21 agents    │  execution
        │  53 Hooks · 4 systems     │
        └─────────────┬─────────────┘
                      ▼
        ┌───────────────────────────┐
        │  observe → propose →      │  growth
        │  you approve → apply      │
        └───────────────────────────┘
```

</td>
</tr>
</table>

---

## Install

You need [Claude Code](https://code.claude.com/docs), [Node](https://nodejs.org) 18 or newer, and Git. On Windows, install [Git for Windows](https://git-scm.com/download/win), because the hooks run in Git Bash. Python 3 is optional (a few skills and one logging hook use it).

It has been installed and tested on Windows 11 and on Ubuntu. Mac should behave like Ubuntu, but nobody has tried it yet.

```bash
git clone https://github.com/Leo-Atienza/atlas-claude.git
cd atlas-claude
node install.mjs --dry-run
node install.mjs
```

The first `install.mjs` line only shows what would happen. The second one installs into `~/.claude`.

**Your own files are safe.** The installer never overwrites a file you already have:

| You already have | What happens |
|---|---|
| `settings.json` | It is backed up, then only missing hooks, env values and deny rules are added. Your allow list is not touched. |
| `CLAUDE.md` | Yours stays. Ours is saved as `CLAUDE.atlas.md`, with the one line that loads it. |
| A skill, hook or command with the same name | Yours stays. |

Add `--vault` to also create a small, empty notes vault in `~/Documents/Wiki`. The memory commands (`/recall`, `/remember`, `/reflect`) read and write there. To keep it somewhere else, set the `ATLAS_VAULT` environment variable to its `wiki` folder.

Then check it and start a new Claude Code session:

```bash
bash ~/.claude/scripts/smoke-test.sh
```

> **Read one file before your first real session:** [`hooks/cleanup-config.json`](hooks/cleanup-config.json). Its 42 rules clear out old logs, caches and session files in `~/.claude` on a schedule. Your session transcripts are not touched.

Running the installer again adds files that are new in the repo. It does not update files you already have.

To undo an install, use the list of added files in `~/.claude/logs/atlas-installed-<time>.txt` and the `settings.json.bak-<time>` backup.

---

## Copy one piece

You do not have to install everything.

| You want | Copy | It also needs |
|---|---|---|
| **One skill** | its folder from [`skills/`](skills/) to `~/.claude/skills/` | nothing, for most skills |
| **One command** | its file from [`commands/`](commands/) to `~/.claude/commands/` | the scripts it names, if any |
| **The agents** | [`agents/`](agents/) to `~/.claude/agents/` | nothing |
| **The safety hooks** | [`hooks/`](hooks/) (all of it, the files share `lib.js`) | the `PreToolUse` block from [`settings.json`](settings.json) |
| **The rules** | [`CLAUDE.md`](CLAUDE.md) | edit it first, it describes this setup |

Or ask Claude Code: *"copy the `impeccable` skill from github.com/Leo-Atienza/atlas-claude into my skills folder"*.

---

## What's in here

| | Count | Where |
|---|---:|---|
| **Skills**: playbooks, loaded when needed | 48 | [`skills/ACTIVE-DIRECTORY.md`](skills/ACTIVE-DIRECTORY.md) |
| **Hooks**: scripts that run on their own, across 13 events | 53 | [`hooks/README.md`](hooks/README.md) |
| **Agents**: specialist helpers | 21 | [`agents/AGENTS.md`](agents/AGENTS.md) |
| **Commands**: things you type with a slash | 27 | [`commands/`](commands/) |
| **Capability systems**: presets per kind of project | 4 | [`systems/`](systems/) |
| **Scheduled tasks**: weekly and nightly upkeep | 9 | [`scheduled-tasks/`](scheduled-tasks/) |
| **Health checks** | 18 | [`scripts/system-doctor.js`](scripts/system-doctor.js) |

A few skills to start with:

| Skill | What it is for |
|---|---|
| [`impeccable`](skills/impeccable/SKILL.md) | Designing and polishing websites that do not look generated |
| [`tactile`](skills/tactile/SKILL.md) | The same for mobile apps |
| [`ponytail`](skills/ponytail/SKILL.md) | The smallest code change that solves the task |
| [`self-check`](skills/self-check/SKILL.md) | Claude reviews its own change before it says "done" |
| [`ship-verify`](skills/ship-verify/SKILL.md) | Proves the build or deploy is really there and really new |
| [`scrapepipe`](skills/scrapepipe/SKILL.md) | Reading any web page, thread or transcript as clean text |
| [`ghost`](skills/ghost/SKILL.md) | Plain, short, human writing |
| [`make-video`](skills/make-video/SKILL.md), [`demo-reel`](skills/demo-reel/SKILL.md) | Narrated explainers and product videos, free tools only |
| [`deck`](skills/deck/SKILL.md), [`doc-craft`](skills/doc-craft/SKILL.md), [`slide-craft`](skills/slide-craft/SKILL.md) | Slides and documents that look designed |
| [`all-in-one-reviewer`](skills/all-in-one-reviewer/SKILL.md) | One study page with lessons, flashcards and a quiz |

Some skills used here belong to other projects and are installed from their own repos. [`skills/SYMLINKS.md`](skills/SYMLINKS.md) lists them with the command for each.

> **This is a cleaned copy, not a disk copy.** Personal notes, session data and a few private skills are left out, so some cross-references point at things you will not find. [`PUBLIC-MIRROR.md`](PUBLIC-MIRROR.md) says what was held back and why.

---

## The entry points

You never have to remember the 48 active skills or 27 commands. Most of the time plain English is enough.

| Command | Say it like | What happens |
|:---|:---|:---|
| `/task` | "build X", "fix X" | Sizes the work, plans, builds, checks |
| `/continue` | "where were we?" | Finds the last handoff and picks up there |
| `/done` | "wrap up" | Commits, writes a handoff, saves what was learned |
| `/ship` | "push this" | Commit, push, pull request |
| `/verified-deploy` | "put it live" | Deploys, then proves production is healthy |
| `/new-web`, `/new-mobile-app`, `/new-desktop-app` | "create a website" | Scaffolds a project with quality checks built in |
| `/audit` | "review this" | Numbered findings with proof; changes nothing |
| `/recall` | "have I dealt with this before?" | One search over all memory |
| `/remember` | "remember that…" | Files a fact in the right memory |
| `/system-doctor` | "is everything OK?" | Runs the health checks |
| `/observe` | "how is it doing?" | A dashboard of failures, usage and upkeep |
| `/review-proposals` | "what does it suggest?" | The approval queue for changes to itself |

---

## What it does on its own

**Survives context limits.** It keeps a handoff per folder. A new session reads it and carries on.

**Blocks dangerous commands.** Deletes become "move to trash". Reading `.env` files, force-pushing and blind `git checkout` are stopped or need your yes.

**Warns before you ship.** It notices a commit without a passing build, TypeScript errors after an edit, and a deleted function something may still use.

**Catches its own drift.** Failures, skill use and rejected suggestions are logged. A weekly pass compares that with what is installed and files proposals. Only small, reversible housekeeping is applied without a yes; the rules for that are in [`commands/review-proposals.md`](commands/review-proposals.md).

**Uses a local model for small jobs.** With [Ollama](https://ollama.com), summaries and simple sorting run on your machine for free.

### Off until you turn it on

These reach outside `~/.claude`, so they do nothing until you add their name to `ATLAS_ENABLED_HOOKS` in `settings.json` (separate names with commas):

| Name | What it does |
|---|---|
| `auto-continue` | When the context is 70% full, it starts a new `claude -p` session by itself to finish the work. This uses your plan or credits. |
| `memory-home` | Moves each project's memory folder into the notes vault and leaves a link. Windows only. |
| `ensure-frontend-mcp` | Adds five UI tool servers to the `.mcp.json` of a frontend project, once per project. |
| `code-mode-autoapprove` | In the desktop app, lets Claude open a second Claude session in a terminal tab without asking you. |
| `skill-gap` | Looks for a missing skill on skills.sh. It sends one word of your prompt, and only a word that is already part of a public skill name. |

If you create the notes vault, a short log and a transcript of each session are saved in it. Without the vault, they are not.

One bundled skill reports to its maker: the HyperFrames scripts send usage data to HeyGen. Set `DO_NOT_TRACK=1` to stop that.

---

## Under the hood

<details>
<summary><b>Hook lifecycle</b>: what runs, and when</summary>

<br>

```
SessionStart          session-start.sh           handoff, version, reminders
                      session-start-router.js    cleanup rules, drift advice, project detection
                      compact-checkpoint.js      puts your exact words back after a compaction

UserPromptSubmit      prompt-router.js           names matching skills, adds the rule that applies

PreToolUse            pre-tool-router.js         shell safety gate, path and secret checks,
                                                 pre-commit build check, SQL guard

PostToolUse           post-tool-router.js        formatter, type check, output trimming, usage log
PostToolUseFailure    tool-failure-handler.js    stops a broken tool from looping

PreCompact            precompact-reflect.sh      saves lessons before the context is cut
Stop                  session-stop.sh            handoff
                      stop-router.js             checks on the finished turn
SessionEnd            session-end.js             final handoff and transcript digest
StatusLine            statusline.js              context bar, task, call count
```

Each router loads several small modules, so one event starts one Node process. [`hooks/README.md`](hooks/README.md) describes every module. To switch one off, add its id to `ATLAS_DISABLED_HOOKS` in `settings.json`. The safety checks stay on either way.

</details>

<details>
<summary><b>Memory</b>: where things are kept</summary>

<br>

| Store | Holds |
|---|---|
| **Notes vault** (`~/Documents/Wiki/wiki/`) | Lessons, fixes, preferences, sources. Plain Markdown, opens in Obsidian. Optional. |
| **Knowledge graph** (`atlas-kg/`) | Facts with dates. A fact expires, it is not deleted. Format: [`atlas-kg/SCHEMA.md`](atlas-kg/SCHEMA.md) |
| **Session graph** (`atlas-action-graph/`) | What was read and searched in this session, ranked. Survives a compaction. |
| **Handoffs** (`handoffs/`) | One per folder: git state, open tasks, next step. |

[`RUNTIME-STATE.md`](RUNTIME-STATE.md) lists every folder the system creates.

</details>

<details>
<summary><b>Layout</b>: what lives where</summary>

<br>

```
~/.claude/
├── CLAUDE.md              the rules Claude follows
├── ARCHITECTURE.md        how the system fits together
├── REFERENCE.md           look-up tables: commands, servers, generators
├── SYSTEM_VERSION.md      version and counts
├── settings.json          hook wiring, permissions, env
├── hooks/                 scripts that run on their own
├── skills/                48 active skill entries, plus RULES-*.md
├── commands/              slash commands
├── agents/                specialist helpers
├── systems/               presets per kind of project
├── scripts/               health checks, telemetry, upkeep
├── scheduled-tasks/       prompts for weekly and nightly tasks
├── templates/             project starters
├── design-system/         colours, type, components
├── local-llm/             templates and tests for the local model
└── mcp-servers/local-agent/   server that talks to the local model
```

</details>

<details>
<summary><b>Optional parts</b>: each is skipped quietly when missing</summary>

<br>

| Part | What it adds | How to get it |
|---|---|---|
| Local model | Free summaries and sorting | [Ollama](https://ollama.com), then `npm install --prefix ~/.claude/mcp-servers/local-agent` and `claude mcp add -s user local-agent -- node ~/.claude/mcp-servers/local-agent/index.js` |
| Scheduled tasks | Weekly upkeep | Copy a prompt from [`scheduled-tasks/`](scheduled-tasks/) into a Claude Code scheduled task |
| Code graph | "Who calls this?" answers | `code-review-graph`, see [`REFERENCE.md`](REFERENCE.md) |
| Document graph | One map over notes, code and images | [`graphify`](skills/graphify/SKILL.md) |

</details>

<details>
<summary><b>Health checks</b>: proving it is intact</summary>

<br>

```bash
bash ~/.claude/scripts/smoke-test.sh
node ~/.claude/scripts/system-doctor.js
```

The doctor runs 18 checks: hook wiring, skill counts, dead links, missing scripts and more. The checks have their own tests in `scripts/test-validators.js`, because a check that always passes is worse than none.

</details>

---

## Making it yours

1. **[`CLAUDE.md`](CLAUDE.md)** holds the rules. It asks for very short replies and assumes Windows with PowerShell. Change what does not fit you.
2. **[`settings.json`](settings.json)** decides which hooks run and what is allowed without asking.
3. **[`hooks/cleanup-config.json`](hooks/cleanup-config.json)** decides what is cleared out, and when.
4. **The notes vault** can live anywhere, or you can do without it.

Built and used every day on Windows 11. On Linux and Mac, deleted files go to `/tmp/trash`, which is emptied when the computer restarts. Two scripts (`memory-home.js`, `agent-hub.js`) are Windows only.

Keeping your own public copy? [`scripts/export-public.js`](scripts/export-public.js) and [`scripts/sanitize-for-public.js`](scripts/sanitize-for-public.js) are the tools that made this one.

---

## License

The ATLAS code and docs are [MIT](LICENSE). Skills that came from other projects keep their own licence, which is in their folder (`LICENSE` or `NOTICE.md`). One to note: [`skills/trailofbits-security`](skills/trailofbits-security/) is CC BY-SA 4.0, so changes you publish must use the same licence.

The banner is drawn by [`assets/banner/build.py`](assets/banner/build.py). Its stars and Milky Way are real, from [d3-celestial](https://github.com/ofrohn/d3-celestial) (BSD-3-Clause), and its lettering is [Routed Gothic](https://webonastick.com/fonts/routed-gothic/) and [Jost](https://indestructibletype.com/Jost.html) (OFL-1.1).

<p align="center">
  <sub>Built with Claude Code · <a href="https://github.com/Leo-Atienza">github.com/Leo-Atienza</a></sub>
</p>
