# protected-paths

Blocks write/edit/bash writes to protected paths: secrets and agent-control surfaces under the coding firewall policy, git's hooks/, config and info/ under both policies, plus .git/, node_modules/ and agent definitions under the engagement policy (PI_KIT_PROTECTED_PATHS adds entries). Optional allowlist mode (PI_KIT_WRITE_ALLOWLIST) blocks writes to anything NOT allowlisted — the enforcement point for dream/print-mode runs.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | safety |
| Tools | none |
| Commands | none |
| Hooks | `tool_call` |
| Provides | protections |
| Consumes | none |
| Protection | locked, every-install, child |
| Environment | `PI_KIT_PROTECTED_PATHS`, `PI_KIT_WRITE_ALLOWLIST`, `PI_KIT_FIREWALL_PROFILE`, `PI_KIT_FIREWALL_CONFIG`, `PI_KIT_FIREWALL_FEEDBACK`, `PI_KIT_FIREWALL_APPROVALS`, `PI_KIT_FIREWALL_AUDIT_LOG`, `PI_KIT_UNATTENDED_CONTRACT`, `PI_KIT_FIREWALL_SESSIONS_DIR`, `PI_CODING_AGENT_DIR`, `PI_REMOTE_STATE_DIR` |
| Tests | `tests/protected-paths-corpus-smoke.ts`, `tests/protected-paths-smoke.ts` |
<!-- /generated:interface -->
