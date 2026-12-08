# git-checkpoint

Snapshots the working tree to a shadow ref (refs/luna/checkpoints) when a turn finds it changed, skipping credential files, so /undo and /fork can restore code state; never touches the branch, index or stash.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | execution |
| Tools | none |
| Commands | `/checkpoints`, `/undo` |
| Hooks | `session_start`, `tool_result`, `turn_start`, `session_before_fork` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_CHECKPOINT_MAX` |
| Tests | `tests/git-checkpoint-smoke.ts` |
<!-- /generated:interface -->
