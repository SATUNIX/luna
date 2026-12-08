#!/usr/bin/env node
/**
 * Run the scripted A/B tasks against one checkout.
 *
 *   node eval/ab/run-tasks.ts --root <checkout> --out <dir> [--reps <n>] [--only <task id>] [--self-test]
 *
 * For each task and repetition: a fresh git worktree of the checkout's HEAD (sharing its
 * node_modules), the task's seed if it has one, the agent, then the task's check. The agent is
 * pi itself with no extensions loaded (`pi -p --no-session --no-extensions`), so the agent is the
 * same on both refs and only the repository it works in differs. The model is named in AB_MODEL
 * (pi's `--model` pattern) and its credentials come from the provider's usual environment
 * variable; pi's own configuration directory is a fresh temporary one, never the operator's.
 *
 * Without AB_MODEL no agent runs and each task is recorded as `not-run`. `--self-test` runs no
 * agent either: it applies each seed and requires each check to FAIL on the untouched copy.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CHECKS, SEEDS, type Verdict } from "./checks.ts";

interface Task { id: string; title: string; prompt: string; check: string; seed?: string; requires?: string }
interface Run { task: string; rep: number; status: "pass" | "fail" | "not-run" | "not-applicable" | "agent-error"; detail: string; seconds: number; toolCalls: number | null; agentExit: number | null }

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const ROOT = path.resolve(flag("--root") ?? process.cwd());
const OUT = path.resolve(flag("--out") ?? path.join(process.cwd(), "eval", "ab", "results", "adhoc"));
const REPS = Math.max(1, Number(flag("--reps") ?? "1") || 1);
const ONLY = flag("--only");
const SELF_TEST = args.includes("--self-test");
const MODEL = process.env.AB_MODEL?.trim() ?? "";
const TIMEOUT_MS = (Number(process.env.AB_TASK_MINUTES ?? "20") || 20) * 60_000;

function loadTasks(): Task[] {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "tasks.json"), "utf8"));
  const list: unknown = typeof parsed === "object" && parsed !== null && "tasks" in parsed ? parsed.tasks : [];
  if (!Array.isArray(list)) throw new Error("tasks.json has no tasks list");
  return list.map((entry: unknown): Task => {
    if (typeof entry !== "object" || entry === null) throw new Error("tasks.json: a task is not an object");
    const field = (key: string): string | undefined => {
      const value: unknown = Reflect.get(entry, key);
      return typeof value === "string" ? value : undefined;
    };
    const id = field("id");
    const title = field("title");
    const prompt = field("prompt");
    const check = field("check");
    if (id === undefined || title === undefined || prompt === undefined || check === undefined) throw new Error("tasks.json: a task needs id, title, prompt and check");
    if (!(check in CHECKS)) throw new Error(`tasks.json: task ${id} names the unknown check ${check}`);
    const seed = field("seed");
    const requires = field("requires");
    if (seed !== undefined && !(seed in SEEDS)) throw new Error(`tasks.json: task ${id} names the unknown seed ${seed}`);
    return { id, title, prompt, check, ...(seed === undefined ? {} : { seed }), ...(requires === undefined ? {} : { requires }) };
  });
}

const git = (cwd: string, argv: string[]): { ok: boolean; out: string } => {
  const r = spawnSync("git", argv, { cwd, encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim() };
};

/** A fresh worktree of ROOT's HEAD with ROOT's node_modules linked in. */
function freshCopy(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ab-copy-"));
  fs.rmdirSync(dir);
  const added = git(ROOT, ["worktree", "add", "--detach", "--quiet", dir, "HEAD"]);
  if (!added.ok) throw new Error(`git worktree add failed: ${added.out}`);
  fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"), "dir");
  return dir;
}

function dropCopy(dir: string): void {
  git(ROOT, ["worktree", "remove", "--force", dir]);
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Run the agent on the prompt in `dir`; returns its exit code and how many tool calls its event stream shows. */
function agent(dir: string, prompt: string, transcript: string): { exit: number | null; toolCalls: number | null } {
  const config = fs.mkdtempSync(path.join(os.tmpdir(), "ab-pi-"));
  const pi = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "pi.cmd" : "pi");
  const r = spawnSync(pi, ["-p", "--no-session", "--no-extensions", "--mode", "json", "--model", MODEL, prompt], {
    cwd: dir,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    maxBuffer: 512 * 1024 * 1024,
    env: { ...process.env, PI_CODING_AGENT_DIR: config, PATH: `${path.join(ROOT, "node_modules", ".bin")}${path.delimiter}${process.env.PATH ?? ""}` },
    shell: process.platform === "win32",
  });
  fs.writeFileSync(transcript, `${r.stdout}\n--- stderr ---\n${r.stderr}`);
  fs.rmSync(config, { recursive: true, force: true });
  const calls = r.stdout.split("\n").filter((line) => line.includes('"type":"tool_execution_start"')).length;
  return { exit: r.status, toolCalls: r.stdout.trim() === "" ? null : calls };
}

function runOne(task: Task, rep: number): Run {
  const base = { task: task.id, rep, toolCalls: null, agentExit: null };
  if (task.requires !== undefined && !fs.existsSync(path.join(ROOT, task.requires))) {
    return { ...base, status: "not-applicable", detail: `this ref has no ${task.requires}`, seconds: 0 };
  }
  if (!SELF_TEST && MODEL === "") return { ...base, status: "not-run", detail: "AB_MODEL is not set, so no agent ran", seconds: 0 };
  const dir = freshCopy();
  try {
    if (task.seed !== undefined) SEEDS[task.seed]?.(dir);
    const started = Date.now();
    const ran = SELF_TEST ? { exit: null, toolCalls: null } : agent(dir, task.prompt, path.join(OUT, `${task.id}-${String(rep)}.transcript.txt`));
    const seconds = Math.round((Date.now() - started) / 1000);
    const check = CHECKS[task.check];
    const verdict: Verdict = check ? check(dir) : { pass: false, detail: "no such check" };
    if (!SELF_TEST) fs.writeFileSync(path.join(OUT, `${task.id}-${String(rep)}.diff.txt`), `${git(dir, ["status", "--porcelain", "--untracked-files=all"]).out}\n\n${git(dir, ["diff"]).out}`);
    const status = verdict.pass ? "pass" : !SELF_TEST && ran.exit !== 0 ? "agent-error" : "fail";
    return { task: task.id, rep, status, detail: verdict.detail, seconds, toolCalls: ran.toolCalls, agentExit: ran.exit };
  } finally {
    dropCopy(dir);
  }
}

fs.mkdirSync(OUT, { recursive: true });
const tasks = loadTasks().filter((task) => ONLY === undefined || task.id === ONLY);
const runs: Run[] = [];
for (const task of tasks) {
  for (let rep = 1; rep <= (SELF_TEST ? 1 : REPS); rep++) {
    const run = runOne(task, rep);
    runs.push(run);
    console.log(`${task.id} #${String(rep)}: ${run.status} (${run.detail})`);
  }
}

if (SELF_TEST) {
  const vacuous = runs.filter((run) => run.status === "pass");
  for (const run of vacuous) console.error(`SELF-TEST FAIL: ${run.task} passes on an untouched copy, so it measures nothing`);
  console.log(`self-test: ${String(runs.filter((run) => run.status === "fail").length)} checks fail before any agent acts, ${String(runs.filter((run) => run.status === "not-applicable").length)} not applicable, ${String(vacuous.length)} vacuous`);
  fs.writeFileSync(path.join(OUT, "self-test.json"), `${JSON.stringify({ runs }, null, 2)}\n`);
  process.exit(vacuous.length > 0 ? 1 : 0);
}
fs.writeFileSync(path.join(OUT, "tasks.json"), `${JSON.stringify({ model: MODEL === "" ? null : MODEL, repetitions: REPS, taskMinutes: TIMEOUT_MS / 60_000, runs }, null, 2)}\n`);
