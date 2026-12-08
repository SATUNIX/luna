# handoff

Appends a timestamped handoff note to HANDOFF.md on session shutdown or via /handoff command. LM-powered summary is a future enhancement.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | workflow |
| Tools | none |
| Commands | `/handoff` |
| Hooks | `session_shutdown` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_HANDOFF_FILE`, `PI_KIT_HANDOFF_AUTO` |
| Tests | `tests/handoff-smoke.ts` |
<!-- /generated:interface -->
