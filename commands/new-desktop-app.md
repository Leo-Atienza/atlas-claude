# /new-desktop-app -- Scaffold a Tauri desktop project

You are handling: **$ARGUMENTS**

Execute autonomously from start to finish. Do not ask for permission to use tools, run validations, or invoke skills.

---

## Step 1 -- Scaffold Tauri project

**Requires Rust + MSVC on the host** — `cargo --version` first. Tauri compiles a Rust binary, so
without it you can scaffold but never run. If missing: `winget install Rustlang.Rustup` (if winget
reports "already installed" while `cargo` is absent, the registration is stale — add `--force`).
The Tauri docs list two more Windows prerequisites: the **Microsoft C++ Build Tools** ("Desktop
development with C++") and the **Microsoft Edge WebView2** runtime (Evergreen Bootstrapper if it is
missing). MSI installers also need the VBSCRIPT optional feature; NSIS installers do not.

**Stay on Tauri 2.x** (2.12 line as of 2026-11-14: `tauri` 2.12.5, `@tauri-apps/cli` 2.12.4).
crates.io also carries `tauri 3.0.0-alpha` and 3.0-alpha plugins, and `cargo search` lists the alpha
first: never hand-pick a plugin version from search results, let `tauri add` choose (Step 5).

**`tauri-mcp` cannot scaffold** — all 20 of its tools drive an already-running app. Use the CLI:

```bash
npm create tauri-app@latest <project-name> -- --template react-ts
cd <project-name>
npm install
```

If no project name provided, ask one question: "What should I name the app?"

## Step 2 -- Load desktop context

There is no dedicated Tauri *skill* in the active registry (the SK-088 engine is archived). Use these instead:
1. **`tauri-mcp` MCP** -- drive and verify the running app: screenshot, webview DOM snapshot
   (accessibility + structure), execute JS, computed styles, logs, window management, click/type.
   **Read `skills/tactile/reference/platform-verification.md` § rung 4 before using it** — 18 of the
   20 tools were executed against a real app on 2026-08-13 and **three do not behave as their own
   descriptions claim**: `ipc_execute_command` rejects every command (use `webview_execute_js` +
   `window.__TAURI__.core.invoke` instead), `ipc_monitor` is blind to the bundled-`invoke` pattern
   this scaffold uses, and `list_devices` is mobile-only. The rung has the measured behaviour.
2. **Context7** -- `resolve-library-id` -> `get-library-docs` for current Tauri 2 docs before writing `tauri.conf.json`, capabilities, or IPC.
3. `~/Documents/Wiki/wiki/app-dev/stack.md` + `capability-map.md` -- the verified Tauri 2 facts (written at the 2.11.x line; current is 2.12.x. GA since 2024-10-02, iOS/Android first-class, capabilities/permissions ACL security model) and the desktop routing.

## Step 3 -- Install frontend dependencies

`@tauri-apps/api` is already in the scaffold. Plugins are **not** installed here: Step 5 adds each
one with `tauri add`, which installs the JS package and the Rust crate together (installing only
the npm half compiles, then fails at runtime).

```bash
npm install -D tailwindcss @tailwindcss/vite
```

Set up Tailwind:
1. Add `@tailwindcss/vite` plugin to `vite.config.ts`
2. Add `@import "tailwindcss"` to main CSS file

## Step 4 -- Configure Tauri

1. Edit `src-tauri/tauri.conf.json`:
   - Set `identifier` to reverse-domain format
   - Set window title, default dimensions (1024x768), min size
   - Configure CSP for security
2. Edit `src-tauri/capabilities/default.json`:
   - Scope permissions to minimum required
   - Add plugin permissions as needed
3. Set up basic IPC command in `src-tauri/src/lib.rs`:
   ```rust
   #[tauri::command]
   fn greet(name: &str) -> String {
       format!("Hello, {}!", name)
   }
   ```
4. **Wire the MCP bridge — without it the app cannot be verified at all.** A stock scaffold has no
   bridge, so every `tauri-mcp` tool fails against it and Step 8's device proof is impossible. Four
   edits (run `get_setup_instructions` for the authoritative current text):
   - `src-tauri/Cargo.toml` → `tauri-plugin-mcp-bridge = "0.13"` (the version `get_setup_instructions`
     names on 2026-11-14; in 0.x a `"0.12"` requirement can never resolve to 0.13, so copy the number
     from that tool, not from this file)
   - `src-tauri/tauri.conf.json` → `"withGlobalTauri": true` in `app` (**required** — the bridge
     cannot reach the webview without it, and it is also what makes the `invoke` workaround above work)
   - `src-tauri/capabilities/default.json` → add `"mcp-bridge:default"`
   - `src-tauri/src/lib.rs` → register it **debug-only, bound to loopback**:
   ```rust
   let mut builder = tauri::Builder::default();
   #[cfg(debug_assertions)]
   {
       builder = builder.plugin(
           tauri_plugin_mcp_bridge::Builder::new()
               .bind_address("127.0.0.1")   // plugin defaults to 0.0.0.0:9223 — a socket that can
               .build(),                     // screenshot the app and run JS in it. Do not inherit that.
       );
   }
   ```
   `#[cfg(debug_assertions)]` keeps it out of release builds — which is also why **the build you can
   inspect is never the build you ship** (see Step 8).

## Step 5 -- Install common Tauri plugins

Based on project needs (ask if unclear):

| Plugin | Use case |
|--------|----------|
| `tauri-plugin-store` | Persistent key-value storage |
| `tauri-plugin-dialog` | Native file/folder/save dialogs |
| `tauri-plugin-notification` | System notifications |
| `tauri-plugin-shell` | Execute system commands (widest attack surface: add only if needed, scope it) |
| `tauri-plugin-autostart` | Launch on system boot |
| `tauri-plugin-updater` | Auto-update mechanism (needs the signing setup in Step 9) |

Add each plugin with the CLI. One command installs the npm package and the Rust crate at matching
versions and registers the plugin in `src-tauri/src/lib.rs`:

```bash
npm run tauri add store
```

```bash
npm run tauri add dialog
```

Then check two things by reading the files, because `tauri add` cannot always do them:
- `src-tauri/src/lib.rs` has one `.plugin(tauri_plugin_<name>::init())` per plugin (the updater is
  `tauri_plugin_updater::Builder::new().build()`).
- `src-tauri/capabilities/default.json` lists the plugin's permission (`store:default`,
  `dialog:default`, `updater:default`, ...). Every plugin command is blocked until its permission is
  listed; grant the narrowest one that works, never a wildcard.

## Step 6 -- Set up state management

Create `src/stores/` with:
- App state using Zustand or TanStack Store
- Tauri store persistence layer (bridge JS state <-> tauri-plugin-store)

## Step 7 -- Generate project AGENTS.md + CLAUDE.md

Follow `commands/task.md` § When the project is new (templates in `~/.claude/templates/project-rules/`; CLAUDE.md stays a thin `@AGENTS.md` import plus Claude-only notes such as the tauri MCP). The project AGENTS.md gets:
- Stack: Tauri 2.x + React + TypeScript + Tailwind
- IPC patterns: Commands for request/response, Events for broadcasts, Channels for streams
- Security: capability-based permissions, CSP configuration
- Build: `npm run tauri dev` for development, `npm run tauri build` for production (`cargo tauri ...` only works if `tauri-cli` was installed through cargo)

## Step 8 -- Quality gates

- **Completeness gate, run FIRST (cheapest, and it reads the config the scaffold just wrote):**

```bash
node ~/.claude/skills/tactile/scripts/app-preflight.mjs --dir .
```

  **Exit 1 = not ship-ready.** It checks `tauri.conf.json` for the identifier (permanent once
  distributed, and it fails the `com.tauri.dev` placeholder), productName, version, every declared
  bundle icon resolving on disk with `.icns`/`.ico` present, declared bundle targets, wildcard
  capability permissions, and an active updater missing its `pubkey`. **The scaffold ships
  `"csp": null`** — Tauri enables CSP only when it is set, so that warns by default and becomes a
  failure under `--store`. Decide it deliberately rather than inheriting it.
- **Device proof — the desktop equivalent of a device screenshot.** `npm run tauri dev` (first compile
  pulls hundreds of crates; wait on the port, not on a guess), then
  `driver_session {action:"start"}` → `webview_screenshot` for the rendered frame,
  `webview_dom_snapshot {type:"accessibility"}` for roles/labels/state, `read_logs {source:"console"}`
  for the runtime error surface, `manage_window` for size. Full procedure and the measured gotchas:
  `skills/tactile/reference/platform-verification.md` § rung 4. **This only works if Step 4 item 4
  was done.**
- **Do not compare sizes across tools without converting** — `manage_window resize` takes logical px,
  `manage_window info` returns physical *outer* (incl. decorations), `webview_screenshot` returns
  physical *viewport*. On a 125% display an 800×600 window reads as 1143×922 and 1000×750.
- **dev ≠ release, on desktop too.** The bridge is `#[cfg(debug_assertions)]`, so a release binary
  cannot be inspected this way at all. Pair the dev-mode proof above with **ship-verify (SK-128)** on
  the actual installer — `ipc_get_backend_state` reports `debug: true`, the fastest way to confirm
  which one you are looking at.
- Run `npx tsc --noEmit` for TypeScript check
- Run `cd src-tauri && cargo check` for Rust check
- Security: sharp-edges on IPC handlers (verify capability boundaries)

## Step 9 -- Release lane (only when the app is going to other people)

Skip this for a personal or learning build that only runs through `npm run tauri dev`. When the app
ships, do these in order. Read the linked Tauri page for each before editing config: the keys below
were checked against the docs on 2026-11-14.

1. **Installer targets** — `bundle.targets` in `tauri.conf.json`. Windows: `nsis` gives a
   `-setup.exe` and is the simpler default; `msi` (WiX) builds only on Windows and suits managed
   installs. `bundle.windows.webviewInstallMode` decides how WebView2 reaches the user:
   `downloadBootstrapper` (default, 0 MB, needs internet), `embedBootstrapper` (~1.8 MB),
   `offlineInstaller` (~127 MB). <https://v2.tauri.app/distribute/windows-installer/>
2. **Updater** (if the app updates itself) — <https://v2.tauri.app/plugin/updater/>
   - `npm run tauri add updater`
   - The user generates the key pair themselves in a plain PowerShell window, so the private key never
     enters a transcript: `npm run tauri signer generate -- -w ~/.tauri/<app>.key`
   - `tauri.conf.json`: `bundle.createUpdaterArtifacts: true`, `plugins.updater.pubkey` (the public
     key's **content**, not a path) and `plugins.updater.endpoints` (HTTPS).
   - The build reads `TAURI_SIGNING_PRIVATE_KEY` (+ `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) from the
     environment: set them as CI secrets, never in a file in the repo. Losing the private key means
     installed copies can never be updated again.
   - Capability: `updater:default`. Restarting after an update is `relaunch()` from
     `@tauri-apps/plugin-process` (`npm run tauri add process`).
3. **Windows code signing** — optional to run, required for the Microsoft Store and to avoid the
   SmartScreen warning. Since 2024 an EV certificate no longer earns instant reputation, so OV and
   EV both build it over time. Config: `bundle.windows.certificateThumbprint` + `digestAlgorithm` +
   `timestampUrl`, or `bundle.windows.signCommand` for a cloud key (Azure Key Vault, Azure Artifact
   Signing). <https://v2.tauri.app/distribute/sign/windows/> — a certificate costs money: the user's call.
4. **CI build** — the official workflow uses `tauri-apps/tauri-action@v1` on a matrix of
   `macos-latest` (twice: `aarch64-apple-darwin` and `x86_64-apple-darwin`), `ubuntu-22.04` and
   `windows-latest`, with `dtolnay/rust-toolchain@stable` and `swatinem/rust-cache@v2`; the Linux leg
   needs the WebKitGTK apt packages. Copy it from <https://v2.tauri.app/distribute/pipelines/github/>
   and apply the hardened baseline from the `github-actions` skill (read-only token, SHA-pinned
   actions). macOS builds need Apple signing and notarization secrets to be distributable.
5. **Verify the installer, not the build log** — re-run `app-preflight.mjs --dir . --store`, then
   **ship-verify (SK-128)** on the actual installer file: it exists, carries the version just set,
   installs and launches on a clean profile, and (if signed) shows the signature.

## Step 10 -- Wrap up

- Init git repo if not already in one
- Ask: "Ready to commit? [y/n]"
- Summarize: what was built, and which Step 9 items are still open (updater, signing, CI) if the app is meant to ship
