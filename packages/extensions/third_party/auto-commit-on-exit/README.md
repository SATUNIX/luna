# auto-commit-on-exit

Opt-in (no profile enables it): commits uncommitted changes when the pi session shuts down, using the last assistant message as the commit message. Never stages the .pi/ directory.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | experimental |
| Category | execution |
| Tools | none |
| Commands | none |
| Hooks | `session_shutdown` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | none |
| Tests | `tests/auto-commit-smoke.ts` |
<!-- /generated:interface -->
