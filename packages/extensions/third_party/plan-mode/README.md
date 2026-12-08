# plan-mode

Read-only exploration mode: /plan toggle or --plan flag restricts tools to read-only set. Write/edit/bash are blocked until plan mode is exited.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | planning |
| Tools | none |
| Commands | `/plan` |
| Hooks | `session_start`, `tool_call` |
| Provides | none |
| Consumes | context (required) |
| Protection | none |
| Environment | none |
| Tests | none |
<!-- /generated:interface -->
