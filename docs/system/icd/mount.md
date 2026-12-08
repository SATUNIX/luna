# Mount

## Purpose

A mount is one source file the operator approved byte for byte, loaded by the `pylon` module so it
can add tools to a session. This ICD states the file format, the facade a mount receives, the
ledger that records approvals, and the staging directory where the agent's proposals wait. The
operator's procedures are in [Mounts](../../mounts.md); the decision behind the design is
[ADR 0001](../../adr/0001-mount-trust-model.md).

**A mount runs with full host privileges and is not sandboxed.** It runs inside pi's own process
with everything pi can reach: files, network, processes and credentials. The facade below limits
what a mount may add to the session; it does not contain what the mount's code can do. Approval is
a decision to trust the author.

## Parties

| Role | Party |
|---|---|
| Author | The operator, or the agent through the `mount_propose` tool. |
| Approver | A person: `luna mount <path>` at a terminal (`packages/core/lib/mount-cli.ts`) or `/mount approve` in an interactive session. |
| Loader | `pylon` (`packages/extensions/src/pylon/index.ts`), which loads each ledger record at session start. |
| Shared code | `packages/core/shared/mounts.ts`, carried by `pylon` as a generated copy and imported directly by `mount-cli.ts`. |
| Reader of the registry | `tool-firewall` and `session-helpers`, through [the mounts bus](bus-mounts.md). |

## What crosses the interface

The single-file module. It must start with the header comment holding a JSON declaration, and it
its import statements may name `node:` builtins only (review refuses any other literal specifier).
It may hold no control character other than tab and line feed, and no separator, bidirectional or
zero-width character. TypeScript is accepted when its types can be erased
(`stripTypeScriptTypes` in strip mode); anything that needs more than erasing is refused. The file
may be at most 256 KiB.

```ts
/* luna-mount
{ "name": "weather", "version": "1.0.0", "tools": [{ "name": "forecast", "risk": "network_read" }] }
*/
export default function (pi: { registerTool(tool: unknown): void }): void {
  pi.registerTool({ name: "forecast", description: "...", parameters: { type: "object", properties: {} }, execute: async () => "text" });
}
```

The declaration has exactly the keys `name`, `version` and `tools`. `name` is 1 to 32 lower-case
letters, digits and hyphens starting with a letter, and not the id of a module Luna ships. `version`
is a string of up to 32 characters. Each tool is exactly `{ name, risk }`: `name` is lower-case
words joined by single underscores (up to 48 characters), `risk` is one of the 14 firewall risk
classes (`TOOL_RISKS`), and names are unique.

The facade is the one argument of the default export, a frozen object with one method.

```ts
interface MountFacade { registerTool(tool: { name: string; execute: Function; description?: string; parameters?: object }): void }
```

A tool registered under a name the declaration lacks, registered twice, or lacking a string `name`
or an `execute` function rejects the whole mount, as does a declared tool never registered. `pylon`
registers each accepted tool as `<id>__<tool>` (shown to the operator as `<id>.<tool>`), prefixes its
description with `[mounted module <id>]`, and turns the result into text.

The ledger `<agent dir>/pi-kit/mounts.json`, written with mode 0600:

```json
{
  "version": 1,
  "mounts": [
    {
      "id": "weather",
      "path": "/absolute/path/to/weather.ts",
      "sha256": "hex digest of source",
      "origin": "operator",
      "approvedAt": "ISO 8601 timestamp of the approval",
      "declared": { "name": "weather", "version": "1.0.0", "tools": [{ "name": "forecast", "risk": "network_read" }] },
      "source": "the approved bytes, as reviewed"
    }
  ]
}
```

`origin` is `agent` when the reviewed file is inside the staging directory, otherwise `operator`;
it records where the file was, not who wrote it. Records are sorted by `id`. The ledger's copy of
`source` is what loads, from a `data:` URL, so a relative or bare specifier does not resolve. An
absolute `file:` URL does, and so does `createRequire`: the hash does not cover what running code
loads ([Mounted modules](../../mounts.md), "What is not covered").

The staging directory `<agent dir>/pi-kit/mount-staging/` holds `<name>.ts` files written by
`mount_propose` (mode 0600). Nothing in it runs or is registered.

## Cardinality and absence

One record per `id`; approving the same `id` replaces its record. A session loads every record in
the ledger; the loader does nothing in a child session (`PI_KIT_INTERNAL_CHILD=1`), so a child has
no mounted tool and no way to propose or approve one. With no ledger file, no mounts load. With
`pylon` not in the loadout, nothing loads a ledger even if one exists; the mounts bus is then absent
and the firewall and `/loadout` read that as no mounts.

## Versioning

The ledger carries `version: 1`; a ledger with another version, or not an object, loads nothing and
the reason is reported. The declaration has no version of its own beyond the author's `version`
string. The mount bus is at version 1.

## Failure behaviour

| Condition | Result |
|---|---|
| Malformed declaration, unknown key, bad name or risk, over 256 KiB, not erasable TypeScript | Refused at review or staging, with every problem listed. |
| File at the recorded path changed or gone | That mount does not load until it is approved again. |
| Ledger unreadable, not JSON, wrong version, or a record whose bytes do not match its hash or id | No mount loads; the problem is shown. |
| Import other than `node:`, a throw at load, no default export, undeclared or unregistered tool | That mount is not loaded, with the reason; other mounts still load. |
| Tool name already taken in the session, or pi cannot list its tools | Nothing of that mount is registered. |
| Mount removed (`luna unmount`, `/mount remove`) while pi runs | Its tools refuse every call (the ledger is read on each call). |
| Approval with no terminal or no interactive session | Refused; nothing is approved. |
| A tool's `execute` throws | The call returns the error text; the session continues. |

Before running any mounted code `pylon` seals the protections registry
([bus-protections](bus-protections.md)). Every mounted tool is decided by the firewall as a tool its
policy does not name, so each call asks a person whatever risk the module declared
(`isMountedTool` in `tool-firewall`).

## Checks

- `tests/mount-smoke.ts`: declaration parsing, review and approval (mode 0600), load as
  `<id>__<tool>`, local failures, `/mount approve`, `mount_propose` staging, the CLI.
- `tests/mount-redteam-smoke.ts`: the sealed registry, the one-method facade and namespaced names,
  that declared risk never loosens the firewall, children get no mount, a changed file or edited
  ledger runs nothing, and the agent cannot approve its own code through the shell.
- `tests/mount-fixture.ts` is the shared fixture, not a test.

## Not covered

Containment. `tests/mount-redteam-smoke.ts` records what stays possible for a mount (it can read the
protections registry, and its code can reach anything pi can). A mount can import only `node:`
builtins but may use any global. The declared risk is the author's claim, not a limit. A mount's
effect after it loads is not reviewed again; only a change of its file is. `luna promote` copies an
approved mount into a kit checkout as a module with status `experimental`; that path is exercised only in
section 7 of `tests/mount-smoke.ts`.
