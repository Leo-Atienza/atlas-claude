# crwl: failures and install

## When it fails, diagnose before dropping a rung

| Symptom | Meaning | Next step |
|---|---|---|
| `Error: 'NoneType' object has no attribute 'raw_markdown'` | The page did not load | Check the host (below), then Firecrawl |
| 403 + large HTML | JS challenge | crwl usually passes it; retry once with `-o md-fit` |
| 403/429 + tiny body | Rate limit | Back off, do not rotate tools |
| `CONNECT tunnel failed, response 403` | Cloud-session network policy blocks the host | Read the docs from the local machine |

Check a host: `curl -sS -o /dev/null -w '%{http_code}\n' <url>`. Some cloud sessions cannot reach
every docs site.

Never tell the user a URL is unreachable until `crwl` itself has failed.

## Install crwl in a cloud session

A Claude Code cloud session (`CLAUDE_CODE_REMOTE` is `true`) has no `crwl`. Install it once (about a minute):

```bash
command -v crwl >/dev/null || uv tool install crawl4ai \
  --with "playwright==$(node -p "require('/opt/node-tools/node_modules/playwright-core/package.json').version")"
```

Why Playwright is pinned: the cloud image ships a Chromium build for one Playwright version in
`/opt/pw-browsers`, and its rules forbid `playwright install`. The newest Playwright wants a newer Chromium,
and the crawl then fails with "Executable doesn't exist". The Playwright in `/opt/node-tools` matches the
image's Chromium.

On a local machine, never install `crwl` without asking: the install is `pip install crawl4ai`, then
`crawl4ai-setup`, which downloads a browser. If `crwl` is missing, ask first and use Firecrawl or WebFetch
until the user says yes.
