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

## Amendments made while implementing

- **Accessor shape.** The generated shared copy (`packages/core/shared/bus.ts`) exports
  `busKey(name, role)` and `readBus(name)` rather than `provideBus` and `useBus`. Every registry
  was already a typed object stored under a global symbol, each with its own shape, so an accessor
  that returns the key (and checks the declaration) replaced 60 literals without rewriting any
  registry's type. The role is `provide`, `consume` or `join` (a `multi` bus is joined).
- **Carrier column.** A row also names its `carrier`: `global` (a process-wide registry), `ui` (a
  key in pi's status store) or `file` (a directory of contribution files).
- **Two non-registry buses are declared after all.** `context` (the contribution files
  context-sieve packs) is declared because it replaces the `profileRequires` field: the five
  producers that needed context-sieve in the same profile now simply require `bus:context@1`, and
  one loadout check covers both. `remote-mirror` is declared because its key was a string literal
  shared by two modules exactly as the symbols were. The `pi.events` channels stay undeclared, as
  decided.
- **Where the loadout check runs.** In `verify`, in `smoke:distribution-contract`, in
  `luna deps --check <profile>` and at install (a shipped profile that fails is refused; a
  selection the operator narrowed with `--only` or overrides is warned about, because a narrowed
  selection has always been allowed to be partial).
- **The interface document is found by name, not by a table field.** A bus named `<name>` is
  described in `docs/system/icd/bus-<name>.md`; `tests/conformance-smoke.ts` fails when a row has
  no document or a document has no row.
- **Check 2 is the conformance suite, in part.** `packages/core/conformance.ts` loads every module
  alone, so every bus it consumes is absent, and fails if it throws at load or session start or
  reaches an undeclared bus. It does not tell `?hide` from `?refuse` from `?open`: no central check
  exercises the declared absence behaviour. Each bus document names the module test that does, or
  says none does.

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
