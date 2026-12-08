# Modularity upgrade: work log

A resumable log. A fresh session continues from this file alone: read "Current state", then the
phase table, then "Next step".

## Ground rules

- Branch: `claude/awesome-cerf-a32n0j` (the dedicated upgrade branch; `main` is never touched).
- Node 24 is required (`engines`). In the cloud container use `export PATH=/opt/node24/bin:$PATH`.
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
| 3 | Taxonomy collapse and the single protection field | pending |
| 4 | Declared buses, accessor, loadout checks, undeclared-access detector, memory tool names, `luna deps` | pending |
| 5 | Shipped-profile `extends`, `/loadout` | pending |
| 6 | Pylon: mount, unmount, mounts, promote, staging, red-team suite | pending |
| 7 | Command naming, orphan decisions, doc merge, dead-code removal | pending |
| 8 | Conformance suite (`npm run conformance`) | pending |
| 9 | Document set (`docs/system/`), ICDs, operator manual, HTML diagrams | pending |
| A/B | `eval/ab/` kit, comparison report | pending |
| Review | Architecture and security reviews, `REVIEW.md`, `FINAL_REPORT.md` | pending |
| 10 | Stretch: display-only callsigns | pending (only if all above is green) |

## Current state

Phases 0, 1 and 2 are done.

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

- `docs/upgrade/*.md` are not in the mkdocs nav (the nav check only notes this). Decide in phase 9
  whether the upgrade notes join the site or stay repository-only.

## Next step

Phase 3: add the `protection` field (ADR 0004) and generate every protection list from it; delete
the manifest fields nothing reads (`tier`, `layer`, `platforms`, `pulls`, `provenance`,
`enabledByDefault`, the unread keys of `runtime`); keep `category` as the one module classification
and give the skill categories one list. Commit the migration script with the change.
