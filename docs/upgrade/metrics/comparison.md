# Before and after: comparison

Status: **preliminary: structural metrics only; no agent task was run**.

Before: `main` at `954e3ad6fb9d`. After: `claude/awesome-cerf-a32n0j` at `d2948a4a3233`.
Both were measured by the same scripts (`scripts/upgrade-metrics/collect.ts`, `eval/ab/`) on the same machine, one after the other;
`environment.json` in each result directory records the machine, the tool versions and the model. `eval/ab/README.md` states how to
repeat the run and what makes it fair.

## Structural metrics

Counted from files by `scripts/upgrade-metrics/collect.ts`; each metric's `how` field in `structural.json` says what was counted.

| Metric | Before | After | Change | Reading |
|---|---|---|---|---|
| Hand edits to add a tool to a new module | 5 | 3 | -2 | better |
| Hand-edited files outside the module, same task | 3 | 1 | -2 | better |
| Commands run, same task | 2 | 2 | 0 |  |
| Manifest fields | 20 | 16 | -4 | better |
| Manifest fields that drive nothing | 4 | 0 | -4 | better |
| Classification vocabularies | 4 | 2 | -2 | better |
| Modules missing a classification | 4 | 0 | -4 | better |
| Shared registries reached by a key written in module code | 13 | 11 | -2 | better |
| Places module code names a shared-registry key | 53 | 21 | -32 | better |
| Of those, not covered by a declaration | 53 | 8 | -45 | better |
| Documentation claims that contradict the code | 1 | 0 | -1 | better |
| Commands | 50 | 55 | +5 |  |
| Tools | 39 | 44 | +5 |  |
| Modules | 53 | 54 | +1 |  |
| Lines of module code | 53397 | 53622 | +225 |  |
| npm run verify, milliseconds | 13194 | 62082 | +48888 | worse |
| pi start with the balanced profile, milliseconds | 4320 | 2885 | -1435 | better |
| Profile install (balanced), milliseconds | 418 | 379 | -39 | better |

Each timing is the median of three runs in one session on a shared machine; read it as an order of magnitude, and repeat the run before relying on a small difference.

## Agent tasks

No agent task was run for this comparison: `AB_MODEL` was not set. The checks were self-tested (each fails on an untouched copy). Run `eval/ab/run.sh <ref> <repetitions>` with a model to fill this table.

| Task | Before: passes / attempts | After: passes / attempts | Before: median seconds | After: median seconds | Before: median tool calls | After: median tool calls |
|---|---|---|---|---|---|---|
| add-tool | not-run | not-run | n/a | n/a | n/a | n/a |
| add-command | not-run | not-run | n/a | n/a | n/a | n/a |
| drop-from-profile | not-run | not-run | n/a | n/a | n/a | n/a |
| change-risk | not-run | not-run | n/a | n/a | n/a | n/a |
| fix-undeclared-tool | not-run | not-run | n/a | n/a | n/a | n/a |
| who-needs-effort | not-run | not-run | n/a | n/a | n/a | n/a |
| profile-difference | not-run | not-run | n/a | n/a | n/a | n/a |
| remove-module | not-run | not-run | n/a | n/a | n/a | n/a |
| optional-consumer | not-run | not-run | n/a | n/a | n/a | n/a |
| write-mount | not-applicable | not-run | n/a | n/a | n/a | n/a |
