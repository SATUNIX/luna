# mcp-router

Stub. This extension does **not** route MCP tool calls or provide failover between MCP server
instances. On `session_start` it only notifies that it loaded as a stub; it registers no other
hook, tool or command. No profile loads it, and a user profile that adds it is refused
(`tests/user-profiles-smoke.ts`).

Where Luna meets the Model Context Protocol today is listed in `docs/system/icd/mcp.md`. An
outbound adapter is future work (`docs/future-work.md`).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stub |
| Category | execution |
| Tools | none |
| Commands | none |
| Hooks | `session_start` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | none |
| Tests | none |
<!-- /generated:interface -->
