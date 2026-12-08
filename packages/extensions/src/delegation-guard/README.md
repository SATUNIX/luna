# delegation-guard

The single launch contract for child pi sessions. Every delegation path (subagents, workflows, completion review, conductor specialists and validators) gets its extension arguments and environment here: mandatory protections and task governance always load, a missing protection refuses the launch, the launch reserves against the shared effort budget, and the child verifies before any tool runs that everything required registered itself, otherwise it blocks all tools and exits.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | safety |
| Tools | none |
| Commands | none |
| Hooks | `session_start`, `session_shutdown`, `tool_call` |
| Provides | delegation, protections |
| Consumes | effort (when absent: refuse) |
| Protection | every-install, child |
| Environment | `PI_KIT_CHILD_REQUIRE`, `PI_KIT_SUBAGENT_EXTENSIONS`, `PI_KIT_EXTENSIONS_ROOT` |
| Tests | `tests/delegation-guard-smoke.ts` |
<!-- /generated:interface -->
