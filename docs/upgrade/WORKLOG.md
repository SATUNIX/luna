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
| 1 | Spikes (`SPIKES.md`) and debates (ADRs 0001-0008) | spikes done, debates next |
| 2 | Ownership inversion: single-source manifest, generated artefacts, drift check | pending |
| 3 | Taxonomy collapse and the single protection field | pending |
| 4 | Declared buses, accessor, loadout checks, undeclared-access detector, memory slot, `luna deps` | pending |
| 5 | Shipped-profile `extends`, `/loadout` | pending |
| 6 | Pylon: mount, unmount, mounts, promote, staging, red-team suite | pending |
| 7 | Command naming, orphan decisions, doc merge, dead-code removal | pending |
| 8 | Conformance suite (`npm run conformance`) | pending |
| 9 | Document set (`docs/system/`), ICDs, operator manual, HTML diagrams | pending |
| A/B | `eval/ab/` kit, comparison report | pending |
| Review | Architecture and security reviews, `REVIEW.md`, `FINAL_REPORT.md` | pending |
| 10 | Stretch: display-only callsigns | pending (only if all above is green) |

## Current state

Phase 0 is done and the six spikes are recorded.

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

## Decisions

None yet (the debates produce ADRs 0001 to 0008).

## Open issues

- `docs/upgrade/*.md` are not in the mkdocs nav (the nav check only notes this). Decide in phase 9
  whether the upgrade notes join the site or stay repository-only.

## Next step

Run the eight debates (brief section 5b), write the ADRs under `docs/adr/`, then start phase 2.
