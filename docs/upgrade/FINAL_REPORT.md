# Modularity upgrade: final report

Branch `claude/awesome-cerf-a32n0j`; `main` is untouched and no pull request was opened. The plan
and its phase log are in `WORKLOG.md`, the decisions in `docs/adr/0001` to `0008`, the independent
review in `REVIEW.md`.

## What was built

- **One source per module.** `extension.json` is the only hand-written description of a module.
  `npm run catalog` generates from it the firewall policy entries for its tools, the protection
  lists, the interface block in its README, the reference pages and the missing test scripts.
  Four manifest fields that drove nothing were deleted, the four classification vocabularies
  became two, and one `protection` field replaced three separate lists.
- **Declared buses.** The thirteen shared registries are rows in `packages/core/buses.json`. A
  module names what it provides and consumes, and what it does when a provider is absent.
  `verify`, the installer and `luna deps --check` refuse a loadout with a missing or doubled
  provider and name the fix.
- **Profiles that extend `balanced`.** Three shipped profiles are authored as differences and
  written flat to the paths installs already use. `/loadout` and `luna loadout` show the active
  profile, its parent, the differences, overrides and mounts on one screen.
- **Mounts.** The experimental `pylon` module loads single-file tool modules whose exact bytes the
  operator approved (`luna mount`, `/mount`). Agent-written code is staged, shown and approved
  before it runs; any change needs approval again; mounted tools ask on every call and never
  reach child sessions; `luna promote` turns a mount into a kit module.
- **Conformance suite.** `npm run conformance`, run at the end of `verify`, loads every module
  alone as parent and child and every shipped profile whole, and fails when what registers differs
  from the manifest.
- **Clean-up.** Three colon commands renamed with aliases that warn once, the memory tools renamed
  with aliases, a dead hook and a dead library removed, two overlapping author guides merged.
- **Document set.** `docs/system/`: system description, operator manual, an interface document
  for each bus and for the manifest, profile, mount and MCP interfaces, and four diagrams as
  self-contained HTML with inline SVG.
- **A/B kit.** `eval/ab/`: ten tasks with mechanical checks, a runner for any git ref, a
  comparison script and an operator score sheet.

## The mount trust model, as enforced

A mounted module is trusted code running with full host privileges, and every surface that shows
one says so. Nothing implies containment. What is enforced and tested (`tests/mount-smoke.ts`,
`tests/mount-redteam-smoke.ts`): only approved bytes load; a changed file loads nothing until
approved again; tools are namespaced and cannot shadow; every call asks, with no approval that
outlasts the call; children get nothing; agent-written code waits for the operator; review refuses
hidden characters and imports of other files. What is not enforced, stated in `docs/mounts.md`:
what approved code does; other files it loads while running; and approval against a program the
agent is allowed to run.

## Measured, before and after

Preliminary and structural only: no agent task was run, because no model was available to the
session that did the work. Full table: `metrics/comparison.md`.

| Metric | Before | After |
|---|---|---|
| Hand edits to add a tool to a new module | 5 | 3 |
| Hand-edited files outside the module, same task | 3 | 1 |
| Manifest fields | 20 | 16 |
| Manifest fields that drive nothing | 4 | 0 |
| Classification vocabularies | 4 | 2 |
| Places module code names a shared-registry key | 53 | 21 |
| Of those, not covered by a declaration | 53 | 8 |
| Documentation claims that contradict the code | 1 | 0 |
| `npm run verify`, seconds | 13 | 62 |

The cost is real: `verify` is about 49 seconds slower, all of it the conformance suite, and the
tree gained one module, five tools and five commands.

## Where the result differs from the decisions

Each ADR has an "Amendments made while implementing" section. The ones that matter:

- ADR 0001: approved bytes live in the ledger record and load from memory, not from a directory of
  copies. The "one file" control is enforced only in part; the first implementation overclaimed
  it, the review caught that, and the claim is withdrawn.
- ADR 0002: the per-tool allow level for mounted tools is not built. Every call asks.
- ADR 0003: the accessor returns a key and checks the declaration instead of wrapping each
  registry; absence behaviour is declared but not centrally tested.
- ADR 0007: `mcp-router` stays a documented stub; an outbound MCP adapter is future work.

## Known limits

- **No agent A/B run.** The comparison is the session's own first pass. To run it properly:
  `AB_MODEL=<model> eval/ab/run.sh main 3`, the same for the branch, then
  `node eval/ab/compare.ts`; `eval/ab/README.md` gives the fairness rules and
  `eval/ab/OPERATOR_SCORESHEET.md` the human half.
- **Three tests fail in the container used, and fail the same way on `main`:**
  `smoke:autonomy-cli`, `smoke:firewall-delegation`, `smoke:user-packages`. The other 243 of 246
  checks in `check:all` pass.
- **`python -m mkdocs build --strict` was not run** (mkdocs was not installed).
  `npm run docs:check` passes. `docs/upgrade/` and `docs/adr/` are not in the site navigation.
- **Review findings left open**, each in `docs/future-work.md`: no central check of absence
  behaviour and other conformance gaps; four hand-kept lists of delegation tools; the one-party
  `controls` bus; untyped bus payloads; two inheritance grammars.
- **Manifest fields with weak drivers:** `homeRepo` has no reader and `entry` is only checked for
  existence.
- **Optional phase 10 (display-only callsigns) was not started.**
