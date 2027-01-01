# CI security

GitHub Actions validates every pull request and every push to `main` of the authoritative
repository through `.github/workflows/`. Because every pushed branch is public at once, clones
also run a local pre-push leak scan before anything leaves the machine
([Repository topology](repository-topology.md#every-pushed-branch-is-public)). Releases are
operator actions ([Releasing](releasing.md)).

## Workflows

| Workflow | Runs on | What it does |
|---|---|---|
| `ci.yml` | push to `main`, pull requests to `main` or an `integration/**` branch, a manual run without inputs (to gate the exact commit of a branch such as `integration/luna`; `tests/release-workflow-smoke.ts`), and as a reusable gate | `check:all` (verify, eval, every smoke and security suite, profile checks, the packed-tarball check and the clean install), lockfile integrity, the strict docs build, every profile on Linux and Windows, the pi-compat matrix, four `check:all` shards at each of the supported floor and the last pi 0.x release (both must pass), four `check:all` shards and `test:security` as root ([As root](#as-root)), the Android build with Gradle wrapper validation, and four sharded `check:all` runs plus a raw-report merge under coverage measurement ([Test coverage](#test-coverage)); `ci-complete` succeeds only when every other job except the measure-only `coverage` and `coverage-merge` jobs did (`tests/workflow-policy-smoke.ts` checks it needs all the others) |
| `security.yml` | push to `main`, pull requests to `main` or an `integration/**` branch, weekly, and as a reusable gate | CodeQL, Semgrep, gitleaks, dependency checks, OSV-Scanner, dependency review (pull requests), zizmor; weekly and on manual runs, the long form of the property-based fuzz tests ([Property-based fuzzing](#property-based-fuzzing)) |
| `scorecard.yml` | push to `main`, weekly | OpenSSF Scorecard supply-chain rating, published; it fails nothing |
| `scorecard-thresholds.yml` | weekly, manual | Runs Scorecard again without publishing and fails when a gating check scores below its floor in `.github/scorecard-thresholds.json` |
| `release.yml` | manual (`workflow_dispatch`) only | Dry-run plan by default; creates a GitHub Release, and optionally publishes to npm, only when an operator unticks `dry-run` from a `v*` tag. See [Releasing](releasing.md) |
| `dependabot.yml` | weekly | Grouped updates with a 7-day cooldown for actions, npm (the root and the MCP servers under `packages/container/mcp-servers/`), pip (`requirements-docs.txt`), the container base image, the memory-mcp compose service and the Android Gradle build; pi minor releases and TypeScript majors are left to hand review |

`check:all` is the single definition of "the checks": it enumerates every `smoke:*` and `test:*`
script in `package.json`, plus `verify`, `eval`, `docs:check`, `docs:mermaid` and a `profile:check`
run per profile. It also fails on a test file that no script runs or that asserts nothing
(`smoke:wiring`), so a green run cannot hide a suite that is not running. `npm test` is the same
command.

`check:all -- --shard=<i>/<n>` runs one deterministic slice of the list (round-robin over the sorted
runs, so the shards are disjoint and together cover every check) and `--jobs=<n>` runs up to n checks
at once, buffering each check's output and listing failures in run order, so the summary matches a
sequential run. Checks that share fixed state (the web console runtime, npm
pack and clean install, the container engine) are listed as serial and always run alone after the
parallel batch (`tests/check-all-npm-smoke.ts`). Under `--jobs` each check prints a
`... <label> started` line when it starts, and `--check-timeout=<s>` stops a check still running
after s seconds, with every process its script started (on POSIX the check runs in its own process
group, which gets SIGTERM and then SIGKILL), and fails it as `timed out` with the output it printed
so far, so a hung check is named in the log. The `verify`, `pi-compat` and `root` jobs in `ci.yml` run four shards each with
`--jobs=2 --check-timeout=600` (`pi-compat` at the pi and Node floors, `root` as [uid 0](#as-root)), so the union of a
matrix's shards is the same suite; the `coverage` job uses the same four-way shard split, one
check at a time, and `coverage-merge` merges its raw data. `ci-complete` waits for every gating
lane (`tests/workflow-policy-smoke.ts` checks each shard matrix, the coverage artifacts and report,
the command and the `integration/**` pull request filters). `npm run coverage` refuses `--jobs`
above 1: the concurrent checks transpile into per-run caches that `check:all` removes, so coverage
could not attribute those modules.

The `verify` job runs its shard with `HOME` at an empty directory and the XDG base directories at
their defaults below it (the runner image points `XDG_CONFIG_HOME` into its own home), and its last
step fails the job if any check created or removed anything there. Between them the four shards show
that the whole suite leaves the home directory alone. That matters outside CI: an extension that
finds no `PI_CODING_AGENT_DIR` keeps its state in `~/.pi`, which on a developer's machine is a real
pi installation. The step also runs after a failed suite, which fails the job by itself, so that a
leak is reported together with the failure. Only two things are moved out of that directory by name,
because a tool rather than a check owns them: npm's cache and the Docker client's configuration.
`tests/workflow-policy-smoke.ts` keeps the step wired and runs its script against an untouched, a
written, a back-dated, a written-then-cleaned and a missing directory. Not covered: a write outside
the home directory, a check that skips on the runner, and the `pi-compat`, `coverage` and Windows
jobs, which use the runner's own home.

`isolateKitEnv()` in `packages/core/eval/harness.ts` gives a test a scratch home, agent directory
and vault with update checks off, and clears every other variable of an installation, by prefix:
`PI_`, `LUNA_`, `PENTEST_`, `HERDR_`, `MEM0_`, `MEMORY_MCP_` and the `XDG_*_HOME` base directories.
It also clears the variables git exports to name a repository (`GIT_DIR`, `GIT_WORK_TREE`,
`GIT_COMMON_DIR`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`), so a smoke run from a hook commits to its own.
`tests/env-isolation-smoke.ts` pins it and `profile:check`, which uses it: the test collects the
environment variables that the shipped TypeScript reads, and one that the harness neither clears nor
redirects fails it unless it is listed there with a reason.

`check:all --for-changed=<a,b>` maps the named changed paths to the checks they imply, through the
data table in `packages/core/lib/check-map.ts` plus the checks whose `package.json` script directly
runs a changed file (`lib/wiring.ts` `scriptTargets`): a changed test file, or either side of a
byte-copy pair such as the fence functions copied into
`packages/extensions/third_party/subagent/`, plans the check that runs or asserts it. The table also
covers the CI policy files it names: the workflow definitions (`.github/workflows/**`), the expected
repository settings (`.github/expected-settings.json`), `CODEOWNERS`, the zizmor and CodeQL scanner
configurations (`.github/zizmor.yml`, `.github/codeql/**`) and the Dependabot configuration
(`.github/dependabot.yml`); plus the `packages/core/install.ts` entry script (which also plans the
compiled-installer `smoke:clean-install` check) and `packages/core/coverage.ts`, so a change to one
of them plans the checks that pin it. It prints the
plan as `check-all: run: <name>` / `check-all: skipped: <name>` lines, listing exactly the checks
the gate would run (a covered aggregate such as `test:security` is not one of them), running nothing
and exiting 0. A cycle derives the paths from its own diff this way so every check the host gate
runs is either run or explicitly skipped, rather than surfacing only after a red gate
(`tests/autonomy-selfimprove-smoke.ts`, `tests/check-all-npm-smoke.ts`).

### The security suite

`npm run test:security` runs `packages/core/check-all-suite.ts` over the suites named after it in
`package.json`. Every suite runs, whichever fails, and the run ends with the cases the suites said they
skipped and then every failure; a suite that is missing or dies on a signal is a failure. A suite is
over when its own process exits, so a process it leaves running does not hold up the rest: the run
names the suite and goes on. A listed suite that leaves a case out prints a `SKIP:` line, which is what
the end of the run repeats (`tests/check-all-suite-smoke.ts`). The script's arguments are the machine-readable list: `suiteFiles`
in `packages/core/lib/wiring.ts` reads them for the wiring check, the changed-path plan and
`check:all`, which skips the suite because each file is also a check of its own. To add a suite, give
it a `smoke:*` script and append its path to `test:security`. `tests/check-all-suite-smoke.ts` fails when
a listed file does not exist or has no script of its own, when one of the suites it names has dropped
out, and when a `tests/firewall-*-smoke.ts` is not in the list. Listing one changes `package.json`
`scripts`, a control change to an autonomous run ([Autonomy](autonomy.md)): a cycle that adds a firewall
suite is merged only when its run allows those. A new suite with another name is not
noticed: listing it is left to review.

### As root

The `root` job in `ci.yml` runs `test:security` and all four `check:all` shards through
`packages/core/check-all-root.sh`: as uid 0, in an empty environment, with scratch `HOME` and agent
directories and a temporary directory longer than a Unix socket address (108 bytes). Agents often work
in containers with those conditions, where a case that relies on a file mode, on who owns its files or
on a short path fails for a reason that is not the code. `ci-complete` needs the job
(`tests/workflow-policy-smoke.ts`), and `tests/check-all-suite-smoke.ts` pins what the script sets up. In
such a container, run a check the same way:

```sh
bash packages/core/check-all-root.sh check:all -- --jobs=4 --check-timeout=600
```

It needs a checkout owned by root with its dependencies installed, below directories that root owns or
that everyone may enter: a sandbox's user namespace cannot pass another user's closed home directory, so
the job opens the runner's for entry. It is not a claim about every host:
the firewall rates a write under `/root`, `/opt` and other system directories as a system write, so
`smoke:protected-paths-corpus` fails with a `TMPDIR` there, and the script keeps its scratch directory
under `/tmp`.

## Test coverage

The `coverage` job in `ci.yml` runs four `npm run coverage` shards, each running `check:all` with
`NODE_V8_COVERAGE` set, so every Node process the suite starts records V8's precise block coverage.
Each shard passes `--coverage-out=coverage-raw`, which keeps the raw files instead of deleting the
temporary directory, and uploads that directory plus the eval transpile cache as artifacts. The
`coverage-merge` job downloads every shard's artifacts and runs `packages/core/coverage.ts --report
coverage-raw` once, so the report is the union of the shards and is the same suite `verify` runs.
It reports line, branch and function coverage of the code under `packages/` that the suite loads,
with the least-covered files, in the job log and the run summary, and writes `coverage/summary.md`
and `coverage/summary.json` locally. A module the eval harness transpiles is measured as transpiled
and attributed to its source; the uploaded cache is what lets the fresh merge runner do that. Test
infrastructure (`packages/core/eval/`, every `tests/` folder) and the compiled browser code are not
counted. Files no check loads are not in the main totals; a separate row counts them as uncovered.
The job measures and does not gate on a threshold; a shard fails when one of its checks fails, an
artifact upload finds no files, or the job reaches its timeout, and the merge fails only when the
artifacts cannot be read or reported.

`ci-complete` does not wait for `coverage` or `coverage-merge`: both are measure-only jobs, named in
`MEASURE_ONLY_JOBS` in `tests/workflow-policy-smoke.ts`, which refuses to let `ci-complete` need
them again, requires each to run the command it claims, and refuses to let the coverage
`timeout-minutes` fall below 40. The four shards cut the lane from the 18 to 27 minutes a single
sequential run took; the merge job only reads the uploaded JSON, and a measurement must not block a
promotion. A failed or cancelled coverage shard still shows on the pull request. The same suite
gates through the `verify`, `pi-compat` and `root` shards.

This is not covered: `release.yml` calls the whole of `ci.yml` as its `gate`, and `plan` waits for
that call, so a failed or cancelled `coverage` or `coverage-merge` job still stops a release. Only
the required check on pull requests ignores them. Making them ignorable there too would need
`continue-on-error`, which the fail-closed rule above forbids.

## Property-based fuzzing

Three smoke tests generate their inputs instead of listing them, with the small harness in
`packages/core/eval/fuzz.ts` (a seeded generator, no dependency):

| Test | Target | Properties |
|---|---|---|
| `tests/fuzz-firewall-classifier-smoke.ts` | The tool-firewall shell classifier | A write to a persistence, system, git-hook or agent-control file is never rated below high, whatever construct, wrapper, quoting or path spelling carries it; a recursive delete of `/` or the home directory is always critical; any string of shell syntax yields a tier without throwing |
| `tests/fuzz-redaction-smoke.ts` | The redaction table | A newly generated secret of every corpus shape never survives redaction wherever it sits; redaction is idempotent; clean text is unchanged |
| `tests/fuzz-workspace-paths-smoke.ts` | The safe-write helper | A write through generated paths of links, `..` and `.` is refused or lands inside the workspace, and nothing outside it changes |

In `check:all` each runs a few hundred cases per property from a fixed seed, so every run is
reproducible. The weekly `fuzz` job in `security.yml` runs them with `FUZZ_SEED=random` and many
more cases (`FUZZ_RUNS`), so each week tries inputs no earlier run did. A failure prints the input
and the seed that reproduces it alone:

```sh
FUZZ_SEED=<seed> FUZZ_RUNS=1 npm run smoke:fuzz-firewall-classifier
```

A counterexample is triaged like any other finding ([Vulnerability management](vulnerability-management.md)),
and the fix adds it as a fixed case to the matching example-based suite, as
`tests/firewall-shell-smoke.ts` did for the classifier crash on an ANSI-C escape with no hex digits.

## Classifier tier ratchet

`tests/firewall-tier-ratchet-smoke.ts` (`npm run smoke:firewall-tier-ratchet`, also in
`npm run test:security`) answers one question about a change to the tool firewall's classifier: is
anything rated lower than its baseline says? It classifies every input held in
`tests/fixtures/firewall-tier-baseline.json` and fails, naming the input, when its tier is lower than
the one recorded there, in manual or in auto mode. A higher tier is allowed and counted.

The inputs are every command and tool call that `tests/firewall-shell-smoke.ts` and
`tests/firewall-must-block-corpus-smoke.ts` give the classifier; 2,000 generated with
`packages/core/eval/fuzz.ts` from a fixed seed; and a fixed list in the test (`COVER`) with at least one
input above the lowest tier for every command handler that can give one, every program the shell parser looks
through, the nesting limits and the classes of path and credential, so that losing one of them lowers
something. An input at the lowest tier in both modes cannot be rated lower, so the baseline leaves it out
and the test only counts it. The baseline carries the inputs themselves, so removing a corpus row or
changing the generator does not shrink what is compared. The test runs the two suites with a recorder
(`tests/firewall-input-recorder.ts`) to see what they hold today, and prints every count that matters to a
reader: inputs above the lowest tier that no baseline holds, which are not compared, and baseline inputs no
longer in a corpus, which still are.

Ratings are taken in one fixed setting (workspace, home, known hosts, no environment, an empty file
system), so they do not depend on the machine, the account or `TMPDIR`.

**A raised rating is not held until a later baseline carries it.** Until then the input is held at the
rating recorded before, so a change that takes the raise back passes; the test prints how many ratings are
in that state. To hold them, and to cover inputs added since, write a further file and append it, with its
digest and commit, to `BASELINES` in the test:

```sh
npm run smoke:firewall-tier-ratchet -- --write=tests/fixtures/firewall-tier-baseline-2.json
```

The new file holds the inputs no baseline has and those now rated higher than any baseline says, and it is
not written while anything is rated lower. An input in several files is held to the highest tier recorded
for it in each mode, whatever the order, so a further file can raise what is held and never lower it.

**A baseline file is never edited or removed.** The test pins its SHA-256, so a changed row also needs a
changed digest in the test; a diff that touches either is a loosening of the firewall and is reviewed as one
(`tests/` is owned in `.github/CODEOWNERS`).

Not covered:

- The tier only: a change of finding code, reason or approval family, or of any other fact an assessment
  carries for later decisions, is not looked at.
- The classifier only: not the decision the gate takes from the tier, approvals, the judge, the
  trajectory across calls, unattended mode or the other guards.
- Loosenings no input shows: a program no input names, or a rating that depends on something the fixed
  setting leaves out.

## Checks

| Area | Tool | Blocks on | Config |
|---|---|---|---|
| SAST | CodeQL, `security-extended` queries, JavaScript/TypeScript and Actions | A failed analysis fails the `codeql` job; alerts block a merge only through the declared code-scanning merge protection ([Gating](#gating)) | `.github/codeql/codeql-config.yml` |
| SAST | Semgrep: `p/javascript`, `p/typescript`, `p/nodejs`, `p/secrets`, `p/owasp-top-ten` | ERROR severity; results of every severity are uploaded, and suppressed ones are listed in the job summary | `.semgrepignore` |
| Secrets | gitleaks over the full git history | Any finding | `.gitleaks.toml` (allowlists for synthetic fixture lines, each bound to named files) |
| Secrets, private data | `packages/core/prepush-scan.ts` as a local pre-push hook, and the `leak-scan` pull-request job in `security.yml` with the same rules | Private hosts, home paths, private addresses, key and token shapes, private review and roadmap item IDs, private paths in the pushed commits (content, file paths, messages and identities) and, in the hook only, in the pushed ref names and annotated tags; a match admitted only by an exception the same commits add; an exceptions change mixed with other files | `packages/core/leak-scan-exceptions.json`; `tests/prepush-scan-smoke.ts` |
| Secrets | GitHub secret scanning and push protection | A push containing a secret | repository settings |
| Dependencies | `npm audit`, at the root (through `packages/core/audit-gate.ts`) and in every other lockfile `lockfile-check --list` reports | High or critical; at the root, an advisory accepted with an expiry in `osv-scanner.toml` passes only while it is unexpired and outside the production tree (`tests/audit-gate-smoke.ts`) | triage in [Vulnerability management](vulnerability-management.md) |
| Dependencies | `npm audit signatures` | A dependency with a missing or invalid registry signature or attestation | |
| Dependencies | OSV-Scanner | Known vulnerabilities (OSV database) in every manifest it recognises in the tree: every npm lockfile and `requirements-docs.txt`; a scanner error fails the job | `security.yml` (`--recursive`) |
| Dependencies | Dependency review (pull requests) | A new dependency with a high-severity advisory | `security.yml` |
| Lockfile | `packages/core/lockfile-check.ts` | A package resolved from anywhere but the npm registry, a missing sha512 hash, or an unreviewed install script; `--list`, which the per-lockfile audit loops walk, fails when it finds no lockfile (`tests/lockfile-check-smoke.ts`) | allowlist in the script |
| Workflows | zizmor | Template injection, over-broad permissions, credential persistence, cache poisoning, unpinned actions | |
| Workflows | `tests/workflow-policy-smoke.ts`, in `check:all` | A gate that fails open: `continue-on-error` (one reviewed advisory flag), `allow_failure` in any form but `false` (including `exit_codes:`), or a shell idiom that hides a failure (a command or-ed with `true`, `:`, `exit 0` or `echo`, or `set +e`) | `tests/ci-fail-open.ts` |
| Package | `packages/core/pack-check.ts` | A missing required file, a leaked private file, an oversize tarball, a profile that does not resolve from the tarball | |
| Install | `tests/clean-install-smoke.ts` | The packed tarball failing to install for a profile, or the real pi failing to load it | |
| Release | `tests/release-workflow-smoke.ts` | A release workflow that could publish or create a release on a dry run | |

## Hardening in the workflows

- Every action is pinned to a full commit SHA (with the version in a comment); Dependabot bumps
  them.
- The default token is read-only (`permissions: contents: read`); a job that needs more asks for it
  itself. Only the release jobs get `contents: write` (to create a GitHub Release) or
  `id-token: write` (npm trusted publishing), and only behind the explicit `dry-run == false` guard.
  The one other exception is the website's `deploy` job in `pages.yml`, which gets `pages: write`
  and `id-token: write` for `actions/deploy-pages`, runs only on `main` (the workflow has no
  pull-request trigger), in the `github-pages` environment, and checks out no code
  ([Website](website.md#deployment)).
- `actions/checkout` never persists credentials.
- `npm ci --ignore-scripts` everywhere: no dependency lifecycle script runs in CI.
- The release jobs use no dependency cache and only act on a tag whose commit is on `main` and
  matches `package.json`. The npm publish job names the `npm` environment; that environment's
  protection rules are a repository setting ([Repository settings](#repository-settings)).
- Scanner binaries are either pinned container images or downloads verified against a pinned
  SHA-256.

## Gating

What each control does when it finds something. The "Blocks a merge to `main` (declared)" column
is the declared target: the `main` ruleset in `.github/expected-settings.json` lists the job's
check, so once that ruleset is applied a merge waits for it. It is not a statement about the live
repository. GitHub enforces only the settings an administrator has applied, so until the owner
applies the declared ruleset ([Operator checklist](operator-checklist.md#repository-settings-github)),
a "Yes" there may not block anything today; the maintainers' read-only drift check compares the
live ruleset with the file ([Repository settings](#repository-settings)). The release
column is the `gate` and `security` jobs of `release.yml`, which run the whole of `ci.yml` and
`security.yml` for the release commit (`tests/release-workflow-smoke.ts`). The owner triages
everything that reaches the Security tab ([Vulnerability management](vulnerability-management.md)).

| Control | Fails its job | Blocks a merge to `main` (declared) | Blocks a release | Reaches the Security tab |
|---|---|---|---|---|
| `check:all`, the same as root, docs build, every profile on Linux and Windows, the pi-compat floor lane, Android build | Yes | Yes, through the required `ci-complete` | Yes | No |
| CodeQL (`codeql` job) | When the analysis fails | Yes (`codeql`, and the code-scanning `CodeQL` check for new alerts in changed lines) | Yes | Yes, every alert |
| Semgrep | ERROR severity | Yes (`semgrep`) | Yes | Yes, every unsuppressed result |
| gitleaks, full history | Any finding | Yes (`gitleaks`) | Yes | No |
| Leak scan of a pull request's commits | Any finding | Yes (`leak-scan`, pull requests only) | No: it runs on pull requests only. A release pull request is held to it like any other: when the release changes the scan exceptions, it fails until a separate exceptions-only pull request has merged ([Releasing](releasing.md#releases-that-change-scan-exceptions)) | No |
| `npm audit`, `npm audit signatures`, `lockfile-check`, every lockfile | High or critical advisory, bad signature, lockfile rule | Yes (`dependencies`) | Yes | No |
| OSV-Scanner, whole tree | Any known vulnerability, or a scanner error | Yes (`osv-scanner / osv-scan`) | Yes | Yes |
| Dependency review | A new dependency with a high-severity advisory or a licence outside the allowlist | Yes (`dependency-review`, pull requests only) | No | No |
| zizmor | Any finding not ignored in `.github/zizmor.yml` | Yes (`zizmor`) | Yes | Yes |
| Code-scanning merge protection | n/a | Declared (`code_scanning` in the ruleset): an open alert at or above the threshold for CodeQL, Semgrep OSS, OSV-Scanner or zizmor blocks the merge | No | n/a |
| Scorecard (`scorecard.yml`) | Never | No | No | Yes, only there |
| Scorecard thresholds (`scorecard-thresholds.yml`) | A gating check below its floor | No: it runs weekly, so a new advisory turns the scheduled run red without blocking unrelated merges | No | No |
| Dependabot alerts and security updates | n/a | No: an update pull request is gated like any other | No | Yes |
| GitHub secret scanning and push protection | n/a | Blocks the push itself | n/a | Yes |
| Pre-push leak hook | Refuses the push locally | No: `--no-verify` skips it, which is why `leak-scan` repeats it | No | No |

Whether a "Yes" or "Declared" entry in that column is enforced is a repository setting
([Repository settings](#repository-settings)): the column describes `.github/expected-settings.json`,
not the live ruleset.

## Scorecard and OSV

OSV-Scanner is a gate: it scans every manifest in the tree (`--recursive`), and the reusable
workflow it is pinned to fails the job when the scanner itself errors, so a crash is never a
pass. `tests/scan-coverage-smoke.ts` keeps every lockfile and manifest inside what OSV and
Dependabot see.

OpenSSF Scorecard is a posture rating, not a test. `scorecard.yml` exits successfully whatever
the score and publishes its result; several of its checks (fuzzing, code review history,
maintenance, the OpenSSF badge) describe the repository rather than a change, and can fail with
no CI job behind them. Making it a required check would block unrelated pull requests on a
score. Instead, `scorecard-thresholds.yml` runs it weekly against floors for the checks that a
change can move (`Vulnerabilities`, `Dangerous-Workflow`, `Token-Permissions`,
`Pinned-Dependencies`); a check that cannot be scored fails. Raising a floor is routine; lowering
one is a reviewed change with its reason in `.github/scorecard-thresholds.json`. Nothing tests the
threshold script itself.

## Fail-closed scanners

A scanner or check that cannot do its job fails; it never reports a pass over nothing.

- `check:all` exits 2 on a `--skip` name that is no check (`tests/check-all-npm-smoke.ts`) or when
  everything is skipped (`packages/core/check-all.ts`; nothing tests that case), and fails on a
  test no script runs or that asserts nothing (`tests/wiring-smoke.ts`).
- `lockfile-check --list` fails when it finds no lockfile, and the audit loops capture its output
  with a checked assignment before looping (`tests/lockfile-check-smoke.ts`,
  `tests/scan-coverage-smoke.ts`).
- OSV-Scanner fails on a scanner error (above).
- No gating step uses `continue-on-error`, `|| true`, `|| :`, `|| exit 0`, `|| echo` or
  `set +e` (`tests/workflow-policy-smoke.ts`, from the shared list in `tests/ci-fail-open.ts`).
- `ci-complete` treats any result but `success` of a job it needs, including `skipped` and
  `cancelled`, as a failure. It does not need the measure-only `coverage` or `coverage-merge`
  jobs ([Test coverage](#test-coverage)).

## Manifest coverage

Every dependency manifest the repository tracks is watched and scanned: each npm lockfile, pip
requirements file, Gradle build, Dockerfile or Containerfile, and compose file that pulls a
registry image has a Dependabot entry for its ecosystem and directory; OSV scans the whole tree;
and every npm lockfile is one `lockfile-check --list` reports, which is the list the audit loops
walk. `tests/scan-coverage-smoke.ts` fails when a manifest is added without that coverage. The
policy for what may be added, and how updates are adopted, is in
[Supply chain](supply-chain.md#update-policy).

## Suppression policy

Every suppression is listed with its reason in `packages/core/scan-suppressions.json`, and
`tests/suppression-inventory-smoke.ts` fails on an unlisted one and on a listed one that no longer
exists. `.github/CODEOWNERS` gives the inventory, `.gitleaks.toml`, `.semgrepignore`, the CodeQL
configuration and `.github/zizmor.yml` to the owner.

| Kind | Allowed for | Not allowed |
|---|---|---|
| `// nosemgrep: <rule-id>` | One line of shipped code that a rule misreads, with the full rule ID as Semgrep reports it (a shortened name suppresses nothing) and a comment saying why the code is safe | A bare `nosemgrep`; suppressing a true finding |
| `.semgrepignore` | Whole trees that are not shipped code (`docs/`, `tests/`, build output) | Any shipped source file |
| `eslint-disable-next-line <rule> -- <reason>` | One line, with a reason | File-wide disables; disabling the security bans to ship code |
| The TypeScript expect-error directive | Tests only, proving a runtime check refuses a wrong type | `@ts-ignore` anywhere |
| CodeQL `paths-ignore` and query filters | Test trees and generated output; a query switched off names its one known site | Ignoring a shipped path |
| gitleaks `[[allowlists]]` | Synthetic fixture lines, bound to named files with `condition = "AND"` | A path-only or pattern-only allowlist |
| `zizmor: ignore[...]` and `.github/zizmor.yml` | A finding that is the purpose of the step, with a comment | Template injection or credential persistence |
| Leak-scan exceptions (`packages/core/leak-scan-exceptions.json`) | A synthetic fixture line, or a synthetic file path, pinned by the SHA-256 of the match and of the whole line or path, in a pull request of its own, releases included (`tests/prepush-scan-smoke.ts`; [Releasing](releasing.md#releases-that-change-scan-exceptions)) | Adding the exception and the content it admits in one pull request |
| `INSTALL_SCRIPT_ALLOWLIST` in `packages/core/lockfile-check.ts` | An install script that has been read, with a one-line summary | An unread script |

Semgrep's suppressed results are taken out of the uploaded SARIF, so a reviewed suppression does
not reopen as an alert, and every one of them is listed in the job summary, so none is
invisible. Adding or removing a Semgrep rule pack is a change to `security.yml`, reviewed like any
other.

## Allowed actions

The repository lets workflows run only GitHub's own actions and the third-party actions listed
SHA-exact in its settings; `.github/expected-settings.json` (`actions.patterns_allowed`) mirrors
that list. `tests/pin-allowlist-smoke.ts` fails when a workflow uses a third-party SHA the list
does not name, or the list keeps one nothing uses. To bump a third-party action:

1. Read the new release and its diff, and find the full commit SHA of the tag (and of any action
   it calls, which `actions.indirect` records).
2. An administrator adds the new SHA to the repository's allowed actions **first**, keeping the
   old one, so pull requests on either version can run.
3. In one pull request, change the `uses:` line (SHA with the version in a comment) and
   `actions.patterns_allowed`, replacing the old SHA. `tests/pin-allowlist-smoke.ts` passes only
   when both agree.
4. After it merges, the administrator removes the old SHA from the settings.

Dependabot proposes action bumps weekly with a 7-day cooldown; its pull request fails
`smoke:pin-allowlist` until the expected file is updated, which is what makes step 2 deliberate.

## Repository settings

Workflows cannot change repository settings, and nothing in this repository does.
`.github/expected-settings.json` is the declared policy; an administrator applies it in GitHub,
which is where it is enforced, and then changes the file in a reviewed pull request. A maintainer
drift check (`npm run settings:check`) compares the live settings with the file using read-only requests; it needs an
administrator's login, because several settings are visible only to administrators. The
[Operator checklist](operator-checklist.md) lists the steps.

| Setting | Field in `.github/expected-settings.json` | What depends on it |
|---|---|---|
| Review on `main`: one approval, code-owner review, approval of the last push, stale reviews dismissed, threads resolved | `rulesets[main].rules.pull_request` | No change reaches `main`, the `next` channel, without a person; `.github/CODEOWNERS` paths need the owner |
| Required checks, strict | `rulesets[main].rules.required_status_checks` | The [Gating](#gating) table's "Blocks a merge to `main` (declared)" column, once applied |
| Code-scanning merge protection | `rulesets[main].rules.code_scanning` | Security-tab alerts blocking a merge |
| Force push and deletion blocked on `main` | `rulesets[main].rules.non_fast_forward`, `rulesets[main].rules.deletion` | History of the `next` channel |
| Owner bypass only through a pull request | `rulesets[main].bypass_actors` | Nobody pushes to `main` directly |
| Release tags created only by the owner | `rulesets[release-tags]` | The `latest` channel ([Releasing](releasing.md)) |
| Allowed actions, SHA pinning required | `actions` | [Allowed actions](#allowed-actions) |
| Read-only default token; Actions cannot approve pull requests | `workflow_permissions` | Least privilege for every job |
| Approval for fork pull-request workflows | `fork_pr_approval_policy` | Untrusted workflows do not run unreviewed |
| Secret scanning and push protection (non-provider patterns and validity checks are off: they need GitHub Secret Protection, which this repository does not have) | `security_and_analysis` | The push-protection row in [Gating](#gating) |
| Dependabot alerts and security updates | `vulnerability_alerts`, `security_and_analysis` | Alerts on `main` ([Vulnerability management](vulnerability-management.md)) |
| The `npm` environment: required reviewer, `v*` tags only | `environments.npm` | The optional npm publish in `release.yml` |
| The `github-pages` environment: deploys from `main` only | `environments.github-pages` | The website deployment in `pages.yml` |

These are not in the file and are set once: the dependency graph (`dependency-review` fails
without it), code scanning (the SARIF uploads), and private vulnerability reporting (the route
`SECURITY.md` gives). `scorecard.yml` publishes its result to the OpenSSF Scorecard service
(`publish_results: true`); set that to `false`, or remove the workflow, if that is not wanted.

## Running the checks locally

```sh
npm run check:all                                # or npm test
npm run coverage                                 # the same, with coverage measured
npm run security:lockfile
npm audit signatures && npm audit --audit-level=high
gitleaks git --redact .                          # https://github.com/gitleaks/gitleaks
semgrep scan --config p/javascript --config p/typescript --config p/nodejs --config p/secrets --config p/owasp-top-ten
zizmor .github/workflows                          # pipx install zizmor
```

## What CodeQL and zizmor leave out

Both read a config file, so the exclusions are reviewed with the code and stay narrow.

**CodeQL** (`.github/codeql/codeql-config.yml`, read by the `init` step of the `codeql` job):

- *Paths ignored*: the test suites (`tests/`, `packages/*/tests/`, `packages/*/scripts/`, `packages/core/eval/`), the built
  `site/` and `node_modules/`. The tests do on purpose what the queries look for (fake upstreams that write what they receive,
  a probe that turns certificate checks off to test a TLS tunnel, temp files, synthetic credentials), and none of it is in the
  package or the git install's runtime path. Everything that ships stays in scope.
- *Queries switched off*, each with one known site and a reason in the file:
  `js/insufficient-password-hash` (a SHA-256 of an environment variable's name, and a fingerprint of a random provider key that
  an in-container probe compares against; neither is a stored password),
  `js/file-access-to-http` (the web console's authenticated probe sends the console's own token to the console's own address) and
  `js/http-to-file-access` (the web console's agent editor writes the agent file its authenticated user asked for, under a
  validated name inside the agents directory). Switching a query off hides a new instance of it too, so revisit these when
  either site changes.

**zizmor** (`.github/zizmor.yml` and one inline comment):

- `adhoc-packages` on the `pi-compat` install step in `ci.yml`: installing a pi version outside the lockfile is what that job is
  for. The version is a literal from the job's matrix and reaches the command through an environment variable.
- `self-repository` on the release workflow's `uses: ./.github/workflows/ci.yml`: the `./` form is the one GitHub documents for a
  reusable workflow in the same repository.

No test pins these exclusions: the `codeql` and `zizmor` jobs apply them, and a change to either file shows in the diff.

## Not run in CI

The container-boundary probe for autonomous runs (`packages/autonomy/tests/boundary-probe.ts`)
and the container capability scripts under `packages/container/capability/tests/` need a
container engine and are run by the operator. `check:all` lists them as manual-only, with the
reason, in `packages/core/lib/wiring.ts`. Windows is exercised by the per-profile install check
only; the full suite runs on Linux.

## Adding an allowlist entry

Follow the [Suppression policy](#suppression-policy), and add the entry to
`packages/core/scan-suppressions.json` in the same change:

- **gitleaks**: add an `[[allowlists]]` block to `.gitleaks.toml` with `condition = "AND"`, the
  named file in `paths` and a regex matching the exact fixture line in `regexes`.
- **Semgrep**: prefer an inline `// nosemgrep: <rule-id>` with the full rule ID as Semgrep reports
  it (for example `typescript.react.security.react-insecure-request.react-insecure-request`) and a
  comment explaining why the code is safe; use `.semgrepignore` only for whole trees that are not
  shipped code.
- **Install scripts**: read the script, then add the package to `INSTALL_SCRIPT_ALLOWLIST` in
  `packages/core/lockfile-check.ts` with a one-line summary of what it does.
