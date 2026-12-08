# subagent

Delegate tasks to specialized subagents in isolated context windows. Single and parallel (concurrency-limited, optional background) modes over JSON-mode pi subprocesses that load only the extensions the delegation guard grants (the parent's protections first). Built-in kit roles are always available; roles may set model, thinking, tools, skills (preloaded) and extensions. Esc cancels children. Also runs declarative workflows (packages/kit/workflows, ~/.pi/agent/workflows, .pi/workflows): deterministic step chains with a shared run directory, parallel groups, review gates and resume. The `workflow` tool runs JavaScript workflow scripts in a sandbox in the background (agent/parallel/pipeline hooks, journal and resume) and posts the result as a follow-up. A run given a result schema loads a child-only StructuredOutput tool and the host validates the submitted value itself.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | planning |
| Tools | `subagent` (delegation), `workflow_run` (delegation), `workflow_status` (read_only), `workflow_control` (process_control), `workflow` (delegation), `StructuredOutput` (verdict) |
| Commands | `/workflows` |
| Hooks | `session_start`, `session_shutdown`, `tool_call`, `before_agent_start` |
| Provides | subagents, workflow-control, input-owner |
| Consumes | delegation (when absent: refuse), effort (when absent: refuse) |
| Protection | none |
| Environment | `PI_KIT_NODE`, `PI_KIT_TRUSTED_PROJECT_ROLES`, `PI_KIT_SUBAGENT_INHERIT_MODEL`, `PI_KIT_SUBAGENT_CONCURRENCY`, `PI_KIT_SUBAGENT_STREAM_CAP_BYTES`, `PI_KIT_SUBAGENT_IDLE_TIMEOUT_MS`, `PI_KIT_SUBAGENT_MAX_RUNTIME_MS`, `PI_KIT_SUBAGENT_HEARTBEAT_MS`, `PI_KIT_SUBAGENT_APPROVAL_TIMEOUT_MS`, `PI_KIT_SUBAGENT_DEPTH`, `PI_KIT_SUBAGENT_MAX_DEPTH`, `PI_KIT_SUBAGENT_DETACH_SIGNAL`, `PI_KIT_SUBAGENT_STATE_DIR`, `PI_KIT_SUBAGENT_RETRIES`, `PI_KIT_SUBAGENT_RETRY_BACKOFF_MS`, `PI_KIT_SUBAGENT_EXTENSIONS`, `PI_KIT_SUBAGENT_DISCOVERY`, `PI_KIT_TOOL_RESULT_MAX_CHARS`, `PI_KIT_AGENTS_DIR`, `PI_KIT_SKILL_DIRS`, `PI_KIT_WORKFLOWS_DIR`, `PI_KIT_TRUSTED_WORKFLOWS`, `PI_KIT_STRUCTURED_OUTPUT_SCHEMA`, `PI_KIT_WORKFLOW_RUN_ID`, `PI_KIT_WORKFLOW_STEP` |
| Tests | `tests/subagent-containment-smoke.ts`, `tests/subagent-nesting-smoke.ts`, `tests/subagent-observability-smoke.ts`, `tests/subagent-progress-smoke.ts`, `tests/subagent-roles-isolation-smoke.ts`, `tests/workflow-builtin-smoke.ts`, `tests/workflow-control-smoke.ts`, `tests/workflow-hooks-smoke.ts`, `tests/workflow-kernel-regress-smoke.ts`, `tests/workflow-ledger-smoke.ts`, `tests/workflow-meta-smoke.ts`, `tests/workflow-notify-smoke.ts`, `tests/workflow-panel-smoke.ts`, `tests/workflow-plan-smoke.ts`, `tests/workflow-policy-smoke.ts`, `tests/workflow-recovery-smoke.ts`, `tests/workflow-redaction-smoke.ts`, `tests/workflow-registry-smoke.ts`, `tests/workflow-resume-smoke.ts`, `tests/workflow-sandbox-smoke.ts`, `tests/workflow-smoke.ts`, `tests/workflow-strategy-smoke.ts`, `tests/workflow-structured-smoke.ts`, `tests/workflow-telemetry-smoke.ts`, `tests/workflow-worktree-smoke.ts` |
<!-- /generated:interface -->
