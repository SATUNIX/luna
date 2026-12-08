# autonomous-loop

Autonomous loop mode. /loop <goal> activates; agent re-queues itself after each turn via pi.sendUserMessage followUp. /loop stop (operator) or the loop_complete tool (model) exits; an aborted or errored turn stops it. Max iterations guarded by PI_KIT_LOOP_MAX (default 20).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | workflow |
| Tools | `loop_complete` (task_state) |
| Commands | `/loop` |
| Hooks | `session_start`, `agent_end`, `session_shutdown` |
| Provides | none |
| Consumes | context (required) |
| Protection | none |
| Environment | `PI_KIT_LOOP_MAX` |
| Tests | none |
<!-- /generated:interface -->
