---
name: eas-release
description: Release runbook for Expo apps on EAS (Update, Build, Hosting, Workflows) — decide update vs build from the fingerprint, ship JS without stranding installed builds, deploy web aliases with the right env, verify every target from the artifact itself, and coordinate a Ship when more than one person can ship. Use for "ship", "roll out", "push an update", "deploy the web build", "is the phone on the latest", "do we need a new build", tester days and demo days on any Expo project.
metadata:
  origin: distilled from ~20 rollouts and KNOWLEDGE-337/360/366/375/376/378/380/381/383/387. Commands checked with eas-cli 25.3.0 and Expo SDK 58, and every command and flag re-checked against the eas-cli 27.10.0 README on 2026-11-14; re-check any flag against current docs (Context7 /websites/expo_dev) before it goes into a doc someone else runs (KNOWLEDGE-337).
---

# EAS release runbook

Build-system skills (`expo-deployment`, `expo-cicd-workflows`, `expo-dev-client`) explain the services. This one is
the order of operations that kept installed phones, web aliases and the API in step during a live event.

## 0. Before anything: who else ships?

- Read the team's coordination channel (issue/thread) first. If another account can ship, post
  `shipping <commit>` there **before** running anything, and read what is already live (step 4) so you never
  ship twice (KNOWLEDGE-381).
- Builds are scarce (EAS free tier: 15 Android and 15 iOS builds a month, low-priority queue). Ship JS as updates; propose a build
  only when the fingerprint says so, and state the build count when you do.
- Pin the CLI: `npx eas-cli@<version>` (a stale global `eas` answered for weeks). EAS commands take 60–180 s:
  run them in the background.

## 1. Update or build? Ask the fingerprint

`runtimeVersion: { policy: "fingerprint" }` means installed builds only accept updates with the same fingerprint.

```bash
cd app && npx eas-cli@27.10.0 fingerprint:compare --build-id <build in users' hands> --non-interactive
```

- Run it on the **exact tree that will ship** (after merging main, in a trial worktree if needed).
- Changes the fingerprint (needs a build): native modules, config plugins, `app.json` native fields
  (`userInterfaceStyle`, icon, splash, `owner` — KNOWLEDGE-360), and **`package.json` `scripts`** (a lint script
  alone stranded builds — KNOWLEDGE-376). `expo run:android` rewrites `scripts`: restore `package.json` after it.
- Does not: source files, dev dependencies, config files like `eslint.config.js`.
- **SDK 58 changed the default preset to `balanced`:** it ignores the app `version`, a string `runtimeVersion`,
  `eas.json` and `.easignore`, and hashes native modules and config plugins by package name + version instead
  of file contents. The first fingerprint after moving a project to SDK 58 differs from its older builds once:
  plan one build for that upgrade, and never trust this list over `fingerprint:compare` on the real tree.
- Split work by fingerprint: the JS-only part ships as an update now; native parts wait on a branch for the
  next planned build. On tester/demo day, merge nothing that moves the fingerprint.
- Put "does this change the fingerprint?" in every design or feature brief for an Expo app.

## 2. Ship JS to phones (EAS Update)

```bash
npx eas-cli@27.10.0 update --channel preview --environment preview --non-interactive --json
```

- `--environment` is required (SDK 55+). The command publishes one group per platform with different runtimes:
  the Android group is the one installed Android builds take.
- It re-exports into `dist/`: never run it alongside a web export + deploy; do one, then the other.
- Phones fetch on launch and apply on the **next cold start**: launch, force-close, launch again. Say so in
  tester instructions.
- Check the build's channel matches the channel your pipeline publishes to (a `production` profile on a
  `production` channel nothing updates never gets a fix).

## 3. Ship the web (EAS Hosting)

```bash
npx eas-cli@27.10.0 env:exec production "npx expo export --platform web --clear"
npx eas-cli@27.10.0 deploy --prod            # or --alias <name>
# SDK 58: Expo Router defaults to web.output "server" (HTML per request). For the old prerendered
# site set web.output "static" in app.json before exporting.
```

- `expo export` does not embed EAS env vars on its own; `env:exec` does, and writes no env file (an
  `env:pull` leaves `.env.local` behind, which hooks stop Claude from deleting and which points local runs at
  production).
- Every alias is a new browser origin: add each one to the API's CORS list **before** handing out the link.
- Hosting renames: three in total; the old name is reserved (not redirected) and keeps serving its last bundle.
  Re-check every link you handed out afterwards.
- A Ship workflow file does not run on merge without the Expo GitHub app; run it by hand
  (`eas workflow:run .eas/workflows/ship.yml`) and don't start a second one before the first web deploy lands.
- Desktop: an Expo web app needs a real desktop layout (`useWide` ≥ 1000 px, two columns, centered dialogs,
  hover/focus, Enter to send), or reviewers read the phone column as unfinished. Walk every route at 375 and 1440.

## 4. Verify each target from the artifact (never from "exit 0")

| Target | Proof |
|---|---|
| API | `/health` returns `{ commit, <flags> }` and the commit equals `origin/main` (KNOWLEDGE-383); a credential-free smoke script per allowed origin (health, DB write, 401s, CORS echo, bundle names the API host) |
| Web | Same `entry-<hash>.js` as a fresh export of that commit; for a feature, fetch **every route's** HTML and grep its route chunks for a UI string literal, never a variable name (KNOWLEDGE-387) |
| Phones | `eas update:view <group> --json` gives `gitCommitHash` + `createdAt`; `update:list --branch <branch> --json` has neither. Read the whole first entry, never through `tail` (KNOWLEDGE-375) |
| Flags | A feature behind an env var is done only when the running service reports it on (startup line or `/health`) and a real request uses it; "merged and deployed" is not "on" |

Never grep a raw expo-updates manifest into the transcript: it prints signed asset tokens (KNOWLEDGE-378).
Times in logs come from `createdAt` or the teammate's own comment, never from "2 hours ago".

## 5. API and app deploy at different speeds

When the API auto-deploys on merge (Render) and the web/phones ship by hand, every API change must stay backward
compatible with the bundles in users' hands: additive routes, optional fields, no breaking contract change.
After a merge that touches the shared contract, redeploy every web alias the same hour (KNOWLEDGE-366). Ship the
app that reads new fields first; turn on the flag that writes them second. After deploy, new routes answer 401,
not 404.

## 6. Log the rollout

One row per Ship: commit, update group ids, web deployment id, the build each phone runs, time from `createdAt`,
who shipped. Then the hand-over comment on the coordination issue (what is live, what is not verified).
