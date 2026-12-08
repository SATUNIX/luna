# A/B kit: measure a ref before and after the modularity upgrade

This kit measures two refs of the repository the same way, so the upgrade can be judged on
numbers and on the same tasks instead of on its own description.

## What it measures

1. **Structure**, counted from files by `scripts/upgrade-metrics/collect.ts`: how many hand edits
   adding a tool takes (a scripted dry run on a throwaway copy, with `verify` after each step),
   manifest fields and how many drive nothing, shared registries reached by a literal key,
   documentation that contradicts the code, sizes, and timings of `verify`, a profile install and
   a pi start.
2. **Agent tasks** (`tasks.json`, ten of them): the same prompt, word for word, given to the same
   agent on a fresh copy of each ref. `checks.ts` decides pass or fail from the files the agent
   left and from that ref's own `npm run verify`. Recorded per attempt: pass or fail with the
   reason, wall-clock seconds, tool calls, the transcript and the diff.
3. **Operator experience** (`OPERATOR_SCORESHEET.md`): a checklist a person works through on each
   ref and scores. Nothing automates it.

## Run it

```bash
eval/ab/run.sh main 3
```

```bash
eval/ab/run.sh claude/awesome-cerf-a32n0j 3
```

```bash
node eval/ab/compare.ts eval/ab/results/<main dir> eval/ab/results/<branch dir>
```

`run.sh <ref> [repetitions]` checks the ref out into `eval/ab/.worktrees/`, runs `npm ci` there
and writes `eval/ab/results/<ref>-<timestamp>/`. `compare.ts` writes
`docs/upgrade/metrics/comparison.json` and `comparison.md`.

To run the agent tasks, set `AB_MODEL` to pi's `--model` pattern and provide that provider's
credentials in its usual environment variable. Without `AB_MODEL` the structural metrics and the
self-test still run and every task is recorded as `not-run`. `AB_TASK_MINUTES` (default 20) bounds
one attempt. The agent's pi configuration directory is a fresh temporary one for every attempt;
the kit never reads or writes your own pi installation.

## What makes the comparison fair, and what does not

- **Same judge.** Both refs are measured by the scripts in the checkout you run the kit from. They
  import nothing from the tree they measure.
- **Same agent.** pi runs with `--no-extensions`, so neither ref's own modules help or hinder the
  agent; only the repository it works in differs. Same model, same prompt, same time limit.
- **Fresh copy per attempt.** A git worktree of the ref, sharing its installed `node_modules`.
- **No vacuous task.** `run-tasks.ts --self-test` requires every check to fail on an untouched
  copy; `run.sh` runs it before the tasks.
- **Recorded environment.** `environment.json`: machine, Node, npm, git, both commits, the model,
  the repetitions.
- **Tasks were written by the author of the upgrade.** They favour work the upgrade set out to
  make easier (adding a tool, changing a profile, finding what depends on a module). Add your own
  tasks to `tasks.json` and a check to `checks.ts` to test what you care about.
- **One task applies to one ref only.** `write-mount` needs the mount adaptor and is recorded as
  `not-applicable` where it does not exist.
- **A check that runs `verify` is as strict as that ref's `verify`.** The upgraded `verify` checks
  more (it loads every module), so the same change can pass on the older ref and fail on the newer
  one. That is a property of the refs, and the comparison reports it as measured.
- **Timings are noisy.** Each is the median of three runs; run the two refs one after the other on
  an idle machine, and repeat before relying on a small difference.
- **Agent runs vary.** One attempt per task shows nothing; the default is three, and five or more
  is better. The comparison reports passes out of attempts and medians, not a single score.

## Files

| File | What it is |
|---|---|
| `run.sh` | One ref, start to finish |
| `run-tasks.ts` | The task runner and its self-test |
| `tasks.json` | The prompts |
| `checks.ts` | The pass/fail checks and the seeds |
| `compare.ts` | Two result directories into one comparison |
| `OPERATOR_SCORESHEET.md` | The checklist a person scores |
| `results/`, `.worktrees/` | Written by the kit; not committed |

Remove the checkouts when you are done (`git worktree remove --force eval/ab/.worktrees/<name>`): while
they exist `npm run check:all` fails, because its wiring check counts the test files inside them.
