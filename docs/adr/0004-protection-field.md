# ADR 0004: One protection field

Status: accepted.

## Context

Which modules are safety-critical was stated in several lists with three different meanings
(`docs/upgrade/VERIFIED_FINDINGS.md`, "What the safety lists mean"): a module the operator cannot
switch off, a module every install loads, and a module a child session must load when its parent
has it. The lists were literals in four files, with a two-member variant in a fifth, plus a table
of exemptions for `secret-guard` in three profiles.

The three rules are independent. `session-helpers` loads in every install and is not required in
children. `secret-guard` cannot be switched off where it is loaded, is required in children, and is
absent from three profiles.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| Four ordered classes, exemptions in the module | 4 | A ladder cannot encode the modules that exist: each rung implies the one below. |
| Strict mandatory with no exemptions | 3 | Forces `secret-guard` into three profiles that omit it for stated reasons, changing behaviour. |

## Decision

Neither option as argued. One manifest field, `protection`, holding a set of independent flags:

| Flag | Rule |
|---|---|
| `locked` | A user profile or override that removes the module is refused. Every shipped profile includes it unless that profile's own file says why not. |
| `every-install` | The installer adds it whatever was selected. A removal is ignored with a warning. |
| `child` | A child session must load it when its parent has it. |

Values, which keep today's behaviour exactly:

| Module | `protection` |
|---|---|
| `tool-firewall`, `protected-paths` | `locked`, `every-install`, `child` |
| `secret-guard` | `locked`, `child` |
| `delegation-guard`, `effort` | `every-install`, `child` |
| `session-helpers` | `every-install` |
| `engagement-governance` | `child` |

A profile that omits a `locked` module says so in its own file: `"omits": { "<module>": "<reason>" }`.
The profile check fails on an omission without a reason and on a reason for a module that is not
locked.

Every list is generated from the manifests: the shared protections table that modules carry a copy
of, the installer's required set, and the documentation table. If a manifest cannot be read at run
time, the launcher falls back to the generated table, never to an empty set. The `childGovernance`
manifest field is replaced by the `child` flag by a committed migration script.

## Consequences

- One place answers "is this module protected, and how".
- The flags admit combinations no module uses. That is accepted over a ladder that misdescribes the
  modules that exist.
- `locked` is a loader contract that stops accidents. It is not a security boundary: code in the
  same process can bypass it (ADR 0001), and the documents say so.
- `delegation-guard` still names itself and `effort` in code as well as carrying the `child` flag.
  The two agree, and a check verifies it.

## How to reverse

The migration script is one-way but small: restore the `childGovernance` field from the `child`
flag and the literal lists from the generated table, both of which hold the same members.

## Debate record

My own position before the debate was the four-class ladder. The red team showed it could not keep
behaviour identical: classing `tool-firewall` as `required` downgrades a refused removal to an
ignored one, and classing it `mandatory` contradicts `secret-guard`'s omissions. The judge's
independent flags encode what the code does, so the final call follows the judge, with one change:
omissions live in the profile that omits, as the judge said, and not in the module.
