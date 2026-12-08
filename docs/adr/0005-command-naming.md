# ADR 0005: Command naming

Status: accepted.

## Context

Shipped commands use three styles: 43 single words, 4 hyphenated names and 3 names with a colon
(`docs/upgrade/metrics/baseline.json`). pi treats a command name as an opaque string and splits
arguments at the first space. The command contract had checks for duplicates, shadowing and
manifest drift, and no rule about the shape of a name.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| Hyphenated, flat | 8 | Three names change; no handler moves; one new grammar check. |
| Colon namespaces | 4 | Forty-odd renames and aliases for a grouping pi does not understand. |
| Single word with sub-commands | 3 | Moves handlers between modules and opens new parsing in front of policy code. |

## Decision

One grammar for every command: lower-case words joined by hyphens,
`^[a-z][a-z0-9]*(-[a-z0-9]+)*$`. Verify fails on any other name.

- The three colon commands are renamed: `/engagement-reload-policy`, `/engagement-status` and
  `/engagement-actions`. Each old name stays registered on the same handler as a deprecated alias
  that warns once per process and then runs.
- A new command owned by one module is a single noun that takes its action as an argument:
  `/loadout`, `/mount list`. A hyphenated name is used only where the noun belongs to another
  module or to pi.
- Called with no argument such a command prints its usage; an unknown action reports an error and
  changes nothing.
- The only names exempt from the grammar are deprecated aliases, recognised by the alias
  description the contract already checks.

## Consequences

- 47 of 50 names do not change. Extension ids are untouched.
- Grouping is by convention: `/engagement` and `/engagement-status` belong to different modules.
- Two shapes coexist for multi-part actions, and the rule between them is about ownership.
- Sub-command families lose pi's completion for each action.

## How to reverse

Swap each alias and its target back: the handlers are shared, so only the registered names and the
grammar rule change.

## Debate record

The judge recommended this hybrid and the final call follows it without change.
