# herdr

Optional herdr integration: inside a herdr pane it raises a herdr notification, and the pane's
blocked state, when Luna waits on an approval or a question, when a verify check fails, and when a
long run ends. Outside herdr it does nothing, except the operator's `/herdr` command: list
agents, read one's output, send one a prompt, open a workspace without focus. It never answers
another agent's dialog. Registers no tools.

Other extensions announce themselves on the `luna:attention` bus channel and never import this one.
See `docs/herdr.md` for events, variables and limits.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | ui |
| Tools | none |
| Commands | `/herdr` |
| Hooks | `session_start`, `agent_start`, `agent_end`, `message_end`, `session_shutdown` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `LUNA_AGENT_STATE_DIR`, `XDG_STATE_HOME`, `PI_KIT_HERDR`, `PI_KIT_HERDR_NOTIFY_MIN_SECONDS`, `HERDR_ENV`, `HERDR_PANE_ID`, `HERDR_SOCKET_PATH` |
| Tests | `tests/herdr-smoke.ts` |
<!-- /generated:interface -->
