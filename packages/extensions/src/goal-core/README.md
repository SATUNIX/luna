# goal-core

Explicit goal management with definition-of-done tracking. Stores the active goal in `.pi/GOAL.yaml` and writes a contribution file for context-sieve to inject. /goal sets or clears the current goal, persisting its full text losslessly including line breaks (a multi-line goal additionally writes a JSON-encoded `goal_full:` scalar while `goal:` keeps the first line for the other single-line readers; legacy unquoted `goal:` lines still read back unchanged; `tests/ctx-contributions-smoke.ts`). goal-core contributes goal context to context-sieve's selection, under the session's own contribution directory (`tests/ctx-contributions-smoke.ts`), but context-sieve does not summarise compaction. Only `/goal` writes the file: the tool firewall classes an agent write to `.pi/GOAL.yaml` as a high safety-control change (`tests/firewall-shell-smoke.ts`) and `protected-paths` blocks it (`tests/protected-paths-smoke.ts`).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | planning |
| Tools | none |
| Commands | `/goal` |
| Hooks | `session_start`, `message_end`, `turn_end`, `tool_call`, `agent_start`, `agent_end`, `session_shutdown` |
| Provides | none |
| Consumes | context (required) |
| Protection | none |
| Environment | `PI_KIT_CEILING_TURNS`, `PI_KIT_CEILING_USD`, `PI_KIT_CEILING_SECONDS` |
| Tests | none |
<!-- /generated:interface -->
