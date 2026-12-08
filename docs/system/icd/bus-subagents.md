# Bus: subagents

## Purpose

The subagents bus publishes counts of child sessions and workflow runs, so the footer and control
centre can show how many are running and how many have failed without reading the subagent
module's files. The row is key `pi-kit.subagents`, carrier `global`, cardinality `exclusive`,
`allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps subagents` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `subagent` | |
| Consumer | `control-center`, `custom-footer` | `?hide` |

## What crosses the interface

An object with one function, assigned in `packages/extensions/third_party/subagent/live.ts` when
that file is loaded.

```ts
{ snapshot(): { live: number; finished: number; failures: number; workflows: number } }
```

`live` is children running at the time of the call; `finished` and `failures` count children settled since this
process started; `workflows` is the number of active workflow runs in the run registry.

## Cardinality and absence

One provider. The key is assigned at module load and is not removed on shutdown. With no provider
`control-center` shows no agent count (it needs `snapshot()` to return an object whose `live` is a
number) and `custom-footer`'s `readAgents` returns no view.

## Versioning

Exact equality of the integer in `bus:subagents@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

A consumer that finds a non-object, a missing `snapshot`, or a `snapshot()` that throws shows
nothing. `custom-footer` subtracts the failure count it saw at the start of a request, floored at
zero. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/workflow-telemetry-smoke.ts`: reads the key and checks what the snapshot reports.
- `tests/status-bar-smoke.ts`: the footer reads the registry.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

The counts are per process. A child session has its own counts; nothing aggregates them across
processes.
