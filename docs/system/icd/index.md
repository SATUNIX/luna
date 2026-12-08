# Interface control documents

An interface control document (ICD) states, for one interface, exactly what crosses it, who is on
each side, and what happens when a side is missing or wrong. Each follows [the template](_TEMPLATE.md)
and describes what the code does. The system-wide view is in the other pages of this section.

## Module buses

One ICD for each row of `packages/core/buses.json`. The rules every bus shares (the declaration
grammar, versions, cardinality and the absence suffixes) are in
[ADR 0003](../../adr/0003-bus-declarations.md).

| ICD | One line |
|---|---|
| [bus-effort](bus-effort.md) | The effort tier, its budgets, and the one decision policy modules report signals to. |
| [bus-delegation](bus-delegation.md) | The launch contract for child sessions: `prepareChild` and `requiredForChild`. |
| [bus-protections](bus-protections.md) | The names of the protections that registered themselves in this process. |
| [bus-security](bus-security.md) | A frozen snapshot of the security level in force. |
| [bus-unattended](bus-unattended.md) | Whether an unattended boundary is in force, and its label. |
| [bus-compaction](bus-compaction.md) | The compaction threshold in force and why. |
| [bus-subagents](bus-subagents.md) | Counts of live, finished and failed child sessions and workflow runs. |
| [bus-workflow-control](bus-workflow-control.md) | Pause, resume, stop and skip for a live workflow run. |
| [bus-controls](bus-controls.md) | The registry of rows in the control centre. |
| [bus-input-owner](bus-input-owner.md) | Which overlay holds the keyboard, so two prompts never fight for it. |
| [bus-remote-mirror](bus-remote-mirror.md) | The terminal's own dialog functions, recorded on the host's ui object by remote-control. |
| [bus-context](bus-context.md) | Context contribution files, written by modules and assembled by context-sieve. |
| [bus-mounts](bus-mounts.md) | Which registered tool names belong to a mounted module. |

## Other interfaces

| ICD | One line |
|---|---|
| [manifest](manifest.md) | The module manifest `extension.json`: every field and what reads it. |
| [profile](profile.md) | The profile file, its authored source, and the operator's overrides. |
| [mount](mount.md) | The single-file mount format, the facade a mount receives, the ledger and the staging directory. |
| [mcp](mcp.md) | Where Luna meets the Model Context Protocol, and what is not built. |
