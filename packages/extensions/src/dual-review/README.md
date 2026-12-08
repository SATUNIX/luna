# dual-review

Spawns a second pi reviewer agent on git diffs, as a read-only child governed by delegation-guard (the parent's protections, the effort ledger; nothing starts without the guard). /review or dual_review tool. Set DUAL_REVIEW_MODEL to route to a different model; uses the primary model if unset.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | experimental |
| Category | execution |
| Tools | `dual_review` (delegation) |
| Commands | `/review` |
| Hooks | `session_start`, `input`, `session_shutdown`, `session_before_switch` |
| Provides | none |
| Consumes | delegation (when absent: refuse), effort (when absent: hide) |
| Protection | none |
| Environment | `DUAL_REVIEW_MODEL` |
| Tests | `tests/dual-review-smoke.ts` |
<!-- /generated:interface -->
