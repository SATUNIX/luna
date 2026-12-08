# orchestrator

Delegation policy over the guarded subagent tool: classifies requests, writes budgeted context-sieve contributions, honours user and effort restrictions, and requires trusted verifier completion. Shipped roles are resolved directly; project role copies are not materialised.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | planning |
| Tools | none |
| Commands | `/orchestrate`, `/orchestrate-plan`, `/orchestrate-implement-review` |
| Hooks | `session_start`, `input`, `tool_result`, `turn_end` |
| Provides | none |
| Consumes | effort (when absent: hide), context (required) |
| Protection | none |
| Environment | `PI_KIT_ORCH_THRESHOLD`, `PI_KIT_ORCH_DISABLE` |
| Tests | none |
<!-- /generated:interface -->
