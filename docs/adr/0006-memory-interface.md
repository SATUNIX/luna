# ADR 0006: Memory interface

Status: accepted.

## Context

Three modules store memory: `memory-vault` (in the shipped profiles), `memory-mem0` (a remote
store, in one profile) and `memory-local` (superseded, in no profile). `memory-vault` and
`memory-local` both register a tool named `memory_search`. pi keeps the first registration and
discards the second without a message (spike 1), so which store answers depends on load order.

The brief sketched an exclusive memory slot with one canonical verb set. That was put to debate.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| One verb set, exclusive slot | 4 | Either removes mem0 from the model or changes a shipped profile; a second backend becomes a hard error. |
| Backend-prefixed names, several may load | 7 | No profile changes; the collision is removed by renaming the superseded module's tools. |

## Decision

Backend-prefixed names, and more than one store may load. There is no exclusive slot and no
cross-backend verb set until three interchangeable stores exist.

- `memory-vault` keeps `memory_save`, `memory_search` and `memory_forget`. They are its names, not
  a contract. `memory-mem0` keeps `mem0_add` and `mem0_search`.
- `memory-local`'s tools become `local_memory_store`, `local_memory_search`, `local_memory_delete`
  and `local_memory_stats`. The old names `memory_store`, `memory_delete` and `memory_stats` remain
  as deprecated aliases that warn once and delegate.
- `memory_search` has a defined rule: `memory-local` registers it as an alias only when no other
  loaded module owns that name. Otherwise it skips the alias and says so once. The owner never
  changes silently.
- A tool entry in a manifest may carry `aliasOf`. Verify fails on a tool name declared by two
  modules unless all but one declare it as an alias. The firewall's table is generated from the
  manifests, so an alias has the risk of its target.

## Consequences

- The measured tool-name collision is gone, and a future one fails verify.
- In the one profile that loads two stores the model still sees two search tools and may pick the
  wrong one.
- An operator cannot swap one store for another through the loadout alone.
- `mem0_add` is rated like a local write although it sends data to a remote service.

## How to reverse

Rename `memory-local`'s tools back and delete the aliases. To adopt a slot later, add a bus row
with `exclusive` cardinality (ADR 0003) and have each store provide it; no stored data changes.

## Debate record

The final call follows the judge and therefore departs from the brief's sketch of a slot with
canonical verbs. The deciding evidence is the red team's: forcing one verb set either hides the
remote store from the model in a shipped profile or makes the model guess which store answers, and
the rule of three is not met by two real stores and one superseded one.
