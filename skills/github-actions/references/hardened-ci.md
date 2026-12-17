# Hardened CI baseline (any repo, not only React Native)

ATLAS addition (v10.22, harvest finding 47), after Chuloo/mural's workflows (MIT, see ../NOTICE.md). Use it for every repo the user pushes, the portfolio included: a public repo with no CI has no secret scan at all.

Templates in `../templates/`:

| File | Copy to | What it does |
|---|---|---|
| `leak-scan.yml` | `.github/workflows/leak-scan.yml` | gitleaks over the full Git history on every push and PR |
| `gitleaks.toml` | `.github/gitleaks.toml` | default rules plus the allowlist shape for a reviewed false positive |
| `checks-node.yml` | `.github/workflows/checks.yml` | `npm ci --ignore-scripts`, lint, type-check, test, build |

## The rules each template follows

1. **Read-only token.** `permissions: contents: read` at the top. Grant more per job, only where a job writes.
2. **Actions pinned by full commit SHA,** with the version in a comment (`@3d3c42e5… # v7.0.1`). A tag can be moved to new code; a SHA can't. Resolve a tag before pinning it:
   ```
   gh api repos/actions/checkout/git/ref/tags/v7.0.1 -q '.object.type + " " + .object.sha'
   ```
   `commit` means the SHA is the pin; `tag` (an annotated tag) means one more lookup: `gh api repos/<owner>/<repo>/git/tags/<sha> -q .object.sha`.
3. **No credentials left in the checkout:** `persist-credentials: false`.
4. **A time limit on every job** (`timeout-minutes`) and one run per branch (`concurrency` with `cancel-in-progress`).
5. **Install without lifecycle scripts:** `npm ci --ignore-scripts`. A compromised dependency's `postinstall` doesn't run.
6. **The secret scanner is verified before it runs.** The gitleaks binary is downloaded at a pinned version and checked against its published SHA-256 (`sha256sum --check`), so no third-party action sits in the trust path. It scans the full history (`--log-opts='--all --full-history'`), redacts what it finds, and ignores inline `gitleaks:allow` comments.
7. **Allowlists are narrow:** a path AND an exact value (`condition = "AND"`), each with a "Reviewed …" description.

## Updating a pin

Bump the SHA and its comment together, re-run the `gh api` lookup above, and for gitleaks take the new checksum from the release's `gitleaks_<version>_checksums.txt` (`gh release download v<version> -R gitleaks/gitleaks -p "*checksums.txt"`). Dependabot (`package-ecosystem: github-actions`) proposes SHA bumps on its own.
