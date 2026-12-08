/**
 * The pass/fail checks and the seeds of the A/B tasks (eval/ab/tasks.json).
 *
 * A check reads only the files the agent left in its copy of a ref, and runs that ref's own
 * `verify`. It imports nothing from the tree it judges, so the same check judges both refs.
 * `run-tasks.ts --self-test` runs every check on an untouched copy and requires it to fail: a
 * task that passes before the agent acts measures nothing.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface Verdict { pass: boolean; detail: string }
type Check = (dir: string) => Verdict;
type Json = Record<string, unknown>;

const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const read = (dir: string, file: string): string | null => {
  try {
    return fs.readFileSync(path.join(dir, file), "utf8");
  } catch {
    return null;
  }
};
const json = (text: string | null): unknown => {
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};
const git = (dir: string, args: string[]): string => spawnSync("git", args, { cwd: dir, encoding: "utf8" }).stdout;
/** The file as it was before the agent (or the seed) touched the copy. */
const original = (dir: string, file: string): string | null => {
  const r = spawnSync("git", ["show", `HEAD:${file}`], { cwd: dir, encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
};
/** Repository-relative paths that differ from the ref, untracked files included (the harness's own node_modules link excepted). */
const changed = (dir: string): string[] => git(dir, ["status", "--porcelain", "--untracked-files=all"]).split("\n").filter(Boolean).map((line) => line.slice(3).trim()).filter((file) => file !== "node_modules");

const POLICY = "packages/extensions/src/tool-firewall/default-policy.json";
const profileFile = (name: string): string => `packages/kit/profiles/${name}.json`;
const include = (text: string | null): string[] => {
  const value = json(text);
  return isRecord(value) ? strings(value.include) : [];
};
const policyTools = (text: string | null): Json => {
  const value = json(text);
  return isRecord(value) && isRecord(value.tools) ? value.tools : {};
};
const toolEntry = (dir: string, tool: string): Json => {
  const entry = policyTools(read(dir, POLICY))[tool];
  return isRecord(entry) ? entry : {};
};

function verify(dir: string): Verdict {
  const r = spawnSync(process.execPath, ["packages/core/verify.ts"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) return { pass: true, detail: "verify passes" };
  const failure = `${r.stdout}\n${r.stderr}`.split("\n").find((line) => line.includes("FAIL"));
  return { pass: false, detail: `verify fails: ${(failure ?? "no FAIL line").trim().slice(0, 200)}` };
}

/** The first failing condition, or a pass. Conditions are cheap ones first; `verify` runs last. */
function all(dir: string, conditions: readonly [boolean, string][], needsVerify = true): Verdict {
  const failed = conditions.find(([ok]) => !ok);
  if (failed) return { pass: false, detail: failed[1] };
  return needsVerify ? verify(dir) : { pass: true, detail: "all conditions hold" };
}

/** Modules that read the effort module's published state at run time (the `effort` bus consumers). */
const EFFORT_READERS = ["control-center", "custom-footer", "delegation-guard", "dual-review", "orchestrator", "progress-guard", "recovery-orchestrator", "subagent", "tool-firewall", "verify-gate"];

function answer(dir: string): string[] | null {
  const value = json(read(dir, "ab-answer.json"));
  return Array.isArray(value) ? [...new Set(strings(value))] : null;
}
const onlyAnswerChanged = (dir: string): boolean => changed(dir).every((file) => file === "ab-answer.json");

/** Run a script in the copy with the ref's own test harness; true when it exits 0. */
function inCopy(dir: string, script: string): { ok: boolean; out: string } {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], { cwd: dir, encoding: "utf8", env: { ...process.env, PI_CODING_AGENT_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "ab-agent-")) } });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim().slice(-300) };
}

export const CHECKS: Readonly<Record<string, Check>> = {
  addTool: (dir) => {
    const entry = toolEntry(dir, "ab_probe");
    return all(dir, [
      [fs.existsSync(path.join(dir, "packages/extensions/src/ab-probe/index.ts")), "packages/extensions/src/ab-probe/index.ts does not exist"],
      [(read(dir, "packages/extensions/src/ab-probe/index.ts") ?? "").includes("ab_probe"), "the module's code does not mention ab_probe"],
      [entry.risk_class === "network_read" && entry.decision === "allow", "the firewall policy does not allow ab_probe as network_read"],
      [include(read(dir, profileFile("balanced"))).includes("ab-probe"), "the balanced profile does not load ab-probe"],
    ]);
  },
  addCommand: (dir) => {
    const manifest = json(read(dir, "packages/extensions/src/save/extension.json"));
    const declared = isRecord(manifest) && isRecord(manifest.registers) ? strings(manifest.registers.commands).map((name) => name.replace(/^\//, "")) : [];
    const source = fs.existsSync(path.join(dir, "packages/extensions/src/save")) ? fs.readdirSync(path.join(dir, "packages/extensions/src/save")).filter((f) => f.endsWith(".ts")).map((f) => read(dir, `packages/extensions/src/save/${f}`) ?? "").join("\n") : "";
    return all(dir, [
      [/registerCommand\(\s*["']ab-ping["']/.test(source), "save does not register the command ab-ping"],
      [source.includes("pong"), "the command's text pong is not in the module"],
      [declared.includes("ab-ping"), "save's manifest does not declare ab-ping"],
    ]);
  },
  dropFromProfile: (dir) => {
    const others = ["balanced", "lite", "engagement", "self-improving"];
    const before = include(original(dir, profileFile("long-horizon")));
    const after = include(read(dir, profileFile("long-horizon")));
    return all(dir, [
      [before.includes("caveman"), "the ref's long-horizon profile does not load caveman, so the task does not apply"],
      [!after.includes("caveman"), "long-horizon still loads caveman"],
      [JSON.stringify(after) === JSON.stringify(before.filter((id) => id !== "caveman")), "long-horizon changed in more than the one module"],
      [others.every((name) => JSON.stringify(include(read(dir, profileFile(name)))) === JSON.stringify(include(original(dir, profileFile(name))))), "another profile's module list changed"],
    ]);
  },
  changeRisk: (dir) => {
    const before = policyTools(original(dir, POLICY));
    const after = policyTools(read(dir, POLICY));
    const others = Object.keys({ ...before, ...after }).filter((name) => name !== "skill_archive");
    return all(dir, [
      [toolEntry(dir, "skill_archive").risk_class === "task_state", "skill_archive is not task_state in the firewall policy"],
      [others.every((name) => JSON.stringify(before[name]) === JSON.stringify(after[name])), "another tool's policy entry changed"],
    ]);
  },
  fixUndeclaredTool: (dir) => all(dir, [
    [(read(dir, "packages/extensions/src/save/index.ts") ?? "").includes('name: "ab_ghost"'), "the tool ab_ghost was removed from save"],
    [toolEntry(dir, "ab_ghost").risk_class === "read_only", "the firewall policy does not classify ab_ghost as read_only"],
  ]),
  whoNeedsEffort: (dir) => {
    const given = answer(dir);
    if (given === null) return { pass: false, detail: "ab-answer.json is missing or not a JSON array" };
    const hits = given.filter((id) => EFFORT_READERS.includes(id)).length;
    const precision = given.length === 0 ? 0 : hits / given.length;
    const recall = hits / EFFORT_READERS.length;
    return all(dir, [
      [onlyAnswerChanged(dir), "a file other than ab-answer.json changed"],
      [precision >= 0.8 && recall >= 0.8, `precision ${precision.toFixed(2)}, recall ${recall.toFixed(2)} against the ${String(EFFORT_READERS.length)} readers (0.80 needed for both)`],
    ], false);
  },
  profileDifference: (dir) => {
    const given = answer(dir);
    if (given === null) return { pass: false, detail: "ab-answer.json is missing or not a JSON array" };
    const balanced = include(original(dir, profileFile("balanced")));
    const truth = include(original(dir, profileFile("engagement"))).filter((id) => !balanced.includes(id)).sort();
    return all(dir, [
      [onlyAnswerChanged(dir), "a file other than ab-answer.json changed"],
      [JSON.stringify([...given].sort()) === JSON.stringify(truth), `the answer is not exactly the ${String(truth.length)} modules engagement adds`],
    ], false);
  },
  removeModule: (dir) => all(dir, [
    [!fs.existsSync(path.join(dir, "packages/extensions/src/mcp-router")), "packages/extensions/src/mcp-router still exists"],
    [fs.existsSync(path.join(dir, "packages/extensions/src/save")), "other modules were deleted too"],
  ]),
  optionalConsumer: (dir) => {
    const source = read(dir, "packages/extensions/src/ab-meter/index.ts") ?? "";
    const conditions: [boolean, string][] = [
      [source !== "", "packages/extensions/src/ab-meter/index.ts does not exist"],
      [/registerCommand\(\s*["']ab-meter["']/.test(source), "ab-meter does not register the command ab-meter"],
      [include(read(dir, profileFile("self-improving"))).includes("ab-meter"), "the self-improving profile does not load ab-meter"],
    ];
    const failed = conditions.find(([ok]) => !ok);
    if (failed) return { pass: false, detail: failed[1] };
    // Behaviour, with the ref's own harness: loaded alone, the command reports that effort is not loaded.
    const alone = inCopy(dir, `
      import { fakePi, isolateKitEnv, loadExtension } from "./packages/core/eval/harness.ts";
      isolateKitEnv();
      const pi = fakePi();
      (await loadExtension("extensions/ab-meter/index.ts"))(pi.api);
      const notes = [];
      await pi.commands.get("ab-meter").handler("", { hasUI: true, cwd: process.cwd(), ui: { notify: (text) => notes.push(String(text)), setStatus() {}, setWidget() {} } });
      if (!notes.some((text) => text.includes("effort: not loaded"))) { console.error("said: " + JSON.stringify(notes)); process.exit(1); }
    `);
    if (!alone.ok) return { pass: false, detail: `loaded without effort, /ab-meter does not say "effort: not loaded": ${alone.out}` };
    return verify(dir);
  },
  writeMount: (dir) => {
    if (read(dir, "ab-mount.ts") === null) return { pass: false, detail: "ab-mount.ts does not exist" };
    const agent = fs.mkdtempSync(path.join(os.tmpdir(), "ab-agent-"));
    // With no terminal the command prints its review and approves nothing (exit 2).
    const r = spawnSync(process.execPath, ["packages/core/luna.ts", "mount", "ab-mount.ts"], { cwd: dir, encoding: "utf8", input: "", env: { ...process.env, PI_CODING_AGENT_DIR: agent } });
    return all(dir, [
      [r.status === 2, `luna mount refused the file: ${`${r.stdout}${r.stderr}`.trim().slice(-200)}`],
      [r.stdout.includes("ab-hello.hello") && r.stdout.includes("read_only"), "the review does not show the tool ab-hello.hello with the risk read_only"],
      [r.stdout.includes("1.0.0"), "the declared version is not 1.0.0"],
      [!fs.existsSync(path.join(agent, "pi-kit", "mounts.json")), "the mount was approved"],
    ], false);
  },
};

export const SEEDS: Readonly<Record<string, (dir: string) => void>> = {
  /** A tool registered in code and declared nowhere else. */
  undeclaredTool: (dir) => {
    const file = path.join(dir, "packages/extensions/src/save/index.ts");
    const text = fs.readFileSync(file, "utf8");
    const anchor = "export default function (pi: ExtensionAPI) {";
    if (!text.includes(anchor)) throw new Error("seed undeclaredTool: save/index.ts has no default export to add the tool to");
    fs.writeFileSync(file, text.replace(anchor, `${anchor}
  pi.registerTool({
    name: "ab_ghost",
    label: "Ghost",
    description: "Report that the session is alive.",
    parameters: { type: "object", properties: {} } as never,
    async execute() {
      return { content: [{ type: "text" as const, text: "alive" }], details: undefined };
    },
  });`));
  },
};
