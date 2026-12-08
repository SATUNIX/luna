# custom-footer

Status bar: three densities (light, default, heavy) built from prioritised segments that survive narrow terminals, showing identity, model and thinking, profile and effort tier, context headroom, live agents, and the boundary, compaction and failure warnings first. Costs are labelled measured, estimated or unknown. Also live activity, tips and a todo checklist, and an ASCII cat whose face shows the agent's state (/footer cat on|off). /footer status is the accessible detail view; /footer light|default|heavy|off|config.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | ui |
| Tools | none |
| Commands | `/footer`, `/tips` |
| Hooks | `session_start`, `session_shutdown`, `agent_start`, `message_update`, `message_end`, `tool_execution_start`, `tool_execution_end`, `turn_end`, `agent_end`, `ui_prompt_start`, `ui_prompt_end`, `session_before_compact`, `session_compact`, `session_compact_failed`, `model_select`, `thinking_level_select` |
| Provides | none |
| Consumes | effort (when absent: hide), security (when absent: hide), unattended (when absent: hide), compaction (when absent: hide), subagents (when absent: hide) |
| Protection | none |
| Environment | `PI_KIT_COST_INPUT_PER_MTOK`, `PI_KIT_COST_OUTPUT_PER_MTOK`, `PI_KIT_COST_CACHE_READ_PER_MTOK`, `PI_KIT_COST_CACHE_WRITE_PER_MTOK`, `PI_KIT_TIPS`, `PI_KIT_TODO_WIDGET`, `PI_KIT_TODO_FILE`, `PI_KIT_ASCII`, `PI_KIT_CAT`, `PI_KIT_FIREWALL_CONFIG` |
| Tests | `tests/status-bar-smoke.ts` |
<!-- /generated:interface -->
