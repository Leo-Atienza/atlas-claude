# Third-party parts

What in this repo came from someone else, and what you can add.

## Included in this repo

| Folder | Source | Licence |
|---|---|---|
| `skills/trailofbits-security/` | [trailofbits/skills](https://github.com/trailofbits/skills) | CC BY-SA 4.0 |
| `skills/compound-engineering/`, `agents/compound-engineering/` | [EveryInc/compound-engineering-plugin](https://github.com/EveryInc/compound-engineering-plugin) | MIT |
| `skills/cctools/`, `agents/cctools/`, `commands/cctools/`, `hooks/cctools-safety-hooks/` | [pchalasani/claude-code-tools](https://github.com/pchalasani/claude-code-tools) | MIT |
| `skills/fullstack-dev/` | [Jeffallan/claude-skills](https://github.com/Jeffallan/claude-skills) | MIT |
| `skills/hyperframes/` | [heygen-com/hyperframes](https://github.com/heygen-com/hyperframes) | Apache-2.0 |
| `skills/graphify/` | [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify) | Apache-2.0 |
| `skills/skill-creator/` | [anthropics/skills](https://github.com/anthropics/skills) | Apache-2.0 |

Many other skills here build on someone's work. Each one says so in its own `NOTICE.md`, with the source, the exact
version and the licence. The full licence texts are in the skill's folder or in [`LICENSES/`](LICENSES/).

## Skills to install from their own repos

See [`skills/SYMLINKS.md`](skills/SYMLINKS.md).

## MCP servers

None are needed. Add the ones you want with `claude mcp add -s user <name> -- <command>`, and see what is connected with
`claude mcp list`.

| Server | Add it with | For |
|---|---|---|
| local-agent (in this repo) | `npm install --prefix ~/.claude/mcp-servers/local-agent`, then `claude mcp add -s user local-agent -- node ~/.claude/mcp-servers/local-agent/index.js` | Small jobs on a local [Ollama](https://ollama.com) model |
| context7 | `claude mcp add -s user context7 -- npx -y @upstash/context7-mcp` | Current docs for a library |
| playwright | `claude mcp add -s user playwright -- npx -y @playwright/mcp@latest` | Driving a browser |
| mobile | `claude mcp add -s user mobile -- npx -y @mobilenext/mobile-mcp@latest` | Driving a phone or emulator |

Keys for other services (Supabase, Stripe, Sentry and so on) go in your own environment, never in a file in this repo.

## Command-line tools some skills use

| Tool | Used by |
|---|---|
| `gh` | pull requests, `/ship` |
| `ffmpeg` | the video skills |
| `crwl` ([crawl4ai](https://github.com/unclecode/crawl4ai)) | reading web pages |
| `graphify`, `code-review-graph` | the two knowledge graphs |
| `ollama` | the local model |
