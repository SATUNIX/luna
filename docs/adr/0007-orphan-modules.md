# ADR 0007: The four modules outside every profile

Status: accepted.

## Context

Four modules ship in no profile: `memory-local`, `schedule`, `auto-commit-on-exit` and
`mcp-router`. `mcp-router` registers no tool and carried a hook that did nothing. Existing ids must
keep working, and there is no telemetry that could show whether anyone loads these by hand.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| Delete | 4 | Breaks the rule that existing ids keep working, and needs a tombstone loader to soften it. |
| Keep and finish | 5 | Keeps the ids; finishing all four is work with no shown user. |

## Decision

Keep all four ids. Finish only what has a defined purpose.

- `memory-local`: kept as superseded and outside every profile. Its tools are renamed under
  ADR 0006. `memory-vault` imports its store, which is the migration path.
- `schedule` and `auto-commit-on-exit`: kept as opt-in and unchanged.
- `mcp-router`: becomes the documented place where Luna meets the Model Context Protocol. In this
  change it gets an interface document listing what exists (the shipped servers, the vendored
  bridge and the remote memory service) and loses its no-op hook. An outbound adapter is recorded
  in `docs/future-work.md` and is not built here: it needs a decision on a client dependency, a
  firewall rule for its tools and argument scanning by `secret-guard`, each with a test, before it
  ships.

No contract test is written for the three frozen modules beyond what the conformance suite applies
to every module.

## Consequences

- No installed configuration breaks.
- Three modules outside every profile may rot. The conformance suite still loads each of them.
- Until an adapter exists, the interoperability point is a document.

## How to reverse

Deleting a module later is a normal reviewed change with a changelog entry. Nothing in this
decision makes it harder.

## Debate record

The final call follows the judge's hybrid, narrowed in one respect: the judge described a two-step
plan for `mcp-router`, and only the first step is in scope. The second adds a runtime dependency
or a vendored client, which the constraints of this upgrade do not allow without its own decision.
