# <Project name>

<One line: what it is and who uses it.>

## Stack

<Framework and the versions that matter; package manager.>

## Checks (exactly what CI runs)

- `<install>` · `<lint>` · `<typecheck>` · `<test>` · `<build>`
- One test: `<single-test command, e.g. npx vitest run src/foo.test.ts -t "returns 404">`

## Known expected failures (not regressions)

- <e.g. `cargo check` fails without `--features full`; or "none yet">

## Generated files

- <Files a tool rewrites (codegen output, snapshots). Revert their noise; never hand-edit them.>

## Conventions

- <Naming, folder layout, error handling: the rules a reviewer would enforce.>
- <Load-bearing marker comments, e.g. `// [FOSS_REMOVE]`: never delete or move them. Drop this line if there are none.>
