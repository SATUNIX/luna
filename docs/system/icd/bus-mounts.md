# Bus: mounts

## Purpose

The mounts bus tells the rest of the process which registered tool names belong to a mounted
module (code the operator approved but the kit did not ship). The firewall uses it so that no
mounted tool is treated more loosely than a tool its policy does not name: where the policy's
default for unknown tools is `allow`, a mounted tool's default becomes `ask`. The row is key
`pi-kit.mounts`, carrier `global`, cardinality `exclusive`, `allowOpen` true. The mount format
itself is in [mount](mount.md).

## Parties

The live list comes from `node packages/core/luna.ts deps mounts` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `pylon` | |
| Consumer | `tool-firewall` | `?open` |
| Consumer | `session-helpers` | `?hide` |

## What crosses the interface

A frozen object defined non-writable on `globalThis` by `pylon`
(`packages/extensions/src/pylon/index.ts`).

```ts
interface MountsRegistry {
  version: 1;
  has(toolName: string): boolean;   // true for a registered name of the form <id>__<tool>
  list(): string[];                 // ids of the mounts loaded in this session, sorted
}
```

## Cardinality and absence

One provider. `pylon` returns without registering anything in a child session
(`PI_KIT_INTERNAL_CHILD=1`), so the key is absent in children as well as when `pylon` is not loaded.

| Consumer | When the bus is absent |
|---|---|
| `tool-firewall` (`?open`) | `isMountedTool` returns false: the policy's unknown-tool default applies unchanged, which is correct because nothing is mounted. |
| `session-helpers` (`?hide`) | `/loadout` prints no "Mounted modules" line. |

`?open` is allowed here because a mount can only exist while `pylon` is loaded, and `pylon` is the
module that publishes the registry.

## Versioning

Exact equality of the integer in `bus:mounts@1`. A breaking change adds a row at the next integer.

## Failure behaviour

The firewall requires an object with a function `has`; any other value reads as "not mounted". A
`has` that throws reads as mounted (the stricter answer). `session-helpers` requires a function
`list` and shows no line otherwise. The property is defined with `writable: false`, so a later
assignment does not replace it; it is `configurable`, so code in the process could still redefine
it. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/mount-smoke.ts`: the registry `pylon` publishes (`has` is true for a mounted tool name and
  false for `bash`).
- `tests/mount-redteam-smoke.ts`: a mounted tool asks a person even where unknown tools are allowed.
- Nothing pins the `/loadout` "Mounted modules" line, or the firewall's reading with the bus absent.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

The bus names mounted tools; it does not contain them. A mounted module runs with full host
privileges and is not sandboxed (see [mount](mount.md)).
