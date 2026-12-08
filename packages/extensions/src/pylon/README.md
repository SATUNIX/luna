# pylon

The mount adaptor: loads the single-file modules the operator approved and registers the tools
each one declared, as `<id>__<tool>`. It also provides `/mount` and the `mount_propose` tool, which
stages code the agent wrote for the operator to review.

A mounted module runs with full host privileges. This module decides which bytes run and what they
may add to a session; it contains nothing. The operator guide, the file format, every enforced
control and what is not covered are in `docs/mounts.md`; the decision is
`docs/adr/0001-mount-trust-model.md`.

- Ledger and file format: `shared/mounts.ts` (a generated copy of `packages/core/shared/mounts.ts`,
  which the `luna mount` commands in `packages/core/lib/mount-cli.ts` also use).
- Bus: provides `mounts` (`{ version, has(toolName), list() }`), which `tool-firewall` reads to keep
  a mounted tool at "ask" or stricter and `session-helpers` reads for `/loadout`.
- When it is absent: no mount loads, `mount_propose` does not exist, and the ledger is left alone.
- Tests: `tests/mount-smoke.ts`, `tests/mount-redteam-smoke.ts`.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | experimental |
| Category | execution |
| Tools | `mount_propose` (skill_write) |
| Commands | `/mount` |
| Hooks | `session_start` |
| Provides | mounts |
| Consumes | protections (required) |
| Protection | none |
| Environment | none |
| Tests | `tests/mount-smoke.ts`, `tests/mount-redteam-smoke.ts` |
<!-- /generated:interface -->
