# recovery-orchestrator

The deep root-cause recovery layer (`docs/recovery-orchestration-mode.md`, §2). It is the
escalation target for `progress-guard`: when assistance (nudging) hasn't broken a loop,
`progress-guard` writes `.pi/recovery/sessions/<session id>/escalation.json`, and on the next
`turn_end` this extension enters recovery **once** for that signature. It reads, consumes and
clears (on `session_start`) only its own session's marker, so a child or a second session in the
same cwd cannot erase or act on it; a session without an id uses the flat
`.pi/recovery/escalation.json`, and a marker that names another session is ignored
(`tests/recovery-grounding-smoke.ts`).

## What it does

1. Writes a **recovery report scaffold** to `.pi/recovery/<n>-<signature>.md`, where `<n>` is the
   first free number from the attempt number up, so each entry gets a fresh report (scout
   findings, incumbent top-10, ranked synthesis, primary + backup plan, outcome;
   `tests/recovery-grounding-smoke.ts`). Its "recorded action history" section summarises the last
   30 entries of `.pi/trace.jsonl`, read from at most the final 256 KiB of the file and, when the
   live file holds fewer than 30, from the end of the rotated `.pi/trace.jsonl.1`
   (`tests/recovery-grounding-smoke.ts`). A field of the wrong type in a line (a non-string tool or
   target) is dropped rather than printed (`tests/recovery-grounding-smoke.ts`).
2. Drops a high-priority **`context-sieve` contribution** steering the §2 flow with the tools the
   model can call: fresh scouts through the `subagent` tool, one more `subagent` task given a
   digest of the history for the top-10 causes, synthesis, a primary + backup plan (it notes that
   `git-checkpoint` snapshots each turn on its own), the repair delegated to an `implementer`,
   then the `verify_completion` tool. It names no slash command; forking the session is left to
   the operator (`tests/recovery-grounding-smoke.ts`).
3. Bounds attempts per signature within one stuck episode (`PI_KIT_RECOVERY_MAX_ATTEMPTS`,
   default 2). Attempts clear on a passing board (a trusted verdict newer than the attempt, every
   source passing), a user turn, or `quietTurns` (20) turns without that signature, so resolved
   episodes do not add up to the cap. Writes do not clear them, so a cosmetic edit then a re-stall
   still reaches it (`tests/recovery-grounding-smoke.ts`). Attempt 2 at E3 or above with
   `workflow_run` active steers to a split instead of scouts (`tests/workflow-strategy-smoke.ts`).
   Past the cap it does not enter recovery again: it
   notifies the operator to escalate (dual-review) instead of spawning more (nothing pins the
   wording), emits `pi-kit:recovery-blocked` on the event bus, which stops this session's
   `/loop` (`autonomous-loop`) before it queues another turn, and records the disposition in
   `.pi/recovery/blocked-<session id>.json`. A `pi-kit:recovery-blocked` event naming another
   session does not stop the loop (`tests/liveness-containment-smoke.ts`).

## What it does NOT do

Nothing pins the three limits below; they describe what the code has no path to do.

- It never edits code or reverts changes — it plans and steers. Repairs happen through the
  delegated `implementer` after a `git-checkpoint`.
- It never emits a system prompt — `context-sieve` is the sole injection authority.
- It does not spawn sub-agents itself; the model calls the `subagent` tool per the steer.

## Trigger

- **Automatic:** `progress-guard` escalation marker (a repeat/oscillation/stall signature
  nudged `PI_KIT_GUARD_ESCALATE` times).
- **On demand:** a bare `/boost` in `progress-guard` writes the same marker and enters the
  same flow immediately (`tests/liveness-containment-smoke.ts`). There is no separate recovery
  command.

## Env

- `PI_KIT_RECOVERY_MAX_ATTEMPTS` (default 2) — recovery attempts per signature, until the
  attempts clear, before giving up to the operator.
- `PI_KIT_RECOVERY_SCOUTS` (default 3) — how many fresh scouts the steer asks for (nothing
  pins the default).

Ships in `long-horizon` and `self-improving` (the recovery-heavy tiers).

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | workflow |
| Tools | none |
| Commands | none |
| Hooks | `session_start`, `session_shutdown`, `input`, `turn_end` |
| Provides | none |
| Consumes | effort (when absent: hide), context (required) |
| Protection | none |
| Environment | `PI_KIT_RECOVERY_MAX_ATTEMPTS`, `PI_KIT_RECOVERY_SCOUTS` |
| Tests | none |
<!-- /generated:interface -->
