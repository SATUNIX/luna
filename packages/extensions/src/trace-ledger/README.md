# trace-ledger

Structured observability ledger at layer 6. Records tool calls, tool results, agent boundaries, and turn summaries to `.pi/trace.jsonl`. Powers post-session analysis and provides raw material for the skill-forge self-improvement loop.

The ledger is never truncated. Before an append, a ledger over 4 MiB is renamed to
`.pi/trace.jsonl.1`, replacing the previous copy, and a fresh file is started; `/trace` reads a
bounded tail of the live file only (`tests/trace-ledger-bound-smoke.ts`).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | execution |
| Tools | none |
| Commands | `/trace`, `/usage` |
| Hooks | `session_start`, `tool_call`, `tool_result`, `turn_end`, `message_end` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | none |
| Tests | `tests/trace-ledger-bound-smoke.ts` |
<!-- /generated:interface -->
