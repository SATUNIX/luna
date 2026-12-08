# Verified findings

The prior analysis of this repository was treated as a set of hypotheses. Each claim was checked
against the code on `main` at `954e3ad` by three verification agents, and the counts that matter
were re-measured by the committed metrics script (`scripts/upgrade-metrics/collect.ts`, results in
`metrics/baseline.json`). Where an agent and the script disagree, the script's method is stated in
its `how` field and the difference is explained below.

## Summary

| Claim | Verdict | What is actually true |
| --- | --- | --- |
| pi globs `packages/extensions/{src,third_party}/*/index.ts` | confirmed | Two globs and a `_template` exclusion in `package.json`. They apply only to an `--all` install; a profile install replaces them with literal paths. |
| The installer writes a profile-filtered path list into `settings.json` | confirmed | `packages[<kit>].extensions` is an include list of exact paths (`packages/core/lib/settings.ts:264-286`). Skills and prompts are exclude patterns. |
| `/profile` re-runs the installer, verifies, reloads, rolls back | confirmed | `packages/extensions/src/session-helpers/profile-switch.ts:335-407`. Package operations already run are reported, not undone. |
| Extensions share state through `Symbol.for("pi-kit.*")` registries, none declared | confirmed | 13 registries and 53 access sites outside tests and generated copies (the script). The reported per-registry counts were low: effort 23, protections 15, delegation 15, input-owner 8 across the whole tree including tests. No manifest field names a registry. |
| Three overlapping taxonomies | confirmed | `category` (required, 6 values), `tier` and `layer` (optional). `tier` and `layer` have no reader in code. `category` only groups generated pages. |
| Five extensions lack tier or layer | confirmed | compress, kit-update, save, session-helpers and `_template` lack both. |
| Skills use 10 categories in another vocabulary | confirmed | The skill category drives behaviour: `skills.excludeCategories` in three profiles decides which skills install. It is not a label. |
| Adding a tool touches scaffold, every profile, catalog, the firewall table, `SHARED_COPIES`, test scripts, docs | partly true | The dry run needs 7 manual steps and 5 hand-edited files, 3 of them outside the module (one profile, and the firewall table twice because it has a byte-identical mirror). Only one profile is touched, not every profile. `SHARED_COPIES` and test scripts are touched only when the module uses a shared helper or adds a test. No check requires the firewall entry: a tool without one silently falls to `defaults.unknown` (ask). |
| `npm run catalog` writes `profiles` back into `extension.json` | confirmed | `packages/core/sync-manifest-profiles.ts` rewrites the array by regular expression; `verify` fails when it differs. Data flows both ways. |
| 83 tools listed centrally in the firewall policy | confirmed | 83 entries; 38 belong to in-repo modules, 45 to pi itself and companion packages. |
| Overlapping safety lists | partly true | There are more copies than reported: `MANDATORY_PROTECTIONS` exists as four literal copies plus a two-member variant in session-helpers. The lists do not all mean the same thing (see below). |
| `secret-guard` loads in 2 of 5 profiles | confirmed | balanced and long-horizon. The other three carry a recorded exemption in `packages/core/lib/protection-coverage.ts`. |
| `memory_search` is registered twice; backends use different verbs | confirmed | memory-vault and memory-local both register it. No shipped profile loads both, and nothing enforces that. |
| Commands mix three styles | partly true | 50 commands: 43 single words, 4 kebab-case, 3 colon-namespaced. No duplicates. |
| Only user profiles support `extends` | confirmed | The five shipped lists share 22 names; balanced is a strict subset of long-horizon and lite is a subset of engagement, long-horizon and self-improving. |
| No middle path for user- or agent-authored code | confirmed | In-repo scaffold, a pinned npm package (operator only, needs a terminal) or pi's own extension directory, whose tools are unknown to the firewall. |
| Sizes: subagent 11.2k, tool-firewall 7.9k, control-center 3k, mcp-router 12 lines | partly true | 11,415, 7,851 and 2,968 lines without generated copies; mcp-router is 11 lines. |
| Four extensions are in no profile | confirmed | mcp-router, memory-local, schedule, auto-commit-on-exit. |
| `MODULARITY.md` names a `full` profile; two authoring guides duplicate each other | partly true | `full` appears in one example snippet. The two guides overlap but are not copies; one links to the other. Two more stale references exist in current docs: `/llama` and `/pi-improve`. |

## What the safety lists mean

The five lists were reported as redundant. They encode three different rules, and only the copies
are redundant:

| Rule | Where it lives today | Members |
| --- | --- | --- |
| A user profile or `overrides.json` may not switch this off | `MANDATORY_PROTECTIONS`, four literal copies kept equal by tests | tool-firewall, secret-guard, protected-paths |
| Every install loads this | `requiredProfileExtensions` in `packages/core/distribution.json` | tool-firewall, protected-paths, delegation-guard, effort, session-helpers |
| A child session must load this when its parent has it | the `childGovernance` manifest flag, read at run time by delegation-guard | delegation-guard, effort, engagement-governance, secret-guard, tool-firewall, protected-paths |
| A blank user profile starts from these | `BLANK_INCLUDE`, a hand-written union of the first two rules | six names |
| A shipped profile may go without a protection | `PROTECTION_EXEMPTIONS`, per profile, with a reason | secret-guard in lite, self-improving and engagement |

A child never has more governance than its parent: `requiredForChild()` requires a protection only
when the parent registered it.

## Facts the prior analysis missed

- Extensions may not import `packages/core` or each other (`packages/core/verify.ts:222-232`).
  Shared code reaches them as generated copies. Any shared accessor must travel the same way.
- Nothing checks `registers.tools` against the code. A tool registered but not declared passes
  `verify`, and so does a declared tool that does not exist.
- The firewall keys its policy on the tool name alone. A renamed tool becomes an unknown tool
  unless the policy changes with it, and a foreign tool that reuses an allowed name inherits its
  rating.
- The protections registry adopts whatever object is already under its symbol. Code that loads
  first can plant a registry that reports protections which never loaded (spike 4).
- Profile include order is load order, and `profile-check` requires tool-firewall before
  engagement-governance. Inheritance must not reorder a resolved list.
- Eleven manifest fields have no reader at all: `tier`, `layer`, `platforms`, `pulls`,
  `provenance`, `homeRepo` and four of the five `runtime` lists, plus `$schema`.
- The baseline suite is 237 of 240 green in the cloud container. The three failures occur on the
  untouched `main` checkout there: two expect a refusal that uid 0 does not get, one
  (`smoke:autonomy-cli`) fails on a dated commit count.

## Evidence

The agents' tables follow unedited except for layout. Line numbers refer to `954e3ad`.

### Loading and profiles

| # | Claim | Verdict | Evidence | Correction |
|---|---|---|---|---|
| 1 | pi globs `packages/extensions/{src,third_party}/*/index.ts` | confirmed | `package.json:70-75` lists `packages/extensions/src/*/index.ts`, `packages/extensions/third_party/*/index.ts` and the negation `!packages/extensions/src/_template/index.ts`. Command: `grep -n '"pi"' -A8 package.json`. | Two separate globs plus a `_template` exclusion, not one brace glob. This applies only to an unfiltered `--all` install. Profile installs replace the globs with literal paths (see 2). |
| 2 | Installer writes a profile-filtered path list into `settings.json` | confirmed | The key is `packages[<kit entry>].extensions`, an array of literal repo-relative paths. Each is `packages/extensions/src/<name>/index.ts` or `packages/extensions/third_party/<name>/index.ts` (`packages/core/lib/paths.ts:58-62`, `extensionRelPath`). They are built at `packages/core/install.ts:688-692`, which filters out `avenue==="external"`. They are written by `mergePackageBlock` (`packages/core/lib/settings.ts:264-286`; `entry.extensions =` at line 274), called at `install.ts:780`. The file is `settingsPath` (`install.ts:213-215`), global or `<cwd>/.pi/settings.json`. | This is an include list of exact paths. There are no globs and no `!` patterns for extensions, and `--all` skips it (`install.ts:670`, `shouldFilterExtensions = !all`). The entry is a string promoted to an object `{source, extensions[, skills][, prompts]}`. Skills and prompts are exclude lists using `!packages/kit/skills/<n>/SKILL.md` and `!packages/kit/prompts/<n>.md` (`settings.ts:275-282`; `profiles.ts` near line 440). `skills` and `prompts` are set when the filter is non-empty and deleted when empty. |
| 3 | `/profile` re-runs installer, verifies, reloads, rolls back on failure | confirmed | The command is `pi.registerCommand("profile", ...)` at `packages/extensions/src/session-helpers/index.ts:1150`. It calls `runSwitch` (`index.ts:733`), which calls `transactionalSwitch` (`packages/extensions/src/session-helpers/profile-switch.ts:335`). Stages are snapshot, install, verify (`verifySwitch`), then reload (`profile-switch.ts:335-407`). Any failure calls `rollback()`, which runs `restoreSnapshots`. On a reload failure it also calls `reloadOld`. | It runs the installer as a child process: `install.ts --profile <t> --yes --settings-only --no-migrate`, plus `--scope` and `--mode` (`index.ts:1306-1313`), with a 120s timeout. `--settings-only` skips the verify gate and re-registration (`install.ts:23-25`, `731`) and has its own in-installer snapshot and rollback (`install.ts:240-260`). Rollback restores files only. Package operations that already ran are not undone and are reported (`packageChanges`). A switch that lowers the security level asks for confirmation first. It also offers `--capture-overrides`. |
| 4 | Shipped profiles are flat, heavily overlapping; only user profiles support `extends` | confirmed | `node -e` over `packages/kit/profiles/*.json`. No `extends` key in any shipped profile (`grep -n extends packages/kit/profiles/*.json` found none). `extends` is in `packages/core/shared/user-profile.ts:9,41,113`. Include sizes: balanced 34, engagement 41, lite 24, long-horizon 42, self-improving 47. Pair intersections: bal-eng 32, bal-lite 22, bal-long 34, bal-self 33, eng-lite 24, eng-long 39, eng-self 40, lite-long 24, lite-self 24, long-self 40. Common to all five: 22 (herdr, protected-paths, tool-firewall, git-checkpoint, todo, notify, finish-reason-retry, skill-router, context-sieve, verify-gate, session-helpers, control-center, kit-update, effort, delegation-guard, compress, save, custom-footer, trace-ledger, progress-guard, caveman, goal-core). Union is 50 names. | None of the five lists has duplicate entries. Balanced is a strict subset of long-horizon (34 of 34). Lite is a subset of engagement, long-horizon and self-improving (24 each). Profiles also carry non-extension fields (`securityLevel`, `firewall`, `skills`/`prompts` only-lists, `pinnedCommands`, `memento`, `experimental`, `settings`). |
| 5 | Four extensions are in no profile | partly true | A script compared the union of all `include` lists with the dirs holding `index.ts` under `src/` and `third_party/` (54 dirs: 42 in `src/` including `_template`, 12 in `third_party/`). Dirs in no profile are `src/mcp-router`, `src/memory-local`, `src/schedule`, `third_party/auto-commit-on-exit` and `src/_template`. | There are 4 real extensions plus `_template`, which the glob already excludes. The union has 49 in-repo names plus `pi-readseek`, the only external name used by any profile. |
| 6 | Sizes (subagent 11.2k, tool-firewall 7.9k, control-center 3k, mcp-router 12-line stub) | partly true | Per-dir `.ts` line counts, `find <d> -name '*.ts' -print0 \| xargs -0 cat \| wc -l`, with and without `shared/`. `third_party/subagent` is 11415 without `shared/` (11188 for root-level files only). `tool-firewall` is 7851 without `shared/`. `control-center` is 2968 without `shared/`. `src/mcp-router/index.ts` is 11 lines (`wc -l`). | Subagent is 11415 excluding `shared/` and 12431 including it. The stub is 11 lines, not 12. Tool-firewall (7.9k) and control-center (3k) match the without-`shared/` counts. Table below. |
| 7 | `captureDrift` depends on a `src\|third_party/<name>/index.ts` regex; installed `settings.json` depends on that layout | confirmed | `packages/core/lib/profiles.ts:462` is `p.match(/(?:src\|third_party)\/([^/]+)\/index\.ts$/)`, inside `captureDrift` (`profiles.ts:455`). It is called at `install.ts:580`. | The regex is anchored only on the tail, so the leading `packages/extensions/` is not checked. The written layout is fixed by `paths.ts:58-62`. The layout is also hard-coded elsewhere: `resolve.ts:19-22`, `pack-check.ts:111-112`, `verify.ts:145,548,619`. Moving or renaming dirs breaks existing `settings.json` entries, and `captureDrift` silently drops any path that no longer matches. |
| 8 | Profiles may name companions not in the repo (pi-readseek), resolved via `sources.json` | confirmed | `resolve()` (`packages/core/lib/resolve.ts:35`) tries `src/`, then `third_party/`, then `sources.json` `external[]` by `provides` or `name`. If none match, `resolveProfile` throws `Unresolved extension` (`resolve.ts:35-44`) and the installer exits 1 (`install.ts:681-686`). External names are excluded from `extensions[]` (`install.ts:691`; `settings.ts:274`). In step 3 (`install.ts:817-872`), companions with `mode === "reference"` whose `provides` or `name` is in `selected` are registered through `pi install` as their own package entries. `--no-externals` skips this step. `pi-lean-ctx` is also skipped if its CLI binary is missing. Pinned versions are reinstalled on mismatch. Skill filters from `sources.json` go on via `applyCompanionFilters` (`install.ts:883`). | `sources.json` has two externals, both `mode: reference`: `pi-lean-ctx` (in no profile) and `pi-readseek` (the only external named in the profiles' include union; lite includes it). `captureDrift` treats externals as outside the kit entry (`install.ts:580`). |

Per-directory TypeScript lines (all `.ts`; columns are total, excluding `shared/`, and `shared/` alone):

| Dir | All | Excl. shared | shared |
|---|---|---|---|
| third_party/subagent | 12431 | 11415 | 1016 |
| src/tool-firewall | 11726 | 7851 | 3875 |
| src/control-center | 3584 | 2968 | 616 |
| src/effort | 2828 | 2554 | 274 |
| src/session-helpers | 3247 | 2293 | 954 |
| src/kit-update | 2305 | 2096 | 209 |
| third_party/custom-footer | 2005 | 1892 | 113 |
| src/remote-control | 2009 | 1788 | 221 |
| src/verify-gate | 1921 | 1545 | 376 |
| src/memory-vault | 1633 | 1489 | 144 |
| src/engagement-governance | 1673 | 1217 | 456 |
| src/conductor | 1568 | 1079 | 489 |
| src/human-console | 1414 | 958 | 456 |
| src/secret-guard | 1282 | 924 | 358 |
| src/tool-capture | 838 | 838 | 0 |
| src/autonomy-run | 990 | 810 | 180 |
| third_party/protected-paths | 4109 | 698 | 3411 |
| src/web-console | 876 | 655 | 221 |
| src/orchestrator | 783 | 530 | 253 |
| src/recovery-orchestrator | 773 | 520 | 253 |
| src/progress-guard | 750 | 497 | 253 |
| src/context-sieve | 748 | 495 | 253 |
| src/trace-ledger | 738 | 485 | 253 |
| src/delegation-guard | 473 | 473 | 0 |
| src/finish-reason-retry | 458 | 458 | 0 |
| src/task-graph | 708 | 455 | 253 |
| src/memory-local | 698 | 445 | 253 |
| src/compress | 436 | 436 | 0 |
| src/branch-lab | 660 | 407 | 253 |
| third_party/trigger-compact | 403 | 403 | 0 |
| src/save | 722 | 381 | 341 |
| src/self-improvement | 617 | 364 | 253 |
| src/skill-router | 535 | 343 | 192 |
| src/verifier-board | 593 | 340 | 253 |
| src/goal-core | 678 | 323 | 355 |
| src/skill-forge | 572 | 319 | 253 |
| third_party/git-checkpoint | 293 | 293 | 0 |
| src/herdr | 773 | 284 | 489 |
| third_party/caveman | 503 | 250 | 253 |
| src/memory-mem0 | 324 | 236 | 88 |
| src/provider-router | 225 | 225 | 0 |
| third_party/todo | 465 | 212 | 253 |
| src/dual-review | 204 | 204 | 0 |
| src/autonomous-loop | 436 | 183 | 253 |
| src/spec-plan | 111 | 111 | 0 |
| src/schedule | 100 | 100 | 0 |
| third_party/plan-mode | 347 | 94 | 253 |
| third_party/notify | 77 | 77 | 0 |
| third_party/handoff | 75 | 75 | 0 |
| src/guidelines | 321 | 68 | 253 |
| third_party/auto-commit-on-exit | 42 | 42 | 0 |
| third_party/dirty-repo-guard | 38 | 38 | 0 |
| src/mcp-router | 11 | 11 | 0 |
| src/_template | 11 | 11 | 0 |

#### Additional facts

- Every `shared/` dir I looked at is a generated copy of `packages/core/shared/*.ts` (header "GENERATED ... gen-shared.ts"; `npm run verify` fails if a copy differs). Ten extensions carry a `shared/` copy. For `third_party/protected-paths`, `shared/` is 3411 of 4109 lines, so its real code is about 698 lines.
- A fixed 253-line `shared/` block is repeated across many extensions. Counts that include `shared/` therefore overstate each extension's own size.
- Profile resolution is by bare name, with first-party shadowing third-party shadowing external (`resolve.ts:19-31`). A name collision silently changes which code loads, so a refactor that moves dirs must keep this order.
- `distribution.json` `requiredProfileExtensions` (`tool-firewall`, `protected-paths`, `delegation-guard`, `effort`, `session-helpers`) are force-added to every install, including `--only` (`install.ts:203-207`, `625-627`). They are not purely profile-driven.
- Users' existing `settings.json` entries hold literal `packages/extensions/{src,third_party}/<name>/index.ts` paths. The installer does not rewrite them on a kit update unless the profile is re-applied, so a layout change needs a migration. `--no-migrate` exists but concerns the package source, not these paths.
- `/profile` verification (`verifySwitch`) compares the loaded extension list from `settings.json` against `profileKitExtensions(...)`, then runs `extensionExists` and `isKitExtension` checks. Any new manifest or layout must keep those functions consistent.
- `mcp-router` is a stub (`src/mcp-router/index.ts`, 11 lines) that only notifies on `session_start` and has a no-op `tool_call` handler. It is in no profile, so it never loads.
- User profiles are the only layer with `extends`, `extensions.add/remove`, `skills.exclude` and `prompts.exclude` (`user-profile.ts:9-12`). Shipped profile lists are resolved flat. `overrides.json` also applies across all profiles, via `--capture-overrides`.

### Taxonomies and the cost of adding a tool

| # | Claim | Verdict | Evidence | Correction |
|---|---|---|---|---|
| 1 | Three overlapping taxonomies: category (6), tier (T0-T4 incl. ranges), layer (1-6) | confirmed | Measured with `node -e` over all 54 manifests (42 dirs in `packages/extensions/src`, including `_template`, plus 12 in `third_party`). **category**: workflow 14, execution 12, ui 9, planning 7, safety 7, memory 5. **tier**: T1 17, T3 13, T0 9, T2-T4 3, T1-T4 3, T4 2, T2 1, T2-T3 1, absent 5. **layer**: 3 15, 4 11, 1 7, 6 7, 5 5, 2 4, absent 5. Schema enums are at `packages/core/schema/extension.schema.json:19-32`. Tier also allows `T1-T3`, used by 0 manifests. | `category` is required; `tier` and `layer` are optional (`required` array, schema line 6). Nothing in code reads `tier` or `layer` (see the field table). They are documented in `docs/concepts.md:61,66` only. |
| 2 | Five extensions lack tier or layer: compress, kit-update, save, session-helpers, _template | confirmed | `node -e` listing manifests where `tier` or `layer` is undefined: exactly those five, and all five lack **both** fields (49 of 54 have both). Categories: _template=workflow, compress=workflow, kit-update=ui, save=memory, session-helpers=ui. | Only `_template` is exempt from validation (`verify.ts:176` skips names starting with `_`). The other four pass the schema because the fields are optional. |
| 3 | Skills use a separate set of 10 categories in a different vocabulary | confirmed | `awk` over the frontmatter of `packages/kit/skills/*/SKILL.md` (38 skills, all with a category): coding-workflow 7, engagement 7, evidence-reporting 6, mcp-governance 5, orchestration-recovery 5, maintainer 3, context-and-small-models 2, documentation 1, efficiency 1, memory 1. Readers: (a) `packages/core/skills-catalogue.ts:21-32` (`CATEGORY_ORDER`) and `:117` build `docs/skills-catalogue.md`; (b) `packages/core/verify.ts:641-683` lints the field against a hand-copied list (comment at `:645`); (c) `packages/core/lib/profiles.ts:392,424` (`excludedSkills`) drops skills by `skills.excludeCategories`, set in `packages/kit/profiles/balanced.json:7`, `long-horizon.json:9` and `self-improving.json:9` (each excludes engagement, mcp-governance, evidence-reporting, maintainer); (d) `packages/extensions/src/skill-forge/index.ts:225` defaults new skills to `efficiency`. | The skill field drives runtime behaviour (which skills a profile installs), unlike the extension `category`. `memory` is the only value shared with the extension vocabulary. The `verify.ts` list and `CATEGORY_ORDER` are two hand-kept copies. |
| 4 | Every schema field's readers (table below) | confirmed (table below) | `grep -rnE` for each field name across `packages/` and `tests/`, with unrelated hits discarded by reading them. | 11 schema entries have no reader at all (see table). `additionalProperties:false` (`schema:7`) makes every key a check via ajv at `verify.ts:195`. The table lists only readers beyond that. |
| 5 | Adding one tool touches scaffold, profiles, catalog, firewall policy (83), SHARED_COPIES, npm scripts, docs | partly true | Command: `node -e` over both policy JSONs. `default-policy.json` has 83 tool entries and `core/policies/default.json` has 83. `JSON.stringify` equal, key sets equal, `defaults` is `{unknown:"ask"}` in both. Details are in the sub-table below. | No check requires a firewall entry for a registered tool. Of the 83 policy keys, 38 are tool names declared in manifests `registers.tools`, and all 38 are in the policy. The other 45 are pi built-ins and the pi-lens companion (e.g. `read`, `bash`, `ast_grep_*`, `pilens_*`). No test enforces this coverage; it is only the current state. |
| 6 | What `npm run catalog` runs and writes | confirmed | `package.json:349` runs five steps in order: `node packages/core/sync-manifest-profiles.ts && node packages/core/registry.ts --write-docs && node packages/core/skills-catalogue.ts && node packages/core/capability-matrix.ts && node packages/core/reference.ts`. Writes: (1) `packages/extensions/{src,third_party}/*/extension.json`, `profiles` array only, in place by regex (`sync-manifest-profiles.ts:32-74`; the only step that writes into manifests). (2) `docs/registry.json` (`registry.ts:145-148`, gitignored per `.gitignore:7`) and `docs/EXTENSIONS.md` (`registry.ts:152-153`). (3) `docs/skills-catalogue.md` (`skills-catalogue.ts:18,178`). (4) `docs/capability-matrix.md` (`capability-matrix.ts:20,163`). (5) `docs/reference.md` (`reference.ts:29,422`). | `THIRD_PARTY_NOTICES.md` is not written by catalog (it comes from `node packages/core/gen-notices.ts`, per `CLAUDE.md`). `new-extension.ts:41-47` also runs `npm run -s catalog` itself. |
| 7 | How `verify.ts` cross-checks `registers.tools`, `registers.commands` and hooks against code | partly true | Everything is a **static regex scan**; `verify.ts` loads nothing at runtime. **hooks** (`verify.ts:240`): `/pi\.on\(\s*["']([a-zA-Z_]+)["']/g` over every `.ts` file in the extension. `:254-258` fails when code registers an event the manifest does not declare. This is one-directional. The reverse (declared but not registered) is only in `tests/extension-manifest-hooks-smoke.ts:83-91`. **commands**: `verify.ts:130` calls `commandContractProblems(buildCommandContractInput())`. The regex `registerCommand\(\s*["']([^"']+)["']` is at `lib/command-contract.ts:140,169`. Two-way diff at `:65-80` (`manifest-drift`). It also checks duplicate names, prompt-template shadowing and pi built-in shadowing. **tools**: no cross-check against code. `registers.tools` is only compared across extensions within one profile (`distribution-contract.ts:128-141`, `duplicateToolProblems`) and used to generate `docs/reference.md` (`reference.ts:57,321-324`). | `registerTool` appears in no checking code, only in `reference.ts:219` (docs) and the test harness. A tool registered in code but missing from `registers.tools` passes `verify`. A name in `registers.tools` with no code passes too and gets an empty description in `docs/reference.md`. The guard in `tests/recovery-grounding-smoke.ts:190-205` only checks that tool names in a steer message exist in some manifest. |

### Claim 5 sub-table: what a new tool requires

| Touchpoint | Required? | Failing check, or why optional |
|---|---|---|
| Scaffold `packages/core/new-extension.ts` | optional | It only copies `_template` and runs catalog (`:26-47`). A hand-made directory is equivalent. |
| `packages/kit/profiles/*.json` `include` | required for a new extension to ship; not for the tool | `verify.ts:445-449` fails with "profile metadata drift" if the manifest `profiles` array differs from membership. `verify.ts:453-454` fails an "orphaned extension" (stable/beta, in no profile). A tool added to an existing extension needs no profile change. |
| `npm run catalog` | required when manifest, profile, skill or tool data changes | Drift checks fail at `verify.ts:449` (profiles), `:697` (capability matrix), `:709` (reference), `:743` (EXTENSIONS.md) and `:683` (skills catalogue). |
| Firewall `default-policy.json` and `core/policies/default.json` | optional for `verify`; advised for behaviour | No check requires an entry. Without one, the call is classified with `policy.defaults.unknown` (`tool-firewall/index.ts:924`), which is `ask` in the shipped policy. The only check on the default is `verify.ts:517-520`, which fails if it equals `"allow"`. If the policy fails to load, `BUILTIN_FALLBACK` (`index.ts:91`) denies everything. Any edit must hit both files byte-identically (`verify.ts:512`; also `tests/workflow-control-smoke.ts:581-582`). |
| `SHARED_COPIES` in `packages/core/gen-shared.ts:27` | optional | Needed only if the extension copies a shared helper. `verify.ts:636` then runs `checkSharedCopies`, and a missing or differing copy fails. |
| `package.json` test scripts | optional | Needed only when adding a test file. An unwired test fails `check:all` (`lib/wiring.ts`, called at `check-all.ts:538`). |
| Docs | partly required | `docs/EXTENSIONS.md`, `docs/reference.md` and the capability matrix are generated (see catalog). Each extension needs a README (`verify.ts:715-718`, with a shrinking exemption list). `tests/docs-smoke.ts:235-247` checks the `docs/INSTALL.md` env table against manifest `env`. |
| Duplicate tool name inside one profile | required to avoid | `distribution-contract.ts:136-141` fails the profile. |

### Claim 4: readers of every schema field

| field | readers (file:line) | drives: behaviour / check / docs-only / nothing |
|---|---|---|
| `$schema` | none | nothing |
| `name` | `verify.ts:203` (collision), `:419-423`; `registry.ts:23,121`; `distribution-contract.ts:93,166`; `profile-check.ts:160`; `boot-status.ts:75`; `delegation-guard/index.ts:133` | behaviour (identity key for profile includes and the launch screen) |
| `summary` | `registry.ts:23,121`; schema `minLength` 10 | docs-only |
| `category` | `registry.ts:23,121`; `capability-matrix.ts:76,129,136` | docs-only (grouping and sort in generated pages) |
| `tier` | none in code (enum in schema only); prose at `docs/concepts.md:61` | nothing |
| `layer` | none in code (range in schema only); prose at `docs/concepts.md:66` | nothing |
| `entry` | `verify.ts:210-212` | check (the file must exist) |
| `hooks` | `verify.ts:254-258`; `tests/extension-manifest-hooks-smoke.ts:83-91`; `tests/firewall-preauth-smoke.ts:418-419` (gate ordering) | check |
| `registers.tools` | `distribution-contract.ts:119,136`; `reference.ts:57,321-324`; `boot-status.ts:41-46`; `tests/recovery-grounding-smoke.ts:196` | behaviour (launch-screen state) + check (duplicates per profile) + docs |
| `registers.commands` | `lib/command-contract.ts:224-235` (called at `verify.ts:130`); `reference.ts:56,319`; `boot-status.ts:41-46` | check (+ docs, + launch-screen behaviour) |
| `profiles` | `sync-manifest-profiles.ts:32-74` (writes); `verify.ts:445-468`; `registry.ts:121` | check (derived data; profile JSON is the source) |
| `enabledByDefault` | `tests/shutdown-hook-gating-smoke.ts:92` (one extension) | check (one test only); no runtime reader |
| `childGovernance` | `delegation-guard/index.ts:120-133,222` (reads `extension.json` from disk at runtime) | behaviour |
| `platforms` | none (grep hits are unrelated) | nothing |
| `runtime.nodeBuiltins` | `tests/extension-manifest-hooks-smoke.ts:298-306` | check |
| `runtime.npm` / `piPeers` / `services` / `models` | none (required by schema only; fixtures `tests/registry-parse-smoke.ts:39`, `tests/verify-nested-lint-smoke.ts:44`) | nothing |
| `pulls` | none | nothing |
| `profileRequires` | `distribution-contract.ts:70-71,169-170` | check (not a runtime dependency; schema text says so) |
| `env` | `reference.ts:58,326`; `tests/extension-manifest-hooks-smoke.ts:113` (pinned subset); `tests/docs-smoke.ts:235-247` | docs-only + check |
| `offSwitch` | `control-center/boot-status.ts:29,49-57,75,93` | behaviour (launch screen shows "idle"); it does not itself disable anything |
| `provenance` | none (grep hits are unrelated firewall mount provenance) | nothing |
| `homeRepo` | written by `extract-extension.ts:110`; asserted at `tests/extract-extension-smoke.ts:55-56`; no reader | nothing |
| `status` | `verify.ts:279,453,486`; `profile-check.ts:91`; `lib/profiles.ts:324,370` (refuses user profiles adding stub/experimental extensions); `distribution-contract.ts:121`; `registry.ts:121` | behaviour (user-profile refusal) + check |

Entries with no reader: `$schema`, `tier`, `layer`, `platforms`, `runtime.npm`, `runtime.piPeers`, `runtime.services`, `runtime.models`, `pulls`, `provenance`, `homeRepo` (11, counting the runtime sub-fields separately). Only schema validation touches them. `enabledByDefault` has one test reader.

#### Additional facts
- **Self-containment.** Extensions may not import `packages/core` or sibling directories (`verify.ts:222-232`), so shared code is copied (`SHARED_COPIES`, `verify.ts:636`). A modularity refactor must keep that rule or change the generator.
- **Underscore exemption.** `verify.ts:176`, `verify.ts:412`, `registry.ts:78` and `profile-check.ts:74` all skip names starting with `_`. `_template` is therefore never schema-validated and has no tier or layer.
- **Reverse data flow.** Profile JSON `include` is the source of truth. `sync-manifest-profiles.ts` regex-rewrites the manifest `profiles` array (`:32`), and `verify.ts:445-449` fails any manual divergence.
- **Hand-duplicated lists.** The skill category list exists twice (`verify.ts:645` and `skills-catalogue.ts:21`). The two policy JSONs must be byte-identical (`verify.ts:512`). Both are drift risks.
- **Policy gaps.** `defaults.unknown` is "ask" in the shipped policy, so an unlisted tool prompts instead of being denied. The verify comment near `verify.ts:501` says "default-deny", but the check at `:517-520` only rejects `"allow"`. A manifest tool with no firewall entry is never flagged.
- **Tools undeclared.** `registers.tools` is not validated against code. Manifests declare 38 unique tool names, while code has 39 `registerTool(` call sites under `packages/extensions` (e.g. `conductor/validate/validator.ts:205`). I did not diff the two sets.



### Safety lists, names and documents

| # | Claim | Verdict | Evidence | Correction |
|---|---|---|---|---|
| 1 | Overlapping safety lists: `MANDATORY_PROTECTIONS` (3), `requiredProfileExtensions` (5), `BLANK_INCLUDE` (6), the `childGovernance` flag (6), and exemptions in `protection-coverage.ts` | partly true | Commands: `grep -rn "MANDATORY_PROTECTIONS\|requiredProfileExtensions\|BLANK_INCLUDE\|childGovernance"` over `*.ts`/`*.json`, plus `node -e` over the manifests. Detail below. | The member counts are right, but there are more definition sites than the claim implies. `MANDATORY_PROTECTIONS` has 4 literal copies, plus a 2-member `MANDATORY_PROTECTION` in session-helpers and an alias in `profiles.ts:75`. Only part of the overlap is redundant. |
| 2 | "Mandatory" secret-guard loads in only 2 of 5 shipped profiles | confirmed | `node -e` over `packages/kit/profiles/*.json` `include` arrays: `balanced` and `long-horizon` include `secret-guard`. `engagement`, `lite` and `self-improving` do not. All 5 include `tool-firewall` and `protected-paths`. Exemptions for the 3 are at `packages/core/lib/protection-coverage.ts:21-25`. | It is "mandatory" only in the sense that a profile must include it or record a reason. `profile-check.ts` fails any profile with neither. `engagement` also has `engagement-governance`, which enforces the same protected-path list (parity checked in `verify.ts`). |
| 3 | `memory_search` is registered by both memory-vault and memory-local; the backends use different verbs; list all tools; can two load together? | confirmed (duplicate); partly true (loading) | `memory_search` is at `memory-vault/index.ts:310` and `memory-local/index.ts:388`. It is the only duplicate tool name among 39 (`node -e` over manifests). Shipped profiles: `balanced`, `engagement` and `long-horizon` load only vault. `lite` loads no memory extension. `self-improving.json` loads `memory-vault` and `memory-mem0`. No shipped profile includes `memory-local`. | **Tools:** `memory-vault`: `memory_save` (`index.ts:276`; title, content, type?, tags?, scope?), `memory_search` (`:310`; query, scope?, limit?), `memory_forget` (`:326`; id). `memory-local`: `memory_store` (`index.ts:360`; text, tags?), `memory_search` (`:388`; query, limit?), `memory_delete` (`:408`; id), `memory_stats` (`:429`; none). `memory-mem0`: `mem0_add` (`index.ts:175`; text), `mem0_search` (`:202`; query, limit?). **Loading together:** vault and mem0 already load together in `self-improving`. `memory-local` is in no profile (`profiles: []`, `enabledByDefault: false`); it could load beside vault only via `--only`, `extensions.add` or a user profile. `docs/memory.md:109` says not to. I found no enforcement, since the schema has no `conflicts` field. `mem0_search` forwards to a remote MCP method named `memory_search` (`memory-mem0/index.ts:213`), which is not a pi tool. |
| 4 | Commands mix three naming styles; list all commands and tools; report duplicates | partly true | `grep -rn "registerCommand("` plus a scripted scan gave 50 registrations in 34 extensions. Manifests' `registers.commands` list the same 50 (0 differences). Tools: 39 `registerTool` calls, matching the manifests. Duplicate commands: 0. Duplicate tools: 1 (`memory_search`). A command that is also a tool name: 0. | Commands: 43 single word, 4 kebab, 3 colon-namespaced, 0 other. Tools: 34 snake_case, 3 single word (`subagent`, `workflow`, `todo`), 1 PascalCase (`StructuredOutput`). Conductor owns `/engagement` and engagement-governance owns `/engagement:*`. Full lists below. |
| 5 | No middle path for user/agent-authored code; how the firewall rates an unknown tool | partly true | In-repo scaffold: `packages/core/new-extension.ts:2-4`. npm pin: `packages/core/packages.ts:3-16` and `lib/user-packages.ts:6-15`, with sha512 re-hash at `:218-226` and `:244-266`. Both are operator-only (`add` needs a TTY, `packages.ts:13`; "the kit registers no model tool", `:5`). pi `.pi/extensions`: `docs/security.md:249` treats writes there as a safety control. | The three paths are accurate, and an agent cannot add a package at all. Unknown-tool handling is below. |
| 6 | Doc drift: MODULARITY "full" profile; two authoring docs duplicate each other; nonexistent references | partly true | `docs/MODULARITY.md:45` has `"profiles": ["full"]` in a `sources.json` example. Real profiles: `balanced`, `engagement`, `lite`, `long-horizon`, `self-improving`. Scan results below. | "full" is confirmed missing, in an example snippet only. The two authoring docs overlap but are not duplicates (159 vs 65 lines; 200 differing lines). |
| 7 | Where child-session protection propagation is implemented | confirmed | Parent side is `packages/extensions/src/delegation-guard/index.ts`; child side is `index.ts:349` onward. Chain below. | Propagation is by an explicit `-e` list, not by inheriting settings. |

**Claim 1 detail**

`MANDATORY_PROTECTIONS` = `tool-firewall`, `secret-guard`, `protected-paths`
- Definition sites:
  - `packages/core/shared/user-profile.ts:31`.
  - `packages/extensions/src/session-helpers/shared/user-profile.ts:33` (generated copy via `gen-shared.ts`).
  - `packages/extensions/src/delegation-guard/index.ts:37`.
  - `packages/extensions/src/control-center/profile-defs.ts:69`.
  - `packages/core/lib/profiles.ts:75` is an alias, `MANDATORY_PROTECTION_EXTENSIONS`.
- Readers:
  - `core/lib/profiles.ts:150` refuses an `overrides.json` that removes a protection (fail closed). `:159` and `:163` keep a protection removal from being dropped as "required".
  - `core/lib/protection-coverage.ts:36` is the default `mandatory` argument that a profile must include or exempt.
  - `core/shared/user-profile.ts:121` rejects `extensions.remove` of a protection in a user profile.
  - `delegation-guard/index.ts:231` adds a protection to a child's required list when the parent has it.
  - `control-center/model.ts:391` and `profile-defs.ts:197` lock a protection in the UI.
- Pinned by `tests/user-profiles-smoke.ts:52`, `tests/profile-protections-smoke.ts:34`, `tests/profile-safety-smoke.ts:60,92`.

`MANDATORY_PROTECTION` (singular) = `tool-firewall`, `protected-paths`
- Definition: `session-helpers/index.ts:681`. A fourth, different list with 2 members; `secret-guard` is absent.
- Reader: `session-helpers/index.ts:848` (`/profile status` warning).
- `tests/profile-safety-smoke.ts:93` pins it to the protections within `requiredProfileExtensions`.

`requiredProfileExtensions` = `tool-firewall`, `protected-paths`, `delegation-guard`, `effort`, `session-helpers`
- Definition: `packages/core/distribution.json:4`, the only real source.
- Readers: `core/distribution-contract.ts:86,154,182`; `core/lib/distribution.ts:124`; `core/profile-check.ts:109-115` (fails any shipped profile missing one); `core/install.ts:206,536,613,626` (`--only` always adds them); `core/lib/profiles.ts:155,159` (a removal is ignored with a warning).
- It mixes 2 protections with 3 infrastructure extensions, and has no `secret-guard`.

`BLANK_INCLUDE` = `tool-firewall`, `protected-paths`, `secret-guard`, `delegation-guard`, `effort`, `session-helpers`
- Definition: `core/shared/user-profile.ts:37` and its generated copy at `session-helpers/.../user-profile.ts:39`.
- It is a hand-written union of `requiredProfileExtensions` and `MANDATORY_PROTECTIONS` (5 + `secret-guard` = 6).
- Readers: `user-profile.ts:104,187` (default `required` argument) and `:150` (include list when `extends` is `blank`). `tests/user-profiles-smoke.ts` checks it against `distribution.json`.

`childGovernance: true`
- Set in the manifests of `delegation-guard`, `effort`, `engagement-governance`, `secret-guard`, `tool-firewall` and `protected-paths` (`third_party/protected-paths/extension.json:26`). `control-center` sets it to `false`.
- Schema: `core/schema/extension.schema.json:71`.
- Only runtime reader: `delegation-guard/index.ts:120-137` (`governanceExtensions()`), then `requiredForChild()` at `:226-235`. No core code reads it.

Exemptions: `protection-coverage.ts:21-25` exempts `secret-guard` for `lite`, `self-improving` and `engagement`, each with a reason. Checked by `profile-check.ts`, by `userProfileCoverageProblems` (`:61`, base-aware) and by `tests/profile-protections-smoke.ts`.

Redundant versus different:
- Redundant: the 4 literal `MANDATORY_PROTECTIONS` copies (held equal only by tests, since extensions cannot import core) and `BLANK_INCLUDE` (a union of two other lists).
- Different meanings:
  - `MANDATORY_PROTECTIONS`: a user or override cannot switch these off.
  - `requiredProfileExtensions`: every install loads these.
  - `childGovernance`: a child must load these when its parent has them.
  - Exemptions: per-profile opt-outs of the first list.

**Claim 4 detail: commands (50)**
- Single word (43):
  - `autonomous-loop`: `loop`.
  - `autonomy-run`: `autonomy`.
  - `compress`: `compress`.
  - `conductor`: `engagement`.
  - `control-center`: `menu`, `status`.
  - `dual-review`: `review`.
  - `effort`: `effort`.
  - `goal-core`: `goal`.
  - `herdr`: `herdr`.
  - `kit-update`: `update`.
  - `memory-vault`: `remember`, `memory`.
  - `orchestrator`: `orchestrate`.
  - `progress-guard`: `boost`.
  - `remote-control`: `remote`.
  - `save`: `save`.
  - `schedule`: `schedule`.
  - `self-improvement`: `improve`.
  - `session-helpers`: `clear`, `compaction`, `packages`, `profile`.
  - `skill-router`: `skills`.
  - `tool-capture`: `capture`.
  - `tool-firewall`: `away`, `firewall`, `auto`, `security`.
  - `trace-ledger`: `usage`, `trace`.
  - `verifier-board`: `verdicts`.
  - `verify-gate`: `verify`.
  - `web-console`: `console`.
  - `caveman`: `caveman`.
  - `custom-footer`: `footer`, `tips`.
  - `git-checkpoint`: `checkpoints`, `undo`.
  - `handoff`: `handoff`.
  - `plan-mode`: `plan`.
  - `subagent`: `workflows`.
  - `todo`: `todos`.
- Kebab (4):
  - `orchestrator`: `orchestrate-plan`, `orchestrate-implement-review`.
  - `trigger-compact`: `trigger-compact`, `compact-threshold`.
- Colon-namespaced (3), all `engagement-governance`: `engagement:reload-policy`, `engagement:status`, `engagement:actions`.
- Other style: 0. Duplicate commands: 0.

**Claim 4 detail: tools (39 across 15 extensions)**
- `autonomous-loop`: `loop_complete`.
- `branch-lab`: `branch_create`, `branch_list`, `branch_switch`, `branch_discard`, `branch_merge`.
- `conductor`: `dispatch_specialist`, `dispatch_validator` (`validate/validator.ts:205`).
- `dual-review`: `dual_review`.
- `human-console`: `ask_human`.
- `memory-local`: `memory_store`, `memory_search`, `memory_delete`, `memory_stats`.
- `memory-mem0`: `mem0_add`, `mem0_search`.
- `memory-vault`: `memory_save`, `memory_search`, `memory_forget`.
- `skill-forge`: `skill_synthesise`, `skill_score`, `skill_archive`.
- `skill-router`: `skill_search`.
- `task-graph`: `task_create`, `task_update`, `task_list`, `task_next`, `task_complete`, `task_clear`.
- `verifier-board`: `record_verdict`, `verdict_status`.
- `verify-gate`: `verify_completion`.
- `subagent`: `subagent`, `workflow`, `workflow_run`, `workflow_status`, `workflow_control`, `StructuredOutput` (constant at `structured-output/check.ts:20`).
- `todo`: `todo`.
- Duplicate tool names: 1 (`memory_search`). A name used as both command and tool: 0.
- All 39 have a rule in `tool-firewall/default-policy.json` (0 missing; the file has 83 tool rules).

**Claim 5 detail: unknown tool names**
- `toolPolicy()` (`tool-firewall/classify.ts:2929-2937`): a tool with no policy decision gets an `unknown_exec` finding.
  - `ask` default (shipped `default-policy.json`, loader fallback `index.ts:243`): tier `high`, code `unknown_tool`.
  - `deny` default: tier `critical`, code `unknown_tool_denied`. It applies under the `strict` security level (`index.ts:924`) or an invalid policy (`BUILTIN_FALLBACK`, `index.ts:91`).
- `TRUSTED_PI_TOOLS` (`classify.ts:2925`) are exempt from the `ask` default: `read`, `bash`, `powershell`, `edit`, `write`, `grep`, `find`, `ls`, `codemode`, `tool_search`.
- A `high` finding needs the operator; an unanswered ask means deny (`docs/security.md:122`).
- The firewall keys on tool name only. A tool from `.pi/extensions` that reuses a trusted or policy-allowed name would inherit that rating. I did not test this.

**Claim 6 detail**
- Authoring docs: both are in `mkdocs.yml` (`:52`, `:87`). `building-extensions.md:65` links to the other as "the full reference".
- Scan method: a scratch `node` script (not committed).
  - Real names collected: 54 manifests (53 shipped plus `_template`), 5 profiles plus `blank`, 50 commands, pi's built-in slash commands, kit skills and prompts.
  - Scope: 76 Markdown files (all of `docs/` plus 8 root files), code fences skipped.
- Backticked `/commands` not matching a real command: 27 distinct, 70 references.
  - About 15 distinct are filesystem paths (`/tmp`, `/usr`, `/proc`, `/run`, `/api` and similar).
  - 9 distinct are CHANGELOG history only (`/firewall:status`, `/auto-mode`, `/workflow`, `/subagent-stop`, `/reflect`, `/recover`, `/unstuck`, `/health` and others).
  - Real defects in current docs: `/pi-improve` (`docs/private-system-lessons.md:18`, historical context) and `/llama` (`docs/getting-started.md:67`, hard-coded launch text at `control-center/launch-screen.ts:48`, not registered here).
  - `/loadout` appears only in `docs/upgrade/WORKLOG.md:24`, which is untracked work in progress, so I excluded it.
- Extension ids named next to "extension" that are not real: 2 (`custom-compaction` in `CHANGELOG.md:1021`, `pi-caveman` in `THIRD_PARTY_NOTICES.md:90`). Both are historical or generated.
- Nonexistent profile names: 6 distinct, 9 references.
  - Current docs: 1 (`full`, `MODULARITY.md:45`).
  - `strict` is a security level, not a profile.
  - The rest are CHANGELOG history (`quick`, `pentest`, `autonomous`, `include`) plus `extends` in the untracked WORKLOG.
- A broader scan of backticked kebab names found 106 candidates. The ones I checked are not nonexistent extensions: `design-panel` and `research-sweep` are script workflows (`docs/script-workflows.md:363-364`), and the rest are CI settings, companion packages or themes.
- Totals for current non-historical docs: nonexistent profile 1, nonexistent slash command 2, nonexistent extension id 0.

**Claim 7 detail**
- `delegation-guard/index.ts:226-235` (`requiredForChild()`) builds the child's required set:
  - every `childGovernance: true` extension the parent has registered (`governanceExtensions()` `:120-137`, checked against `protections()` `:58`);
  - the `MANDATORY_PROTECTIONS` the parent has (`:231`);
  - always `delegation-guard` and `effort`.
- `prepareChild` (`:243`) resolves each name with `kitExtensionPath()` (`:98`). A name it cannot find refuses the launch (`governance-missing`).
- Optional extras (`:261-275`): `DEFAULT_COMPANIONS` (`:39`: `finish-reason-retry`, `todo`) only if the operator enabled them (`enabledKitExtensions` `:140`); `PI_KIT_SUBAGENT_EXTENSIONS` replaces that list; the request can add more, including `subagent`.
- Arguments (`:302-313`): front order `delegation-guard`, `protected-paths`, `secret-guard`, `tool-firewall`, then the rest sorted, then extras; `--no-extensions` unless the child is "ambient" (`:312`); one `-e <path>` each.
- Environment (`:317-318`): `PI_KIT_INTERNAL_CHILD=1` and `PI_KIT_CHILD_REQUIRE=<list>`.
- Child side: `session_start` (`:349`) reads `childRequirements()` (`:333`). If a required extension has not called `registerProtection` (`:64`), the child blocks every tool call and exits 78 (`EX_CONFIG`).
- Callers reach the guard via `Symbol.for("pi-kit.delegation")` with no import: `third_party/subagent/launch.ts:50-60` (called from `runner.ts:292`; refuses with `no-guard` if absent), `dual-review`, `conductor` (including `validate/validator.ts`) and `verify-gate`. `control-center/values.ts:169` reads `requiredForChild`.

**Additional facts**
- The extension-side `shared/user-profile.ts` is generated from `core/shared` by `gen-shared.ts`, and `/profile` reads the copy. Editing only the core file leaves it stale until the generator runs.
- `delegation-guard` reads `childGovernance` from `extension.json` on disk at run time, so a child's required set depends on the installed manifests. `profiles` in each manifest is derived from the profile files by `npm run catalog`, so a refactor must keep or replace that derivation.
- The mandatory and child lists can disagree: `requiredForChild()` uses `parent?.has(name)`, so a protection the parent lacks (the `secret-guard` exemption in 3 profiles) is not required of the child. A child never has more governance than its parent.
- `engagement-governance` has `childGovernance: true` but is in no mandatory list and no `requiredProfileExtensions`. Only the `engagement` profile loads it.
- `tests/profile-safety-smoke.ts:93` ties session-helpers' 2-member list to `requiredProfileExtensions`, so changing either list breaks a test that `protection-coverage.ts` does not mention.
- `check:all` fails any test file no npm script runs, and `verify.ts:722` keeps a shrinking list of 24 extensions with no README. A new or renamed extension must satisfy both.
- Command and tool names are found by regex on source text (`command-contract.ts:133`) and cross-checked against manifests. A dynamically computed name would be missed. I found 0 such cases (50 and 39 matched exactly).
- The firewall policy is keyed by tool name. Renaming a tool turns it into an `unknown_tool` (tier `high`) unless `default-policy.json` changes with it. Today all 39 shipped tools have a rule.
