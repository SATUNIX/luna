# Bus: controls

## Purpose

The controls bus is a registry of rows for the control centre's hub: an owning module registers one
control, and both the hub row and the typed command call the same functions. The row is key
`pi-kit.controls`, carrier `global`, cardinality `multi`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps controls` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider (creates the registry; the only writer) | `control-center` | |
| Consumer | none declared | |

No manifest consumes `bus:controls@1`. The `multi` cardinality and the comment in
`packages/extensions/src/control-center/controls.ts` ("an extension that loads first creates it,
the others add to it") describe the intended pattern; as the code stands `control-center` is the
only module that creates, registers into and lists the registry.

## What crosses the interface

`KitControls`, with the row type `KitControl`, in `packages/extensions/src/control-center/controls.ts`.

```ts
interface KitControls {
  register(control: KitControl): () => void;   // returns an unregister function; a later register of one id replaces the earlier
  list(): KitControl[];
  snapshot(): Record<string, string>;          // id -> current value, for controls whose value() returns a string
}
// KitControl: { id, group: "levels" | "work" | "session" | "connect" | "system" | "lab", label, legacy,
//   description?, available?(ctx), value?(), values?(), set?(value, ctx), rows?(ctx), run?(ctx, input?),
//   input?, risk?: "none" | "weakening" | "external" | "destructive", changesSession?, onChange?(listener) }
```

## Cardinality and absence

`multi`: several modules may add rows to the one registry. `getOrCreateControls` returns the
registry already on the key when it passes the shape check (`register`, `list` and `snapshot` are
functions) and otherwise creates one and replaces it. With no registry, `getControls` returns
undefined and the hub falls back to its built-in row table for every control.

## Versioning

Exact equality of the integer in `bus:controls@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

A control whose `value()` throws is skipped by `snapshot()`, so a broken control does not break the
hub. `unregister` removes a control only if it is still the one that registration added.

## Checks

- `tests/control-center-smoke.ts`: register, list, snapshot and unregister.
- `tests/bus-contract-smoke.ts` asserts every bus has a provider in the shipped tree, and
  `packages/core/verify.ts` checks declarations.
- Nothing pins a second module registering a row, because no module does.

## Not covered

`risk: "weakening"` is a label the hub acts on; the registry does not enforce it.
