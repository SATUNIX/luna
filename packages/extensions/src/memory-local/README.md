# memory-local

Superseded by memory-vault (which imports its store once); kept for operators who load it explicitly. Its tools are local_memory_store, local_memory_search, local_memory_delete and local_memory_stats; the old memory_* names remain as deprecated aliases, and memory_search is aliased only when no other extension owns that name. Persistent memory stored in ~/.pi/agent/memory-local with keyword fallback and optional LM Studio semantic embedding search. Automatically recalls relevant memories into a context-sieve contribution on non-trivial input, in addition to manual memory_search.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | experimental |
| Category | memory |
| Tools | `local_memory_store` (memory_write), `local_memory_search` (read_only), `local_memory_delete` (memory_write), `local_memory_stats` (read_only), `memory_store` (deprecated alias of `local_memory_store`), `memory_search` (deprecated alias of `local_memory_search`), `memory_delete` (deprecated alias of `local_memory_delete`), `memory_stats` (deprecated alias of `local_memory_stats`) |
| Commands | none |
| Hooks | `session_start`, `input` |
| Provides | none |
| Consumes | context (required) |
| Protection | none |
| Environment | `PI_KIT_MEMORY_DIR`, `PI_KIT_MEMORY_MAX_ENTRIES`, `LMSTUDIO_BASE_URL`, `PI_KIT_EMBED_MODEL` |
| Tests | none |
<!-- /generated:interface -->
