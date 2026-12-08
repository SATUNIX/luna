# Bus: effort

## Purpose

The effort bus lets the effort module publish the tier in force, its delegation budgets and the
one decision policy (`strategy`), so that launchers and advisers read one source instead of each
keeping their own. The row is `packages/core/buses.json`: key `pi-kit.effort`, carrier `global`,
cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps effort` and the manifests under
`packages/extensions/*/*/extension.json`. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `effort` | |
| Consumer | `delegation-guard` | `?refuse` |
| Consumer | `subagent` | `?refuse` |
| Consumer | `control-center`, `custom-footer`, `dual-review`, `orchestrator`, `progress-guard`, `recovery-orchestrator`, `tool-firewall`, `verify-gate` | `?hide` |

## What crosses the interface

An object under `globalThis[Symbol.for("pi-kit.effort")]`, the `EffortRegistry` in
`packages/extensions/src/effort/index.ts`. Consumers read only the members they use, each behind a
type guard.

```ts
interface EffortRegistry {
  version: 1;
  snapshot(): EffortSnapshot;   // tier, code, label, source, pinned, cap, limits, usage, ledger, pendingTier, warnings, healthy
  standing(): StandingSnapshot; // ultracode standing mode: on, preauthorised, budget, wakeChain
  reserve(input: ReserveInput): Reservation;   // { ok: true, id, childTier, env, attach, settle } | { ok: false, code, reason }
  reserveWorkflow(input, options?): Promise<Extract<Reservation, { ok: true }>>;
  openRunScope(runId: string, options?: { planned?: number }): RunScope;
  chargeRunScope(runId: string, runToken: string, planned: number): { ok: true } | { ok: false; code: string; reason: string };
  expandDepth(): number | null;
  recoveryEligible(role: string, readOnly?: boolean): boolean;
  setRecoveryActive(active: boolean, reason?: string): void;
  strategy: { report(signal: Signal): Decision | null; config(): StrategyConfig };
  onChange(listener: () => void): () => void;
}
```

## Cardinality and absence

One provider. The provider assigns the registry at module load and again on `session_start`, and
removes it on `session_shutdown` only when the value there is still its own.

| Consumer | When the bus is absent |
|---|---|
| `delegation-guard` (`?refuse`) | `prepareChild` returns `{ ok: false, code: "no-effort" }` for every launch kind except `mandatory`, which proceeds unbudgeted. |
| `subagent` (`?refuse`) | A script or plan workflow run is refused with "workflow runs need the effort extension"; a run launched by the user is not budgeted by this bus. |
| `tool-firewall` (`?hide`) | Ultracode pre-authorisation reads as false, so a `workflow` call asks as usual. |
| `custom-footer`, `control-center` (`?hide`) | No effort value is shown. |
| `orchestrator`, `progress-guard`, `recovery-orchestrator`, `verify-gate`, `dual-review` (`?hide`) | `strategy.report` is not reached (optional chaining), so no advice is delivered; recovery's `setRecoveryActive` call is skipped. |

## Versioning

Exact equality of the integer in `bus:effort@1`. A breaking change adds a row at version 2 in
`packages/core/buses.json`; a manifest naming another version is reported by verify
(`declarationProblems` in `packages/core/lib/buses.ts`).

## Failure behaviour

Consumers check the shape before use and treat a value that is not an object, or lacks the
function they need, as absent (`workflowPreauthorised` in the firewall, `effortRegistry` in
`packages/extensions/third_party/subagent/wf-engine.ts`). A registry call that throws is caught by
the firewall's reader and read as "not pre-authorised". A second provider in one loadout is
refused by `loadoutProblems`; if two were loaded anyway, the later assignment replaces the earlier
one.

## Checks

- `tests/bus-contract-smoke.ts`: declarations, loadouts, the accessor, and that every shipped
  profile is a complete loadout.
- `packages/core/verify.ts`: declarations and source agree; every shipped profile's loadout.
- `tests/delegation-guard-smoke.ts`, `tests/effort-standing-smoke.ts`,
  `tests/workflow-strategy-smoke.ts`, `tests/verify-failclosed-smoke.ts`,
  `tests/progress-guard-agsix-smoke.ts`, `tests/dual-review-smoke.ts`: the registry in use.
- Nothing pins each `?hide` consumer's absent-provider behaviour one by one.

## Not covered

The shape is checked by consumers, not by the bus. Drift of the registry within version 1 is caught
only by the tests above. The accessor is a contract that catches accidents, not a security
boundary: code in the process can write the same key.
