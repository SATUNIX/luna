# tool-capture

Lossless capture of every tool call and its output, for audit and SIEM. Each call becomes a
`call` record (the exact arguments) and a `result` record (the exact content and details the
model saw, including firewall blocks). The two are joined by `toolCallId` and by the
firewall's `actionHash`.

| File | Role |
|---|---|
| `index.ts` | Hooks (`tool_execution_start` / `_end`, session start/shutdown), hashes, secret flagging or redaction, `/capture`. |
| `store.ts` | Per-process segments, lossless value encoding, content-addressed gzip blobs, rotation and compression, disk budget and pruning. |

The log lives in `~/.pi/agent/pi-kit/capture/` (0700), or in `PI_KIT_CAPTURE_DIR`. Values are
stored exact, secrets included and flagged per record; `PI_KIT_CAPTURE_REDACT=1` redacts them
instead. The full description, including the record format, retention and SIEM notes, is in
`docs/tool-capture.md`.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | execution |
| Tools | none |
| Commands | `/capture` |
| Hooks | `session_start`, `tool_execution_start`, `tool_execution_end`, `session_shutdown` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_CAPTURE`, `PI_KIT_CAPTURE_DIR`, `PI_KIT_CAPTURE_REDACT`, `PI_KIT_CAPTURE_MAX_BYTES`, `PI_KIT_CAPTURE_MIN_FREE_BYTES`, `PI_KIT_CAPTURE_SEGMENT_BYTES`, `PI_KIT_CAPTURE_INLINE_BYTES`, `PI_KIT_CAPTURE_MAX_BLOB_BYTES` |
| Tests | `tests/tool-capture-smoke.ts` |
<!-- /generated:interface -->
