# ADR 0003: Bus declarations and versioning

Status: accepted.

## Context

Modules talk to each other through process-wide registries reached with `Symbol.for("pi-kit.*")`.
Spike 6 inventoried ten cross-module registries, ten `pi.events` channels and several shared
files. None is declared: a consumer whose provider is missing finds out at run time, two providers
of one registry race, and `docs/upgrade/metrics/baseline.json` counts 53 undeclared access sites.

Modules may not import `packages/core` or each other. Shared code reaches a module only as a
generated copy of a file under `packages/core/shared/`.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| Compact strings and one central table | 7 | Every token feeds a check. Its one absence behaviour per bus was wrong: consumers of one bus differ. |
| Provider-owned definition | 5 | Ownership in the module, at the cost of a cross-module read to resolve any consumer. |
| Structured objects with semantic versions | 2 | Fields nothing would check; no registry has a minor version. |

## Decision

Compact strings, integer versions, one table, with absence behaviour declared by each consumer.

**Manifest.** Two optional arrays:

    "provides": ["bus:effort@1"],
    "consumes": ["bus:effort@1", "bus:delegation@1?refuse", "bus:security@1?hide"]

The grammar is `^bus:[a-z][a-z0-9-]*@[1-9][0-9]*(\?(refuse|hide|open))?$`. A consumer with no
suffix requires its provider. A suffix makes it optional and names what it does when the provider
is absent: `refuse` (the operation fails closed), `hide` (it shows nothing, or "not enforced") or
`open` (it proceeds as if the bus imposes no restriction).

**Table.** `packages/core/buses.json`, one row per bus: `name`, `version`, `key` (the exact
registry key), `cardinality` (`exclusive` or `multi`), `allowOpen`, and the interface document. It
is read by verify, the loadout check, generators and tests. Modules never read it at run time.
`open` is legal only on a bus whose row sets `allowOpen`.

**Accessor.** A generated shared copy gives modules `provideBus` and `useBus`, which are the only
sanctioned way to reach a registry. The registry keys do not change, so nothing needs an alias.

**Checks.**

1. A loadout is refused, with an error naming the modules and the fix, when a required consumer has
   no provider, an exclusive bus has two providers, a name or version is not in the table, or
   `open` is used where the table forbids it. The same check runs in verify and on a profile switch.
2. A test loads each optional consumer without its provider and asserts the behaviour it declares.
3. In development and test runs a detector reports any registry access a module did not declare.
   In production the detector is off.

**Versions.** Exact equality of the integer. A breaking change adds a row at the next integer; a
provider may serve both for one release.

**Scope.** The `pi.events` channels and shared files are documented in the interface documents and
are not declared in manifests until three concrete failures justify it.

## Consequences

- A broken loadout fails before the session starts, and the message says which module to add or
  remove.
- A new bus needs a row in the core table. That is deliberate: a bus is an interface between
  modules, and its definition belongs to neither of them.
- The detector catches accidents. A module that computes a key dynamically or bypasses the accessor
  is not caught, and registry squatting remains possible in-process (ADR 0001).
- Payload shape drift inside one version is caught only by the contract tests.

## How to reverse

The declarations are additive. Delete `provides` and `consumes` from the schema and manifests,
remove the loadout check, and keep the accessor as a thin wrapper or inline it; the registry keys
never changed, so no data or configuration needs converting.

## Debate record

The judge recommended the hybrid adopted here. The red team's point that a central table removes
ownership from the provider is answered by what the table holds: only facts that belong to the
interface, not to either side. Its point that one absence behaviour per bus could silently make a
security consumer fail open was correct and is why absence moved onto the consumer.
