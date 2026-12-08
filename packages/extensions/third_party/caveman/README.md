# caveman

Compresses the agent's conversational output (to the human and to sub-agents) via a context-sieve contribution. Auto-off for report/doc writing (session-flip). Never compresses file, code, or report content.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | workflow |
| Tools | none |
| Commands | `/caveman` |
| Hooks | `session_start`, `input` |
| Provides | none |
| Consumes | context (required) |
| Protection | none |
| Environment | `PI_KIT_CAVEMAN_LEVEL`, `PI_CODING_AGENT_DIR` |
| Tests | `tests/caveman-smoke.ts` |
<!-- /generated:interface -->
