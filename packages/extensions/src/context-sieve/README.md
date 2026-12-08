# context-sieve

Single authority for model-visible system-prompt assembly. Collects contributions from other extensions via .pi/ctx-contributions/ files, enforces a token budget, and injects them as system-prompt and hidden-message context; deliberately leaves pi's native compaction summarization untouched.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | memory |
| Tools | none |
| Commands | none |
| Hooks | `session_compact`, `session_start`, `before_agent_start`, `session_before_compact` |
| Provides | context |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_CTX_BUDGET_TOKENS`, `PI_KIT_CTX_MESSAGE_BUDGET_TOKENS` |
| Tests | none |
<!-- /generated:interface -->
