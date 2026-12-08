# human-console

Provides the local file-backed approval and question broker used by attended sessions and headless subagents. Requests are stored beneath `.pi/human-console` by default; set `PI_KIT_HUMAN_CONSOLE_DIR` to override that location.

It registers `ask_human` for concise, concrete questions. Questions and approval requests time out safely when no attended session resolves them. That includes a question put to an interactive UI that never answers: without a `timeoutMs` of its own it gives up after `PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS` (15 minutes by default) and returns "No human answered in time.", so nothing waits on a UI that is not there.

Answers are authenticated: each `resolved/<id>.json` carries an HMAC-SHA256 over the request id, the SHA-256 of the exact pending bytes and the decision, made with the key at `<agent directory>/human-console/response.key` (mode 0600 in a 0700 directory, created only by the interactive console when its session starts; a requester never creates it; `console-auth.ts`, kept identical in `tool-firewall` and `engagement-governance`). A requester deletes an answer whose MAC does not verify for its own request, audits `human_console_answer_rejected` and keeps waiting; a key or key directory that is missing, linked, foreign or open to other users makes the console unavailable. See `docs/autonomy-gate.md` and `tests/human-console-auth-smoke.ts`.

Pending requests live in `pending/` and answers in `resolved/`; both are removed once a request settles. A pending file that is malformed, has an unsafe id or has an unrecognised kind is quarantined as `<name>.json.invalid` for operator inspection rather than retried forever. That quarantine is capped at 50 files, oldest evicted first, so a repetitive bad producer cannot grow the directory without bound. The watcher tolerates an unusable pending path (for example a regular file where the directory belongs), reports it to stderr and keeps running, so it recovers once the path is usable again; a pending-scan failure is reported once per distinct error, and a single recovery line is logged when scanning resumes.

Approval requests from workflow agents carry their run id and action hash; for those, the console applies a run-scoped broker (`run-broker.ts`): at most 2 open prompts per run, identical actions grouped under one prompt, denials that stick for the rest of the run, no run grant for high-risk actions, and a pause with a No-first resume question once more than 10 distinct actions are approved. See `docs/script-workflows.md` and `tests/firewall-workflow-approvals-smoke.ts`.

An attended `ask_human` question waits while a workflow-run approval card is open, then asks with the time left; a timeout or turn abort while waiting answers nothing. The run broker can still open its two prompts per run, and child requests still wait behind them (`tests/firewall-overlay-queue-smoke.ts`).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | ui |
| Tools | `ask_human` (human_interaction) |
| Commands | none |
| Hooks | `session_start`, `session_shutdown` |
| Provides | input-owner |
| Consumes | workflow-control (when absent: refuse) |
| Protection | none |
| Environment | `PI_KIT_HUMAN_CONSOLE_DIR` |
| Tests | `tests/human-console-auth-smoke.ts`, `tests/human-console-broker-smoke.ts` |
<!-- /generated:interface -->
