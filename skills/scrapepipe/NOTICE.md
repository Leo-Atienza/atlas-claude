# NOTICE: reach.mjs (was skill SK-161, merged into scrapepipe SK-163 on 2026-11-13)

ATLAS-built on 2026-10-27. Nothing here is vendored. The skill exists because the user asked to integrate two GitHub repos only if they were safe and better than what ATLAS already had. Both were vetted with `skill-vet` (SK-140): inspected in quarantine at `C:/tmp/claude-scratchpad/research-vendor-quarantine/`, with no installer run. Neither was adopted. Their best ideas were rebuilt here and in SK-144.

## Verdicts

| Repo | Pinned SHA | License | Verdict | Why |
|---|---|---|---|---|
| `Panniantong/agent-reach` | `14c213405669414492bda0f8d52cc6531d062c45` | MIT (LICENSE file verified) | **REJECT install, harvest ideas** | Fails `safety_ok`, details below |
| `taoufik123-collab/claude-watch` | `7711231e4c47e5d4e06bcf5326c4abf5b70ab4a9` | MIT (LICENSE file verified) | **HOLD, harvest into SK-144** | Code is clean, but redundant with crv, and its SKILL.md breaks two ATLAS rules |

### agent-reach: safety findings (security-sentinel deep read plus spot checks)

1. **High.** A Windows command-injection path. User strings reach npm `.cmd` shims through `subprocess.Popen` without escaping (`runtime/tools.py:141`, `runtime/run.py:57`, `channels/twitter.py:80`). This is the BatBadBut class. It was inferred from the code and not executed.
2. **High.** It downloads the "latest" OpenCLI browser extension with no hash or signature check and loads it into the logged-in browser profile (`runtime/browser.py:391`).
3. **Medium.** Chrome DevTools runs on 127.0.0.1:9222 with no auth. Every cookie is saved as plaintext JSON in `~/.agent-reach/browser/session.json`, rewritten every 2 s, with no Windows ACL tightening (`runtime/browser.py:649`, `utils/paths.py:74`).
4. **Medium.** It copies cookies across local browser profiles without a prompt (`runtime/session_reuse.py:57`).
5. **Medium.** `setup` and every `update` write into `~/.claude/skills` without asking (`runtime/manage.py:384`).
6. **Medium.** It prefers CloakBrowser, an anti-detection Chromium. That conflicts with the ATLAS rule against getting around bot detection.
7. **Medium.** Fetched content carries no untrusted marking. Upstream `error.hint` text is passed to the agent as an instruction to follow.
8. Every web read goes to `r.jina.ai`, and every search goes to `mcp.exa.ai`.

There is no telemetry and no server run by the author. The rest is good engineering, and the parts listed below were reused as ideas.

### claude-watch: why it was held

- **Redundant:** SK-144 crv already does scene-aware frames and transcripts, and does more: local faster-whisper, dedup, speaker labels, adaptive scenes and an untrusted MANIFEST. claude-watch needs a paid Groq or OpenAI key and uploads the audio.
- **SKILL.md conflicts:** it tells the agent to `rm -rf` vault folders, and to ask the user for an API key in chat and write it to `.env`. Both break ATLAS rules (never delete; never ask the user for a secret).
- The scripts themselves are clean: stdlib only, `--` before the yt-dlp URL, keys sent only to their own provider. `untrusted-check.js` reported 0 findings.

## What was harvested (ideas, not code)

| Idea | From | Lands in |
|---|---|---|
| Error-code taxonomy with stop rules (`NEED_LOGIN`, `RATE_LIMITED`, `PLATFORM_BLOCKED`, ...) | agent-reach `SKILL.md`, `runtime/result.py` | `scripts/reach.mjs`, `SKILL.md` |
| Public-first routing; label evidence (snippet vs body vs comments) | agent-reach `SKILL.md` | `SKILL.md` |
| Scrub URL credentials and secret query values from error text | agent-reach `utils/text.py:7-27` | `scrub()` |
| Timeouts everywhere, response size cap | agent-reach `runtime/run.py` | `getText()`, `readCapped()` |
| `--` before user input to yt-dlp; ids rebuilt into canonical URLs | both | `readYouTube()` |
| Rolling auto-caption VTT dedupe | claude-watch `scripts/transcribe.py` | `parseVtt()`, line-level, which is stricter |
| Hook microscope, pacing metrics, structured report | claude-watch `hook.py`, `pacing.py`, `report.py` | SK-144 `scripts/pacing.mjs` and `reference/editor-mode.md` |

## Why this beats both

- **Nothing to install, nothing to log in to, no keys:** Node built-ins, plus yt-dlp (it came with crv). agent-reach installs uv, npm packages, a browser extension and a stealth browser. claude-watch needs a paid Whisper key.
- **No credential surface:** no cookie store, no debug port, no browser profile, no writes outside its own temp folder, which it removes.
- **Untrusted-content marking** in every result, plus evidence labels.
- **Login-walled content** goes to Claude in Chrome (the user's own browser) with consent, instead of exported cookies.
- **Video:** local transcription, plus the hook and pacing analysis claude-watch had and crv lacked.

Deliberately not covered (off-stack for the user, held): Bilibili, XiaoHongShu, Xueqiu, V2EX, Xiaoyuzhou, Boss Zhipin. yt-dlp still reads Bilibili videos through crv.

## Files

| File | Purpose |
|---|---|
| `SKILL.md` | Route table, result reading, error handling, red lines |
| `scripts/reach.mjs` | The reader: X (FxEmbed API), HN (Algolia), YouTube (yt-dlp captions). Reddit (Atom feeds) removed 2026-12-14: Reddit switched the feeds off on 2026-11-13 |
| `scripts/reach.test.mjs` | 13 offline tests with trimmed real fixtures captured 2026-10-27 |

## Verification (2026-10-27)

- Offline: 13/13 tests pass.
- Live: X post, X missing post (`NOT_FOUND`), HN item with comments, HN search, Reddit post with comments, subreddit listing, YouTube manual captions, YouTube auto captions, YouTube search, GitHub routed to `gh`.
- A live run found one bug: the `comments` count in HN search clashed with the clipper. It is fixed, and a regression test was added.
