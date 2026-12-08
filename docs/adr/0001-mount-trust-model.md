# ADR 0001: Trust model for mounted modules

Status: accepted.

## Context

The pylon lets an operator mount a module that is not part of the shipped kit, including one the
agent wrote. pi loads extensions into its own process, so a mounted module has every privilege the
host has: files, network, child processes and the credentials in the environment.

Spike 4 (`docs/upgrade/SPIKES.md`) attacked four in-process mediation designs. Each stopped
accidental coupling and none stopped a module that imports `node:fs` or `node:child_process`.
Spike 5 found that a subprocess under Node's permission model costs roughly a thousand lines, does
not restrict the network, and is described by Node itself as a seat belt and not a sandbox. Spike 2
found that type stripping loads single-file erasable TypeScript and that an edited dependency stays
stale. Spike 1 found that pi keeps the first of two tools with one name and says nothing.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| (a) Full trust, stated plainly | 8 | Hash pin and operator approval are the only controls. No mediation machinery. |
| (b) Capability-mediated buses | 5 | The module receives handles to the buses it declares. Stops accidents only, and reads as containment. |
| (c) Subprocess with proxied tools | 3 | A partial boundary for about a thousand lines and a wire format Luna would own. |

## Decision

Option (a). A mounted module is trusted code, and every operator-facing surface says so in one
fixed sentence: "Runs with full host privileges: files, network, processes, credentials. You are
trusting its author."

The controls that exist are these, and each is enforced and tested:

1. **Ledger.** `<agent dir>/pi-kit/mounts.json`, `{ "version": 1, "mounts": [...] }`. Each record
   holds `id`, `path`, `sha256`, `origin` (`operator` or `agent`), `approval` (`pending`,
   `approved` or `revoked`), `approvedAt`, and `declared` (`name`, `version`, `tools` as
   `{ name, risk }`). An `id` matches `^[a-z][a-z0-9-]{0,31}$` and may not equal a shipped module
   id. The file is written atomically with mode 0600. An unknown `version` loads nothing and says why.
2. **Approved bytes are what load.** On approval the bytes are copied to
   `<agent dir>/pi-kit/mounts/<sha256>.ts`, which is never rewritten. Loading re-hashes that copy
   and imports it. The source path is compared with the pin: if it differs, the mount becomes
   `pending`, nothing new runs, and the operator is told. This closes the gap between checking a
   file and importing it.
3. **Single file.** A mount is one file of erasable TypeScript, so the hash covers all the code
   that loads.
4. **Declared tools only.** A tool the module registers must be in `declared.tools`. It is
   registered under the mount's namespace. A name that collides with an existing tool rejects the
   whole mount.
5. **No propagation.** Mounted tools are never passed to child sessions.
6. **Agent-authored code is staged.** Code written by the agent goes to a staging directory and is
   mounted only after the operator has been shown the diff and approved it. Any change of hash
   needs approval again.
7. **Failure is local.** An import error, a hash mismatch or an undeclared tool means that mount
   loads nothing; the reason is shown in `/loadout`; other mounts carry on.

The namespace separator is `__` in the registered name (`<id>__<tool>`), shown to the operator as
`<id>.<tool>`. Model provider APIs accept only letters, digits, `_` and `-` in a tool name, so a
dot cannot be registered.

The protections-registry squat that spike 4 found is fixed as a defect in the shipped code. It is
not presented as containment of mounts.

## Consequences

- The claim Luna makes matches what it can enforce. No tag or field implies a sandbox.
- An approved module can read credentials, use the network and spawn processes. Diff review and the
  hash pin are the defence, and both are weak against obfuscated code and approval fatigue.
  `docs/beta.md` states this.
- A mounted module that reaches the `Symbol.for` registries directly is not prevented. The
  undeclared-access detector (ADR 0003) reports it in development and test runs.
- An operator who needs containment runs Luna inside an operating-system boundary, as
  `docs/autonomy.md` already does for unattended runs.

## How to reverse

Delete the pylon module and the `mounts.json` ledger; nothing shipped depends on them. To add a
mediated tier later, add a `tier` value to the ledger record at `version: 2` and keep `1` readable.
Revisit (b) when three real mounted modules need bus access, and treat any less-trusted tier as
operating-system containment, not Node's permission model.

## Debate record

The judge recommended (a) with two corrections to the advocate's case, both adopted: the
content-addressed copy replaces a claimed "import from a buffer" that Node does not offer, and the
declared-tool check is enforced, not advisory. The red team's strongest point, that approval
fatigue defeats the only control, is accepted as a stated risk. The final call adds one thing the
debate did not settle: the `__` separator, because a dotted tool name cannot be registered.
