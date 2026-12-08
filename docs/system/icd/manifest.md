# Module manifest (`extension.json`)

## Purpose

Every module states its own facts in one file, `extension.json`, and everything that restates
those facts (the firewall's tool table, shared-copy lists, test scripts, catalogues, protection
lists, bus checks) is generated from or checked against it. The schema is
`packages/core/schema/extension.schema.json`; it rejects unknown fields. The manifest is read by the
toolchain, and a module never reads another module's manifest at build time.

## Parties

| Role | Party |
|---|---|
| Provider | Each module directory under `packages/extensions/src/` (first party) and `packages/extensions/third_party/` (vendored). The template is `packages/extensions/src/_template/`. |
| Consumers | `packages/core/verify.ts`, `packages/core/generate.ts`, `packages/core/gen-shared.ts`, `packages/core/registry.ts`, `packages/core/capability-matrix.ts`, `packages/core/reference.ts`, `packages/core/lib/*` (listed per field below), the installer `packages/core/install.ts`, and at run time `control-center`'s launch screen. |

`packages/core/lib/manifests.ts` is the shared reader: `loadModules()` returns every module under
both avenues (names beginning `_` or `.` are skipped) with its tools, commands, shared list, tests,
protection flags and bus declarations. Nothing writes back into a manifest, except `luna promote`
and the extract command, which write a new one.

## What crosses the interface

```json
{
  "$schema": "../../../core/schema/extension.schema.json",
  "name": "example",
  "summary": "At least ten characters saying what the module does.",
  "category": "safety",
  "protection": ["locked", "every-install", "child"],
  "entry": "index.ts",
  "hooks": ["session_start", "tool_call"],
  "registers": {
    "tools": [{ "name": "example_tool", "risk": "read_only", "decision": "allow", "aliasOf": "other_tool" }],
    "commands": ["example"]
  },
  "provides": ["bus:effort@1"],
  "consumes": ["bus:delegation@1?refuse"],
  "shared": ["say.ts"],
  "tests": ["tests/example-smoke.ts"],
  "runtime": { "nodeBuiltins": ["node:fs"] },
  "env": ["PI_KIT_EXAMPLE"],
  "offSwitch": { "env": "PI_KIT_EXAMPLE_OFF", "values": ["1"] },
  "homeRepo": "git:github.com/owner/pi-ext-example",
  "status": "stable"
}
```

Required: `name`, `summary`, `category`, `entry`, `hooks`, `runtime`, `status`. All others are
optional.

| Field | Constraint | What reads it |
|---|---|---|
| `$schema` | string | Nothing in the toolchain; editors only. Written by `luna promote`. |
| `name` | `^[a-z][a-z0-9-]*$`; the directory name | `verify.ts` (schema; name collision across avenues). `loadModules` (the module id). Profiles, overrides, the registry and the bus checks key on it. |
| `summary` | at least 10 characters | `verify.ts` (schema). `registry.ts`: the catalogue column in `docs/EXTENSIONS.md`. |
| `category` | `safety`, `workflow`, `planning`, `memory`, `execution`, `ui` | `registry.ts` (catalogue); `capability-matrix.ts` (the matrix row). |
| `protection` | any of `locked`, `every-install`, `child` | `generate.ts` writes `packages/core/shared/protections.ts` (`LOCKED`, `EVERY_INSTALL`, `CHILD`). Those lists drive: the refusal of a user profile or override that removes a locked module (`shared/user-profile.ts`, `lib/profiles.ts`); the modules the installer always adds (`install.ts`, `distribution-contract.ts`); what a child session must load (`delegation-guard`); `lib/protection-coverage.ts`. |
| `entry` | ends in `.ts` | `verify.ts` checks the file exists (`index.ts` when empty). The installer and `captureDrift` locate a module by `<avenue>/<name>/index.ts` and do not read `entry`. |
| `hooks` | each in the schema's enum of pi events | `verify.ts` fails when the code calls `pi.on("<event>")` for an event not listed. `tests/extension-manifest-hooks-smoke.ts` checks the other direction. `tests/firewall-preauth-smoke.ts` reads it to find early-running modules. |
| `registers.tools[].name`, `.risk` | name `^[A-Za-z][A-Za-z0-9_]*$`; risk one of 14 classes (`TOOL_RISKS` in `shared/mounts.ts`) | `generate.ts` builds the firewall tool table (`default-policy.json` and its mirror) from it; a tool with no entry is unknown to the firewall and asks on every call. `distribution-contract.ts`; `reference.ts`; `control-center`'s launch screen (`boot-status.ts`) reads whether a module promises any tool or command. |
| `registers.tools[].decision` | `allow` (default) or `ask` | `generate.ts`: `ask` sends every call to a human. |
| `registers.tools[].aliasOf` | tool name of the same module | `generate.ts`: a name may be declared by two modules only when all but one declare it as an alias with the same risk as its target. |
| `registers.commands` | list of command names | `lib/command-contract.ts` (drift against `pi.registerCommand`, naming, shadowing); `reference.ts`; `boot-status.ts`. |
| `provides`, `consumes` | `bus:<name>@<version>` with, on `consumes`, an optional `?refuse`, `?hide` or `?open` | `lib/buses.ts`, through `verify.ts`, `luna deps`, the loadout check and install ([ADR 0003](../../adr/0003-bus-declarations.md)). The accessor in `shared/bus.ts` reads the module's own manifest when `PI_KIT_BUS_CHECK=1`. |
| `shared` | file names under `packages/core/shared/` | `gen-shared.ts` writes and checks the generated copy in the module's `shared/`; `lib/buses.ts` reads it when it checks a module's source. |
| `tests` | repository-relative `.ts` paths | `generate.ts` adds a `smoke:<name>` script for each test no script runs; `lib/check-map.ts` plans them when a file under the module changes. |
| `runtime.nodeBuiltins` | list of Node built-in names | `tests/extension-manifest-hooks-smoke.ts`: the list must cover every `node:*` import. Written by `luna promote` (`lib/mount-cli.ts`). |
| `env` | list of variable names | `reference.ts` lists each variable against its module in `docs/reference.md`. `tests/docs-smoke.ts`: a variable `docs/INSTALL.md` assigns to a module must be in that module's `env`. `tests/extension-manifest-hooks-smoke.ts` pins the exact list for `orchestrator`, `branch-lab` and `context-sieve`. |
| `offSwitch` | `{ env, values }` | `control-center`'s launch screen (`boot-status.ts`): only a module that declares one may show as idle when its variable holds one of `values`; a protection never declares one. `tests/launch-screen-smoke.ts`. |
| `homeRepo` | string | Written by `packages/core/extract-extension.ts` into the extracted copy. Nothing reads it to change behaviour; `tests/extract-extension-smoke.ts` checks what is written. |
| `status` | `stable`, `beta`, `experimental`, `stub` | `verify.ts`: `stable` and `beta` must ship in at least one profile; `experimental` and `stub` only in a profile marked `"experimental": true`. `profile-check.ts`; `lib/profiles.ts` (a user profile adding such a module needs an experimental base); `registry.ts`; `capability-matrix.ts`. |

## Cardinality and absence

Exactly one manifest per module directory. A directory without `extension.json` is not a module and
is skipped by `loadModules`. Fields marked optional may be absent: a module with no `registers`
registers no tool the firewall knows, and `loadModules` reads it as an empty list. `entry` is
present in all 55 shipped manifests as `index.ts`.

## Versioning

The schema has no version field. A change to it is one reviewed change to
`packages/core/schema/extension.schema.json`, with every manifest and reader updated together,
because `additionalProperties` is false and `verify.ts` rejects a manifest the schema does not
accept.

## Failure behaviour

| Condition | Result |
|---|---|
| JSON does not parse | `verify.ts` reports the file; `loadModules` throws with the path. |
| Fails the schema | `verify.ts` fails and skips that module's later checks. A manifest that is not an object is reported and skipped. |
| Two modules with one `name` | `verify.ts` fails. |
| `entry` file missing | `verify.ts` fails. |
| `pi.on` event not in `hooks` | `verify.ts` fails (code to manifest). |
| Tool name owned twice, unknown risk, or bad alias | `generate.ts` reports a problem and `verify.ts` fails. |
| Generated output differs from the committed file | `verify.ts` fails; `npm run catalog` rewrites it. |
| Bus declaration malformed, unknown, or `open` where not allowed | `lib/buses.ts` reports it; `verify.ts` fails. |

## Checks

- `packages/core/verify.ts`: schema, name collision, entry, self-containment, hooks drift, status
  against profile membership, generated outputs, bus declarations.
- `tests/extension-manifest-hooks-smoke.ts`: hooks in both directions, `runtime.nodeBuiltins`,
  pinned `env`.
- `tests/command-contract-smoke.ts`: `registers.commands`.
- `tests/core-manifest-guard-smoke.ts`: `verify.ts` fails on a manifest that is JSON `null`.
- `tests/bus-contract-smoke.ts`: `provides` and `consumes`.
- `tests/launch-screen-smoke.ts`: `offSwitch`.
- `tests/extract-extension-smoke.ts`: `homeRepo` as written.

## Not covered

Fields with no reader that changes behaviour: `$schema` (editor hint) and `homeRepo` (written, never
read by the toolchain). `entry` is checked for existence only. `env` is documentation: no check
compares it with the variables the code reads, except for the three modules pinned in
`tests/extension-manifest-hooks-smoke.ts`. `summary` is checked for length only.
