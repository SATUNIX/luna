# Future work and known limitations

Open items, each stated as a limitation that exists today, with what would close it. Nothing here
is a commitment or a schedule; see [Roadmap](roadmap.md) for direction and [Beta status](beta.md)
for what the beta does and does not cover. An item is removed when the code and a test close it,
not when it is written up.

Where an item implies a behaviour change in a safety mechanism (approvals, compaction,
delegation), the change is reviewed as a change to that mechanism, not as a bug fix.

## Verification that was not possible for this release

These are gaps in *evidence*, not known bugs. Each names the person or environment that can close
it.

| Not verified | Why | Who can close it |
|---|---|---|
| Behaviour against real model providers: the effort prompts, the auto-mode judge's verdicts, the completion reviewer, delegation quality | The release was prepared without provider credentials; every suite uses deterministic fakes or the real pi runtime without a model | An operator with a provider, running a representative task at each effort tier |
| The autonomous runner on rootless Podman, on macOS and Windows, and in a run of hours or days | `smoke:autonomy-container` ran on Docker only, in a disposable sandbox; the in-container boundary probe (`packages/autonomy/tests/boundary-probe.ts`) is manual-only | An operator, per [Autonomous runs](autonomy.md) |
| A full autonomous run against a real model provider | The relay talks to a local fake upstream in every test | An operator with a provider key and a small budget |
| The web console's Content-Security-Policy in a browser | No browser was used | Anyone with a browser: open the console and check the progress bars render |
| The full check suite on Windows | CI runs the suite on Linux with Node 26, and the pi-compat lane with Node 24; Windows runs the per-profile install check only | CI matrix extension |
| `git` and `npm` delivery for `/profile` and for the update path against the real public repository | No release tag exists yet, and local mode is what the suites can exercise | The first release, then a run of `/update` from an install of it |
| Interactive use on pi 1.x | The suites drive pi's runtime without a terminal; pi 1.0 made the fullscreen TUI the default and that was not exercised by hand | An operator, running each profile interactively on pi 1.3 |

## Delegation and recovery

- **A child that fills its context window** is now told why (compaction off, a failed recovery,
  clamped output) and is not retried in a loop. `subagent` adds a kit-authored hint only to a
  child that ended with no message at all (`tests/subagent-nesting-smoke.ts`); one that fills its
  window after replying still shows the child's own message, with no overflow or compaction hint.
- **`trigger-compact`'s mid-run resume** sends a visible user message and has been tested only
  with fakes. It never runs inside child sessions.
- **Recovery itself starts only on a progress-guard escalation or a bare `/boost`.** A repeat
  verification FAIL does not enter recovery, but the verify-fail signal returns the policy's
  `split` move at E3 and above: a steer plus the workflow card, from `decide()` in
  `packages/extensions/src/effort/strategy.ts`. A first FAIL returns no move, and a check that
  regresses sends nothing (`tests/verify-failclosed-smoke.ts`, `tests/workflow-strategy-smoke.ts`).
  The wider gap remains: no single "worse" signal (a test count, a checkpoint diff or a
  `verifier-board` verdict flip) tells recovery that an attempt made things worse, and "the same
  problem" has no settled definition for the signature. Whether scouts should run on a second
  provider for independence, whether an extension can drive `/fork` itself, and a token ceiling
  before recovery gives up are also open ([Recovery orchestration mode](recovery-orchestration-mode.md)).
- **Effort budgets are accounting, not enforcement.** A hostile process owned by the same user can
  edit the ledger. Enforcing tiers at the operating-system level would need a supervisor outside
  the session.

### Limits of the delegation kernel

Each is a limit of the delivered kernel, not a bug in a test.

- **"No model too small" is a hypothesis.** The kit footprint meter shows the `balanced` kit tool
  text at 6,924 characters over 13 tools (two of them registered inactive) and the delegation tools at 3,089, under their ceilings, and
  counts companions from a reviewed record (`balanced` loads none); pi core is unmeasured. Nothing shows that data plans
  raise completion on a small model, and a syntactically valid plan can still be a bad one
  (nothing in the test suite pins the meter). The live `small-model/plan-valid-rate` fixture
  records a rate per model and never reaches a model in CI; running it, plus an outcome eval per
  model, would close the question.
- **"No task too large" is unproven.** Size is handled by replanning across turns inside the tier
  allowances, and no test runs a large task. Delivered recursion is one nested `workflow()` level
  plus `expand` within one run; process depth stays 1, a deliberate retreat until grandchild
  cancellation is proven (`tests/workflow-plan-smoke.ts` pins the expansion bounds, nothing pins a
  large task). A large-task eval and a cancellation test below the direct child would close it.
- **E5 "by default" is an instruction, not enforcement.** Tests pin the text that tells the agent to
  plan substantial work; only a live run can show a model following it (`tests/workflow-strategy-smoke.ts`).
  A recorded live run at E5 on a substantial task would close it.
- **At default effort an autonomous request affords two gated items, or scouts plus one.** Each
  item's plan costs 4 and the engine request affords 8, so later items fall back to `subagent`
  (`tests/autonomy-selfimprove-smoke.ts`). A larger engine allowance, or smaller plans that fit,
  would close it.
- **The ladder order and its thresholds are judgement.** `planMinTier` 5, `splitMinTier` 3,
  `delegateScore` 3, `reviewLines` 400 and `stallAfter` 2 are unmeasured defaults in the `strategy`
  block of `effort.json`, and no evidence shows that workflows, the ladder or the card improve
  outcomes (`tests/workflow-strategy-smoke.ts` pins the defaults and the moves). Comparing outcomes
  with the policy on and off, and measuring each threshold, would close it.
- **A budget can still be overshot.** A live agent can pass a budget after its slot was granted,
  input tokens are not counted, and retries count on the ledger but not in the run's `launched`
  total (`tests/workflow-ledger-smoke.ts`, `tests/effort-smoke.ts`). Whole-request accounting that
  includes input tokens, reconciled after each child ends, would close it.
- **A script's return value is not checked.** A script cannot make a failed step read as `passed`,
  but it can return a misleading value that the host has no way to judge
  (`tests/workflow-hooks-smoke.ts`). An acceptance check on the value, such as a structured output
  or a verifier verdict, would close it.
- **A revision check runs at events.** A PASS or fingerprint is re-read after a tool result and at
  `turn_end`, so an edit by another process is seen at the next event, not before the next action
  (`tests/verify-failclosed-smoke.ts`). A filesystem watch, or a check before every action, would
  close it.
- **Cancellation is proven to one level.** A run's AbortController reaches its direct child; below
  that, `proc.kill` does not. With process depth 1 that is the whole delivered chain, but a child
  given a second nesting level is not covered (`tests/workflow-control-smoke.ts`). Process
  groups, or a cancellation test through a grandchild, would close it.
- **Direct `subagent` is not a run.** It keeps its run log (`.pi/subagent/<id>.log`,
  `runs.jsonl`) and has no run directory or `unknown` state; "a one-step run" holds in result shape
  only (`tests/run-query-smoke.ts`). A run record and journal for direct delegation would close it.
- **A bash-capable child can still run `pi`.** Named-tool tests claim named tools only: a role with
  `bash` can start another agent process outside the ledger (`tests/delegation-guard-smoke.ts`).
  An operating-system boundary, not a tool list, would close it.
- **Scripts in the autonomous container are not delivered.** The container runs no sandboxed script
  workflow, because `bwrap` is absent and an unattended `policy_ask` is denied (see
  [Autonomous runs](autonomy.md); no test covers it because it is not delivered). A sandbox proven
  inside the container and an unattended approval path for it would close it.

### Known issues

- **`protected-paths` still reads its other write targets as text.** Patch writers are read by
  both hooks with the firewall's parser (`packages/core/shared/shell.ts`) through one shared rule,
  with the shared text walker kept beside it as a fail-closed backstop until the parser covers the
  forms only the walker catches (board item A-90). protected-paths' other write targets (`directWriteTargets`, redirects, `cp`/`mv`/`sed -i` and
  the like) are still read with its own regular expressions, so a shell shape fixed in the
  firewall's classifier must be fixed there too (board item PG-26).
  `tests/protected-paths-corpus-smoke.ts` covers the shapes both hooks read today.
- **`smoke:workflow-resume` flaked once in a sandbox.** It failed once and passed on rerun; the
  cause was not established and no reproduction is recorded. Re-run it after a failure, and treat
  a repeat as a defect.

## Approvals and the firewall

The [Agentic security, alignment and autonomy proposal](proposals/agentic-security-and-alignment.md)
sets out coordinated security levels, trusted content admission, intent review, OpenAPPA integration
and verified container autonomy. It includes a staged pi 0.99.2 compatibility workstream and
acceptance gates. The [Security level](security-level.md) control implements the local lever;
content screening, the OpenAPPA flow engine, intent ledger, detector, authenticated operator
events and verified off-boundary attestation remain unimplemented. Relaxed has no additional
medium-tier routine admission set. Remaining proposal work is not a current guarantee.

- **No outbound Model Context Protocol adapter.** `mcp-router` is a stub. An adapter needs a
  decision on a client dependency, a firewall rule for its tools and argument scanning by
  `secret-guard`, each with a test (`docs/adr/0007-orphan-modules.md`;
  [where Luna meets MCP](system/icd/mcp.md)).
- **A mount's hash covers one file, not what it loads while running.** Review refuses import
  statements that name anything but a `node:` builtin and points at lines that can load code, but
  code that computes a `file:` URL or uses `createRequire` is not stopped
  ([Mounted modules](mounts.md)). Closing it needs a loader hook or a separate process.
- **Nothing checks a consumer's declared absence behaviour.** The conformance suite loads each
  module without its providers and fails on a throw; it does not tell `?hide` from `?refuse` from
  `?open`. It also compares registrations for the parent run only, loads no shipped profile as a
  child, dispatches only `session_start`, and its source detector skips file-carrier buses.
- **Delegation tools are named in four hand-kept lists** (`subagent`, `effort`, `conductor` and
  the footprint meter), as different subsets. Deriving them needs the manifest to say whether a
  delegation tool is mandatory or discretionary.
- **The `controls` bus has one party**, `control-center`. It gains a second or is removed.
- **Bus payloads are typed by each consumer.** A shared type per bus would catch shape drift that
  only the contract tests catch now (`docs/adr/0003-bus-declarations.md`).
- **Shipped and user profiles inherit in different grammars** (`include` with `remove` and `place`
  against `extensions` with `add` and `remove`; `docs/adr/0008-profile-inheritance.md`).
- **A mounted tool cannot be allowed to run without asking.** Every call of a tool from a
  [mounted module](mounts.md) asks the operator. `docs/adr/0002-mounted-tool-allow-level.md`
  describes an approval for one tool pinned to the module's hash, stored with the firewall's other
  approvals; it waits for a real mount whose prompts are a burden.
- **Inline interpreter code is matched coarsely, not understood.** The firewall and
  `protected-paths` share one fail-closed rule: inline code run by a listed interpreter family,
  wrapper or shell that mentions an agent-configuration segment or distinctive tail next to any
  write- or exec-capable call is high and blocked, and it over-blocks such code by design
  ([Security](security.md) lists the families, wrappers and shells). It cannot see a path computed
  entirely at runtime with no distinctive segment or tail in the command text (character codes,
  decoded strings, a value read from a file), an unlisted interpreter or wrapper, nor code run from
  a script file; closing that needs
  the operating-system or container boundary below, not more text matching.
- **It is a guard rail, not a sandbox.** Containing what an allowed tool can reach needs an
  operating-system or container boundary (the autonomous runner provides one).
- **Low-tier actions run unasked in every mode**, including covered core-tool reads, explicitly
  allowed external APIs and plain shell network GETs. Read-like external names confer no authority
  (`tests/firewall-shell-smoke.ts`, `tests/firewall-gate-smoke.ts`). Tightening allowed reads would
  require a separate policy choice.
- **Package-manager and opaque-tool network use cannot be attributed to a host** in unattended
  runs; the container network is the stop.
- **`secret-guard` is in two profiles only.** It loads in `balanced` and `long-horizon`; whether the
  other profiles should load it needs data on its false-positive rate (its path rule blocks every
  write to a path containing `secret` or `credentials`).
- **Unreviewed companion shell/edit tools** (for example `pi-lean-ctx`) need exact policy entries
  or operator approval; parsing a shell-looking field cannot confer trust
  (`tests/firewall-shell-smoke.ts`). Reviewed companion helpers have shipped entries, but
  multi-target mutations still ask. Covering more shapes requires reviewed effect adapters.
- **Exact tool names do not bind implementations.** Replacement code inherits the policy for its
  registered name, and direct I/O by in-process extensions is outside interception. No test proves
  isolation or implementation binding; that needs a boundary outside the pi process. See
  [Security model](security.md#what-the-boundary-does-not-guarantee).
- **Nested-call evidence uses synthetic events.** `tests/firewall-gate-smoke.ts` models pi 1.3's
  `parentToolCallId` and child ids and proves parent approvals do not authorise children. No smoke
  drives the real codemode worker or `ctx.executeTool()` through the installed pi runtime.
- **Unattended mode trusts the supervisor's claim** that its boundary exists. It requires the
  contract to be on a read-only mount (or another user's unwritable file) seen from the initial
  user namespace, which an agent's shell cannot fake, and a forged launch from an interpreter is a
  safety-setting override. What remains: something that can run code inside the pi process, or
  act as root. Tying the contract to a secret only the supervisor holds would close the last gap,
  and would also let workers under a rootless engine run unattended, which the namespace rule
  currently refuses. The autonomy boundary probe does not yet report whether the worker is in the
  initial user namespace.
- **Inline interpreter code that builds a credential path at run time** (rather than naming it
  literally) is not recognised by the classifier.
- **Approvals bind command text, not effect.** An approved `git push` follows a re-pointed remote,
  and an approved script runs after an edit. Binding an approval to the resolved effect (the remote
  URL, the script's content hash) would close it, at the cost of more prompts.
- **A script the agent wrote can set the unattended variables** where the classifier sees only
  `bash run.sh`. The provenance rule stops it from working; the classifier cannot see it.
- **An operator-set human-console directory is trusted as given.** `PI_KIT_HUMAN_CONSOLE_DIR` is the
  root of the request write in both the tool firewall and the engagement governance extension, and the
  helper trusts a root itself. If the operator points it at a path inside a repository that ships a
  link there, the `pending` and `resolved` directories and the request file are created through that
  link. The default `.pi/human-console` path is the checked one. Refusing a linked root would also
  refuse a link the operator made on purpose, so this needs a decision on what a console root may be.
  Nothing pins the linked-root case.

## Profiles and compaction

- **A profile switch cannot undo** package payloads that `pi install` already fetched, a
  concurrent write to pi's settings, or a hard kill of pi part-way through. Rollback restores the
  settings files it snapshotted. The verifier may also roll back a good switch where Luna's
  entry cannot be identified (symlinked or unusual npm layouts); git and npm delivery of `/profile`
  are less exercised than local mode.
- **Small windows outside `lite`.** pi's default compaction reserve (16384 tokens) on a 32k window
  makes pi compact almost every turn. `lite` carries its own `compaction` settings and
  `/compaction status` warns elsewhere, but no other profile sets a reserve for a small model.

## Remote control

- **Critical-tier approval cards start on *Allow once*,** like every other card (the SEC-5
  decision, [Remote control](remote-control.md#the-yes-first-decision-sec-5)). Starting critical
  cards on *Deny*, or requiring an explicit gesture for them, would compensate further.
- **The Android app lock is off by default.** Turning it on by default needs a first-run flow that
  explains it.

## Web console

- The session panel shows an unknown context percentage as 0%.
- The login link is passed to `xdg-open` as an argument, and the token file is readable by the agent
  the console drives (both are documented in [Web console](web-console.md); the firewall classifies
  reading the token file as a credential read, which asks you but is not a lock). Moving the token
  behind a one-time exchange, so it never appears in a command line, would close the first.

## Releases and repository governance

- **Signed release tags.** Tags are annotated, not signed, and `/update` verifies no signature.
  Signing `v*` tags, publishing the allowed signers and verifying them in `/update` would bind a
  release to the operator's key.
- **A branch-namespace rule** restricting who may create which branch names.
- **A scheduled settings drift check** that fails when the live repository settings differ from
  `.github/expected-settings.json`; it is run by hand before releases.
- **A blocking ReDoS rule in the `semgrep` job.** ESLint rejects non-literal regular expressions,
  and CodeQL's ReDoS queries block a merge only through the declared code-scanning merge
  protection; no Semgrep rule for slow patterns is added.
- **Image scanning in CI.** Container images are scanned by hand when they change
  ([Vulnerability management](vulnerability-management.md#risk-acceptance-register)).

## Dependencies

Candidates that were evaluated and deliberately not adopted for the beta (`pi-readseek` 0.12.x,
`pi-subagents`, TypeScript 7) are recorded with their reasons: TypeScript 7 and `pi-readseek` in
[Supply chain](supply-chain.md), and `pi-subagents` in
[Lessons from the private system](private-system-lessons.md). Revisit each with its own review.

## Quality of long-running work

- **Long-context reliability in planning and assessment.** Plan quality can degrade silently in very
  long sessions. Open question: which of the sieve, the goal file and the task graph carries the
  load, and how to measure it.
- **Skill disclosure and use.** How often skills are actually loaded when relevant, and whether the
  routing hints help or duplicate machinery, has not been measured.
- **Injection review.** A written review of untrusted-content handling across context contributions,
  tool results and memory recall (an injection inventory with a test per path) is still to be done.

## Token efficiency not yet done

Measured on 2,868 requests of unattended worker sessions (tool results were 62% of prompt
characters; the cache hit ratio was 95.6%). The caps, carried notes, lazy run tools and the
footprint meter are delivered ([Efficiency and loops](efficiency-and-loops.md)); these are not,
and nothing in the repository pins any of them.

- **pi native tool deferral.** pi 1.x can register a tool as `exposure: "deferred"` and ship a
  built-in `tool_search`; Luna uses only `defaultActive: false` plus its own wake-up. Using the
  native mechanism for tools that no measured session called (many of them `pi-readseek`'s) needs
  a measurement of `pi-readseek` in a real session, which the meter cannot see (the pi floor is
  1.4.0, which has both mechanisms).
- **Action-style tool families.** Folding `workflow_run`, `workflow`, `workflow_status` and
  `workflow_control` (and the memory and task-graph families) into one tool per family with an
  `action` field would cut schema text further but renames tools the firewall policy, the delegation
  guard and the effort hide list name, so it is a breaking change with its own migration.
- **The script `workflow` tool is still active from the first request.** It is how a run starts, so
  waking it needs a trigger of its own (standing mode, or a `skill_search` hint); until one exists,
  its 908 characters stay.
- **Compaction threshold.** `trigger-compact` fires at 100k tokens. Whether 60k preserves what a
  cycle needs while cutting the ~18% of prompt tokens above 60k per request is untested; it needs an
  A/B over several cycles, not a guess.
- **Repeated reads.** 429 of 1,246 file reads repeated a path already read in the same session
  (1.76M characters). The progress guard now steers reading to `read`; stubbing a repeat read
  with "unchanged since your last read" is not built.
- **Capping pi's built-in `bash` and `read` below 50 KB.** A 10k-character cap on bash results would
  have saved about 5% of prompt tokens in a simulation, but truncating test output can hide the
  failing line; it needs head, tail and error-line handling and its own test.
- **Provider flagging of carried notes.** Whether OpenRouter's prompt-injection filter still flags
  notes appended through `context` (still user-role at the provider) is unmeasured; a 20-request
  canary per delivery option (tool-result suffix, mid-transcript system role, `context` splice)
  would settle it. `context-sieve`, `orchestrator` and `verify-gate` messages still use the stored
  channel.
- **Manager redesign.** The `orchestrator` and the effort policy both steer delegation; merging
  them behind one decision is a design change, not an efficiency tweak.

## Startup

- **Extensions load before pi draws anything.** Luna prints one erasable line on a cold start
  (`docs/control-center.md`, "Startup time"), but no loading progress or `[ OK ]` list: that needs a
  pi hook that runs before extension loading and a way to draw the TUI early.
- **The cold start is pi's loader.** The compile cache is in the temporary directory, which a
  reboot empties on a memory-backed `/tmp`. A persistent cache location is a pi loader option
  (`jiti` `fsCache`); Luna cannot set it from an extension. Precompiling does not help, because the
  loader transforms JavaScript as well.
- **Extension load is sequential**, so every companion adds its import time to the first frame.

## Autonomous runs: durable tasks, integration and a flagship

The autonomy supervisor keeps its progress in one `state.json` per run and one cycle in flight; the
steps already shipped (attribution, a gated base, one review by the host, a receipt per cycle) are in
[Autonomous runs](autonomy.md). What follows is the plan for the rest of the owner's staged model,
written as limitations that exist today. None of it is built, and nothing pins it: each stage has
exit conditions that a test must meet before the stage is written up as behaviour. The order is the
dependency order, and each stage is small enough to stop after.

Constraints that hold through every stage: the worker never holds host state; model calls and
publication go through the host; acceptance runs on a clean checkout of the final tree and stays
authoritative; the leak scan, the single integration writer and the owner's control of `main`,
release tags, credentials and signed contracts do not move; and no stage relaxes a gate to make a
number look better.

### Stage D: durable task state, leases and fencing, outbox

- **A task exists only as a cycle in `state.json`.** A crash between acknowledging a checkpoint and
  recording it can lose or repeat work, and a replacement worker cannot be told which of a dead
  worker's actions already happened. Plan: a small host-owned task store (state, event history,
  artefact references and the budget ledger) beside the existing run lock, with a task moving
  through ready, running, submitted, validating, integrating, observing and retained. A submission
  carries the task version, the head, the base, a patch digest, the worker's note and the evidence
  requested; host receipts append review and check results, and the task advances only when they
  match the current submission and policy. Closed by: a crash and duplicate-event suite in which a
  duplicate or replayed event produces one logical transition.
- **A stale worker can keep spending and publishing after the supervisor loses it.** Containers keep
  running when the controller loses contact. Plan: each attempt holds a short renewable lease with a
  monotonically increasing fencing token (a pilot of a 30 second heartbeat and a three minute expiry,
  tuned against observed host pauses). The model relay and the publication path check the token, so
  an old attempt cannot bill or publish as current once a newer token exists; the old attempt is
  killed or quarantined and its artefacts kept before the task is reclaimed. Fencing in a database
  row alone is not enough. Closed by: a test in which an attempt that lost its lease is refused by
  the relay and by publication.
- **Side effects after a state change are not exactly once.** A push, a CI request or a provider call
  follows a state change and can be repeated or lost across a crash. Plan: a transactional outbox:
  the state change and the action request commit together, and a reconciler checks whether the
  action already happened before retrying it. A local transaction does not make an external call
  exactly once, so the reconciler, not the transaction, is the claim. Closed by: crashes injected
  around every acknowledgement and around reservation, checkpoint, lease expiry, submission, CI
  request and trunk update, each ending in one logical result.
- **A provider timeout after billing begins looks like free money.** Plan: reserve before the call,
  settle to the provider's reported usage, and keep a reservation as an unresolved liability when a
  stream drops or a request times out; cancellation and a period rollover do not erase it. The
  meter's unresolved rows already exist; the reservation and settlement ledger does not.
- Exit and rollback: no duplicate publication and the budget survives a restart; rolling back drains
  new tasks and returns dispatch to the existing supervisor at the last trusted head. Not covered:
  rootless runtimes and other hosts, which the autonomy container smoke has not run on.

### Stage E: event-driven integration and evidence reuse

- **Integration is a fast-forward per cycle at the end of the cycle.** Two independent increments
  cannot overlap their checks and review, and a candidate whose base moves while its checks run is
  re-gated from the start. Plan: an integrator that reacts to submission events, regenerates a
  candidate when the base advances (so a stale check can never advance the protected trunk), and
  serialises tasks that reserve the same shared paths instead of rebuilding repeatedly. The single
  integration writer is kept.
- **Equivalent checks are run again.** The gate re-runs the whole suite on every head, including
  heads whose changed paths cannot affect a check. Plan: reuse a check result keyed by the tree the
  check actually read, the check definition and the environment, with the final combined tree still
  checked in full and the cache disabled by one switch. A change to a gate policy is first run in
  shadow beside the conservative policy and compared; it is adopted only if the comparison supports
  it. Cached results are never reused across a changed definition or a control path.
- **The model is chosen by habit, not measurement.** Plan: route comparable tasks through a single
  agent, bounded delegation and a stronger-model escalation on a fixed evaluation suite, and adopt a
  route only where it keeps the completion rate and spends less. No route changes a safety gate.
- Exit and rollback: the final tree's checks stay authoritative and a shadow comparison supports any
  policy change; rolling back disables the cache and the new routing and uses the conservative
  checks. Not covered: this plan does not claim a saving, and the figure has to come from the
  evaluation, not from the design.

### Stage F: an outcome portfolio and one flagship

- **Investment follows whatever is easiest to evidence.** A replenishing queue of small findings can
  starve an ambitious objective, and nothing today records what an outcome was worth. Plan: a small
  portfolio of one flagship and one reliability or efficiency outcome, an expedite lane for genuine
  incidents that does not classify every red candidate as urgent, and at least half the delivery
  allocation protected for the flagship (an incident may borrow within its reserve; persistent
  reliability failures force an explicit portfolio decision). The owner keeps authority over which
  outcomes exist; one accountable steward works when a decision is due, and an unchanged status
  snapshot is a deterministic no-op. Outcome weights, if the owner sets any, are shown beside the
  underlying outcomes and are judgement, not an engineering unit.
- **Uncertain ideas have no bounded way to be tested.** Plan: one bounded discovery session that is
  given the scenarios, the observed failures, the architectural constraints and the last rejected
  ideas, and chooses the smallest experiment that could disprove its preferred approach, instead of
  permanent scouts rediscovering the same backlog.
- **Flagship: checkpointed task continuation.** Bounded recovery becomes a capability a user can see
  and trust: kill a worker in the middle of a multi-step repository change, then resume from the
  host's task state and the retained artefacts. Smallest persuasive experiment: twenty predefined
  crash cases, with no duplicate external action and no acknowledged checkpoint lost, and the
  completion rate and the cost reported separately. It depends on stage D, and the economic
  evaluation that measures it is built first. Adaptive workflow selection is the next candidate once
  measurement works; the other candidates (evidence-backed change inspection, usable asynchronous
  delegation) are not started with it.
- Exit and rollback: the end-to-end scenario improves and the economic targets are met or the
  trade-off is accepted by the owner, then a seven day observation; otherwise investment stops, the
  learning is kept and a regressing feature is reverted. Not covered: the targets are goals for an
  experiment, not measured results.

## Renaming the package and its identities

Luna keeps the `pi-system` identities listed in [Branding](branding.md) because each is an external
contract. Renaming them is a proposal for an operator decision and a major version, not something
the code does today. Each identity needs its own migration:

1. **npm package and bin names.** Publish `@satunix/luna` as the package, keep `@satunix/pi-system`
   as a deprecated alias that depends on it for one major version, and ship `luna`,
   `luna-install` and `luna-verify` bins beside the old ones. `packages/core/lib/identity.ts`
   already accepts `@satunix/luna`.
2. **Environment variables.** Read `LUNA_*` first and fall back to `PI_SYSTEM_*` with a deprecation
   notice; document both until the next major version drops the old names.
3. **Install and data paths.** Move `/srv/data/pi-system*` and `/opt/pi-system` to `luna` paths
   with a one-time migration that leaves a compatibility symlink at the old path, and teach
   `secret-guard` and `engagement-governance` both paths until the symlink is removed.
4. **Compose project, containers and image.** Rename the compose project and image tag, and give
   operators a release note with the `docker exec` and `docker inspect` names that change.
5. **Global symbols and the run-contract URN.** Accept both `Symbol.for` keys during a transition,
   and bump the URN to a new version (`urn:luna:autonomy:run-contract:2`) with a reader for the
   old one, because stored contracts name it.
6. **`CAPABILITY_ID`, the governance server name and the TLS organisation.** Changing these changes
   ledger records, MCP client configuration and every generated certificate; each needs a dated
   cut-over and a note for downstream consumers that compare the values.

## Related records

- [Roadmap](roadmap.md)
- [Security model](security.md)
- [Recovery orchestration mode](recovery-orchestration-mode.md): the design behind `recovery-orchestrator`
