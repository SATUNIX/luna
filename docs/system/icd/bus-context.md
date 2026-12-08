# Bus: context

## Purpose

The context bus is a directory of JSON files. Modules that want text in the model's context write
a file there, and `context-sieve`, the one module that assembles what the model sees, reads them,
orders them, applies a token budget and injects them. The row is key `.pi/ctx-contributions/`,
carrier `file`, cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps context` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider (reads and injects) | `context-sieve` | |
| Consumer (declares it needs a reader; writes contribution files) | `autonomous-loop`, `caveman`, `conductor`, `goal-core`, `guidelines`, `memory-local`, `orchestrator`, `plan-mode`, `progress-guard`, `recovery-orchestrator` | none (required) |

Each writer requires `bus:context@1`, so the loadout check covers the need for `context-sieve`.

## What crosses the interface

One JSON file per contribution, under `<cwd>/.pi/ctx-contributions/sessions/<session id>/` when the
session id matches `^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$`, otherwise directly under
`<cwd>/.pi/ctx-contributions/`. Files are written through the safe-write helper, which will not
write through a committed symlink.

```json
{
  "id": "guidelines",
  "priority": 10,
  "budgetTokens": 2000,
  "content": "## Project Guidelines\n\n...",
  "channel": "system"
}
```

`id` (non-empty string) and `content` (string) are required. A non-finite or absent `priority`
reads as 0. `channel` is `"system"` or `"message"` and is optional: without it the ids
`memory-local`, `orchestrator`, `progress-guard`, `recovery-orchestrator`, `autonomous-loop` and the
sieve's own survivor id go to the per-turn hidden message, and every other id to the system prompt.
Higher `priority` comes first, ties break by `id`. `sieve-budget.json` in the same directory is the
sieve's own telemetry, not a contribution.

## Cardinality and absence

One reader. Every consumer is required (no suffix), so a loadout with a writer and no
`context-sieve` is refused, and `luna deps goal-core` reports that. With no reader the files would
only sit on disk; nothing else injects them.

## Versioning

Exact equality of the integer in `bus:context@1`. A breaking change adds a row at the next integer.
The file format has no version field of its own.

## Failure behaviour

The reader skips, without failing prompt assembly: a file over 262144 bytes, a file that is not
valid JSON, one that fails admission (`normalizeContribution`), a file whose modification time is
older than process start minus two seconds (a leftover from an earlier session), and a directory
that does not exist. An unusable directory (for example a refused symlink) leaves the contributions
empty. Budgets are in tokens, estimated at four characters each; an invalid
`PI_KIT_CTX_BUDGET_TOKENS` falls back to a default and is capped at half the model's window.

## Checks

- `tests/ctx-contributions-smoke.ts`: writers and the reader, per-session directories, leftovers.
- `tests/context-budget-smoke.ts`: the budgets and truncation.
- `tests/bus-contract-smoke.ts`: every consumer of `context` is required, and `luna deps goal-core`
  names `context-sieve`.
- `packages/core/verify.ts`: declarations and loadouts.

## Not covered

Nothing authenticates a writer: any process that can write the directory can contribute text. The
firewall and `protected-paths` classify the directory as a safety-control path against writes by
the agent (`tests/protected-paths-smoke.ts`), which does not affect modules that write it. `secret-guard`
and `protected-paths` name the path but do not declare the bus.
