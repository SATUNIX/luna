# effort

Execution-effort control: five tiers (E1 Minimal to E5 Exhaustive) that set how deep and broad the agent works and how much it delegates, independent of thinking level, profile and permissions. /effort picks and saves the tier, one prompt contribution replaces the last at each user turn, and a shared ledger enforces concurrent/total/scout child limits at every depth.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | workflow |
| Tools | none |
| Commands | `/effort` |
| Hooks | `session_start`, `session_shutdown`, `session_compact`, `before_agent_start` |
| Provides | effort, protections |
| Consumes | input-owner (when absent: open) |
| Protection | every-install, child |
| Environment | `PI_KIT_EFFORT`, `PI_KIT_EFFORT_CAP`, `PI_KIT_EFFORT_PROMPT`, `PI_KIT_EFFORT_LEDGER`, `PI_KIT_EFFORT_CONFIG`, `PI_KIT_EFFORT_POLICY_DIR` |
| Tests | `tests/effort-smoke.ts`, `tests/effort-standing-smoke.ts` |
<!-- /generated:interface -->
