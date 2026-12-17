# What ships here, and what does not

This repo publishes the working parts of one person's Claude Code setup: the rules, hooks, scripts, commands, agents and
skills. The personal layer is left out.

## How the copy is made

1. `scripts/export-public.js` copies from the live setup. It works from a list of what may ship, so a new private file is
   left out unless someone adds it to the list.
2. `scripts/sanitize-for-public.js` rewrites names, emails, paths and project names in every text file.
3. The same script with `--check` scans the result and fails on any leftover name or anything shaped like a key.
4. Claude agents read it for what a word list cannot catch.
5. `scripts/apply-public.js` moves the result into this repo.
6. If a count changed, `python assets/banner/build.py <skills> <hooks> <commands> <agents>` redraws the README banner. Update
   the numbers in `README.md` and in the banner's alt text to match.

The words to remove live in `scripts/sanitize-identity.json`, which is gitignored: a published cleaner must not carry the
words it removes. To run this for your own setup, start from
[`scripts/sanitize-identity.example.json`](scripts/sanitize-identity.example.json).

| In the live setup | In this repo |
|---|---|
| A home folder path | `~/` |
| The owner's name | `the user` |
| A teammate's name | `teammate` |
| A private project | `example-project` |
| A course or client code | `ABC101`, `ABC102` and so on |
| An email address | `<your-email>` |

## Left out because it is personal

- The notes vault, session history, handoffs, logs and the contents of the knowledge graph.
- The change log (`SYSTEM_CHANGELOG.md`). Docs tell you to write to one: keep your own.
  [`examples/SYSTEM_CHANGELOG.md`](examples/SYSTEM_CHANGELOG.md) shows the format.
- Skills that copy one person's coding style, coursework or job search.
- Scheduled tasks for private projects, and test questions about the private vault.

Some docs mention vault pages such as `wiki/web-dev/stack.md`. They are private notes. Where a skill names one, it works
without it.

## Left out because it belongs to someone else

- Skills installed from other repos: [`skills/SYMLINKS.md`](skills/SYMLINKS.md) lists them with the install command.
- Plugins: install them from Claude Code's plugin marketplace.
- Packages (`node_modules`), one sound player, and the GSAP library file, which is downloaded on first use.
- Retired skills. Older versions of this repo had an archive folder; it is gone.

Credits for what is included are in each skill's `NOTICE.md` and in [`INSTALLED.md`](INSTALLED.md).
