# notify

Sends a native desktop notification when the pi agent finishes a turn and is waiting for input. Supports Windows Terminal, Kitty, and OSC 777 terminals.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | stable |
| Category | ui |
| Tools | none |
| Commands | none |
| Hooks | `agent_start`, `agent_end` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_NOTIFY`, `PI_KIT_NOTIFY_MIN_SECONDS` |
| Tests | `tests/notify-smoke.ts` |
<!-- /generated:interface -->
