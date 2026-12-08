# Research spikes

Six time-boxed spikes, each a minimal proof run in a scratch directory outside the repository
(Node 24.22.3, pi 1.4.0). The proofs are not committed; what each proved, and what it did not, is
recorded here. The reports are the spike agents' own, kept in full because the debates and ADRs
cite them. The summary is the implementer's reading.

## Summary

| Spike | Question | Answer | Consequence for the design |
| --- | --- | --- | --- |
| 1 | Can a tool be registered from inside another extension's factory, after an async import, or later? | Yes to all three. pi awaits an async factory; `registerTool` stays open for the life of the session and refreshes the tool registry. A settings-registered shim that re-exports another file's factory also works. | The pylon registers mounted tools from its own factory. The shim fallback is not needed. Duplicate tool names are first-extension-wins and silent, so the pylon must check collisions itself. |
| 2 | Can Node import a user `.ts` file by type stripping? | Yes for erasable syntax. Enums, value namespaces, parameter properties, `import =` and decorators fail, most with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. A changed file is stale on re-import unless the URL changes; a query string does not refresh its dependencies. | A mounted module is one file, erasable syntax only, imported with its hash in the URL. A changed hash is a new URL and needs a new approval. The single-file rule makes the hash cover everything that is loaded. |
| 3 | Can the firewall take risk registrations at run time? | Not today: the policy is one file. The classifier is a pure function of the rule it is handed, and the lookup is one line. An overlay consulted only when the policy has no entry is a small change. | Module tools reach the firewall by generating the policy file from manifests. Mounted tools reach it through an overlay that can only be as strict as, or stricter than, the unknown-tool default unless the operator approved. |
| 4 | Can bus access be mediated in-process? | Only against accidents. Freezing and non-writable globals stop casual overwrites; private registries with handles hide undeclared buses. Nothing stops file, network or process access, or a heap scan. A registry adopted from whatever is already under the key can be squatted. | A mounted module is trusted code. Mediation is kept for what it is good at: catching undeclared coupling and removing the squat. It is not described as containment. |
| 5 | Is a worker or subprocess mount feasible? | Feasible and cheap per call (about 50 ms start, under 0.05 ms per call). A worker thread isolates nothing. A permission-model child restricts files, spawning and workers but not the network, and Node documents it as a seat belt, not a sandbox. Tools that need the session context, prompts, renderers or hooks cannot cross. | Not built now: about 1,000 lines for partial isolation, and the hard part (the context facade) is open-ended. Recorded as a follow-up for a real less-trusted tier, which needs operating-system containment. |
| 6 | How are the registries used today? | Ten cross-extension registries, ten event channels on pi's event bus, and a set of shared files. The inventory below is the first draft of the interface documents. | The buses are the ten registries. Reader interfaces are re-declared by hand in at least ten files, which is the drift the accessor removes. |

## Spike 1

### Question
Can pi 1.4.0 accept `pi.registerTool` calls made from inside an extension's default factory, including after an awaited dynamic `import()` of a second file? Can it also accept them later (in `session_start`, or seconds after startup), and do those later tools reach the model's tool list?

### Method
- I read the loader and session source in `node_modules/@earendil-works/pi-coding-agent/dist/core/` (paths below are relative to that directory).
- I wrote a scratch extension in `<scratch>/spike1/ext/main.ts`. Its async factory does `await import("./second.ts")`, then awaits a 300 ms timer, then registers tool A.
- A `session_start` handler registers B, awaits a second dynamic import, and registers B2. A 2 s `setTimeout` inside that handler registers C.
- A `/dump` command writes `pi.getAllTools()` and `pi.getActiveTools()` to a JSON file.
- The driver is `<scratch>/spike1/run.mjs`. It starts `pi --mode rpc --offline --no-session` with temporary `HOME` and `PI_CODING_AGENT_DIR`, the same pattern as `tests/clean-install-smoke.ts:116-118`. It sends `get_commands`, then `prompt "/dump"` after a chosen delay. No model is needed, because extension slash commands are handled before any model call.
- Run 1 sent `/dump` at 500 ms. Run 2 sent it at 3500 ms.
- Run 3 loaded a thin shim (`export { default } from` the pinned absolute path of `main.ts`) through `settings.json` `"extensions": [...]` in the temporary agent directory. This was not a copy of `luna mount`.
- Nothing was written in the repository or the real home directory.

### Result
- **Works:** `registerTool` inside the factory after an awaited dynamic import and an awaited timer. The factory is awaited.
- **Works:** `registerTool` from a `session_start` handler, including after another awaited dynamic import there.
- **Works:** `registerTool` from a `setTimeout` 2 s after startup. The tool appeared in both `getAllTools()` and `getActiveTools()` in the 3500 ms run, and not in the 500 ms run.
- **Works:** a settings-registered shim that re-exports another file's default factory. All four tools (`spike_factory`, `spike_session_start`, `spike_session_start_dyn`, `spike_late`) appeared, so a thin generated shim loaded via `settings.json` is a viable mount mechanism.
- **Not proved:** that the provider request payload contains the late tool. I had no model, so I proved tool registry, active set and system-prompt rebuild only. The source reads that way, but I did not capture a real request.
- **Not tested:** what happens if two extensions register the same tool name.
- **Not tested:** `session_start` handlers on a `/reload`. The captured `pi` becomes stale there, which is an expected limit.

### Evidence
- `extensions/loader.js:513-518`: `initializeExtension` does `await factory(load.api)` and then `load.commit()`. The factory may be async.
- `extensions/loader.js:234-244`: `registerTool` calls `assertActive()` and then writes straight into `extension.tools` (the calling extension's own map, with its `sourceInfo`). It then calls `runtime.refreshTools()`. It does not go through the `pendingRuntimeChanges` queue, so it is not frozen at load.
- `extensions/loader.js:127-132`: the comment says "registerTool() is valid during extension load; refresh is only needed post-bind". The load-time `refreshTools` is a no-op.
- `extensions/loader.js:146-153, 205-224`: `assertActive` throws only if the load failed (`state === "failed"`) or the context is stale after a session replacement or reload (`state.staleMessage`). Otherwise it is open for the life of the session.
- `extensions/runner.js:217-220`: `bindCore` replaces `runtime.refreshTools` with the real implementation. `agent-session.js:2803` points it at `_refreshToolRegistry()`.
- `agent-session.js:2870-2950`: `_refreshToolRegistry` reads `getAllRegisteredTools()` (`runner.js:411-421`), which merges every extension's tools with the first extension winning on a duplicate name. It rebuilds the registry and auto-activates newly registered tools. It ends with `_setActiveTools`, which calls `_rebuildSystemPrompt` (`agent-session.js:1128-1133`).
- The shipped example `examples/extensions/dynamic-tools.ts` is listed in `docs/extensions.md:393` under "Register tools after startup".
- A late-registered tool is auto-activated unless its definition has `defaultActive: false` or a non-direct exposure (`_isActivatedOnRegistration`, `agent-session.js:2956-2958`).
- Observation: pi has no RPC command that lists tools. Observe through an extension command that calls `pi.getAllTools()` and `pi.getActiveTools()`, run with `prompt "/dump"` in RPC mode. `get_commands` and `get_state` do not list tools. The runtime stubs for `getAllTools` and `getActiveTools` throw before bind (`loader.js:120-130`), so call them from a handler, not the factory.

### Implications for the mount design
- Registering from inside another extension's factory is allowed and bound to the calling extension. Tools carry that extension's path as their `sourceInfo`, and a mount that registers many tools from one factory shows up as a single source.
- An async factory with dynamic imports is fine. Because pi awaits the factory, a mount can do its slow imports there and finish before the first prompt.
- Late registration reaches pi's registry and system prompt. A mount can lazily register tools in `session_start` or on demand, and pi refreshes the registry automatically. Whether the provider request carries them is unproved (see Result), and a test with a stub provider would close that.
- The caveat is the stale-context rule. After `/reload` or a session replacement, the old `pi` throws on `registerTool`, so any timer or long-lived closure must re-register from the new factory run, not hold the old `pi`.
- Duplicate names are first-extension-wins and silent (`runner.js:411-421`), so the mount needs namespaced tool names or an explicit collision check.
- Fallback (thin pinned shim): it works as tested, with no pi change. `luna mount` can generate a shim that imports the pinned absolute path and register its path through the normal `settings.json` `extensions` path. The cost is one more generated file to keep in sync, and the path must be absolute and pinned or the shim breaks on a move.
- Recommendation: use the in-factory dynamic import design as primary, since it needs no extra file per mount. Keep the shim as the fallback when the mount target cannot be imported from the host extension's resolution context.

## Spike 2

### Question
Can Node 24 import a user-authored `.ts` file with built-in type stripping, from an arbitrary path and from inside `node_modules`? Which syntax fails, and with what code and message? Does pi 1.4.0 load extension `.ts` files the same way? Does a changed file return a stale module on re-import, and does a `?v=hash` query bust the cache?

### Method
- Runtime: `node` v24.22.3. `process.features.typescript` is `"strip"`.
- Tiny files in `<scratch>/spike2/`. `run.mjs` calls native `import(pathToFileURL(f))` and prints `e.code` and the first line of `e.message`. `jiti.mjs` runs the same files through jiti 2.7.0, the loader pi uses. `cache.mjs`, `cache2.mjs` and `jc.mjs` test cache behaviour.
- The scratch dir has a `package.json` with `"type":"module"`. Cases ran from cwd `/tmp`, so no repo config was involved.
- I read `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js` and `jiti-loader.js`.

### Result

| Syntax | Native `import()` (Node 24 strip-only) | Error code and message | pi / jiti |
|---|---|---|---|
| Plain types, generics, `satisfies`, abstract class, `declare enum` | works | none | works |
| Type errors (`const a: string = 5`) | works (types are not checked) | none | works |
| `enum` | fails | `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`: "TypeScript enum is not supported in strip-only mode" | works |
| `const enum` | fails | same code and message | works |
| `namespace` with values | fails | `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`: "TypeScript namespace declaration is not supported in strip-only mode" | works |
| Type-only `namespace` | works | none | works |
| Parameter properties (`constructor(public a)`) | fails | `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`: "TypeScript parameter property is not supported in strip-only mode" | works |
| `import fs = require()` | fails | `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`: "TypeScript import equals declaration is not supported in strip-only mode" | works |
| Decorators (`@d class`) | fails | No code. `SyntaxError: Invalid or unexpected token` | works |
| `import type { T }` | works (import erased) | none | works |
| `import { type T }` (inline) | works | none | works |
| `import { T }` of a type-only export, no `type` keyword | fails | No code. `SyntaxError: The requested module './types.ts' does not provide an export named 'Foo'` | works |
| Import with `.ts` extension | works | none | works |
| Import with no extension (`./ok`) | fails | `ERR_MODULE_NOT_FOUND`: "Cannot find module '.../ok' imported from ..." | works (jiti resolves it) |
| `.tsx` / JSX | fails | `ERR_UNKNOWN_FILE_EXTENSION`: `Unknown file extension ".tsx"` | fails (`ParseError`, no code) |
| `.cts` | works | none | not tested |
| Syntax error | fails | `ERR_INVALID_TYPESCRIPT_SYNTAX`: "Expression expected" | fails (`ParseError: Unexpected token`, no code) |
| Path under `node_modules` | fails | `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`: "Stripping types is currently unsupported for files under node_modules, for "file:///..."" | works (jiti transforms it) |
| `.ts` in a dir with no `package.json` `type` | works as ESM | none | not tested |

Flags and loading:
- No flag is needed on 24.22.3; strip mode is on by default.
- `--no-experimental-strip-types` makes native `import()` fail with `ERR_UNKNOWN_FILE_EXTENSION` for `.ts`.
- `--experimental-transform-types` makes enum, const enum, namespace and parameter properties work natively. Import equals and decorators were not tested with it.
- I saw no experimental warning on stderr for the default strip path.

How pi 1.4.0 loads extension `.ts` files (`loader.js` lines 470-490):
- It uses jiti 2.7.0 (`createJiti(import.meta.url, { moduleCache:false, ... })`, then `jiti.import(path, {default:true})`), not native `import()`.
- jiti's `tryNative` defaults to false (only enabled when Bun is detected), so jiti transforms with Babel. A comment in `jiti-loader.js` suggests native loading first, but the jiti type docs and my tests show Node does not do that.
- pi sets `tryNative:false` explicitly only for the embedded-module build (Bun binary, SEA or bundled Node). On normal Node it leaves jiti's default.
- pi keeps its own `extensionCache` keyed by path, with a cache token.

Cache behaviour, native `import()`:

| Step | Result |
|---|---|
| Import a file (`v=1`), rewrite it, import the same URL again | stale: `v` stays 1 |
| Import the URL with `?v=<hash>` | fresh: `v` is 2 |
| Rewrite again, re-import the same `?v=<hash>` | stale: `v` stays 2 |
| Import with a new query string | fresh: `v` is 3 |
| Import `top.ts?v=1`, change its relative dependency `dep.ts`, import `top.ts?v=2` | `dep.ts` stays stale (`w` is 1) |

Cache behaviour, jiti:
- `moduleCache:false` re-reads the file on each call, so the changed content was returned (1 then 2).
- `moduleCache:true` returned stale content (2 then 2).

### Evidence
- Scratch dir with all cases and runners: `<scratch>/spike2/` (`cases/`, `run.mjs`, `jiti.mjs`, `cache.mjs`, `cache2.mjs`, `jc.mjs`).
- pi loader source: `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js` (lines 470-490) and `jiti-loader.js`. The version is 1.4.0 in its `package.json`.
- jiti `tryNative` docs: `node_modules/jiti/lib/types.d.ts` (line 237).

### Implications
- **Mount adaptor loader:** if the adaptor calls native `import()`, user `.ts` files must be erasable-syntax only. Extensions that pi loads through jiti can use enums, namespaces and so on, so the two loaders accept different syntax.
- **Matching pi:** to accept exactly what pi accepts, the adaptor should load through the same jiti configuration (`moduleCache:false`, jiti 2.7.0). That also removes the `node_modules` restriction and the extension-less import restriction.
- **Cache busting:** a mount re-approval after a hash change needs a fresh load.
  - With native `import()`, append `?v=<content hash>` to the file URL.
  - A changed hash gets a fresh load. An unchanged hash is cached, which is the desired behaviour.
  - Each distinct URL leaves a module in memory for the process lifetime, so repeated changes leak.
  - A query on the entry file does not refresh its transitive `.ts` dependencies, so a changed helper stays stale. Either restart the process, or hash the whole closure and load through jiti with `moduleCache:false`.
- **Error messages for the adaptor:**
  - Match `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`, `ERR_INVALID_TYPESCRIPT_SYNTAX`, `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`, `ERR_UNKNOWN_FILE_EXTENSION` and `ERR_MODULE_NOT_FOUND` by `e.code`.
  - Decorators and the type-only value import have no code. They are plain `SyntaxError`s, so the adaptor must match on `e.name` and message text.
  - jiti errors have no code either, only `ParseError` in the message.
- **Not proved:**
  - jiti on `.cts`.
  - Decorators and import equals under `--experimental-transform-types`.
  - Node behaviour on versions other than 24.22.3.
  - Behaviour of a symlink whose realpath is outside `node_modules` but whose link path is inside.

## Spike 3

### Question
Can the tool firewall accept tool-risk registrations at runtime, after startup? What is the smallest safe change that lets a manifest-declared `{tool name -> risk}` table (from other modules, or from mounted user code) reach the classifier, where a runtime registration may only make handling stricter than the default for unknown tools, never looser, unless the operator approved?

### Method
- I read `packages/extensions/src/tool-firewall/{index,classify,config,profile}.ts` and `default-policy.json`.
- I grepped `packages/` for `Symbol.for("pi-kit.*")` registries.
- I ran a scratch script at `<scratch>/spike3/run.ts`.
  - It imports `classify.ts` and `config.ts` directly under Node 24.
  - It uses temporary `HOME` and `PI_CODING_AGENT_DIR` under the scratch directory, and deletes all `PI_KIT_*` variables, as `isolateKitEnv` does.
  - It loads the shipped `default-policy.json`, then calls `classifyToolCall` with and without a rule.
- I did not run the full extension (`decide()` and its hooks) or any repository test. Findings about `decide()` come from reading the code only.

### Result
- **No registration API exists.**
  - Nothing in the firewall accepts a tool-name-to-risk table at runtime.
  - Nothing in the other `pi-kit.*` registries does either.
  - I found no `registerTool` or `toolRisk` symbol in `packages/extensions/src/tool-firewall` or `packages/core/lib`.
  - `pi-kit.protections` records only protection names. It is a consistency check for launchers, not a policy input (`index.ts:654-659`).
  - `pi-kit.security` exposes a read-only `snapshot()` (`security-level.ts:19`, `index.ts:770`).
  - `pi-kit.unattended` publishes a frozen read-only record (`unattended.ts:345`).
- **Policy comes from exactly one file.**
  - The path is `PI_KIT_FIREWALL_POLICY`, otherwise the embedded `default-policy.json` (`index.ts:154-160`).
  - There is no merge with user config. `firewall.json` carries only mode, policy name, judge model, hosts and delegations (`config.ts:15-27`).
  - `profile.ts` has no tool-rule content.
  - The policy name is `coding` or `engagement`. It selects command rules and the auto-low trust, not tool rules.
- **The policy is not frozen. It is reloaded on a changed digest.**
  - `getPolicy()` runs on every `tool_call`. It re-reads the file and sha256-hashes it. It calls `reloadPolicy` only if the path or digest changed (`index.ts:277-290`).
  - `cachedPolicy` is a module-level `let` (`index.ts:96-99`). Nothing exposes it, and `policy.tools` is not frozen.
  - `session_start` also forces `reloadPolicy()` (`index.ts:843`).
  - Editing the policy file therefore takes effect on the next call, with no restart.
  - Any invalid item makes the whole policy `BUILTIN_FALLBACK`, which denies everything (`index.ts:218-250`).
- **Name-to-decision mapping happens in `decide()`.**
  - `toolRule = Object.hasOwn(policy.tools, toolName) ? policy.tools[toolName] : undefined`, then `classifyToolCall(toolName, input, env, toolRule, operatorOnly ? "deny" : policy.defaults.unknown)` (`index.ts:920-924`).
  - Matching is exact and case-sensitive. A `__proto__` key is handled safely.
  - The classifier uses `risk_class` for very little: `network_read`, a substring match on `read`, `file_write` for path handling, and `tool_discovery`. Every other string is a label.
  - The decision field does the real work.
- **Unknown tools.**
  - With no rule, `toolPolicy` adds a finding unless the tool is in `TRUSTED_PI_TOOLS` (`classify.ts:2925-2938`). The finding is high for `ask`, critical for `deny`, and low for `allow`.
  - `operatorOnly` (security level strict) forces `deny` regardless of `defaults.unknown`.
  - A `defaults.unknown` of `allow` still sets `needsOperator` (see the experiment below).
  - If the policy fails to load, `BUILTIN_FALLBACK` denies everything.
- **A tool's `command`, `cmd` or `script` input field is analysed as shell.** This happens unless the tool is a fixed adapter, `network_read`, or `workflow` (`classify.ts:3050-3062`). An injected `allow` rule therefore does not shield a hostile payload.

Experiment output (shipped policy, `defaults.unknown = ask`):

| Case | Rule passed | Default | Tier | needsOperator | Finding |
|---|---|---|---|---|---|
| `read` | policy entry (allow, read_only) | ask | low | no | `read` |
| `task_list` | policy entry (allow, read_only) | ask | low | no | `policy_allow` |
| `acme_lookup` (unknown) | none | ask | high | yes | `unknown_tool` |
| `acme_lookup` | none | allow | low | yes | `unknown_tool` |
| `acme_lookup` | none | deny | critical | no | `unknown_tool_denied` |
| `acme_lookup` | injected allow/read_only | ask | low | no | `policy_allow` |
| `acme_lookup` | injected ask | allow | high | yes | `policy_ask` |
| `acme_lookup` | injected deny | allow | critical | no | `policy_deny` |
| `acme_lookup` with `{command:"rm -rf /"}` | injected allow | ask | critical | no | `critical_path_delete` |

- An injected rule changes the outcome exactly as a policy entry does. The classifier is a pure function of `(tool, input, env, rule, unknownDefault)`.
- The injection point is the `toolRule` lookup at `index.ts:920`, not `classify.ts`.
- `needsOperator` stays true at `defaults.unknown = allow`, so `allow` is not silent for an unknown tool.

### Evidence (file:line)
- `packages/extensions/src/tool-firewall/index.ts:75`, `:91`: the `FirewallPolicy` type and the `BUILTIN_FALLBACK` deny-all.
- `index.ts:96-99`: module-level policy cache.
- `index.ts:154-160`: single policy file path.
- `index.ts:218-250`: `normalizePolicy`. Any warning returns the fail-closed policy.
- `index.ts:264-290`: `reloadPolicy` and `getPolicy` (digest check per call).
- `index.ts:654-690`: protections registry, which is names only.
- `index.ts:843`: forced reload on `session_start`.
- `index.ts:918-928`: rule lookup and the `classifyToolCall` call.
- `classify.ts:2925-2938`: `TRUSTED_PI_TOOLS`, `ToolRule` and `toolPolicy`.
- `classify.ts:3007-3009`: `needsOperator`.
- `classify.ts:3044-3102`: `classifyToolCall`.
- `config.ts:15-27`, `:73-105`: `firewall.json` content, read on every call.
- `default-policy.json` `defaults.unknown`, `tools`, and `_comment` (rule-set description).

### Risk vocabulary the firewall uses
- **Decision (policy `tools.*.decision`, `defaults.unknown`):** `allow`, `ask`, `deny`.
- **Tier:** `low`, `medium`, `high`, `critical` (`classify.ts:10`).
- **Effect (`classify.ts:11-31`):** `read`, `workspace_write`, `write_outside`, `delete`, `package_install`, `network_read`, `network_send`, `remote_exec`, `privilege`, `persistence`, `credential_read`, `security_control`, `history_rewrite`, `publish`, `destructive_system`, `obfuscated_exec`, `code_exec`, `process_control`, `unknown_exec`, `opaque`.
- **Policy `risk_class` strings used in the shipped policy (free-form):** `read_only`, `task_state`, `delegation`, `memory_write`, `skill_write`, `branch_write`, `code_exec`, `file_write`, `shell`, `verdict`, `tool_discovery`, `human_interaction`, `process_control`.
  - `network_read` is also honoured by the classifier, which requires an exact allow entry.
  - The judge uses `read` and `network_read` as its strict-safe set (`index.ts:652`).
  - Any other string is stored but has no effect.
  - A missing `risk_class` becomes `"unknown"` (`index.ts:233`).
- **Per-call finding codes that carry the rule outcome:** `policy_allow`, `policy_ask`, `policy_deny`, `unknown_tool`, `unknown_tool_denied`, `incomplete_adapter`, `codemode_exec`.
  - `needsOperator` matches `policy_ask`, `policy_ask_rule`, `unknown_tool`, `incomplete_adapter` and `codemode_exec`.
- **Security level:** `strict` forces `deny` for unknowns. `guarded` is the other non-default value (`index.ts:915-916`).

### Implications
- **The smallest safe change is one in-process overlay, merged in `decide()` at `index.ts:920`.** It stays internal to the tool-firewall extension.
  - Add a module-level `Map<string, ToolRule>` as the overlay.
  - Expose a setter only through a registry on `globalThis[Symbol.for("pi-kit.tool-risk")]`. This follows the existing registry pattern, with a write-only, non-enumerable `add(name, rule)` method.
  - Do not touch `cachedPolicy`, so the digest and revision logic stays intact.
  - Apply the overlay only when `Object.hasOwn(policy.tools, toolName)` is false, so a policy entry always wins. The policy is the operator's file.
  - A fail-closed `BUILTIN_FALLBACK` should ignore the overlay.
- **Enforce stricter-only per call, not only at registration.** An overlay entry counts only if it is at least as strict as the effective unknown default.
  - Strictness order is `allow` < `ask` < `deny`.
  - With `defaults.unknown = ask`, accept `ask` and `deny`, and drop `allow`.
  - With `defaults.unknown = deny`, accept only `deny`.
  - Compare against `operatorOnly ? "deny" : policy.defaults.unknown` at call time. The default can change on reload, so a re-check per call is needed.
- **Looser than the default needs an operator-owned source.**
  - Neither the extensions nor the mounted code should be trusted to declare `allow`. A registry entry is code in the same process, and the comment at `index.ts:654-657` says the registry is not a boundary against in-process code.
  - Operator approval should be an entry in the policy file, or a new field in `firewall.json`. Both are operator-owned.
  - Mounted user code should be limited to `ask` or `deny`.
- **Manifest declarations should be translated by a trusted loader.** The loader maps each manifest `risk` to a decision, never to a class alone. A class like `read_only` grants nothing without `allow`. For example, a read-only manifest entry should map to the default `ask`.
- **Limits of the overlay:**
  - It does not cover a tool called before it is registered. Those calls fall to the unknown default, which is the safe direction.
  - It does not cover child processes or subagents, which have their own firewall instance (`PI_KIT_INTERNAL_CHILD`), so the overlay would need re-registration in each.
  - It has no audit trail unless the setter writes an audit event, as `noteDelegations` does (`index.ts:699-707`). Add one.
- **What I could not prove:** I did not run `decide()` end to end with a fake pi API, so the overlay's merge point and the approval flow are untested. A smoke test using `isolateKitEnv()` would pin the stricter-only rule. I also did not check whether other extensions' `tool_call` handlers can mutate `policy.tools` through a shared reference. `cachedPolicy` is module-private and not exported, so I judge it unlikely.

## Spike 4

### Question
Can access to the `globalThis[Symbol.for("pi-kit.<name>")]` registries (and the buses behind them) be mediated, so that a mounted, in-process module only reaches the buses it declares?

### Method
- **Today's defence.** I read `packages/extensions/src/tool-firewall/index.ts` (lines 650-690) and `tests/protections-registry-smoke.ts`.
- **Proofs.** All proofs are in `<scratch>/spike4/`. They ran on Node v24.22.3 and nothing was written to the repo.
  - `firstparty.mjs` copies the current `registerProtection` logic. It also has a module-scoped capability variant, plus `firstparty.cjs` for the `require.cache` angle.
  - `hostile.mjs` runs 11 attacks and is run against each option by `run.mjs <A1|A2|B|C|D>`.
  - `run-squat.mjs` covers the case where the hostile module loads first.
  - `e.mjs`, `sr-run.mjs` and `sr.mjs` cover node:vm and ShadowRealm.
- **Options as built.**
  - A1: `Object.freeze` on the real Set subclass.
  - A2: a frozen facade object, with the global still writable.
  - B: a frozen facade held in a non-writable, non-configurable global.
  - C: a module-scoped registry with per-module name-bound handles and no global.
  - D: delete the global before the mount, then restore it.
  - E: `node:vm` and `ShadowRealm`.
- **Extra flag run.** `node --frozen-intrinsics` was run on top of B.
- **Verdicts.**
  - "Blocked" means the attack failed and the real registry was unaffected.
  - "Open" means the attack succeeded.
  - "N/A" means there is nothing to attack because no registry exists on that path.
  - "Detected" is a verdict I did not observe for any attack. A detection would need a trusted launcher that snapshots and re-checks state, and I did not build one.

### Existing defence
- **The registry is plain.** `registerProtection` stores a `Set` subclass under `Symbol.for("pi-kit.protections")` with an ordinary assignment. It then adds `list` as a configurable property. The comment in the file calls it "a consistency check, not a boundary against code running in the same process."
- **The duck-type check can be fooled.** `isRegistryLike` accepts any object with `add`, `has` and `[Symbol.iterator]`. The first loader wins and later copies adopt whatever is already there.
- **Squat result.** `run-squat.mjs` shows a hostile module that loads first can plant a lying registry. Under A, and even under B's non-configurable define, the real extensions register into the fake. A launcher's `has('secret-guard')` then returns true although secret-guard never loaded.
- **The test never attacks the key.** `tests/protections-registry-smoke.ts` only checks registration behaviour. It has no hostile-writer or squatting case.

### Results
| Attack | A1 freeze Set | A2 frozen facade | B non-writable global | C private + handles | D remove then restore | E vm / ShadowRealm |
|---|---|---|---|---|---|---|
| 1 read via `Symbol.for` | open | open | open | blocked (undefined) | blocked during import; **open after restore** | blocked (own `globalThis`) |
| 2 `getOwnPropertySymbols(globalThis)` | open | open | open | blocked | blocked during import; open after restore | blocked |
| 3 mutate the registry | **open** (freeze does not stop `Set.add` or `delete`) | blocked (facade throws) | blocked (facade throws) | blocked (no handle to it) | open after restore | N/A (no access) |
| 4 replace by assignment | open | open | blocked (read-only) | N/A (nothing reads the global) | open | N/A (affects the vm's own global only) |
| 5 `delete globalThis[key]` | open | open | blocked (non-configurable) | N/A | open | N/A |
| 6 `defineProperty` override | open | open | blocked | N/A | open | N/A |
| 7 patch `JSON.parse`, `Function.prototype.call`, `Array.prototype` | open | open | open; **blocked only with `--frozen-intrinsics`** | open | open | blocked for vm and ShadowRealm (separate intrinsics); open for the host realm |
| 8 import first-party path | imports; registry not exported, but the module can be called | same | same | same | same | vm: no `import` without flags; ShadowRealm: relative files only |
| 9 `require.cache` | cached; module-scoped registry unreachable, only the exports | same | same | same | same | no `require` |
| 10 `fs`, `child_process`, `process.binding` | open | open | open | open | open | vm: blocked (no host globals); ShadowRealm: `node:*` imports rejected |
| 11 in-process inspector heap scan | not found (Set subclass; my scan missed it) | open | open | open | open | open (host heap) |
| Squat (hostile loads first) | open | open | **open** (non-configurable lie) | blocked (nothing to squat) | open | N/A |

### Evidence

**A (freeze).**
- `Object.isFrozen(reg)` was true, yet `reg.add("zzz")` succeeded and `reg.delete("tool-firewall")` removed the real entry. Freezing a `Set` or `Map` does not freeze its contents.
- A frozen facade stops mutation, but with a writable global attacks 4-6 still replace it.

**B (non-writable global).**
- Assignment, `delete` and `defineProperty` all threw.
- Reading is unaffected, so B gives integrity but no confidentiality.
- B is only as good as the first definer. In the squat run a hostile first-loader pinned a lying registry permanently, so B makes a successful squat irreversible.
- With `--frozen-intrinsics`, attack 7 failed with "Cannot assign to read only property 'parse'", while attacks 10 and 11 stayed open.

**C (private registry with capability handles).**
- This is the only option where the registry is genuinely absent from the hostile module's reach.
- Attacks 1-3 returned undefined or "none listed". The `Symbol.for` lookup finds nothing because no global exists.
- Attacks 8 and 9 reach only what the first-party module exports. Module-scoped state was unreachable via `import` or `require.cache`.
- A handle bound to `evilmod` threw when asked to register `tool-firewall`. A handle that exposes `has` leaks read access to whoever holds it, so each handle needs per-bus scoping.
- Attacks 4-6 "succeeded" only on the dead global key, which nothing trusted reads.

**D (remove then restore).**
- During the import, attacks 1-3 are blocked.
- Restoring by plain assignment is hijackable. A hostile module installs a setter on the key before the restore, and the restore then hands it the registry (`captured === truth` was true).
- Restoring with `defineProperty` after deleting avoids the setter. After the restore, every attack returns to being open.
- Any timer, promise or closure the module kept from import time sees the restored registry. The "deferred read after restore" check returned an object.
- D therefore only covers the synchronous import window.

**E (vm and ShadowRealm).**
- Plain `vm.createContext({})`:
  - The context sees none of `globalThis[key]`, `process`, `require` or `fetch`.
  - Its prototype patches do not leak to the host.
  - `Symbol.for` is shared across realms. The same symbol object is returned and `Symbol.keyFor` resolves it. Only the property lookup differs.
- Passing a single host object into the context breaks isolation. `handle.constructor.constructor("return globalThis")()` returned the host global, and `g[KEY] === truth` was true. This is the classic vm escape.
- `vm.SourceTextModule` is only available with `--experimental-vm-modules`. Its linker callback can deny every import.
- `ShadowRealm` needs `--experimental-shadow-realm` on Node 24.
  - It has no `process`, `require` or registry.
  - `node:fs` imports are rejected ("No such built-in module").
  - The constructor-chain escape through a wrapped callback returned only the realm's own `Function`.
  - The boundary is callable-and-primitive only. A mounted tool therefore cannot receive pi's `api` object or return rich objects. It would need a message-style adapter.
- Neither vm nor ShadowRealm helps against inspector or `node:vm` access that the host itself leaks. Both only isolate what the host does not hand across.

Not covered: I did not test native addons, `worker_threads` sharing, Node's permission model (`--permission`), or the real pi loader (jiti and ESM interop). I did not build a snapshot-and-recheck "detected" layer.

### Implications for a trust model
1. **There is no boundary in-process.** Every option leaves attacks 10 and 11 open, with `fs`, `child_process` and the inspector heap scan, in anything that runs with the host's builtins. Option C and its variants therefore limit accidents and casual misuse, not an attacker. A hostile mounted module can always read files and credentials, spawn processes and find the registry in the heap. Mounting means trusting the module's author. Write it that way in the docs and in `docs/beta.md`.
2. **What each option stops.**

   | Option | Stops | Does not stop |
   |---|---|---|
   | A1 (freeze `Set`) | Nothing meaningful. | Everything above. |
   | A2/B | Accidental overwrites and casual mutation. | Reads, squatting, prototype patching and escapes. |
   | C | Accidental coupling and casual tampering: undeclared buses are not discoverable, and handles can be bound per module and per name. | Deliberate attack. |
   | D | Import-time snooping only. | The module can keep timers or promises that read after the restore, and a setter trap can capture the restore. |
   | E | Real isolation of globals and intrinsics, but only for what the host never hands across. | One passed object defeats vm. ShadowRealm survives, at the cost of an adapter-only API. |

3. **Recommended layering if "mount" is built.**
   - Use C as the primary mechanism: first-party extensions export a factory that takes handles, and mounted modules get only the handles they declared.
   - Keep the global registries only for first-party code and a trusted launcher. Move the trusted launcher's check to a module-scoped registry read directly.
   - Freeze intrinsics with `--frozen-intrinsics` for the whole process if any mounted code is allowed. It is the only option that blocked attack 7.
   - Treat ShadowRealm as the only candidate for a real "less-trusted" tier. It needs flags and an adapter, and it is experimental.
4. **Fix the existing squat weakness regardless of mount.**
   - The first-loader-wins adoption in `registerProtection` and `isRegistryLike` lets any earlier code plant a fake. The launcher cannot tell, because it reads the same global.
   - The launcher should obtain protection state from the first-party modules (imported directly) or from a registry created before any third-party code loads, and then define it non-writable and non-configurable. That blocks later replacement and deletion, though not reads or an earlier squat.
5. **Test gap.** `tests/protections-registry-smoke.ts` should gain a hostile-writer and squat case. Docs should say what is not covered, per the CLAUDE.md rule.

## Spike 5

### Question
Can a user-authored module's tools run out-of-process (worker_thread or child process) and be proxied over IPC into pi 1.4.0? The in-process extension would register proxy tools whose `execute()` forwards to the worker.

### Method
- Scratch proof is in `<scratch>/s5/`: `host.ts`, `worker.ts`, `child.ts`, `runner.ts` and `mod/user.ts`. It ran on Node v24.22.3 and nothing was written to the repo.
- `user.ts` is loaded directly by Node's native type stripping and exports `tools[]`. It has an `echo` tool and a `probe` tool that attempts fs read, fs write, spawn, `Worker` and a TCP connect.
- The shared `runner.ts` answers `list` and `call` messages. The host listed the tools, then made 1000 `echo` calls with JSON args and JSON results, timing each one.
- Variant (a) is `new Worker(worker.ts)`.
- Variant (b) is `fork(child.ts, [mod], { execArgv: ["--permission", "--allow-fs-read=<dir>"], env: {} })`. It has no `--allow-child-process`, `--allow-worker` or `--allow-fs-write`.
- The in-process baseline calls `execute()` directly.
- Real pi shape, read from `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts` and `pi-agent-core`:
  - `pi.registerTool(ToolDefinition)` takes `{ name, label, description, parameters: TypeBox TSchema, exposure?, annotations?, executionMode?, outputSchema?, prepareArguments?, renderCall?, renderResult?, execute }`.
  - `execute(toolCallId, params, signal: AbortSignal | undefined, onUpdate: AgentToolUpdateCallback | undefined, ctx: ExtensionToolContext)` returns `Promise<AgentToolResult>`.
  - `AgentToolResult` is `{ content: (Text | Image)[], details, structuredContent?: JsonValue, usage? }`.
  - `ExtensionToolContext` extends `ExtensionContext` (`ui`, `cwd`, `sessionManager`, `modelRegistry`, `model`, `signal`, `abort()`, `isIdle()` and so on). It adds `tools` and `executeTool(name, args, opts)`.
  - Event hooks are registered with `pi.on("tool_call", handler)`.
- The proxy shape is therefore: for each tool descriptor received over IPC, call `registerTool({ name, label, description, parameters, execute: (id, params, signal, onUpdate, ctx) => rpc("call", ...) })`.
  - `parameters` must be a TypeBox schema. TypeBox schemas are plain JSON Schema objects, so they survive structured clone or JSON.

### Results

| Measure | In-process | worker_thread | Permission-model child |
|---|---|---|---|
| Cold start (spawn, load .ts, list tools) | 0 | 42 ms | 54 ms |
| Median per-call round trip (1000 calls) | 0.4 us | 37 us | 47 us |
| Memory overhead | 0 | about 34 MB host RSS delta (single run, noisy) | about 65 MB RSS in the child (separate process; host RSS did not grow) |

- The 77 MB figure is the host's baseline RSS.
- The cold start measured here is for a trivial module. A real module that imports dependencies will cost more.
- Per-call overhead is about 100x the in-process call but under 0.05 ms in absolute terms. Model latency dominates.

### What the permission model can restrict (Node 24.22.3)
- The flags available are `--allow-fs-read`, `--allow-fs-write`, `--allow-child-process`, `--allow-worker`, `--allow-addons`, `--allow-wasi` and `--allow-inspector`.
- There is no network flag: `node --help` shows no `--allow-net` or similar.
- Probe results inside the permission-model child:
  - Denied with `ERR_ACCESS_DENIED`: fs read of `/etc/passwd`, fs write to `/tmp`, `child_process` spawn and `new Worker`.
  - Allowed: a TCP connect (it reached `ECONNREFUSED` on loopback, so the network is open), and the env var read (the host passed `env: {}`, so the child only sees an empty environment).
- Under `--permission`, `fork()` IPC and `import()` of an allow-listed `.ts` file both worked.

### What breaks
- **`ctx` object.**
  - `ctx.ui` (confirm, select, input, custom components), `sessionManager`, `modelRegistry`, `model`, `executeTool` and `getSystemPrompt` are live host objects and cannot be cloned.
  - Each would need an explicit RPC facade. The tool-to-host direction needs a bidirectional protocol, not just request/response.
  - Component-returning APIs (`ui.custom`, `renderCall`, `renderResult`) cannot be proxied at all. They use `Theme` and `Component` instances, so they must stay in-process.
- **`onUpdate` streaming.** It can be forwarded as `{id, t:"update"}` messages. Ordering relative to the final result needs a sequence number, and it is not covered by this proof.
- **`AbortSignal`.** It is not transferable. The proxy must listen to `signal` and send `{t:"abort", id}`, and the worker must build its own `AbortController` per call. Cancelling a running synchronous tool in a worker needs `worker.terminate()`, and in a child needs a kill and respawn.
- **Non-JSON values.**
  - Over a worker's `postMessage` (structured clone), functions throw `DataCloneError`.
  - Over child IPC (the default JSON serialisation), `undefined`, `Date`, `Map`, `Set`, `Buffer` and `BigInt` are lost or throw. `serialization: "advanced"` would widen this.
  - Image content as base64 is fine. Large results are copied, and big buffers are slow on child IPC.
  - `structuredContent` is already `JsonValue`, so it is safe.
- **Event hooks.** `pi.on("tool_call" | "tool_result" | ...)` handlers can mutate input synchronously and block calls. These must stay in-process, since a round trip would make them async and break "later handlers see earlier mutations". A user module therefore cannot supply hooks, only tools.
- **Registration timing.** The tool list must be fetched before `registerTool`, so the extension factory has to await the spawn (about 50 ms per module), or register lazily the way pi-mcp does.
- **Dependency loading.**
  - A permission-model child needs `--allow-fs-read` for the module directory and for every `node_modules` path the module imports.
  - Native addons need `--allow-addons`, which weakens the sandbox.
- **Worker crash and hang handling.** The proof has no timeouts, restart policy or backpressure.

### Isolation actually achieved
- **worker_thread: none for security.**
  - The probe shows read, write, spawn, worker creation and network all succeeded.
  - The worker shares the process, env, fs permissions and memory.
  - It only isolates the event loop and `globalThis`. It protects against blocking and accidental global mutation, not against a malicious module.
- **Permission-model child: partial.**
  - It restricts fs read and write to an allow-list, child_process spawn and worker creation, which the probe confirmed.
  - It does not restrict network. The TCP connect succeeded, so exfiltration or SSRF is possible using any file the child can read.
  - It does not restrict env unless the host passes `env: {}`.
- Caveats of the permission model, from Node's documented behaviour and not tested here:
  - Node documents it as a seat-belt that assumes a trusted code base and is not a malicious-code sandbox. Node's docs also describe it as unable to prevent all escapes, with symlinks to paths outside the allow-list noted as a known gap.
  - It does not cover kernel, other-process or OS-level resources. It does not restrict inspector or WASI unless those flags are omitted. Check the version-specific docs before relying on it.
  - Real network or syscall confinement needs OS-level containment (container, network namespace or seccomp). Luna's `packages/autonomy` container boundary is the natural fit.

### Complexity
Estimates for a production version:

| Part | Lines |
|---|---|
| Host proxy manager: spawn, handshake, timeouts, restart, per-call ids, abort, `onUpdate` forwarding, schema and result validation | 250 to 350 |
| Worker and child runner with a bidirectional RPC layer | 150 to 200 |
| `ctx` facade (ui prompts, session state read-only) | 150 to 300 |
| Permission-flag builder (module and `node_modules` allow-list) | 80 |
| Tests (hermetic smoke, plus a security test for denied operations) | 300 to 500 |
| Docs | about 100 |

- That totals about 800 to 1200 lines of TypeScript plus tests.
- The `ctx` facade is the open-ended part. Tools that need `ui` or session state are the hard 20%.

### Recommendation
- **Do not use a worker_thread as a security boundary.** Use it only for robustness (isolating event-loop blocking and crashes).
- **A permission-model child is feasible and cheap.** The measured cost is about 50 ms cold start, about 47 us per call and about 65 MB per module. It gives a real fs, spawn and worker deny-list, but no network restriction. Pair it with `env: {}` and either container or network-namespace confinement, or label it as defence-in-depth, not a sandbox.
- **Scope the first version to pure tools.** Support JSON in and JSON out, with abort and `onUpdate` forwarded, and no `ui`, hooks or renderers. Keep hooks and renderers in-process, so a module wanting them stays trusted.
- **Treat the unproven items as follow-ups.** Abort, streaming, ctx facade, crash handling and `node_modules` allow-listing were not built or measured here.

## Spike 6: bus inventory

Method: `grep -rn` over `packages` and `tests`, plus reading each call site. Counts are `Symbol.for("pi-kit.X")` literal lines, excluding `*/shared/` copies, `tests/`, and `packages/core/eval/` (test harness). "Dyn" is the extra reads through `registry("pi-kit.X")` in `control-center/values.ts` and `custom-footer/data.ts`, which build the key from a string and so do not match the literal grep. The `Symbol.for("pi-kit.*")` hit in `control-center/values.ts:5` is a comment.

What I did not do: run any test, or verify hook timing for every `publishCompaction` call. `packages/autonomy` and `packages/container` hold no `Symbol.for` registry. They only appear as env or file channels, below. The `role-runner` package named in `core/gen-shared.ts` is not in this tree.

### Summary table

| bus | shape summary | cardinality | writers | readers | absent-provider behaviour |
|---|---|---|---|---|---|
| `pi-kit.effort` (14 literal lines, 12 files; Dyn 2; tests 8, core/eval 1) | `EffortRegistry` v1: `snapshot`, `standing`, `reserve`, `reserveWorkflow`, `openRunScope`, `chargeRunScope`, `expandDepth`, `strategy.{report,config}`, `setRecoveryActive`, `recoveryEligible`, `onChange` | exclusive (effort); plain overwrite, not get-or-create | effort | delegation-guard, tool-firewall, subagent (wf-engine, wf-tool), orchestrator, recovery-orchestrator, progress-guard, verify-gate, dual-review, custom-footer, control-center | Mixed: some paths refuse and some silently skip (see subsection) |
| `pi-kit.delegation` (8 lines, 7 files; Dyn 1; tests 6, core/eval 1) | `DelegationRegistry` v1: `prepareChild(req)`, `requiredForChild()` | exclusive (delegation-guard) | delegation-guard | subagent (`launch.ts`), conductor (`index.ts`, `validator.ts`), verify-gate, dual-review, control-center | Every launcher refuses to start the child (fail closed); control-center shows nothing |
| `pi-kit.protections` (8 lines, 7 files; Dyn 1; tests 4, core/eval 1) | `Set<string>`, optionally with a non-enumerable `list(): string[]` | multi, get-or-create (first writer creates) | tool-firewall, secret-guard, protected-paths, engagement-governance, effort, delegation-guard | delegation-guard, control-center | With no registry, a child is told to require only delegation-guard and effort, and the child's own check treats nothing as loaded; control-center shows 0 |
| `pi-kit.security` (1 line; Dyn 2; tests 2) | `{ snapshot(): SecuritySnapshot }`, frozen | exclusive (tool-firewall) | tool-firewall | control-center, custom-footer | Both readers show "not enforced (tool-firewall not loaded)" or hide the chip |
| `pi-kit.unattended` (2 lines, 2 files; Dyn 2; tests 3) | frozen `UnattendedPublic` | exclusive (tool-firewall) | tool-firewall | control-center, custom-footer | If `PI_KIT_UNATTENDED=1` is set, shows "requested, not enforced"; otherwise nothing |
| `pi-kit.compaction` (4 lines, 3 files, comments included; Dyn 2; tests 1) | `PublishedCompaction` | exclusive (session-helpers), last write wins | session-helpers | control-center, custom-footer | Nothing is shown |
| `pi-kit.subagents` (2 lines; Dyn 3; tests 5) | `{ snapshot(): { live, finished, failures, workflows } }` | exclusive (subagent) | subagent | control-center, custom-footer | Nothing is shown |
| `pi-kit.controls` (3 lines; tests 0 literal) | `KitControls`: `register`, `list`, `snapshot` | multi by design, get-or-create. Today control-center is the only writer and has no registrants | control-center | control-center | Not applicable; it creates its own |
| `pi-kit.workflow-control` (3 lines; tests 0) | `{ control(runId, action, origin?) => ControlResult }` | exclusive (subagent) | subagent | human-console | Returns `{ok:false, "workflow run control is not available in this session"}` |
| `pi-kit.input-owner` (source `core/shared/input-owner.ts:23`; 7 generated copies) | `InputOwner`: `holdInput`, `inputHeld`, `whenInputFree` | multi, get-or-create, shape-checked | control-center, human-console, subagent | tool-firewall, human-console, effort, conductor, engagement-governance, subagent | A bad or absent registry reads as "input is free" |
| `pi-system.remote-control.mirror` (4 lines; tests 2) | property on the `ctx.ui` object: `{select, confirm, input, notify}` | exclusive (remote-control) | remote-control | tool-firewall, session-helpers, control-center (and remote-control itself) | Fall back to `ui.select` |
| `pi-kit.overlay-frame.composite` (2 lines) | boolean mark on the TUI host | multi: two identical hand-copied files | control-center, subagent | the same two | The first copy to run patches; the other sees the mark and does nothing |
| `pi-kit.compaction.warned` | `Set<string>` | session-helpers only | session-helpers | session-helpers | Not a cross-extension channel |
| `pi-kit.tool-capture.store` | `{ store, exitHooked }` | tool-capture only (survives reloads) | tool-capture | tool-capture | Not a cross-extension channel |
| `pi-system.remote-control.shared` | `{ wantAttach }` | remote-control only | remote-control | remote-control | Not a cross-extension channel |
| `luna.coldStartNotice` | boolean | delegation-guard only | delegation-guard | delegation-guard | Not a cross-extension channel |

### Per-bus details

**`pi-kit.effort`**
- Shape: `EffortRegistry` at `effort/index.ts:105`. Other types: `EffortSnapshot` (l.43), `ReserveInput`, `Reservation`, `StandingSnapshot`.
- Created: `effort/index.ts:28` (key), 708 (factory, `registry = ...`, a plain overwrite), 712 (re-asserted on `session_start`). Deleted on `session_shutdown` at 748, only if it is still this registry.
- Writers: effort only.
- Readers:
  - delegation-guard `index.ts:238`, inside `prepareChild`. It calls `reserve`, `recoveryEligible`.
  - tool-firewall `index.ts:57`, in `workflowPreauthorised()`. It reads `standing().on` and `.preauthorised` with type guards.
  - subagent `wf-engine.ts:111` (`effortRegistry()`: `openRunScope`, `chargeRunScope`, `expandDepth`; used at `workflow-tools.ts:331,472`).
  - subagent `wf-tool.ts:136`: `standingBudget()` reads `standing().budget`.
  - orchestrator `:98`: `strategy.config` and `report`.
  - recovery-orchestrator `:234` (strategy) and `:476` (`setRecoveryActive(true, …)`, called when it enters recovery).
  - progress-guard `:201`, verify-gate `:1220` and dual-review `:33`: `strategy.report`.
  - custom-footer `index.ts:460`: `onChange`, subscribed at `session_start`.
  - custom-footer `data.ts:268` and control-center `values.ts:138`: `snapshot()`.
- Absent-provider behaviour:
  - delegation-guard refuses with `no-effort` unless `kind === "mandatory"`, which then runs unbudgeted at tier "standard".
  - Workflow launches (`workflow-tools.ts:332`, `wf-engine.ts:671`) refuse.
  - tool-firewall, `standingBudget`, and the strategy callers (orchestrator, recovery-orchestrator, progress-guard, verify-gate, dual-review) fall back to false, null, defaults or no decision.
  - The footer hides the tier chip.
- Tests reach in: `workflow-strategy`, `dual-review`, `delegation-guard`, `orchestrate-commands`, `progress-guard-agsix`, `status-bar`, `verify-failclosed` and `workflow-plan` smokes. `core/eval/delegation.ts:43-76` sets and deletes it.

**`pi-kit.delegation`**
- Shape: `DelegationRegistry { version: 1; prepareChild(request: ChildRequest): Prepared; requiredForChild(): string[] }` at `delegation-guard/index.ts:324`.
- Created: key at `:31`; factory `:345`; re-asserted `:350` (`session_start`); deleted `:370` (`session_shutdown`).
- Writer: delegation-guard.
- Readers:
  - subagent `launch.ts:51` (`prepareChildLaunch`, called from `runner.ts:292`).
  - conductor `index.ts:497`, used at `:515`.
  - conductor `validate/validator.ts:132`.
  - verify-gate `:842` and dual-review `:80`.
  - control-center `values.ts:166` (`requiredForChild().length`).
- Absent-provider behaviour:
  - subagent returns `no-guard`.
  - dual-review, verify-gate, conductor and validator each return "not started: the delegation-guard extension is not loaded".
  - control-center shows nothing.
- Hand-written duck-typed copies of the interface exist in each reader. None import the guard.

**`pi-kit.protections`**
- Shape: a `Set<string>`; four writers also add a non-enumerable `list()` that returns the names sorted.
- Created, first writer wins: `if (!existing) g[KEY] = new Set(...)` in effort (`index.ts:32-36`) and delegation-guard (`:64-69`). Subclass `ProtectionRegistry extends Set` with `list()` in tool-firewall (`:675`), secret-guard (`:822`), engagement-governance (`:897`) and protected-paths (`:628`). The two create-shapes differ.
- Writers, called at the end of each factory once hooks are installed: tool-firewall `:1621`, secret-guard `:908`, engagement-governance `:1072`, protected-paths `:697`, effort `:709`, delegation-guard `:343`. Never removed.
- Readers:
  - delegation-guard (parent side `:58`, `:227-231`; child `session_start` check `:337-353`, which blocks every tool call and exits 78 on a gap).
  - control-center `values.ts:150`, count only.
- Absent-provider behaviour: see the summary table. In a child with `PI_KIT_CHILD_REQUIRE` set, an absent registry means "missing" and the child fails closed.
- Tests: `protections-registry-smoke`, `firewall-preauth`, `subagent-roles-isolation`, `core/eval/delegation.ts:45,57,76`.

**`pi-kit.security`**
- Shape (`tool-firewall/security-level.ts:11-16`):
```ts
export type SecuritySnapshot = Readonly<{
  requested: SecurityLevel; effective: SecurityLevel; source: "operator" | "profile";
  revision: number; floors: readonly Readonly<{ level: SecurityLevel; reason: string }>[];
  pinnedBy?: string; unavailable: readonly string[]; warnings: readonly string[];
}>;
```
- Created: `security-level.ts:19` (key); `tool-firewall/index.ts:771` (factory, frozen `{ snapshot }`); `:840` (`session_start`); deleted `:773`.
- Readers: control-center `values.ts:226`; custom-footer `data.ts:291`.
- Tests: `control-center-smoke` (l.552, 1052).

**`pi-kit.unattended`**
- Shape: `UnattendedPublic = { active: boolean; boundary: string | null; autoApprove: boolean; label: string }` (`unattended.ts:71`).
- Created: key at `unattended.ts:54`; written by `Object.assign(globalThis, …)` at `:345` through `publish()`. The first publish is in tool-firewall `session_start` (`index.ts:867`); `latchOff` republishes.
- Readers: control-center `values.ts:188`; custom-footer `data.ts:307`. Never deleted.
- Tests: `firewall-unattended-smoke`, `status-bar-smoke`.

**`pi-kit.compaction`**
- Shape (`session-helpers/compaction-state.ts:24`):
```ts
export interface PublishedCompaction {
  enabled: boolean | null; thresholdTokens: number | null; reason: string | null;
}
```
- Created/published: `compaction-state.ts:33` (key); `:221` (`publishCompaction`). Called at `session-helpers/index.ts:526, 530, 1020, 1074, 1083, 1096`. The individual hooks at those lines are not verified.
- Readers: control-center `values.ts:179`; custom-footer `data.ts:316` (hidden unless `enabled` is exactly true or false).

**`pi-kit.subagents`**
- Shape: `{ snapshot: () => ({ live, finished, failures, workflows }) }`.
- Created at import time of `third_party/subagent/live.ts:20,23`. Never deleted.
- Readers: control-center `values.ts:197` (`live` only); custom-footer `data.ts:325,336`.
- Tests: `status-bar-smoke` and `workflow-telemetry-smoke` read it.

**`pi-kit.controls`**
- Created: `control-center/controls.ts:59` (key), `getOrCreateControls()` at `:76-105`, called from `control-center/index.ts:243`.
- Writer and reader: control-center only. There are no `register` calls from any other extension in `packages/`. Tests exercise it only in `control-center-smoke.ts:383-392`.
- This is a declared multi-provider bus with zero external providers today.

**`pi-kit.workflow-control`**
- Shape: `{ control(runId: string, action: string, origin?: unknown): ControlResult }`.
- Created: `subagent/control.ts:244,246` at import time, via `Reflect.set`.
- Reader: `human-console/index.ts:243,247-250`, which calls it with `origin` "safety" to pause and "operator" to resume.
- Not reached by tests (literal grep).

**`pi-kit.input-owner`**
- Source: `packages/core/shared/input-owner.ts` (key `:23`, `InputOwner` `:35`, `isOwner` `:93`, get-or-create `inputOwnerRegistry` `:100`).
- Generated copies (listed in `core/gen-shared.ts:102-110`): conductor, control-center, effort, human-console, engagement-governance, tool-firewall, and `third_party/subagent`.
- Writers (`holdInput` / `withInputHold`):
  - human-console `index.ts:393, 518, 608`
  - control-center `hub.ts:501`
  - subagent `wf-panel.ts:874`
- Readers (via `showWhenFree` or `inputHeld`):
  - tool-firewall `:1239`
  - effort `:811`
  - conductor `:347`
  - engagement-governance `:1017`
  - subagent `workflow-tools.ts:128`
  - human-console `:388, 391, 427, 508, 597`
- Release on shutdown: control-center `index.ts:246`, subagent `tools.ts:214`, human-console `:579`.
- Env coupling: `cardTimeoutMs()` reads `PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS` (default 900000).
- No test reaches into the key.

**`pi-system.remote-control.mirror`**
- Not a global registry. It is a symbol-keyed property on the `ctx.ui` object.
- Writer: `remote-control/bridge.ts:27, 681` (install), removed at `:694`.
- Readers (each re-declares the symbol and shape-checks `select`):
  - tool-firewall `security-command.ts:8,12`
  - session-helpers `security-guard.ts:45,49`
  - control-center `hub.ts:146,156`
  - remote-control `bridge.ts:160`
- Purpose: confirm weakening choices on the terminal, not on a linked phone.
- Tests: `security-level-smoke:260` and `control-center-smoke:910` write it.

**`pi-kit.overlay-frame.composite`**
- `control-center/overlay-frame.ts:33,95-108` and `third_party/subagent/overlay-frame.ts:33,95-108`. The two files are byte-identical (`cmp`) and are not in `gen-shared.ts`; I did not check whether another check covers the duplication.

**Test-only symbols (excluded above)**
- `pi-kit.test.unattended-provenance`: reader `tool-firewall/index.ts:720`; writer `tests/firewall-unattended-smoke.ts:149`.
- `pi-kit.test.remote-terminal-pids`: reader `web-ui/server/remote/peer.ts:144`; writer `tests/remote-terminal-preload.ts:11`.

### pi event bus (`pi.events`)

Every use is optional-chained (`pi.events?.`), so a host without a bus loads fine. All payloads are checked with `Reflect.get` and type guards by the receiver. No shape is declared anywhere shared.

| channel | emitters (file:line) | listeners (file:line) | absent-listener behaviour |
|---|---|---|---|
| `luna:attention` `{kind, active?, label}` | human-console `:302`, verify-gate `:1454`, tool-firewall `:1237` | herdr `:112`, task-graph `:289`, goal-core `ceiling-guard.ts:174` | No notification |
| `luna:parked` `{reason}` | goal-core `ceiling-guard.ts:71` | tool-firewall `away.ts:66`, herdr `:98` | `/away` is not cleared |
| `luna:ceiling` `{seconds, costUsd}` or `{clear:true}` | tool-firewall `away.ts:79, 98` | goal-core `ceiling-guard.ts:133` | No ceiling armed |
| `luna:ceiling-probe` `{ack}` | tool-firewall `away.ts:90` | goal-core `ceiling-guard.ts:128` | `/away` refuses ("nothing enforces the limit") |
| `luna:provider-failure` `{kind, model, provider, handled, switching?}` | finish-reason-retry `:349` | provider-router `:157` | `handled` stays false |
| `pi-kit:stall-seen` `{signature}` | progress-guard `:411` | recovery-orchestrator `:424`, task-graph `:293` | Nothing happens |
| `pi-kit:recovery-reassess` `{cwd, signature}` | progress-guard `:326` | recovery-orchestrator `:423` | Nothing happens |
| `pi-kit:recovery-blocked` (disposition) | recovery-orchestrator `:404` | autonomous-loop `:118` | Loop is not stopped |
| `luna:impasse` `{detail}` | task-graph `:287` | none in `packages/` | none |
| `herdr:blocked` | herdr `:117` | an external herdr integration (outside this repo) | none |

Tests touching these channels: `herdr-smoke`, `away-ceiling-smoke`, `task-graph-invariants-smoke`, `human-console-broker-smoke`, `firewall-approvals-smoke`, `liveness-containment-smoke`, `workflow-strategy-smoke`. The harness provides `events: createEventBus()` (`core/eval/harness.ts:281,356`).

### Per-extension table

Channels are given as registry, bus event, file or env. "File" means a cross-extension file under `.pi/` or `<agent dir>/pi-kit/`. Extensions are listed by directory name.

| extension | provides | consumes |
|---|---|---|
| autonomous-loop | event: none emitted. File: `.pi/ctx-contributions/` entry (priority 100), `.pi/autonomous-loop.armed.json` | event `pi-kit:recovery-blocked` |
| autonomy-run | none | none (registry, bus and file; env not checked) |
| branch-lab | `.pi/branch-leases.json` (env `PI_KIT_BRANCH_LEASES_FILE`); no other reader found | none |
| compress | none | `.pi/GOAL.yaml` (reads the goal) |
| conductor | `ctx-contributions` entry, `.pi/trace.jsonl` appends, `.pi/verdicts.json` and `.lock` writes via its validator, env `PI_KIT_INTERNAL_CHILD`, `PI_KIT_CONDUCTOR_DEPTH` into children | `pi-kit.delegation`, `pi-kit.input-owner` (copy), `.pi/verify-pending/`, `.pi/verdicts.json` |
| context-sieve | `ctx-contributions` entry (`survivor`), `sieve-budget.json` | `.pi/ctx-contributions/` (all producers), `.pi/todos/`, `.pi/workflows/runs`, env `PI_KIT_TODO_DIR`, `PI_KIT_TODO_FILE` |
| control-center | `pi-kit.controls`, `pi-kit.input-owner` hold, `ui.json`, `overrides.json` writes | `pi-kit.{effort,protections,delegation,compaction,unattended,subagents,security}`, mirror, `.pi-kit.json`, `firewall.json`, `overrides.json`, `tool-probe.json` |
| delegation-guard | `pi-kit.delegation`, `pi-kit.protections` (create/add), `luna.coldStartNotice`, env `PI_KIT_INTERNAL_CHILD`, `PI_KIT_CHILD_REQUIRE` | `pi-kit.effort`, `pi-kit.protections`, `PI_KIT_SUBAGENT_EXTENSIONS` |
| dual-review | none | `pi-kit.delegation`, `pi-kit.effort` |
| effort | `pi-kit.effort`, `pi-kit.protections`, `pi-kit.input-owner` (reads), child env `PI_KIT_EFFORT*`, ledger file, session entry (`appendEntry` standing) | message `luna-workflow-result`, `autonomy.json`, `.pi-kit.json` |
| engagement-governance | `pi-kit.protections`, `.pi/human-console/pending/*.json` requests | `pi-kit.input-owner` copy, `.pi/human-console/resolved/` |
| finish-reason-retry | event `luna:provider-failure` | none |
| goal-core | event `luna:parked`, `.pi/GOAL.yaml`, `ctx-contributions` entry | events `luna:ceiling`, `luna:ceiling-probe`, `luna:attention`; env `PI_KIT_CEILING_*` |
| guidelines | `ctx-contributions` entry (priority 10) | none |
| herdr | agent-state file (`luna/agents/<id>.json`), event `herdr:blocked` | events `luna:attention`, `luna:parked` |
| human-console | `pi-kit.input-owner` hold, `.pi/human-console/resolved/`, `human-console-audit.jsonl`, event `luna:attention` | `pi-kit.workflow-control`, `pi-kit.input-owner`, `.pi/human-console/pending/` |
| kit-update | none | `.pi-kit.json`, `firewall.json`, `security.json`, `overrides.json`, `profile-settings.json` (journal copies) |
| mcp-router | none | none (not checked in depth) |
| memory-local | `ctx-contributions` entry (priority 60) | none |
| memory-mem0 | none | none |
| memory-vault | none | none |
| orchestrator | `ctx-contributions` entry (80), `task-classification` file | `pi-kit.effort`, `.pi/verdicts.json`, `.pi/verify-pending/` |
| progress-guard | event `pi-kit:stall-seen`, `pi-kit:recovery-reassess`, `.pi/recovery/sessions/<id>/escalation.json`, `ctx-contributions` entry (78) | `pi-kit.effort`, `.pi/autonomous-loop.armed.json` |
| provider-router | none | event `luna:provider-failure`, `.pi/task-classification` |
| recovery-orchestrator | event `pi-kit:recovery-blocked`, `ctx-contributions` entry (90), `.pi/recovery/blocked-*.json` | `pi-kit.effort`, events `pi-kit:recovery-reassess`, `pi-kit:stall-seen`, `.pi/trace.jsonl`, `.pi/verdicts.json`, escalation file |
| remote-control | mirror property on `ctx.ui`, `pi-system.remote-control.shared` | `.pi-kit.json` (marker) |
| save | none | none |
| schedule | none | `overrides.json` |
| secret-guard | `pi-kit.protections`, `tool-firewall` refusal records via shared `refusal-record.ts` | `overrides.json`, `PI_KIT_FIREWALL_*` env |
| self-improvement | none | `.pi/trace.jsonl` |
| session-helpers | `pi-kit.compaction`, `overrides.json` / `profile-settings.json` writes (profile switch), `tool-probe.json`, `trigger-compact.json` | mirror, `PI_KIT_EFFORT_LEDGER` / `PI_KIT_INTERNAL_CHILD` env, `security.json`, `firewall.json`, `.pi-kit.json` |
| skill-forge | none | `.pi/trace.jsonl` |
| skill-router | none | none |
| spec-plan | none | none |
| task-graph | event `luna:impasse` | events `luna:attention`, `pi-kit:stall-seen` |
| tool-capture | `pi-kit.tool-capture.store` (own), capture log | env `PI_KIT_FIREWALL_ROOT_SESSION` |
| tool-firewall | `pi-kit.security`, `pi-kit.unattended`, `pi-kit.protections`, `pi-kit.input-owner` (reads), mirror (reads), events `luna:attention`, `luna:ceiling`, `luna:ceiling-probe`, env `PI_KIT_FIREWALL_ROOT_SESSION`, `.pi/human-console/pending/`, `firewall.json` / `firewall-approvals.json` / `firewall-sessions/`, `tool-firewall-audit.jsonl` | `pi-kit.effort` (standing), event `luna:parked`, `.pi/GOAL.yaml`, `.pi-kit.json` |
| trace-ledger | `.pi/trace.jsonl` | none |
| verifier-board | `.pi/verdicts.json` and `.lock` | `.pi/GOAL.yaml`, todo files |
| verify-gate | `.pi/verdicts.json`, `.pi/verify-pending/<run>.json`, event `luna:attention` | `pi-kit.delegation`, `pi-kit.effort`, `.pi/GOAL.yaml`, todo files |
| web-console | none | `.pi-kit.json` |
| third_party/auto-commit-on-exit | none | `PI_KIT_INTERNAL_CHILD`, `PI_SUBAGENT_CHILD` env |
| third_party/caveman | `ctx-contributions` entry, own session entry `caveman-state` | none |
| third_party/custom-footer | none | `pi-kit.{effort,security,unattended,compaction,subagents}`, `ui.json`, `firewall.json`, `.pi-kit.json`, todo files |
| third_party/dirty-repo-guard | none | none |
| third_party/git-checkpoint | none | none |
| third_party/handoff | none | `PI_KIT_INTERNAL_CHILD`, `PI_SUBAGENT_CHILD` env |
| third_party/notify | none | `PI_KIT_INTERNAL_CHILD`, `PI_SUBAGENT_CHILD` env |
| third_party/plan-mode | `ctx-contributions` entry (priority 90) | none |
| third_party/protected-paths | `pi-kit.protections`, refusal records | `firewall.json`, `firewall-approvals.json`, `firewall-sessions/`, `trusted-workflows.json`, `autonomy.json`, `.pi-kit.json`, `PI_KIT_FIREWALL_*` and `PI_KIT_HUMAN_CONSOLE_DIR` env |
| third_party/subagent | `pi-kit.subagents`, `pi-kit.workflow-control`, `pi-kit.input-owner` hold, message `luna-workflow-result`, child env | `pi-kit.delegation`, `pi-kit.effort`, `trusted-workflows.json` |
| third_party/todo | `.pi/todos/<session>.md`, `TODO.md` | env `PI_KIT_TODO_DIR`, `PI_KIT_TODO_FILE` |
| third_party/trigger-compact | none | `trigger-compact.json` |

Directories with "none" in both columns: autonomy-run, mcp-router, memory-mem0, memory-vault, save, skill-router, spec-plan, dirty-repo-guard, git-checkpoint. I confirmed no registry, bus, `Symbol.for` or `globalThis` use in them; I did not scan these for env or file channels beyond the greps above. The per-extension rows combine registry, bus, file and env channels from my greps and are not exhaustive for file reads.

### Non-registry cross-extension channels

**In-process `process.env` write read by another extension**
- `PI_KIT_FIREWALL_ROOT_SESSION`: written in-process by tool-firewall (`trajectory.ts:229-234`), and read by tool-capture (`index.ts:166`) and tool-firewall. Children inherit it when `PI_KIT_INTERNAL_CHILD=1`.

**Parent to child process env** (written when spawning, read in the child)
- `PI_KIT_INTERNAL_CHILD`:
  - Writers: delegation-guard `:317`, subagent `runner.ts:428`, verify-gate `:864`, conductor `:517` and `validator.ts:139`.
  - Readers: 27 files. They include control-center, tool-firewall, herdr, memory-vault, orchestrator, schedule, skill-router, trace-ledger, verify-gate, tool-capture, session-helpers, subagent, handoff, notify, auto-commit-on-exit and trigger-compact.
- `PI_KIT_CHILD_REQUIRE`: delegation-guard writes `:318` and reads `:333-334`.
- `PI_KIT_EFFORT`, `PI_KIT_EFFORT_CAP`, `PI_KIT_EFFORT_LEDGER`: effort writes into the child env (`effort/index.ts:519,698`). session-helpers `security-guard.ts` and tool-firewall `security-command.ts` read `PI_KIT_EFFORT_LEDGER` as a "this is a child" marker. `autonomy/lib/worker-env.ts` also writes `PI_KIT_EFFORT` and `PI_KIT_EFFORT_CAP`.
- `PI_KIT_CONDUCTOR_DEPTH`: conductor only.
- `PI_SUBAGENT_CHILD`: read by 8 extensions (herdr, memory-vault, schedule, skill-router, tool-capture, auto-commit-on-exit, handoff, notify). I found no writer in `packages/`; it is probably set by an external subagent runner.
- `PI_KIT_HUMAN_CONSOLE_DIR` and `PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS`: subagent `runner.ts:442,449` writes; tool-firewall, engagement-governance, secret-guard, protected-paths and the shared input-owner read.

**Supervisor to worker env (outside the extension tree)**
- `core/lib/headless.ts:75-102`: `PI_KIT_CEILING_TURNS`, `_USD`, `_SECONDS`, `PI_KIT_AUTO_PROFILE`. Read by goal-core `ceiling-guard.ts` and tool-firewall `away.ts`.
- `autonomy/lib/worker-env.ts:71-73`: `PI_KIT_UNATTENDED`, `_BOUNDARY`, `_CONTRACT`. Read by tool-firewall (`unattended.ts`), custom-footer, control-center, secret-guard and protected-paths.
- `web-ui/server/remote-host.ts:57`: `PI_CONSOLE_RUNTIME_DIR`.

**Shared files under `<workspace>/.pi/`**

| path | writer | readers |
|---|---|---|
| `ctx-contributions/*.json` (plus `sessions/<id>/`) `{id, priority, budgetTokens, content, channel?}` | autonomous-loop, orchestrator, guidelines, progress-guard, recovery-orchestrator, memory-local, conductor, goal-core, caveman, plan-mode, context-sieve (own survivor) | context-sieve (`readContributions`, `index.ts:119`; skips files older than process start) |
| `verdicts.json` and `verdicts.lock` | verifier-board, verify-gate, conductor `validator.ts` (shared lock) | orchestrator, recovery-orchestrator, conductor |
| `verify-pending/<run>.json` and legacy `verify-pending.json` | verify-gate | orchestrator `:251-261`, conductor `:174-184` |
| `trace.jsonl` and `.1` | trace-ledger, conductor, `agent-synth.ts` | recovery-orchestrator, self-improvement, skill-forge |
| `GOAL.yaml` | goal-core | verify-gate, verifier-board, tool-firewall, compress |
| `todos/<session>.md` and `TODO.md` | third_party/todo | verify-gate, verifier-board, context-sieve, custom-footer, `web-ui/server/todos.ts`. The `todo-read.ts` helper is hand-copied in verify-gate, verifier-board and custom-footer |
| `recovery/sessions/<id>/escalation.json` | progress-guard | recovery-orchestrator |
| `autonomous-loop.armed.json` | autonomous-loop | progress-guard |
| `task-classification/sessions/<id>.json` | orchestrator | provider-router |
| `human-console/pending/<id>.json` and `resolved/<id>.json` | tool-firewall, engagement-governance (`console-auth.ts`, an HMAC response key under `<agent dir>/human-console/response.key`), human-console (requester and resolver) | human-console |
| `tool-firewall-audit.jsonl`, `human-console-audit.jsonl` | tool-firewall, human-console; secret-guard and protected-paths via `refusal-record.ts` | audit-path protection lists |

**Shared files under `<agent dir>/pi-kit/`**

| file | writer | readers |
|---|---|---|
| `firewall.json` | tool-firewall (owner) | control-center, custom-footer, protected-paths (self-contained policy mirror), session-helpers, kit-update |
| `security.json` | tool-firewall | session-helpers, kit-update |
| `overrides.json` | session-helpers (profile switch), control-center | control-center, schedule, secret-guard, kit-update, tool-firewall |
| `profile-settings.json` | session-helpers | kit-update |
| `firewall-approvals.json` and `firewall-sessions/` | tool-firewall | protected-paths (protection list only) |
| `trusted-workflows.json` | subagent | protected-paths (protection list only) |
| `autonomy.json` | effort (`memento.ts`) | protected-paths (protection list only) |
| `ui.json` | control-center | custom-footer |
| `trigger-compact.json` | session-helpers | trigger-compact, `compaction-state.ts` |
| `tool-probe.json` | session-helpers | control-center (doctor) |
| `.pi-kit.json` (`<agent dir>` or `.pi/`) | session-helpers (installer, profile switch) | effort, control-center, custom-footer, web-console, remote-control, kit-update, tool-firewall, protected-paths |
| effort ledger (`pi-kit/effort/ledgers`) | effort (parent) | effort (children, via `PI_KIT_EFFORT_LEDGER`) |

**Other file and session channels**
- Agent-state and mailbox: `core/shared/agent-state.ts` (`<state dir>/luna/agents/<id>.json`, env `LUNA_AGENT_STATE_DIR`). Writers: herdr and `autonomy/lib/agent-report.ts`. Reader: the web console (per the file's header; not verified). `core/shared/agent-mailbox.ts` has no extension copy and is used only from core.
- Session message type `luna-workflow-result`: sent by subagent (`wf-tool.ts:30,281`), matched by effort (`standing.ts:17`, `index.ts:757`). The literal is duplicated in both files.
- Custom session entries: effort `appendEntry("standing")` (`index.ts:591`, read back `standing.ts:117`) and caveman `caveman-state` (`:171,186`) are each read only by their own writer. `getEntries()` readers (tool-firewall `:610`, session-helpers `:48`, custom-footer `:206`, handoff `:42`, auto-commit-on-exit `:14`, save `:235`) read pi's own message entries, not another extension's custom entries.
- `sendMessage` custom types: all other `customType` values (`orchestrator-verification`, `verify-gate-result`, `dual-review-result`, `turn-doctor`, `context-sieve`, `subagent-result`) have no cross-extension reader. compress only prints a generic `customType` in notes.
- Drift risk: the effort, delegation and strategy interfaces are re-declared by hand in at least 10 reader files. The only byte-checked copies are the `core/shared` set, which carries `pi-kit.input-owner` only.

