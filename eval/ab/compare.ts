#!/usr/bin/env node
/**
 * Compare two result directories written by eval/ab/run.sh.
 *
 *   node eval/ab/compare.ts <before dir> <after dir> [--out <dir>]
 *
 * Writes comparison.json and comparison.md (default: docs/upgrade/metrics/). Every number is
 * copied from the two result directories; this script computes differences and nothing else.
 */
import fs from "node:fs";
import path from "node:path";

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (file: string): Json => {
  const value: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  return isRecord(value) ? value : {};
};
const at = (root: Json, dotted: string): unknown => dotted.split(".").reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), root);
const count = (value: unknown): number | null => (typeof value === "number" ? value : Array.isArray(value) ? value.length : null);

const positional = process.argv.slice(2).filter((arg, index, all) => !arg.startsWith("--") && all[index - 1] !== "--out");
const [beforeDir, afterDir] = positional;
if (beforeDir === undefined || afterDir === undefined) {
  console.error("usage: node eval/ab/compare.ts <before dir> <after dir> [--out <dir>]");
  process.exit(2);
}
const outFlag = process.argv.indexOf("--out");
const OUT = path.resolve(outFlag >= 0 ? (process.argv[outFlag + 1] ?? "") : path.join(import.meta.dirname, "..", "..", "docs", "upgrade", "metrics"));

interface Side { environment: Json; structural: Json; tasks: Json; selfTest: Json }
const side = (dir: string): Side => ({
  environment: readJson(path.join(dir, "environment.json")),
  structural: readJson(path.join(dir, "structural.json")),
  tasks: readJson(path.join(dir, "tasks.json")),
  selfTest: readJson(path.join(dir, "self-test.json")),
});
const before = side(path.resolve(beforeDir));
const after = side(path.resolve(afterDir));

/** The structural metrics reported, each with what a lower or higher number means. */
const METRICS: readonly { key: string; label: string; better: "lower" | "higher" | "neither" }[] = [
  { key: "addTool.handEdits", label: "Hand edits to add a tool to a new module", better: "lower" },
  { key: "addTool.handEditedFilesOutsideModule", label: "Hand-edited files outside the module, same task", better: "lower" },
  { key: "addTool.commands", label: "Commands run, same task", better: "lower" },
  { key: "manifestFields.manifestFieldCount", label: "Manifest fields", better: "lower" },
  { key: "manifestFields.fieldsThatDriveNothing", label: "Manifest fields that drive nothing", better: "lower" },
  { key: "manifestFields.taxonomyCount", label: "Classification vocabularies", better: "lower" },
  { key: "manifestFields.extensionsMissingAClassification", label: "Modules missing a classification", better: "lower" },
  { key: "couplings.registries", label: "Shared registries reached by a key written in module code", better: "lower" },
  { key: "couplings.accessSites", label: "Places module code names a shared-registry key", better: "lower" },
  { key: "couplings.undeclaredAccessSites", label: "Of those, not covered by a declaration", better: "lower" },
  { key: "docDrift.driftCount", label: "Documentation claims that contradict the code", better: "lower" },
  { key: "names.commands", label: "Commands", better: "neither" },
  { key: "names.tools", label: "Tools", better: "neither" },
  { key: "sizes.extensions", label: "Modules", better: "neither" },
  { key: "sizes.total", label: "Lines of module code", better: "neither" },
  { key: "timings.verifyMs", label: "npm run verify, milliseconds", better: "lower" },
  { key: "timings.profileLoadMs.balanced", label: "pi start with the balanced profile, milliseconds", better: "lower" },
  { key: "timings.profileSwitchMs.balanced", label: "Profile install (balanced), milliseconds", better: "lower" },
];

const structural = METRICS.map((metric) => {
  const a = count(at(before.structural, metric.key));
  const b = count(at(after.structural, metric.key));
  const change = a === null || b === null ? null : b - a;
  const verdict = change === null || change === 0 || metric.better === "neither" ? "none" : (change < 0) === (metric.better === "lower") ? "better" : "worse";
  return { ...metric, before: a, after: b, change, verdict };
});

interface TaskRun { task: string; status: string; seconds: number; toolCalls: number | null }
const runs = (tasks: Json): TaskRun[] => (Array.isArray(tasks.runs) ? tasks.runs : []).flatMap((run: unknown) => (isRecord(run) && typeof run.task === "string" && typeof run.status === "string"
  ? [{ task: run.task, status: run.status, seconds: typeof run.seconds === "number" ? run.seconds : 0, toolCalls: typeof run.toolCalls === "number" ? run.toolCalls : null }]
  : []));
const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? null) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};
const summarise = (all: TaskRun[], id: string): { attempts: number; passes: number; medianSeconds: number | null; medianToolCalls: number | null; note: string } => {
  const mine = all.filter((run) => run.task === id);
  const attempted = mine.filter((run) => run.status === "pass" || run.status === "fail" || run.status === "agent-error");
  return {
    attempts: attempted.length,
    passes: attempted.filter((run) => run.status === "pass").length,
    medianSeconds: median(attempted.map((run) => run.seconds)),
    medianToolCalls: median(attempted.flatMap((run) => (run.toolCalls === null ? [] : [run.toolCalls]))),
    note: attempted.length > 0 ? "" : (mine[0]?.status ?? "no result"),
  };
};
const beforeRuns = runs(before.tasks);
const afterRuns = runs(after.tasks);
const taskIds = [...new Set([...beforeRuns, ...afterRuns].map((run) => run.task))];
const tasks = taskIds.map((id) => ({ task: id, before: summarise(beforeRuns, id), after: summarise(afterRuns, id) }));
const agentRan = tasks.some((task) => task.before.attempts > 0 || task.after.attempts > 0);

const comparison = {
  status: agentRan ? "structural metrics and agent tasks" : "preliminary: structural metrics only; no agent task was run",
  before: { ref: before.environment.ref, commit: before.environment.commit, environment: before.environment },
  after: { ref: after.environment.ref, commit: after.environment.commit, environment: after.environment },
  structural,
  tasks,
};

const cell = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "n/a");
const lines = [
  "# Before and after: comparison",
  "",
  `Status: **${comparison.status}**.`,
  "",
  `Before: \`${cell(before.environment.ref)}\` at \`${cell(before.environment.commit).slice(0, 12)}\`. After: \`${cell(after.environment.ref)}\` at \`${cell(after.environment.commit).slice(0, 12)}\`.`,
  "Both were measured by the same scripts (`scripts/upgrade-metrics/collect.ts`, `eval/ab/`) on the same machine, one after the other;",
  "`environment.json` in each result directory records the machine, the tool versions and the model. `eval/ab/README.md` states how to",
  "repeat the run and what makes it fair.",
  "",
  "## Structural metrics",
  "",
  "Counted from files by `scripts/upgrade-metrics/collect.ts`; each metric's `how` field in `structural.json` says what was counted.",
  "",
  "| Metric | Before | After | Change | Reading |",
  "|---|---|---|---|---|",
  ...structural.map((m) => `| ${m.label} | ${cell(m.before)} | ${cell(m.after)} | ${m.change === null ? "n/a" : m.change > 0 ? `+${String(m.change)}` : String(m.change)} | ${m.verdict === "none" ? "" : m.verdict} |`),
  "",
  "Each timing is the median of three runs in one session on a shared machine; read it as an order of magnitude, and repeat the run before relying on a small difference.",
  "",
  "## Agent tasks",
  "",
  agentRan
    ? "The same agent (pi with no extensions) and the same model were given each prompt on a fresh copy of each ref."
    : "No agent task was run for this comparison: `AB_MODEL` was not set. The checks were self-tested (each fails on an untouched copy). Run `eval/ab/run.sh <ref> <repetitions>` with a model to fill this table.",
  "",
  "| Task | Before: passes / attempts | After: passes / attempts | Before: median seconds | After: median seconds | Before: median tool calls | After: median tool calls |",
  "|---|---|---|---|---|---|---|",
  ...tasks.map((t) => `| ${t.task} | ${t.before.attempts > 0 ? `${String(t.before.passes)} / ${String(t.before.attempts)}` : t.before.note} | ${t.after.attempts > 0 ? `${String(t.after.passes)} / ${String(t.after.attempts)}` : t.after.note} | ${cell(t.before.medianSeconds)} | ${cell(t.after.medianSeconds)} | ${cell(t.before.medianToolCalls)} | ${cell(t.after.medianToolCalls)} |`),
  "",
];

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "comparison.json"), `${JSON.stringify(comparison, null, 2)}\n`);
fs.writeFileSync(path.join(OUT, "comparison.md"), lines.join("\n"));
console.log(`comparison: wrote ${path.join(OUT, "comparison.json")} and comparison.md`);
