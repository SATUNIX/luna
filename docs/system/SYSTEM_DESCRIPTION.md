# System description

This page describes how Luna is put together, for a maintainer who has not seen it before. It
states what the code does; each claim names the test or check that pins it, or says that nothing
does. The procedures an operator follows are in the [Operator manual](OPERATOR_MANUAL.md). The
interface documents for each seam are in the [interface control documents](icd/index.md).

Four diagrams accompany this page. Each is a self-contained HTML file with a text table beneath
it that states the same information:

- [Architecture](diagrams/architecture.html): the parts and the one-way flow of data.
- [Bus map](diagrams/bus-map.html): every bus, its providers and its consumers.
- [Mount trust flow](diagrams/mount-trust-flow.html): the life of a mounted module.
- [Profile inheritance](diagrams/inheritance-tree.html): the five shipped profiles.

## Purpose and scope

Luna is a kit for the pi coding agent. It is one pi package, `@satunix/pi-system`, made of 54
modules (42 first-party and 12 vendored), skills, prompt templates, themes and five profiles. A
profile chooses which modules pi loads. The kit's central parts are a tool firewall that decides
every tool call, protections that other modules rely on, and a set of declared interfaces
("buses") through which modules cooperate.

In scope: how the kit is built, generated, loaded and checked. Out of scope: what each module does
in detail (see [Extensions](../EXTENSIONS.md)), the autonomous-run container ([Autonomous
runs](../autonomy.md)) and pi itself.

## The parts

**Core: generator, installer and the `luna` command** (`packages/core/`). `generate.ts` writes every
artefact that restates a manifest fact. `install.ts` registers the kit with pi and applies a
profile. `verify.ts` is the static gate. `luna.ts` is the command line: it starts pi, and adds
`exec`, `schedule`, `deps`, `loadout`, `mount`, `mounts`, `unmount` and `promote`. Everything else
it passes to pi unchanged. `lib/` holds the loaders the toolchain shares (manifests, buses,
profiles, settings). Modules never import `packages/core`.

**Modules** (`packages/extensions/src/<id>/` and `packages/extensions/third_party/<id>/`). A module
is a directory with an `index.ts`, an `extension.json` manifest and a README. The manifest is the
single source of the module's facts: its tools and their risk, commands, hooks, tests, shared
helpers, `protection` flags and the buses it provides and consumes. The schema is
`packages/core/schema/extension.schema.json`; `verify` validates every manifest against it.

**Shared helpers** (`packages/core/shared/`). Modules may not import each other or core, so common
code reaches a module as a generated copy under `<module>/shared/`. The copy list comes from each
manifest's `shared` entry (`gen-shared.ts`). Generated helpers include `bus.ts` (the bus accessor),
`protections.ts` (the protection lists) and `protection-registry.ts`. `mounts.ts` and `loadout.ts`
are shared by the core commands and the modules that need them.

**Profiles** (`packages/kit/profiles/`, `packages/kit/profile-sources/`). A profile is a JSON file
with an ordered `include` list of module ids, a firewall mode and policy, a security level, and
skill and prompt filters. `balanced` and `lite` are authored directly. `engagement`, `long-horizon`
and `self-improving` are authored as changes to `balanced` in `profile-sources/` and written flat
into `profiles/` by the generator, so the installed file is complete. Load order is the order of
`include`, and it is significant (ADR 0008). See [Profiles](../profiles.md).

**Buses** (`packages/core/buses.json`, `packages/core/lib/buses.ts`). A bus is an interface one
module offers another through shared process state, a property on pi's UI object or a shared
directory. The table has 13 rows. Each row names the bus, its version, its carrier (`global`, `ui`
or `file`), its registry key and its cardinality (`exclusive`: one provider; `multi`: several).
Modules reach a bus only through the generated accessor `shared/bus.ts` (`busKey`, `readBus`).
ADR 0003 states the rules.

**The firewall and protections** (`packages/extensions/src/tool-firewall/`, `protected-paths`,
`secret-guard`, `delegation-guard`, `effort`). `tool-firewall` classifies every tool call by effect
and tier, then allows, asks or denies it under a policy and a mode (`manual` or `auto`), and audits
the decision. A module that installs guard hooks registers its name in the protections registry
(`packages/core/shared/protection-registry.ts`); `delegation-guard` reads that registry before it
starts a child session. The `protection` manifest field has three flags: `locked` (a profile or
override may not remove it), `every-install` (every install loads it) and `child` (a child session
must load it if its parent did). ADR 0004 states the flags.

**Mounts** (`packages/extensions/src/pylon/`, `packages/core/shared/mounts.ts`,
`packages/core/lib/mount-cli.ts`). A mount is one TypeScript file the kit did not ship, loaded
because an operator approved its exact bytes. The `pylon` module loads approved mounts and stages
code the agent proposes. It is experimental and is in the `self-improving` profile only. See
[Mounted modules](../mounts.md) and ADR 0001.

## Data flow: manifest to session

Data flows one way: from the manifest outwards. Nothing generated is edited by hand. Generation
has two stages that must run in order, which `npm run catalog` does: `generate.ts` writes
`shared/protections.ts` and the table inside `shared/bus.ts`, and `gen-shared.ts` then copies the
shared files into each module. Three kinds of file are part hand-written and part generated, with
the generated part between markers: `shared/bus.ts`, `package.json` and each module README.

1. A module's `extension.json` and the profile files are the sources. `buses.json` and
   `policy-base.json` are the other hand-written inputs.
2. `npm run catalog` runs `generate.ts`, `gen-shared.ts`, `registry.ts --write-docs`,
   `skills-catalogue.ts`, `capability-matrix.ts` and `reference.ts`. Together they write:
    - the firewall policy, `packages/extensions/src/tool-firewall/default-policy.json`, from
      `policy-base.json` plus every module's declared tools, and its byte-identical mirror
      `packages/core/policies/default.json`;
    - the shared helper copies under each module;
    - `packages/core/shared/protections.ts` from the `protection` flags;
    - the marked table in `packages/core/shared/bus.ts` from `buses.json`;
    - the flat profile files for the three authored-as-children profiles;
    - a `smoke:<name>` script in `package.json` for every manifest test no script runs;
    - the catalogue pages `docs/EXTENSIONS.md`, `docs/skills-catalogue.md`,
      `docs/capability-matrix.md` and `docs/reference.md`.
3. `npm run verify` regenerates each of these in memory and fails when one differs from disk
   ("generated from manifests"; `docs/... is stale`). A hand edit to a generated file therefore
   fails verification. `THIRD_PARTY_NOTICES.md` is separate: `node packages/core/gen-notices.ts`
   writes it and `verify` checks it.
4. The installer reads the profile and writes pi's settings: the kit's package entry is narrowed to
   the profile's extension list, with skill and prompt filters, and an install marker
   (`.pi-kit.json`) records what was applied. Your own `overrides.json` is applied on top.
5. pi reads its settings, loads each listed module in order, and the session starts.

## How a session loads

1. **Profile to settings.** `install.ts --profile <name>` or `/profile <name>` resolves the
   profile and your overrides, checks the loadout (below), and rewrites the settings and marker. The
   switch is a transaction: every file it touches is snapshotted, and a failure at any stage
   restores them byte for byte (`tests/profile-transaction-smoke.ts`).
2. **pi loads modules** in `include` order. In every shipped profile `protected-paths` and
   `tool-firewall` are the second and third entries (after `herdr`), so their hooks run before the
   rest. `npm run profile:check` and `tests/profile-protections-smoke.ts` fail a profile that drops
   a mandatory protection; no test pins their position.
3. **Buses.** Each provider publishes its registry on `globalThis` (or a UI property, or a
   directory) at load; each consumer reads it at the point of use and handles absence as its
   manifest declared. With `PI_KIT_BUS_CHECK=1`, which the test harness sets, the accessor throws
   on a bus the module did not declare.
4. **Protections.** Each protection calls `registerProtection(<name>)` once its hooks are
   installed. When `pylon` loads a mount it first
   calls `sealProtections()`, which freezes the registry.
5. **Children.** A child session (subagent, workflow agent, dual review) is started by
   `delegation-guard`, which launches it only with the protections the parent registered. A child
   that finds them missing blocks every tool and exits with code 78
   (`tests/delegation-guard-smoke.ts`). `pylon` registers nothing in a child
   (`PI_KIT_INTERNAL_CHILD=1`).

## The seams

The seams between parts are the manifest schema, the bus table, the profile format, the firewall
policy and the mount file and ledger format. Each has an interface control document in the
[interface control documents](icd/index.md). A seam is checked where it is declared:
the manifest by `verify`, buses by `verify` and `tests/bus-contract-smoke.ts`, profiles by
`profile:check` and `tests/golden-profiles-smoke.ts`, mounts by `tests/mount-smoke.ts` and
`tests/mount-redteam-smoke.ts`. The `pi.events` channels and shared files other than the `context`
directory are not declared as buses; nothing checks them except the modules' own tests.

## Graceful degradation

A consumer states what it does when its provider is absent, in its manifest:

| Declaration | Meaning |
|---|---|
| `bus:<name>@1` | Required. A loadout without a provider is refused. |
| `bus:<name>@1?hide` | Optional. The feature that reads the bus is absent. |
| `bus:<name>@1?refuse` | Optional. The operation that needs it fails closed. |
| `bus:<name>@1?open` | Optional. It proceeds as if the bus imposed no restriction. Legal only on a bus whose row sets `allowOpen`: `input-owner` and `mounts`. |

The loadout check (`loadoutProblems` in `packages/core/lib/buses.ts`) refuses a loadout in which a
required consumer has no provider, or an exclusive bus has two. It runs in `verify`, in
`smoke:distribution-contract`, in `luna deps --check <profile>` and in the installer. The installer
refuses a profile that breaks it by itself (`[install] FAIL: profile <name>: ...`) and, because an
operator's narrowing has always been allowed to be partial, only warns when your overrides or
`--only` cause it (`[install] WARN: ...`). `tests/bus-contract-smoke.ts` pins the rules on fixtures.
No central test loads every optional consumer without its provider.

An absent module is the same case: a module's absence is the absence of the buses it provides.
`tool-firewall` consumes `mounts` as `?open`, so without `pylon` nothing is treated as mounted.

## Trust boundaries

**What the firewall decides.** Each call receives `allow`, `ask` or `deny`. A tool the policy does
not name takes the policy's default for unknown tools. A mounted tool is never treated more loosely
than `ask`, and at the `strict` security level it is denied. A session with nobody to ask refuses a call
that would ask. The audit log records every decision. The firewall is a guard rail, not a sandbox
([Security model](../security.md)).

**A mounted module is not sandboxed.** It runs in pi's process with full host privileges: files,
network, processes and credentials. The controls decide which bytes run and what they may add to a
session; they do not limit what the code does once it runs. The ledger holds the approved text and
its SHA-256, and the stored text is what loads. The declared risk of a mounted tool is the author's
claim and decides nothing. `tests/mount-redteam-smoke.ts` pins the controls (protections, tools and
shadowing, risk, children, hash, shell); nothing pins containment, because there is none.

**Child sessions** receive at least the protections of their parent and no mounted tools. The
registry is a consistency check between modules in one process, not a boundary against code in that
process.

**Operator authority files.** The mount ledger and the firewall's own configuration are files the
agent's tools may not write (`protected-paths` and the firewall classify them as security controls).

## How it is checked

| Check | What it pins |
|---|---|
| `npm run verify` | Schemas, type checks, self-containment, tool-name collisions, command names, bus declarations and source use, generated artefacts (drift), catalogue pages, docs links, then the conformance suite. |
| `npm run conformance` (run by `verify`) | `packages/core/conformance.ts` loads every module alone in a clean process, as a parent and as a child session, so every bus it consumes is absent: it must start without throwing, register exactly the tools, commands and hooks its manifest declares, and publish only buses it provides. Each shipped profile is then loaded whole: no name registered twice, every locked protection registered. `tests/conformance-smoke.ts` pins that each rule reports a breach, and that every bus has an interface document. |
| `npm run check:all` | `verify` plus every `smoke:*` and `test:*` script, `eval`, `docs:check`, `docs:mermaid` and `profile:check` for each profile; CI runs it. It fails on a test file no script runs. |
| `npm run test:security` | The firewall, protections, web console and remote-control suites. |
| `tests/golden-profiles-smoke.ts` | Every shipped profile resolves to the recorded extension list, order, filters and tool policy. A difference passes only if listed with a reason in `tests/fixtures/golden-profiles.accepted.json`. |
| `tests/bus-contract-smoke.ts` | Bus grammar, declaration problems, loadout refusals, the source detector, the accessor and `luna deps`. |
| `tests/loadout-smoke.ts` | Profile inheritance, generation, `/loadout` and `luna loadout`. |
| `tests/mount-smoke.ts`, `tests/mount-redteam-smoke.ts` | The mount lifecycle and its red-team controls. |
| `tests/profile-transaction-smoke.ts` | A failed `/profile` switch restores every file. |

## What is not covered

- Containment of mounted code, and of any in-process module: all run with pi's privileges.
- A per-tool approval for mounted tools that lets a call run without asking: not built
  ([Future work](../future-work.md)).
- Bus payload drift inside one version: only the contract tests of each module catch it.
- The `pi.events` channels: undeclared.
- A mount adds tools only: no commands, handlers, skills or prompts.
- Platforms: the full suite and interactive use are checked on Linux; every profile is install-checked
  on Windows in CI; macOS is untested ([Beta status](../beta.md), [Support](../support.md)).
