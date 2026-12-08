# skill-router

Progressive disclosure for skills: only core skills are listed in the system prompt; the rest (disable-model-invocation) are reachable through skill_search (BM25 over name/description/triggers) and deterministic trigger hints — one line per matching hidden skill, at most two per prompt, never repeated. /skills lists what is listed vs on-demand.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | workflow |
| Tools | `skill_search` (read_only) |
| Commands | `/skills` |
| Hooks | `session_start`, `session_compact`, `tool_call`, `before_agent_start`, `context`, `agent_end` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | none |
| Tests | none |
<!-- /generated:interface -->
