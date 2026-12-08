# Bus: workflow-control

## Purpose

The workflow-control bus lets another module pause, resume, stop or skip a live workflow run in
this process. The human console uses it to hold a run that has needed too many distinct approvals,
so the hold stays with the operator. The row is key `pi-kit.workflow-control`, carrier `global`,
cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps workflow-control` and the manifests.
Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `subagent` | |
| Consumer | `human-console` | `?refuse` |

## What crosses the interface

An object with one function, assigned in `packages/extensions/third_party/subagent/control.ts`.

```ts
{ control(runId: string, action: string, origin?: unknown): { ok: boolean; message: string } }
// action: "pause" | "resume" | "stop" | "skip"; origin "safety" is kept, anything else reads as "operator"
```

An origin of `"safety"` means the run is held for the operator: the agent's own `workflow_control`
resume is refused, and only the operator's answer or `/workflows resume` lifts it. The human
console sends `"safety"` with a pause and `"operator"` with a resume.

## Cardinality and absence

One provider. The key is assigned at module load. With no provider `human-console` cannot pause a
run: its `controlWorkflowRun` returns `{ ok: false, message: "workflow run control is not
available in this session" }`, so the hold is not applied and the caller sees the refusal.

## Versioning

Exact equality of the integer in `bus:workflow-control@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

An unknown action, or a run id with no live run, returns `{ ok: false, message }` and changes
nothing. A provider function that throws is caught by `human-console`, which reports the error text
as `ok: false`. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/workflow-control-smoke.ts`: the control API, unknown actions and runs, idempotence.
- `tests/firewall-workflow-approvals-smoke.ts`: the console's run-scoped approvals, including that
  the agent's resume is refused after a safety pause.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.
- No test pins the absent-provider message.

## Not covered

Runs in another process are not reachable: the bus acts on this process's live runs only.
