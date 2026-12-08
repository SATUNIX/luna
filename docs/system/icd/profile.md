# Profile file

## Purpose

A profile names the modules a session loads, in load order, together with the gate it installs
(firewall policy and mode, security level) and the kit skills and prompts it hides. This ICD
states the file shapes, the order in which they combine, and the checks. The operator's procedures
(switching, writing your own, the lite profile) are in [Profiles](../../profiles.md).

## Parties

| Role | Party |
|---|---|
| Provider | Shipped profiles `packages/kit/profiles/*.json`; authored sources `packages/kit/profile-sources/*.json`; the operator's overrides file `<agent dir>/pi-kit/overrides.json`; the operator's own profiles `<agent dir>/pi-kit/profiles/<name>.json`. |
| Consumer | The installer `packages/core/install.ts` through `packages/core/lib/profiles.ts`; the generator `packages/core/generate.ts`; `/profile` and `/loadout` in `session-helpers` (through `packages/core/shared/loadout.ts` and `shared/user-profile.ts`); `luna loadout` and `luna deps` (`packages/core/lib/loadout-cli.ts`, `deps-cli.ts`); `packages/core/profile-check.ts`; `packages/core/verify.ts`. |

Shipped profiles today: `balanced`, `lite`, `engagement`, `long-horizon`, `self-improving`.
`engagement`, `long-horizon` and `self-improving` are generated from sources that extend `balanced`.

## What crosses the interface

The shipped (flat) profile, read by `parseProfile` in `packages/core/lib/profiles.ts`. Unknown keys
are dropped, not rejected, except inside `settings.compaction`, where an unknown key is an error.

```json
{
  "name": "engagement",
  "description": "text",
  "experimental": false,
  "extends": "balanced",
  "memento": false,
  "pinnedCommands": ["engagement"],
  "securityLevel": "guarded",
  "firewall": { "policy": "engagement", "mode": "manual" },
  "settings": { "compaction": { "enabled": true, "reserveTokens": 4096, "keepRecentTokens": 6000 } },
  "skills": { "excludeCategories": ["maintainer"], "exclude": ["name"], "only": ["name"] },
  "prompts": { "exclude": ["name"], "only": ["name"] },
  "omits": { "secret-guard": "why a locked protection is left out" },
  "include": ["tool-firewall", "effort"]
}
```

`firewall.policy` is `coding` or `engagement`; `mode` is `auto` or `manual`; `securityLevel` is one
of the levels the firewall accepts, and when absent is `guarded` for a profile named `engagement`
and `balanced` otherwise. `include` lists kit modules by `name` and companion packages from
`packages/core/sources.json`; order is load order. `omits` is read by `lib/protection-coverage.ts`
and by `/loadout`; the loader's schema does not list it.

The authored source (`packages/kit/profile-sources/<name>.json`): `name` equal to the file name,
`extends` naming a shipped profile that itself extends nothing, its own `securityLevel` and
`firewall` (only the module list is inherited), and `include` as a change to the parent's list.

```json
{
  "name": "engagement",
  "extends": "balanced",
  "securityLevel": "guarded",
  "firewall": { "mode": "manual", "policy": "engagement" },
  "include": {
    "remove": ["secret-guard"],
    "place": [{ "after": "human-console", "ids": ["engagement-governance"] }]
  }
}
```

The overrides file, normalised by `normalizeOverrides` (unknown keys and non-string names dropped):

```json
{
  "extensions": { "add": ["name"], "remove": ["name"] },
  "skills": { "exclude": ["name"], "include": ["name"] },
  "prompts": { "exclude": ["name"], "include": ["name"] }
}
```

The operator's own profile has `name` (the file's stem), `description`, `extends` (a shipped
profile or `blank`), and optional `extensions.add`/`remove`, `skills.exclude`, `prompts.exclude`.
Any other key is refused. It inherits the base's firewall, security level and settings.

## Cardinality and absence

Resolution order, from the code:

1. `generate.ts` resolves each source against its parent with `resolveInclude`
   (`packages/core/shared/loadout.ts`): remove the listed ids, then for each `place` entry move or
   insert `ids` directly after `after`. It writes the flat file, keeping `extends`.
2. The installer loads the shipped profile of that name, else the operator's profile of that name
   resolved against its base (`loadAnyProfile`).
3. `applyExtensionOverrides` removes `extensions.remove`, then appends `extensions.add` names not
   already present.
4. With `--only`, the named modules plus the every-install modules; with `--all`, every module.
5. Skills and prompts hidden are the profile's exclusions (by category, name, or everything not in
   `only`) plus the overrides' exclusions, minus the overrides' `include` names
   (`excludedSkills`, `excludedPrompts`).
6. The bus loadout check (`loadoutProblems`) runs on the result.

A missing overrides file means no overrides. A missing profile name is an error that lists the valid
names (exit status 2).

## Versioning

The profile has no version field. Inheritance is one level: a source may extend only a profile that
extends nothing. A rename of a profile or module is handled by migration tables in
`packages/core/shared/profile-names.ts`, which map stored old names on read.

## Failure behaviour

| Condition | Result |
|---|---|
| Overrides file unreadable, not JSON, or not an object | The install stops and changes nothing. |
| Overrides remove a locked protection | Refused whole with an error. |
| Overrides remove an every-install module that is not locked | The removal is ignored, with a warning. |
| Overrides name an extension, skill or prompt this kit no longer has | Dropped, with a warning. |
| Source removes an id the parent lacks, places an id twice, places after a missing anchor, or loads `tool-firewall` after `engagement-governance` | `generate.ts` reports it; `verify.ts` fails. |
| Flat file differs from what its source generates, or states `extends` with no source | `verify.ts` fails; `npm run catalog` rewrites. |
| Unknown firewall policy or mode, unknown security level | Refused; no fall back to another policy. |
| A non-experimental profile includes a `stub` or `experimental` module | `profile-check.ts` and `verify.ts` fail. |
| A shipped profile has an unmet required bus | `verify.ts` fails; `install` refuses it. A narrowed selection (`--only`, overrides) is warned about, not refused. |
| A locked protection missing from a shipped profile with no `omits` entry | `lib/protection-coverage.ts` reports it. |
| User profile with unknown key, a locked or every-install module in `remove`, or a shipped name | Refused whole; never applied without the removal. |

## Checks

- `tests/loadout-smoke.ts`: inheritance, `resolveInclude` refusals, and the loadout screen.
- `tests/golden-profiles-smoke.ts`: every shipped profile still resolves to the recorded module
  list, order, filters and gate; a difference needs a reasoned entry in
  `tests/fixtures/golden-profiles.accepted.json`.
- `tests/user-profiles-smoke.ts`: the operator's own profiles and the overrides rules.
- `tests/profile-protections-smoke.ts`, `tests/profile-safety-smoke.ts`,
  `tests/install-profile-filter-smoke.ts`, `tests/profile-transaction-smoke.ts`: protections,
  gate and filters in the installer.
- `tests/bus-contract-smoke.ts`: every shipped profile is a complete bus loadout.
- `packages/core/profile-check.ts`: each profile installs against a scratch settings file and every
  module in it loads against a fake pi; `packages/core/verify.ts` runs the generation drift and
  status checks.

## Not covered

The kit does not check that a profile suits a model or a window beyond the `settings.compaction`
block it may carry. Which modules a profile loads is never stated in a manifest. The effect of an
override on a session already running is not covered: overrides apply at install or profile switch.
