# Modularity upgrade: work log

A resumable log. A fresh session continues from this file alone: read "Current state", then the
phase table, then "Next step".

## Ground rules

- Branch: `claude/awesome-cerf-a32n0j` (the dedicated upgrade branch; `main` is never touched).
- Node 24 is required (`engines`). Put a Node 24 binary directory first on `PATH` if the default `node` is older.
- Green means: `npm run verify`, `npm run test:typecheck`, `npm run test:lint`,
  `npm run test:security`, the golden profile test, and (from phase 8) `npm run conformance`.
  `node packages/core/check-all.ts --jobs=4` is the full suite and runs at phase boundaries.
- Every decision is an ADR in `docs/adr/`. Evidence for prior claims is in `VERIFIED_FINDINGS.md`.

## Plan

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Baseline, verified findings, metrics scripts, golden snapshots | done |
| 1 | Spikes (`SPIKES.md`) and debates (ADRs 0001-0008) | done |
| 2 | Ownership inversion: single-source manifest, generated artefacts, drift check | done |
| 3 | Taxonomy collapse and the single protection field | done |
| 4 | Declared buses, accessor, loadout checks, undeclared-access detector, memory tool names, `luna deps` | done |
| 5 | Shipped-profile `extends`, `/loadout` | done |
| 6 | Pylon: mount, unmount, mounts, promote, staging, red-team suite | done |
| 7 | Command naming, orphan decisions, doc merge, dead-code removal | done |
| 8 | Conformance suite (`npm run conformance`) | done |
| 9 | Document set (`docs/system/`), ICDs, operator manual, HTML diagrams | done |
| A/B | `eval/ab/` kit, comparison report | done (structural only; no agent run) |
| Review | Architecture and security reviews, `REVIEW.md`, `FINAL_REPORT.md` | done |
| 10 | Stretch: display-only callsigns | not started |

## Current state

Phases 0 to 3 are done.

- Baseline on `main` at `954e3ad`: `npm run verify` green in 9 s; the full suite
  (`node packages/core/check-all.ts --jobs=4`) is 237 of 240 in 450 s. The three failures occur on
  the untouched checkout in the cloud container and are not regressions: `smoke:firewall-delegation`
  and `smoke:user-packages` expect a refusal that uid 0 does not get, and `smoke:autonomy-cli`
  fails on a dated commit count. Treat exactly these three as the known baseline failures.
- `VERIFIED_FINDINGS.md`: every prior claim checked, with corrections.
- `metrics/baseline.json`: produced by `node scripts/upgrade-metrics/collect.ts --root . --out ...`.
  Headline numbers: adding a tool takes 7 manual steps and 5 hand-edited files (3 outside the
  module); 13 registries with 53 undeclared access sites; 4 taxonomies; 1 tool-name collision.
- Golden snapshot: `tests/fixtures/golden-profiles.json`, written by
  `node packages/core/golden-profiles.ts --write` on `main`'s profile machinery. The test is
  `npm run smoke:golden-profiles`. Never rewrite the snapshot: list an intentional difference, with
  its reason, in `tests/fixtures/golden-profiles.accepted.json`.
- `SPIKES.md`: mounted tools can be registered from the pylon's own factory (no shim needed);
  type stripping works for single-file erasable TypeScript; the firewall needs a small overlay for
  run-time risk; in-process mediation stops accidents, not attacks; a subprocess mount is feasible
  but partial and is deferred.

- Phase 2: a module's manifest is the single source. `registers.tools` holds `{ name, risk }`;
  `shared` and `tests` name the module's shared copies and test entry points; `profiles` is gone
  from manifests and from `sources.json`. `packages/core/generate.ts` writes the firewall's tool
  table (`policy-base.json` plus the manifests), its mirror and any missing test script;
  `gen-shared.ts` derives its copy list from the manifests; the changed-path check map plans a
  module's own tests. `npm run verify` fails on drift ("generated from manifests").
  `sync-manifest-profiles.ts`, the one step that wrote back into manifests, is deleted. The
  migration is `scripts/migrations/2026-12-single-source-manifests.ts`.
- Success measure, from `node scripts/upgrade-metrics/add-tool-dryrun.ts`: adding a tool takes
  3 hand edits (two inside the module, one profile line) and 2 commands, down from 5 hand-edited
  files with 3 outside the module. The golden profile test passes with no accepted difference.
- Full suite after phase 2: 238 of 241; the only failures are the three known baseline failures.

- Phase 3: `protection` (flags `locked`, `every-install`, `child`) is the one protection field.
  `packages/core/shared/protections.ts` is generated from it and replaces the four literal copies
  of the locked list, the two-member variant, the blank-profile list, `requiredProfileExtensions`
  in `distribution.json` and the `childGovernance` field. A profile that omits a locked module
  records why in its own `omits`. Manifest fields nothing read are gone (`tier`, `layer`,
  `platforms`, `pulls`, `provenance`, `enabledByDefault`, a null `homeRepo`, all of `runtime`
  except `nodeBuiltins`); a module's only classification is `category`, and the skill categories
  have one list (`packages/core/lib/skill-categories.ts`). The migration is
  `scripts/migrations/2026-12-protection-and-dead-fields.ts`.
- One intended difference in phase 3: generated protection lists follow the load order of the
  `balanced` profile. The blank profile therefore loads `protected-paths` before `tool-firewall`,
  as every shipped profile does, and the `--only` warning names them in that order. No shipped
  profile's resolved output changed (golden test: no accepted difference).
- Full suite after phase 3: 238 of 241, the three known baseline failures only.

- Phase 4: twelve buses are declared in `packages/core/buses.json`. Twenty-five manifests state
  `provides` and `consumes`; every key literal in module code went through the generated accessor
  `packages/core/shared/bus.ts` (`busKey`, `readBus`), and `verify` fails on a literal key, an
  undeclared use or a dead declaration. `verify`, the installer, the distribution contract and
  `luna deps --check <profile>` refuse a loadout with a required bus unprovided or a
  single-provider bus provided twice. The test harness sets `PI_KIT_BUS_CHECK=1`, under which the
  accessor throws on an undeclared use. `profileRequires` is gone (a required `bus:context@1`).
  `memory-local`'s tools are `local_memory_*` with warn-once aliases, and a tool name owned by two
  modules fails `verify` for the whole tree. The migration is
  `scripts/migrations/2026-12-declared-buses.ts`. `tests/bus-contract-smoke.ts` pins the checks.
- Accepted golden differences in phase 4: five, all the `local_memory_*` policy entries and the
  policy digest they change (`tests/fixtures/golden-profiles.accepted.json`).
- ADR 0003 carries an "Amendments made while implementing" section (accessor shape, the carrier
  column, the `context` and `remote-mirror` rows, where the loadout check runs).
- Full suite after phase 4: 239 of 242, the three known baseline failures only.

- Phase 5: `engagement`, `long-horizon` and `self-improving` are authored in
  `packages/kit/profile-sources/` as changes to `balanced` and flattened into the installed paths
  by `packages/core/generate.ts`; `verify` fails on drift. The order gate failed for all three
  (ADR 0008, amendments), so the authored form places modules after an anchor and reproduces the
  existing order exactly: the golden profile test shows no difference from inheritance.
  `/loadout` (session-helpers) and `luna loadout` render one screen from
  `packages/core/shared/loadout.ts`. `tests/loadout-smoke.ts` pins resolution, generation, the
  screen and both commands.

- Phase 6: the `pylon` module (experimental, in `self-improving` only) loads operator-approved
  single-file modules; `luna mount|mounts|unmount|promote` and `/mount` manage them;
  `mount_propose` stages agent-written code. Format, ledger and loader are one shared file,
  `packages/core/shared/mounts.ts`. The protections registry has one implementation
  (`packages/core/shared/protection-registry.ts`, six copies deleted), replaces an impostor and is
  sealed before mounted code runs. The firewall clamps a mounted tool to "ask" or stricter through
  the new `mounts` bus; the ledger is an operator-authority file; the shell commands
  `luna mount|promote` are ask rules. `tests/mount-smoke.ts` (7 checks) and
  `tests/mount-redteam-smoke.ts` (6 checks: protections, tools and shadowing, risk, children,
  hash, shell) pin it. `docs/mounts.md` is the operator page.
- Differences from the ADRs, recorded as amendments in ADR 0001 and ADR 0002: approved bytes live
  in the ledger record and load from memory (no copy directory); no `approval` field or `revoked`
  state; proposals never touch the ledger; the per-tool allow escape of ADR 0002 is not built
  (every mounted call asks; `docs/future-work.md`).
- "Wiring" of self-improvement and skill-forge is guidance only: `skill_synthesise` points the
  agent at `mount_propose` for code. `/improve` still proposes notes for `AGENTS.md` and nothing else.
- Accepted golden differences in phase 6: `pylon` in `self-improving`, the `mount_propose` policy
  entry and the policy digest (also changed by the `luna mount|promote` ask rule).

- Phase 7: the three colon commands are `engagement-status|actions|reload-policy` with warn-once
  aliases, and `verify` refuses a command name outside the grammar unless it is a deprecated alias
  (`packages/core/lib/command-contract.ts`, `tests/command-contract-smoke.ts`,
  `tests/governance-smoke.ts`). `mcp-router` lost its no-op hook. `docs/WRITING_EXTENSIONS.md` and
  `docs/MODULARITY.md` are merged into `docs/building-extensions.md` with their stale claims
  removed. `packages/core/lib/deps.ts` (a preflight nothing ran) is deleted. `luna unmount`,
  `luna mount` and `/mount approve|remove` leave a refused ledger untouched instead of throwing.
- Phase 8: `packages/core/conformance.ts` (`npm run conformance`, run last by `verify`) loads all
  54 modules alone as parent and child, and the five profiles whole. First run findings: none in
  module code; two conditional surfaces are listed in `EXEMPT` (herdr's hooks, subagent's
  `StructuredOutput`). It adds about 45 seconds to `verify`.
- Phase 9: `docs/system/` (system description, operator manual, 17 interface documents and a
  template, four HTML diagrams with inline SVG). Every module README carries an "Interface" block
  generated from its manifest; the README exception list in `verify` is gone.
  `tests/conformance-smoke.ts` fails when a bus has no interface document or a diagram misses a
  bus or profile.

- A/B kit: `eval/ab/` (`run.sh <ref> [repetitions]`, ten tasks, checks with a self-test, an
  operator scoring sheet, `compare.ts`). Run on `main` and on this branch without a model:
  `docs/upgrade/metrics/comparison.md` and `comparison.json` hold the structural metrics and are
  labelled preliminary. No agent task has been run. `verify` takes about 62 seconds against 13
  before, the cost of the conformance suite.

## Decisions

| ADR | Decision |
| --- | --- |
| 0001 | A mounted module is trusted code. Controls: ledger, approved bytes are what load, single file, declared tools only, no propagation to children, staging for agent-authored code. |
| 0002 | Mounted tools default to `ask` through a stricter-only overlay. One operator-only approval per tool, pinned to the hash, in the firewall's existing approvals store. |
| 0003 | Buses declared as `bus:<name>@<n>` strings with a per-consumer absence suffix; one table in `packages/core/buses.json`; generated accessor; loadout refusal; development-time detector. |
| 0004 | `protection` is a set of independent flags (`locked`, `every-install`, `child`); a profile that omits a locked module says why in its own file. |
| 0005 | Commands are lower-case words joined by hyphens; three colon commands renamed with aliases; new single-module commands take the action as an argument. |
| 0006 | Backend-prefixed memory tool names, several stores may load, no exclusive slot; `memory-local`'s tools renamed with aliases; duplicate tool names fail verify. |
| 0007 | The four modules outside every profile keep their ids; `mcp-router` becomes a documented interface; an outbound adapter is future work. |
| 0008 | `balanced` is the only parent; only `include` is inherited; authored files are flattened into the installed paths; an order change needs the order gate. |

The debate transcripts are not kept in the repository; each ADR records the options, the judge's
scores and where the final call differs.

## Open issues

- `docs/upgrade/*.md` and `docs/adr/*.md` are not in the mkdocs nav (the nav check only notes
  this); `docs/system/` is.
- The manifest field `homeRepo` has no reader (it records a third-party module's upstream and is
  written by `packages/core/extract-extension.ts`). `entry` is only checked for existence.
- `python -m mkdocs build --strict` could not be run in the container used for this work (mkdocs
  is not installed); `npm run docs:check` passes.

## Next step

Nothing is in progress. The independent reviews are recorded in `docs/upgrade/REVIEW.md` with what
was fixed and what was deferred, and `docs/upgrade/FINAL_REPORT.md` closes the work. Optional
phase 10 (display-only callsigns) was not started. The deferred items are in `docs/future-work.md`.
