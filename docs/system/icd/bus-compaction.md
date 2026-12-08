# Bus: compaction

## Purpose

The compaction bus publishes the token count at which the first automatic compaction will happen
and, when compaction is off or cannot work, why. It exists so the footer and control centre can
show a threshold that session-helpers computed from pi's settings and the model's window. The row is
key `pi-kit.compaction`, carrier `global`, cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps compaction` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `session-helpers` | |
| Consumer | `control-center`, `custom-footer` | `?hide` |

## What crosses the interface

`PublishedCompaction` in `packages/extensions/src/session-helpers/compaction-state.ts`.

```ts
{
  enabled: boolean | null;          // null before the first session_start, or when it cannot be determined
  thresholdTokens: number | null;   // the earlier of pi's own trigger and the kit trigger; null when unknown or off
  reason: string | null;            // why compaction is off or cannot work; null when healthy
}
```

## Cardinality and absence

One provider. When the bus is absent both consumers show no compaction value: `control-center`
requires `enabled` to be a boolean, and `custom-footer` returns no view otherwise. An `enabled`
of `null` is also shown as nothing.

## Versioning

Exact equality of the integer in `bus:compaction@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

A consumer that finds a non-object, or `enabled` neither true nor false, shows nothing. The
provider derives the value from settings files it parses itself; an unparseable settings file is
recorded in the state's `notes`, not thrown. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/compaction-state-smoke.ts`: how the state and the published value are computed.
- `tests/status-bar-smoke.ts`: the footer reads the registry.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.
- Nothing pins `control-center`'s absent-bus output on its own.

## Not covered

The published value is a summary. The full state (`CompactionState`: source, reserve, keep-recent,
window, kit trigger) is not on the bus.
