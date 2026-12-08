# Model Context Protocol (MCP)

## Purpose

Luna defines no wire protocol of its own for tools. MCP is the external standard, and this page
lists where Luna meets it today, with paths, and what is not built. Luna's own interfaces between
modules are the buses in [the index](index.md); none of them is MCP.

## Parties

| Party | Where | Role |
|---|---|---|
| Governance MCP server | `packages/container/mcp-servers/governance/` | Luna-written MCP server (server name `pi-system-governance`), stdio transport. |
| Memory MCP server | `packages/container/mcp-servers/memory-mcp/` | Luna-written MCP server (`pi-kit-memory-mcp`), stdio transport, plus a one-shot `--call` command line mode. |
| pi-mcp-adapter 7.0.1 | installed in the container image from `packages/container/tools/package.json` | Third-party pi package that starts the servers and gives the model one `mcp` proxy tool. Not written by Luna. |
| Adapter configuration | `packages/container/overlays/pi/mcp-adapter.json` | The servers that exist and their hardening flags. |
| `memory-mem0` | `packages/extensions/src/memory-mem0/` | Luna module whose default backend runs the memory server's script. |
| `tool-firewall` | `packages/extensions/src/tool-firewall/` | Decides every tool call, including the adapter's. |
| `engagement-governance` | `packages/extensions/src/engagement-governance/` | Treats `mcp` as the one allowed tool in MCP-only mode. |
| `mcp-router` | `packages/extensions/src/mcp-router/` | A stub that routes nothing. |

## What crosses the interface

The wire format is MCP over stdio (and, in the example engagement file, streamable HTTP for an
operator's own server). The Luna-written servers use `@modelcontextprotocol/sdk`, pinned in their
`package.json`, with a hand-kept type mirror at `packages/container/mcp-servers/types/mcp-sdk.d.ts`.

Governance server tools (registered in `index.ts`): `evidence_append`, `note_append`,
`checkpoint_append`, `task_state_read`, `task_state_update`, `memory_append`, `verification_append`,
`state_summary`. They append to hash-chained ledgers under the server's data root;
`memory_append` calls the memory server through `--call`.

Memory server tools: `memory_store`, `memory_search`, `memory_update`, `memory_list`, `task_create`,
`task_list`, `task_state_read`, `task_state_update`, `task_complete`, `checkpoint_append`,
`trace_append`, `trace_tail`, `state_summary`.

The adapter configuration, abridged:

```json
{
  "settings": { "toolPrefix": "server", "directTools": false, "autoAuth": false, "sampling": false,
                "elicitation": false, "allowInstall": false, "semanticSearch": false },
  "mcpServers": {
    "pi_system_governance": { "command": "node", "args": ["/opt/pi-agent/mcp-servers/governance/index.ts"], "lifecycle": "lazy" },
    "memory_mcp": { "command": "node", "args": ["/opt/pi-agent/mcp-servers/memory-mcp/index.ts"], "lifecycle": "lazy" }
  }
}
```

The image's `scripts/entrypoint.sh` replaces the live copy of this file with the overlay at every
start (the previous copy is kept as `.replaced`), because it is a security control. The Dockerfile
sets `PI_MCP_CONFIG_MODE=exclusive` and `MCP_DIRECT_TOOLS=__none__`, and the settings overlay loads
the adapter from the image and turns pi's own built-in MCP off (`-builtin:mcp`). The result is that
every MCP call reaches the firewall and the governance extension as a call to the single tool `mcp`.
The example `packages/container/engagement/mcp-servers.example.yaml` shows an operator adding a
Burp server; it is an example, not loaded configuration.

`memory-mem0`: with the default backend (`PI_KIT_MEMORY_BACKEND` unset, meaning `mcp`) the tools
`mem0_add` and `mem0_search` run `node <memory-mcp/index.ts> --call <tool> <json>` as a child
process with a short timeout. That is the memory server's command line mode, not an MCP session.
With `PI_KIT_MEMORY_BACKEND=mem0` they call a mem0 REST service at `MEM0_API_URL`;
`packages/container/mcp-servers/memory-mcp/docker-compose.yml` is a Qdrant service for a mem0 server
the operator runs. The module ships only in the experimental `self-improving` profile.

One companion in `packages/core/sources.json` bridges MCP: `pi-lean-ctx` (pinned `3.11.4`), opt-in
and in no profile. Its review entry records that, when its CLI is present, it registers whatever
tools that CLI's MCP server lists, using a vendored MCP client. The firewall sees those tools only as
unknown tools.

## Cardinality and absence

Outside the container image nothing in a profile starts an MCP server or loads `pi-mcp-adapter`.
`memory-mem0` needs only the server script (resolved from its own location, never the working
directory) and does not need the adapter. With the adapter absent, `engagement-governance`'s
`mcp` branch is never reached, and in MCP-only mode every other tool is blocked, so an engagement
without the adapter has no way to act.

## Versioning

The SDK and the adapter are pinned exactly: `packages/container/tools/package.json` pins
`pi-mcp-adapter` and the image build checks the installed version against the Dockerfile argument;
each server's `package.json` pins the SDK, and a validation script checks the type mirror names the
same version. Moving a pin is a reviewed change.

## Failure behaviour

How the firewall classifies MCP tools: it has no MCP-specific class. A tool name the policy table
does not hold (the adapter's `mcp`, or any `mcp__<server>__<tool>` name) is an unknown tool; the
policy's unknown default is `ask` (`policy-base.json`), so the operator is asked. An explicit
policy rule of `deny` or `ask` for a name always applies, and an explicit `allow` still has the
call's content analysed. The files that configure MCP (`mcp.json`, `mcp-adapter.json`) are
classified as safety-control paths: a write by the agent is high risk, a read is low
(`PROJECT_CONTROL` and `AGENT_AUTOLOAD` in `classify.ts`).

How `engagement-governance` treats MCP: it derives a capability from the `mcp` tool's input
(`mcp.tool.<tool>`, `mcp.search`, `mcp.list`, `mcp.describe.<tool>`, `mcp.connect.<server>`). MCP-only
mode blocks every tool other than `mcp` and the kit's own first-party tools with "MCP-only mode is
enabled; direct tools require PI_ALLOW_DIRECT_TOOLS=1". It is on when a complete, valid engagement
configuration (`engagement/scope.yaml` and `roe.yaml`) exists or when a partial or invalid one does
(it fails closed), and off when none exists; `PI_ALLOW_DIRECT_TOOLS=1` forces it off and `=0` forces
it on. A call through `mcp` to server `pi_system_governance` for one of the eight governance tools is
allowed as the local governance path; other `mcp` calls go through scope and rules-of-engagement
checks.

`mcp-router` is a stub. Its manifest has `status: "stub"`, hook `session_start` only, no tools and
no commands; on start it shows "mcp-router: loaded (stub)". It is in no profile, and a user profile
that adds it is refused.

`memory-mem0` reports a failed memory-server or REST call to the model and keeps a
circuit-breaker count (`CIRCUIT_THRESHOLD` in its `index.ts`).

## Checks

- `tests/container-static-smoke.ts`: the adapter pin, the hardening flags in `mcp-adapter.json`, the
  settings overlay, the SDK pin against the type mirror, and per-server file drift.
- `tests/governance-ledger-smoke.ts`, `tests/memory-mcp-ledger-smoke.ts`, and
  `npm run smoke:memory-mcp` (`packages/container/mcp-servers/memory-mcp/smoke.ts`): the servers'
  ledgers and tools. The governance server also has `packages/container/mcp-servers/governance/smoke.ts`.
- `tests/governance-smoke.ts`: MCP-only mode, its exemptions and `PI_ALLOW_DIRECT_TOOLS`.
- `tests/firewall-shell-smoke.ts`: unknown tool names including `mcp__vendor__*`, and writes to
  `mcp.json` and `mcp-adapter.json`; `tests/firewall-autoload-smoke.ts`: the agent-directory list.
- `tests/memory-mem0-smoke.ts`: both `memory-mem0` backends.
- `tests/user-profiles-smoke.ts`: a user profile that adds `mcp-router` is refused.
- Nothing runs the adapter against the servers end to end in the test suite.

## Not covered

Not built: Luna has no outbound MCP client or adapter of its own and no router. `mcp-router` does
not route calls or fail over between servers, and an adapter is recorded as [future work](../../future-work.md). Outside
the container image Luna loads no MCP server and the firewall has no MCP-specific rules beyond those
above. Luna defines no MCP extension or capability negotiation, and does not inspect the contents of
an MCP server's own tools. `sampling` and `elicitation` are off in the shipped adapter
configuration; no Luna code handles them.
