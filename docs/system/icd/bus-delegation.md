# Bus: delegation

## Purpose

The delegation bus is how a launcher gets a child session started with the protections its parent
has and an effort reservation. `delegation-guard` publishes `prepareChild` and `requiredForChild`;
launchers call them instead of building a child command line themselves. The row is key
`pi-kit.delegation`, carrier `global`, cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps delegation` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `delegation-guard` | |
| Consumer | `conductor`, `dual-review`, `subagent`, `verify-gate` | `?refuse` |
| Consumer | `control-center` | `?hide` |

## What crosses the interface

`DelegationRegistry` in `packages/extensions/src/delegation-guard/index.ts`.

```ts
interface DelegationRegistry {
  version: 1;
  prepareChild(request: ChildRequest): Prepared;
  requiredForChild(): string[];   // protection names the child must load
}
type Prepared =
  | { ok: true; args: string[]; env: Record<string, string | undefined>; loaded: string[]; required: string[];
      slot: { id: string | null; attach(pid: number | undefined): void; settle(outcome: string): void };
      childTier: string; tools?: string[] }
  | { ok: false; code: string; reason: string };
// ChildRequest: { cwd, kind: "discretionary" | "recovery" | "mandatory" | "user" | "workflow", role,
//   scout?, readOnly?, readOnlyTools?, requestedTier?, extraExtensions?, needsSubagent?, baseEnv?,
//   isolation?: "isolated" | "ambient", runId?, runToken? }
```

## Cardinality and absence

One provider. Every required consumer carries `?refuse`: with no provider the launch fails and no
child starts.

| Consumer | When the bus is absent |
|---|---|
| `subagent` | `prepareChildLaunch` returns `{ ok: false, code: "no-guard" }`. |
| `conductor` | The specialist is "not started: the delegation-guard extension is not loaded"; the validator in `conductor/validate/validator.ts` returns code 1 with the same reason. |
| `dual-review`, `verify-gate` | The reviewer is not started, with a reason naming delegation-guard. |
| `control-center` (`?hide`) | No delegation value is shown. |

## Versioning

Exact equality of the integer in `bus:delegation@1`; a breaking change adds a row at the next
integer (`packages/core/lib/buses.ts`).

## Failure behaviour

`prepareChild` refuses rather than weakening a child: `no-effort` when the effort bus is absent
(except for `mandatory` launches), `governance-missing` when a required protection cannot be
located. A child that cannot enforce its parent's boundary exits with status 78 and refuses every
tool call (`delegation-guard`'s `session_start` and `tool_call` hooks, driven by
`PI_KIT_CHILD_REQUIRE`). A second provider is refused by `loadoutProblems`; at run time the later
assignment wins, and shutdown removes the key only if it still holds this module's registry.

## Checks

- `tests/delegation-guard-smoke.ts`: the guard and its refusals.
- `tests/dual-review-smoke.ts`, `tests/conductor-recursion-smoke.ts`,
  `tests/conductor-validator-smoke.ts`, `tests/workflow-structured-smoke.ts`: launchers using it.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

The value is not checked by the bus, and a module that writes the key directly is not detected
(the accessor catches accidents only). `isolation: "ambient"` children load the operator's own
extensions, so the parent cannot list what they load; the child's own guard checks it.
