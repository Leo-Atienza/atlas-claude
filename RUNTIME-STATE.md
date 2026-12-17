# Folders the system creates

You do not have to create any of these. Each one appears the first time it is needed. They hold your data, so keep them
out of any repo you publish.

| Folder in `~/.claude` | What is in it | Written by |
|---|---|---|
| `handoffs/` | One handoff per working folder. `/continue` reads it. | session hooks, `/done` |
| `atlas-action-graph/` | What each session read and searched, ranked | session hooks |
| `atlas-kg/` | The knowledge graph: facts with dates. Format: [`atlas-kg/SCHEMA.md`](atlas-kg/SCHEMA.md) | `hooks/atlas-kg.js`, the weekly sync |
| `proposals/` | Suggested changes that wait for your yes. Format: [`proposals/TEMPLATE.md`](proposals/TEMPLATE.md) | drift check; read with `/review-proposals` |
| `logs/` | Tool failures, skill use, hook timings | hooks |
| `cache/` | Data that can be rebuilt, such as the system snapshot | scripts |
| `tasks/`, `todos/`, `plans/`, `sessions/`, `backups/`, `file-history/`, `shell-snapshots/` | Claude Code's own working files | Claude Code |
| `TRASH/` | Files moved away instead of deleted | safety rules |

Outside `~/.claude`:

| Folder | What is in it |
|---|---|
| `~/Documents/Wiki/` | The notes vault. Set `ATLAS_VAULT` to the path of its `wiki` folder to keep it elsewhere. |
| `C:/tmp/trash` (Windows) or `/tmp/trash` | Files that were "deleted" by a session |

## Clean-up

`hooks/cleanup-runner.js` runs at the start of a session and follows [`hooks/cleanup-config.json`](hooks/cleanup-config.json).
It moves or removes old files in the folders above. Read the rules before your first real session, and change a number
or delete a rule if you want to keep something longer.
