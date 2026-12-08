# memory-vault

Durable memory in an Obsidian-compatible vault (default ~/.pi/vault): memory_save/search/forget tools, /remember and /memory, automatic per-turn recaps by a configurable cheap model (Projects/<project>/Recaps), promotion of flagged decisions/preferences/gotchas to deduplicated notes, and relevance-gated recall injected as a hidden message (never the system prompt). Replaces memory-local and imports its store once.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | memory |
| Tools | `memory_save` (memory_write), `memory_search` (read_only), `memory_forget` (memory_write) |
| Commands | `/remember`, `/memory` |
| Hooks | `session_start`, `session_compact`, `before_agent_start`, `context`, `agent_end`, `session_shutdown` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_VAULT`, `PI_KIT_RECAPS`, `PI_KIT_RECAP_MODEL`, `PI_KIT_MEMORY_AUTOPROMOTE`, `PI_KIT_MEMORY_RECALL_LIMIT`, `PI_KIT_MEMORY_MIN_SCORE`, `PI_KIT_MEMORY_DIR` |
| Tests | `tests/memory-recall-smoke.ts`, `tests/memory-vault-smoke.ts` |
<!-- /generated:interface -->
