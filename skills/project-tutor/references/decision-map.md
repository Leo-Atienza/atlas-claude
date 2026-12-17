# The project map

Write `map.md` in the output folder before any lesson. It is the source the reviewer page is built from, so every line in it must be checked against the code.

## 1. Layers

Group files by job, 3 to 6 layers. Foundational and user-facing first.

```
## Layers
| Layer | Plain job | Files |
|---|---|---|
| Orders | check a cart and turn it into an order | shop/orders.py |
```

## 2. Guided tour

One journey through the system, input to output. Each stop is confirmed by the narrowest command (grep for the symbol, run the test, run `--help`) and annotated with what that command really printed.

```
## Tour
1. app.py:41 `create_order(cart)` — notice: stock is checked before the payment starts.
   check: grep -n "def create_order" shop/orders.py -> 28
```

## 3. File map

Every source file, one line, plus who wrote it (`git log --format=%an -- <file> | sort | uniq -c`).

## 4. Decision map

6 to 12 decisions, ordered the way the system would be built from nothing. Use the general engineering name for each technique (the term the professor will use), never only the repo's function name.

```
## D1. <the problem, without naming the solution>
- Problem: what has to work, in plain words
- Constraint: what rules out the naive design (from the brief, the platform, the data)
- Options: 2 to 4 approaches including the real one, each with its tradeoff
- Choice: general name of the technique, one-line definition, what the code does
- Evidence: commit <sha> "<message>", test <name>, number <value from a run>, or "code only"
- Where: <path>:<line> <symbol> — its role, a few words (1 to 6 lines, in reading order)
- Professor asks: the 1 to 3 questions this decision invites, each with a short model answer
```

Pick mechanisms a person could reason out from the problem: how data moves, how it is checked, where state lives, how errors are handled, how the app talks to the outside. Skip pure styling and naming.

**Include replaced decisions.** If the history shows v1, v2, v3, each change is a decision: what failed, how they found out, what they changed, what the evidence was. "What didn't work" is asked in almost every project defense.

**Docs vs code.** When a doc claims a reason and the code shows a different one (a comment that gives the wrong reason for a cache, a figure that disagrees with the schema), write both and say which is right. These are exactly the spots a professor tests.

## 5. Prerequisite concepts

List the course topics the project uses, each with: a one-sentence plain definition, the proper term, where the project uses it (`file:line`), and one worked number from the project.

## 6. Contributions

From `git shortlog -sn`, `git log --format='%h %an %s'`, merged PRs and closed issues. One block per person, facts only. Mark the learner's own block; lessons start there.
