# Building Extensions

A module (also called an extension) is a directory with an `index.ts` that pi loads and an
`extension.json` manifest that describes it. The manifest is the single source of truth: the
firewall's tool table, the `smoke:*` test scripts, the shared-helper copies, the protection lists
and the catalogue pages are all generated from it. This page is the authoring guide.

Modules live in one of two places:

```text
packages/extensions/src/<id>/          modules written here
packages/extensions/third_party/<id>/  modules adapted from upstream (also needs SOURCE.md)
```

A vendored module needs a `SOURCE.md` provenance log with at least one bolded, dated change entry
(`tests/docs-smoke.ts`), and `THIRD_PARTY_NOTICES.md` is generated from it. Code that is not part of
the kit can be loaded as a mount instead: see [Mounted modules](mounts.md).

## Add a module

1. Scaffold it. This copies `packages/extensions/src/_template/` to
   `packages/extensions/src/<id>/` and runs `npm run catalog`. The untouched scaffold passes
   `npm run verify` (`tests/new-extension-smoke.ts`).

    ```sh
    npm run new -- my-extension
    ```

2. Implement `packages/extensions/src/my-extension/index.ts`.
3. Fill in `packages/extensions/src/my-extension/extension.json` (fields below). Declare every
   tool under `registers.tools` as `{ "name", "risk" }`; a tool with no entry is unknown to the
   firewall and asks on every call.
4. Write a `README.md` in the module directory: what the module does and what it needs.
   `npm run catalog` adds its "Interface" block from the manifest (and creates the README of a
   module that has none); `npm run verify` fails when the block is stale.
5. Add a test and list it under `tests` in the manifest (see [Tests](#tests)).
6. Add the module to a profile: put its id in the `include` list of
   `packages/kit/profiles/<profile>.json`. A module in no profile loads nowhere. For a profile that
   extends another, the home for that is [Profiles that extend another](profiles.md#profiles-that-extend-another).
7. Regenerate and check:

    ```sh
    npm run catalog
    npm run verify
    npm run profile:check -- --profile lite
    ```

`npm run catalog` writes everything derived from the manifest. Never hand-edit its outputs: the
generated catalogue pages ([Extension Catalogue](EXTENSIONS.md), [Skills catalogue](skills-catalogue.md),
[Capability matrix](capability-matrix.md), [Reference](reference.md)), the firewall policy
(`packages/extensions/src/tool-firewall/default-policy.json` and its mirror
`packages/core/policies/default.json`), `packages/core/shared/protections.ts`, the bus table in
`packages/core/shared/bus.ts`, the `<module>/shared/` copies and the flat profiles built from
`packages/kit/profile-sources/`. `npm run verify` fails when any of them differs from a fresh
generation.

## Rules every module follows

- **Self-contained.** Every relative import must stay inside the module directory, and nothing may
  import `packages/core/lib`. Modules never import each other or core. Shared code arrives as a
  generated copy (below). `npm run verify` scans every `.ts` file at any depth
  (`tests/verify-nested-lint-smoke.ts`). Only relative and toolchain-lib imports are checked;
  nothing checks bare package imports.
- **One stable `name`.** The id is the directory name and the manifest's `name`. Profiles and the
  catalogue key on it. Two modules with one `name` fail verify.
- **Command names** are lower-case words joined by hyphens
  ([ADR 0005](adr/0005-command-naming.md), `tests/command-contract-smoke.ts`). The same check
  rejects duplicate commands, commands that shadow a prompt template or a pi built-in, and a
  `registers.commands` list that disagrees with the code.
- **Tool names** are owned by one module. A name declared by two modules fails verify unless all
  but one declare it as an `aliasOf` a tool of their own.
- **Only `context-sieve` may return `{ systemPrompt }`** from `before_agent_start` (`effort` may,
  through `withEffortBlock` only).

## Manifest fields

The schema is `packages/core/schema/extension.schema.json`; it rejects unknown fields. A module's
only classification is `category`.

| Field | Read by |
|---|---|
| `name`, `entry` | `npm run verify` (schema, name collision, entry file exists). |
| `summary`, `category` | Schema; the catalogue pages (`packages/core/registry.ts`). `category` is one of `safety`, `workflow`, `planning`, `memory`, `execution`, `ui`. |
| `status` | `npm run verify`. `stable` and `beta` must ship in at least one profile; `experimental` and `stub` may ship only in a profile with `"experimental": true`. |
| `hooks` | `npm run verify` fails when the code calls `pi.on("<event>")` for an event not listed. `tests/extension-manifest-hooks-smoke.ts` checks the other direction. The valid events are the enum in the schema. |
| `registers.tools` | `packages/core/generate.ts`: the firewall policy entry for each tool (`risk`, and `decision` of `allow` or `ask`). `aliasOf` marks a deprecated alias of another tool of the same module. |
| `registers.commands` | `packages/core/lib/command-contract.ts` (drift against the code, naming). |
| `protection` | `packages/core/generate.ts`: `locked`, `every-install` and `child` become `packages/core/shared/protections.ts` ([ADR 0004](adr/0004-protection-field.md)). |
| `provides`, `consumes` | `packages/core/lib/buses.ts`, through `npm run verify` and `luna deps`. |
| `shared` | `packages/core/gen-shared.ts`. |
| `tests` | `packages/core/generate.ts` (a `smoke:*` script) and `packages/core/lib/check-map.ts` (which tests a change plans). |
| `runtime.nodeBuiltins` | `tests/extension-manifest-hooks-smoke.ts`: it must cover every `node:*` import. |
| `env` | The generated [Reference](reference.md) lists each variable against its module. |
| `offSwitch` | The launch screen (`packages/extensions/src/control-center/boot-status.ts`, `tests/launch-screen-smoke.ts`): only a module with one may show as idle. A safety protection never declares one. |
| `homeRepo` | Written by `npm run extract` into the extracted copy. Nothing in the kit reads it. |
| `$schema` | Editors only. |

Which profiles load a module is never stated in the manifest: see [Profiles](profiles.md).

## Shared helpers

The helpers are sources in `packages/core/shared/*.ts`. A module that needs one lists the file name
in `shared` (for example `"safe-fs.ts"`), and `npm run catalog` writes a copy to
`<module>/shared/<helper>.ts` with a header naming the source. Import the copy with a relative path.
Fix a helper in `packages/core/shared/`, never in a copy. `npm run verify` reports
`<copy> differs from packages/core/shared/<helper> (run npm run gen:shared)`, and a copy no manifest
lists fails as well.

## Buses

A bus is a registry in process state (or a shared file) one module offers and others use. The
table is `packages/core/buses.json`. State what a module offers and uses in its manifest:

```json
"provides": ["bus:effort@1"],
"consumes": ["bus:delegation@1?refuse", "bus:protections@1?hide"]
```

A consumer without a suffix requires a provider. A suffix makes it optional and says what it does
without one: `?refuse` (fail closed), `?hide` (the feature is absent) or `?open` (proceed
unrestricted; only on a bus whose row sets `allowOpen`). Reach a bus only through the generated
accessor: `busKey(name, role)` and `readBus(name)` from `./shared/bus.ts` (list `bus.ts` under
`shared`). Writing out the registry key, or using an undeclared bus, fails verify; so does a
declared bus the code never uses. A profile whose loadout lacks a required provider, or has two
providers of an exclusive bus, fails too. Inspect a module with:

```sh
node packages/core/luna.ts deps <module>
node packages/core/luna.ts deps --check <profile>
```

The rules are in [ADR 0003](adr/0003-bus-declarations.md).

## Protections

`protection` is a list of `locked` (a user profile or override may not remove the module),
`every-install` (the installer always adds it) and `child` (a child session must load it when its
parent has it). Every protection list in the kit is generated from it. The meaning of each flag is
in [ADR 0004](adr/0004-protection-field.md); `tests/profile-protections-smoke.ts` pins the lists.

## Tests

Name a test file under `tests` in the manifest, for example
`"tests": ["tests/my-extension-smoke.ts"]`. `npm run catalog` adds a `smoke:my-extension` script
(`smoke:<file stem without -smoke>`) for it. A test no script runs is reported as
`unwired test (no package.json script runs it, no wired test mentions it)` by `npm run check:all`.
Run tests through `npm run smoke:<name>`, so `pi` is on `PATH`. A smoke test must be hermetic: call
`isolateKitEnv()` from `packages/core/eval/harness.ts` before loading the module.

`npm run verify` ends with the conformance suite (`npm run conformance`,
`packages/core/conformance.ts`), which loads your module alone in a clean process, as a parent and
as a child session. It fails if the module throws at load or at `session_start` with every bus it
consumes absent, registers a tool, command or hook the manifest does not declare (or declares one
it does not register), or publishes a bus it does not provide. A name registered only under a
condition is listed with its reason in `EXEMPT` in that file (`tests/conformance-smoke.ts`).

`npm run verify` (`packages/core/verify.ts`) is the static gate. Among its checks, with the message
it prints:

| Check | Message |
|---|---|
| Schema | `extension.json schema invalid: <ajv errors>` |
| Name collision | `name collision: "foo" also in <avenue>/<dir>` |
| Self-containment | `self-containment violation in <file>: imports outside extension dir: <import>` |
| Hooks drift | `hooks manifest drift: <avenue>/<id> registers pi.on("<hook>", ...) but extension.json hooks[] does not declare "<hook>"` |
| System prompt monopoly | `self-injection violation in <path>: only context-sieve may return { systemPrompt } ...` |
| Orphan | `orphaned extension "foo": status beta but shipped in no profile` |
| Stub quarantine | `stub/experimental extension "foo" (status stub) ships in non-experimental context [balanced]` |
| Unknown profile member | `profile include "foo" (in balanced) has no extension.json and no sources.json entry` |
| Generated output drift | `<file> differs from what the manifests generate: it is generated, never hand-edited (run npm run catalog)` |
| Bus use | `<id>: <file> uses bus "<name>" but the manifest does not declare it; add it to "provides" or "consumes" ...` |
| Command grammar | `<id>: command "<name>" is not lower-case words joined by hyphens. Rename it ...` |
| Missing README | `extension <id> has no README.md (CONTRIBUTING.md, per-extension contract)` |
| Catalogue drift | `docs/EXTENSIONS.md is stale — run 'npm run catalog'` (likewise the skills catalogue, capability matrix and reference) |
| Docs links | `docs nav/link check failed: <detail>` |

It also type-checks the tree and checks the firewall starter policy and the security pattern parity
between modules. To reproduce a failure, make the change, run `node packages/core/verify.ts`,
observe it, then revert. `npm run verify` does not see behaviour: `npm run test:security` and the
module's own test do. Before a change under `packages/core/`, `packages/extensions/` or
`packages/kit/` is done, run `npm run verify`, `npm run test:security`, `npm run test:typecheck`
and `npm run test:lint`; `npm run check:all` is CI's definition of all the checks.

## Writing skills

A skill is a runbook the model loads on demand. Its `description` is the only part that costs
tokens until it loads, so keep it tight and put depth in the body and `references/`.

```text
packages/kit/skills/<name>/SKILL.md      frontmatter, when to use, procedure, heuristics
packages/kit/skills/<name>/references/   deep material loaded on demand
packages/kit/skills/<name>/scripts/      optional helper scripts
```

`npm run verify` checks the frontmatter of every `SKILL.md`: `name`, `description` and `category`
must be present, `category` must be one of the known values (`packages/core/lib/skill-categories.ts`),
and the `description` must contain the word "use" (any case) as a trigger clause, so that it says
what the skill does and when to use it. The check looks for the word, not for a well-formed
sentence; nothing checks the quality of the clause. A bare purpose statement fails with
`description lacks a "Use ..." trigger clause`.

Aim for 40 to 90 lines of body: when to use and when not to, numbered steps each with a stop
condition, decision heuristics, anti-patterns and what done looks like. Nothing checks those
sections or the length. A skill that names a domain-only tool must say it applies only when that
module is loaded. After adding or recategorising a skill, run `npm run catalog`.

## Splitting a module into its own repository

`npm run extract -- <id>` copies a module from `packages/extensions/src/` into a staging directory
beside the repository and sets `homeRepo` in the copy (`tests/extract-extension-smoke.ts`). An
extracted module is then listed as a companion in `packages/core/sources.json`; see
[Profiles](profiles.md#companion-packages).

## Not covered

- Run-time behaviour. `npm run verify` is static; nothing checks that a module's tools do what the
  manifest says.
- Bare package imports in a module (for example `typebox`) are not checked for being declared.
- Which modules a profile loads, and inheritance between profiles: [Profiles](profiles.md).
- Mounted code that is not in the kit: [Mounted modules](mounts.md).
