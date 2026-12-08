# conductor

Durable engagement lifecycle, independent validator dispatch, and verifier-board-gated phase transitions.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | planning |
| Tools | `dispatch_validator` (delegation), `dispatch_specialist` (delegation) |
| Commands | `/engagement` |
| Hooks | `before_agent_start`, `tool_call` |
| Provides | none |
| Consumes | delegation (when absent: refuse), input-owner (when absent: open), context (required) |
| Protection | none |
| Environment | none |
| Tests | `tests/conductor-agent-synth-smoke.ts`, `tests/conductor-engagement-smoke.ts`, `tests/conductor-recursion-smoke.ts`, `tests/conductor-specialist-bounds-smoke.ts`, `tests/conductor-validator-smoke.ts` |
<!-- /generated:interface -->
