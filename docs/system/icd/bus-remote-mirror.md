# Bus: remote-mirror

## Purpose

While a phone is paired, `remote-control` mirrors dialogs to it and replaces the host's `select`,
`confirm`, `input` and `notify`. This bus records the terminal's own originals on the same ui object
so that a decision which must not be answered from a phone (weakening the security level, pairing
approval) can be put to the terminal alone. The row is key `pi-system.remote-control.mirror`,
carrier `ui`, cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps remote-mirror` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `remote-control` | |
| Consumer | `control-center`, `session-helpers`, `tool-firewall` | `?hide` |

## What crosses the interface

A property on the host's `ctx.ui` object, keyed by `Symbol.for("pi-system.remote-control.mirror")`,
defined non-enumerable and configurable. It exists only while the mirror is installed. The shape is
`UiOriginals` in `packages/extensions/src/remote-control/bridge.ts`.

```ts
{
  select: ExtensionUIContext["select"];
  confirm: ExtensionUIContext["confirm"];
  input: ExtensionUIContext["input"];
  notify: ExtensionUIContext["notify"];
}
```

Consumers use only `select`. They offer a two-option choice whose first option keeps things as they
are, and only the second option changes anything.

## Cardinality and absence

One provider. Absence is the normal state (no phone paired, or `remote-control` not loaded), and
the key is read from the ui object, not from `globalThis`. A consumer finding no property, or one
whose `select` is not a function, calls `ui.select` directly, which in that state is the
terminal's own dialog. `?hide` therefore means "no mirror to bypass".

## Versioning

Exact equality of the integer in `bus:remote-mirror@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

`remote-control` replaces a copy left by an earlier instance (for example before a reload) and
keeps the terminal functions that copy recorded. `removeMirror` restores the four functions and
deletes the property. A consumer treats a value that is not an object with a function `select` as
no mirror. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/remote-control-extension-smoke.ts`: dialogs are mirrored while shared and restored after.
- `tests/security-level-smoke.ts`: a weakening answered by a phone mirror does not count; only the
  terminal's answer does.
- `tests/control-center-smoke.ts`: the hub's weakening confirm uses the terminal's own select when a
  mirror is installed.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

`confirm`, `input` and `notify` are recorded but the three consumers use only `select`. The
property is in-process state on an object any extension can reach; it is not a boundary.
