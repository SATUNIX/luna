# control-center

One navigable control centre for Luna: /menu (and alt+m) opens a searchable hub of levels and pages — profile, effort, thinking, security, autonomy, work, session, connect and system. Rows show their current value where a process registry publishes one, fall back to the typed command, and hold back any change that lowers oversight until a confirmation the terminal alone can answer.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | ui |
| Tools | none |
| Commands | `/menu`, `/status` |
| Hooks | `session_start`, `session_shutdown`, `agent_start` |
| Provides | controls, input-owner |
| Consumes | effort (when absent: hide), protections (when absent: hide), delegation (when absent: hide), compaction (when absent: hide), unattended (when absent: hide), subagents (when absent: hide), security (when absent: hide), remote-mirror (when absent: hide) |
| Protection | none |
| Environment | `NO_COLOR`, `PI_CODING_AGENT_DIR`, `PI_KIT_ASCII`, `PI_KIT_INTERNAL_CHILD`, `PI_KIT_REDUCED_MOTION` |
| Tests | `tests/command-menu-smoke.ts`, `tests/control-center-smoke.ts`, `tests/launch-screen-smoke.ts` |
<!-- /generated:interface -->
