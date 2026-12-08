# trigger-compact

Compacts context when token usage crosses a fixed threshold (default 100k, configurable) - only while pi auto-compaction (compaction.enabled) is on, only when it is below pi's own window-minus-reserve trigger, and never in a one-shot child session. A compaction that interrupts a live run is resumed once. Registers /trigger-compact and /compact-threshold [amount|off|on|reset|status].

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | workflow |
| Tools | none |
| Commands | `/trigger-compact`, `/compact-threshold` |
| Hooks | `turn_end`, `agent_settled` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_COMPACT_THRESHOLD_TOKENS`, `PI_KIT_COMPACT_COOLDOWN_MS`, `PI_KIT_INTERNAL_CHILD`, `PI_CODING_AGENT_DIR` |
| Tests | `tests/trigger-compact-threshold-smoke.ts` |
<!-- /generated:interface -->
