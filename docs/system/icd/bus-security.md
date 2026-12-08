# Bus: security

## Purpose

The security bus publishes a frozen snapshot of the security level in force, so the footer and the
control centre can show what the tool firewall is enforcing without holding any authority over it.
The row is key `pi-kit.security`, carrier `global`, cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps security` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `tool-firewall` | |
| Consumer | `control-center`, `custom-footer` | `?hide` |

## What crosses the interface

A frozen object with one method, `snapshot()`, from `packages/extensions/src/tool-firewall/security-level.ts`.
The snapshot and its `floors` and `warnings` lists are frozen too. The registry has no mutator.

```ts
{ snapshot(): Readonly<{
    requested: "off" | "balanced" | "guarded" | "strict";
    effective: "off" | "balanced" | "guarded" | "strict";
    source: "operator" | "profile";
    revision: number;
    floors: readonly { level: string; reason: string }[];
    pinnedBy?: string;                // "PI_KIT_SECURITY_LEVEL" when the environment pins a stronger level
    unavailable: readonly string[];
    warnings: readonly string[];
}> }
```

## Cardinality and absence

One provider. The provider assigns the registry at module load and on a later start, and removes it
on `session_shutdown` if the key still holds its own value.

| Consumer | When the bus is absent |
|---|---|
| `control-center` | The hub shows "not enforced (tool-firewall not loaded)" in place of a level. |
| `custom-footer` | `readSecurity` returns no view, so the footer shows no security level. |

Both are display only; neither enforces anything with this value.

## Versioning

Exact equality of the integer in `bus:security@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

Consumers require `snapshot` to be a function and `requested` and `effective` to be strings;
otherwise they show nothing (`custom-footer`) or the "not enforced" text (`control-center`). A
`snapshot()` that throws is caught. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/security-level-smoke.ts`: the level, its floors, and that the snapshot is frozen.
- `tests/control-center-smoke.ts`: the hub shows the "not enforced" text without the registry.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.
- No test loads `custom-footer` with the bus absent and asserts the footer's output.

## Not covered

The snapshot reports the level; it does not grant or change one. The level is changed only through
the firewall's own command and config file (`docs/security-level.md`).
