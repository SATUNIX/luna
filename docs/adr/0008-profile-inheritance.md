# ADR 0008: Inheritance for shipped profiles

Status: accepted.

## Context

The five shipped profiles each list every module they load. Four of them share most of
`balanced`'s list, and a module added to all of them is edited in up to five files. User profiles
already extend a shipped profile with `include: { add, remove }`.

The order of `include` is the load order. No rule of "parent order, then additions" reproduces any
existing child's order, and the five orders are not consistent with each other
(`docs/upgrade/VERIFIED_FINDINGS.md`). The only order rule the code enforces is that
`tool-firewall` loads before `engagement-governance`. Installed profiles are read as flat files by
the runtime, including when a user profile extends one.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| Operator's tree, every field inherited | 6 | Right shape; inheriting safety fields lets a child weaken them by leaving a key out. |
| Deeper tree | 4 | More sharing, more levels to read, and a reorder of every profile. |

## Decision

`balanced` is the only parent. `engagement`, `long-horizon` and `self-improving` extend it; `lite`
stays a flat root.

- **Only `include` is inherited.** Every shipped profile states its own `securityLevel` and
  `firewall`, and the profile check fails if either is missing. Other fields are stated or absent.
  Nothing can be weakened by omission, so no merge rule or null convention exists.
- **One level.** A shipped profile may extend only a profile that extends nothing.
- **Authored and flattened.** The authored files carry `extends` and `include: { add, remove }`.
  A generator writes the flat file each installed path already holds, so the runtime and user
  profiles read what they read today. Verify fails if a flat file differs from what its source
  produces.
- **Order.** Resolved order is the parent's order, minus removals, plus additions in the order the
  child states. Resolution fails on an unknown id, an addition already present, or
  `tool-firewall` after `engagement-governance`.
- **Order gate.** A profile's order may change only if loading it under the old order and the new
  one registers the same handlers for each event, and the same tools, in an order that makes no
  observable difference. A profile that fails the gate stays flat.
- `/loadout` shows, for the active profile, its parent and what it adds and removes.

## Amendments made while implementing

- **The order gate failed for all three children, so the authored form states positions.** The
  spike loaded each child under its existing order and under "parent order, minus removals, plus
  additions", recording which module registers a handler for each event. Under the appended order
  the handler sequence changed for five or six events per profile, including two whose handlers
  return a decision: `tool_call` (in `engagement`, `engagement-governance` would run after seven
  modules it now precedes; in all three, `goal-core` and `subagent` swap) and `input`
  (`recovery-orchestrator` would run after `caveman` and `orchestrator`). Tool registration order
  changed too. By the rule above all three would have stayed flat, which gives up the decision to
  adopt inheritance.
- **`include: { remove, place: [{ after, ids }] }` replaces `{ add, remove }`.** A placement puts
  ids directly after an anchor, and an id the parent already loads moves there. This reproduces
  each child's existing order exactly: the generated flat files hold the same module lists, in the
  same order, as before (`tests/loadout-smoke.ts`; the golden profile test shows no difference
  from inheritance). The cost is that a child states where its modules go, where the decision
  had hoped the order would follow from the parent.
- **The flat file keeps `extends`.** `/loadout` reads the installed file and needs the parent's
  name. Authored sources are in `packages/kit/profile-sources/`, outside the installed profiles
  directory, so nothing that lists that directory sees them.
- **`/loadout` also shows what moved**, since a move is a change a profile makes to its parent.

## Consequences

- A module added to `balanced` reaches three more profiles with no further edit, and the golden
  profile test shows that in each of them for a reviewer to read.
- `lite` does not share `balanced`'s list, so a module added to both is still edited twice.
- Fields other than `include` are repeated in each profile.
- The order gate tests registration order, not every handler's side effects.

## How to reverse

Delete the authored files and keep the flat ones: they are complete profiles and are what the
runtime reads.

## Debate record

The final call follows the judge. The red team found the fact that decided the mechanism: the
runtime reads a shipped profile's `include` as a flat list when a user profile extends it, so an
unflattened shipped file would hand a user profile only the difference.
