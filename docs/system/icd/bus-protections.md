# Bus: protections

## Purpose

The protections bus is the set of names of the protection modules that have installed their hooks
in this process. A launcher uses it to check that a child will load everything its parent loaded,
and the mount adaptor freezes it before running any mounted code. The row is key
`pi-kit.protections`, carrier `global`, cardinality `multi`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps protections` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider (each calls `registerProtection`) | `delegation-guard`, `effort`, `engagement-governance`, `secret-guard`, `tool-firewall`, `protected-paths` | |
| Consumer | `pylon` | none (required) |
| Consumer | `control-center` | `?hide` |

`delegation-guard` also reads the set internally to compute `requiredForChild`.

## What crosses the interface

A `Set<string>` subclass with a `list()` method, from `packages/core/shared/protection-registry.ts`.
After `sealProtections()` it is a frozen view in a non-writable, non-configurable property.

```ts
// before sealing: a real Set of names, plus a non-enumerable list(): string[] (sorted)
// after sealing (pylon, before it runs mounted code):
{ sealed: true, size: number, has(name: unknown): boolean, list(): string[],
  add(): never, delete(): never, clear(): never, [Symbol.iterator](): Iterator<string> }
```

## Cardinality and absence

Several providers contribute to one set. `pylon` requires the bus, so a loadout with `pylon` and no
protection module is refused. `control-center` shows no protections when the set is absent.
`delegation-guard`, with no set, requires only itself and `effort` of a child.

## Versioning

Exact equality of the integer in `bus:protections@1`; a breaking change adds a row at the next
integer.

## Failure behaviour

`registerProtection` never throws: a value that is not a real `Set` (checked with the intrinsic,
not its methods) is replaced, not adopted. After sealing the property cannot be reassigned, so a
late `registerProtection` fails silently inside its own try/catch and the name is not added.
`delegation-guard` reads the set with a shape guard and treats a non-iterable one as an error.

## Checks

- `tests/protections-registry-smoke.ts`: registration, impostor values and sealing.
- `tests/mount-redteam-smoke.ts`: mounted code cannot alter the sealed registry.
- `tests/delegation-guard-smoke.ts`, `tests/subagent-roles-isolation-smoke.ts`: child requirements.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

Code that runs before the first protection registers can pre-fill a real `Set`; Luna loads its
protections first in every shipped profile, and no check in this document pins that order. The registry is a consistency check between modules, not a
boundary against code in the process.
