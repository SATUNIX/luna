#!/usr/bin/env bash
# Measure one ref: structural metrics, then the scripted tasks.
#
#   eval/ab/run.sh <ref> [repetitions]
#
# Checks <ref> out into a git worktree, installs it with `npm ci`, and writes
# eval/ab/results/<ref>-<timestamp>/ with:
#   environment.json  the machine, the tool versions, the ref's commit, the kit's commit, the model
#   structural.json   scripts/upgrade-metrics/collect.ts on that worktree
#   self-test.json    every task check failing on an untouched copy (run-tasks.ts --self-test)
#   tasks.json        one entry per task and repetition, plus a transcript and a diff for each
#
# The scripts that measure are the ones in THIS checkout for both refs, so both are judged by the
# same code. Set AB_MODEL to pi's --model pattern to run the agent tasks; without it only the
# structural metrics and the self-test run. AB_TASK_MINUTES (default 20) bounds one task.
set -euo pipefail

ref="${1:?usage: eval/ab/run.sh <ref> [repetitions]}"
reps="${2:-3}"
kit="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
sha="$(git -C "$kit" rev-parse --verify "${ref}^{commit}")"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="$(printf '%s' "$ref" | tr -c 'A-Za-z0-9._-' '-')"
out="$kit/eval/ab/results/${name}-${stamp}"
tree="$kit/eval/ab/.worktrees/${name}"

mkdir -p "$out" "$kit/eval/ab/.worktrees"
if [ -d "$tree" ]; then git -C "$kit" worktree remove --force "$tree"; fi
git -C "$kit" worktree add --detach --quiet "$tree" "$sha"
(cd "$tree" && npm ci --no-audit --no-fund >"$out/npm-ci.log" 2>&1)

node - "$out/environment.json" "$ref" "$sha" "$(git -C "$kit" rev-parse HEAD)" "$reps" <<'NODE'
const fs = require("node:fs");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const [file, ref, sha, kit, reps] = process.argv.slice(2);
const version = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8" }).trim(); } catch { return null; } };
fs.writeFileSync(file, JSON.stringify({
  ref, commit: sha, measuredBy: kit, repetitions: Number(reps),
  model: process.env.AB_MODEL || null, taskMinutes: Number(process.env.AB_TASK_MINUTES || 20),
  node: process.version, npm: version("npm", ["--version"]), git: version("git", ["--version"]),
  platform: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model ?? null,
  memoryGb: Math.round(os.totalmem() / 2 ** 30), startedAt: new Date().toISOString(),
}, null, 2) + "\n");
NODE

node "$kit/scripts/upgrade-metrics/collect.ts" --root "$tree" --out "$out/structural.json"
node "$kit/eval/ab/run-tasks.ts" --root "$tree" --out "$out" --self-test
node "$kit/eval/ab/run-tasks.ts" --root "$tree" --out "$out" --reps "$reps"
echo "results: $out"
