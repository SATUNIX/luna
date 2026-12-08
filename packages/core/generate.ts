#!/usr/bin/env node
/**
 * Generate everything that restates a module's facts, from the module manifests.
 *
 * Data flows one way: `extension.json` (and, for membership, the profile files) are the sources;
 * the artefacts below are outputs and are never edited by hand. `npm run catalog` runs this, and
 * `npm run verify` fails when any output differs from a fresh generation.
 *
 *   firewall tool table   packages/extensions/src/tool-firewall/default-policy.json
 *                         = tool-firewall/policy-base.json (rules, defaults and the tools no
 *                           module owns: pi's own and the reviewed companions') + every
 *                           module's `registers.tools[{name, risk, decision}]`
 *   its mirror            packages/core/policies/default.json (byte-identical)
 *   shared helper copies  <module>/shared/<helper>.ts for every manifest `shared` entry
 *                         (packages/core/gen-shared.ts)
 *   test scripts          a `smoke:<name>` script in package.json for every manifest `tests`
 *                         entry no script runs yet
 *
 *   node packages/core/generate.ts           write what differs
 *   node packages/core/generate.ts --check   exit 1 when anything differs, change nothing
 */
import fs from "node:fs";
import path from "node:path";
import { isRecord, parseJson } from "./lib/guard.ts";
import { loadModules, TOOL_RISKS, type Module } from "./lib/manifests.ts";
import { FIRST_PARTY_DIR, POLICIES_DIR, WORKSPACE_ROOT } from "./lib/paths.ts";
import { scriptTargets } from "./lib/wiring.ts";

const POLICY_BASE = path.join(FIRST_PARTY_DIR, "tool-firewall", "policy-base.json");
const POLICY_OUT = path.join(FIRST_PARTY_DIR, "tool-firewall", "default-policy.json");
const POLICY_MIRROR = path.join(POLICIES_DIR, "default.json");
const PACKAGE_JSON = path.join(WORKSPACE_ROOT, "package.json");

const rel = (file: string): string => path.relative(WORKSPACE_ROOT, file).split(path.sep).join("/");

/** Problems with the tools the manifests declare: an unknown risk, or one name owned twice or already pinned in the base. */
export function declaredToolProblems(modules: readonly Module[] = loadModules(), baseTools: Readonly<Record<string, unknown>> = policyBase().tools): string[] {
  const problems: string[] = [];
  const owners = new Map<string, string[]>();
  for (const module of modules) {
    for (const tool of module.tools) {
      if (!TOOL_RISKS.some((risk) => risk === tool.risk)) problems.push(`${module.id}: tool "${tool.name}" declares the risk "${tool.risk}"; known risks: ${TOOL_RISKS.join(", ")}`);
      owners.set(tool.name, [...(owners.get(tool.name) ?? []), module.id]);
      if (Object.hasOwn(baseTools, tool.name)) problems.push(`${module.id}: tool "${tool.name}" is also pinned in ${rel(POLICY_BASE)}; a module's tool is declared in its manifest only`);
    }
  }
  return problems;
}

interface PolicyBase { tools: Record<string, unknown>; rest: Record<string, unknown> }

function policyBase(): PolicyBase {
  const base = parseJson(fs.readFileSync(POLICY_BASE, "utf8"));
  if (!isRecord(base) || !isRecord(base.tools)) throw new Error(`${rel(POLICY_BASE)}: expected an object with a tools table`);
  return { tools: base.tools, rest: base };
}

/** The shipped firewall policy: the base, then every module's declared tools in module order. */
export function generatedPolicy(modules: readonly Module[] = loadModules()): string {
  const { tools: baseTools, rest } = policyBase();
  const tools: Record<string, unknown> = { ...baseTools };
  for (const module of modules) {
    for (const tool of module.tools) {
      // Two modules may declare one name (interchangeable providers of one slot); the loadout check
      // refuses loading both. The entries must then agree, which declaredToolProblems cannot see
      // across modules, so the first is kept and a disagreement is reported by policyConflicts.
      if (!Object.hasOwn(tools, tool.name)) tools[tool.name] = { decision: tool.decision, risk_class: tool.risk };
    }
  }
  return `${JSON.stringify({ ...rest, tools }, null, 2)}\n`;
}

/** Tool names two modules declare with different risk or decision. */
export function policyConflicts(modules: readonly Module[] = loadModules()): string[] {
  const seen = new Map<string, { owner: string; key: string }>();
  const problems: string[] = [];
  for (const module of modules) {
    for (const tool of module.tools) {
      const key = `${tool.decision}/${tool.risk}`;
      const first = seen.get(tool.name);
      if (!first) seen.set(tool.name, { owner: module.id, key });
      else if (first.key !== key) problems.push(`tool "${tool.name}" is ${first.key} in ${first.owner} and ${key} in ${module.id}; one name has one firewall rating`);
    }
  }
  return problems;
}

/** `smoke:<name>` for a test file: its stem without the `-smoke` suffix. */
function scriptNameFor(testFile: string): string {
  return `smoke:${path.basename(testFile).replace(/\.ts$/, "").replace(/-smoke$/, "")}`;
}

/** package.json with a script added for every manifest test entry no script runs, or null when none is missing. */
export function packageJsonWithTestScripts(modules: readonly Module[] = loadModules(), text: string = fs.readFileSync(PACKAGE_JSON, "utf8")): { text: string | null; problems: string[] } {
  const pkg = parseJson(text);
  if (!isRecord(pkg) || !isRecord(pkg.scripts)) throw new Error("package.json has no scripts");
  const targets = scriptTargets(pkg.scripts);
  const problems: string[] = [];
  const add: Record<string, string> = {};
  for (const module of modules) {
    for (const test of module.tests) {
      if (!fs.existsSync(path.join(WORKSPACE_ROOT, test))) {
        problems.push(`${module.id}: test entry point ${test} does not exist`);
        continue;
      }
      if (targets.has(test)) continue;
      const name = scriptNameFor(test);
      if (Object.hasOwn(pkg.scripts, name)) problems.push(`${module.id}: ${test} needs the script "${name}", which already runs something else`);
      else add[name] = `node ${test}`;
    }
  }
  if (Object.keys(add).length === 0) return { text: null, problems };
  return { text: `${JSON.stringify({ ...pkg, scripts: { ...pkg.scripts, ...add } }, null, 2)}\n`, problems };
}

export interface Generated { file: string; text: string }

/** Every generated file whose content differs from what is on disk now. */
export function pendingGeneration(): { pending: Generated[]; problems: string[] } {
  const modules = loadModules();
  const problems = [...declaredToolProblems(modules), ...policyConflicts(modules)];
  const policy = generatedPolicy(modules);
  const scripts = packageJsonWithTestScripts(modules);
  problems.push(...scripts.problems);
  const wanted: Generated[] = [
    { file: POLICY_OUT, text: policy },
    { file: POLICY_MIRROR, text: policy },
    ...(scripts.text === null ? [] : [{ file: PACKAGE_JSON, text: scripts.text }]),
  ];
  const current = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);
  return { pending: wanted.filter((g) => current(g.file) !== g.text), problems };
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const check = process.argv.includes("--check");
  const { pending, problems } = pendingGeneration();
  for (const problem of problems) console.error(`[generate] ${problem}`);
  for (const { file, text } of pending) {
    if (check) console.error(`[generate] ${rel(file)} differs from what the manifests generate (run npm run catalog)`);
    else fs.writeFileSync(file, text);
  }
  if (!check && pending.length > 0) console.log(`[generate] wrote ${pending.map((g) => rel(g.file)).join(", ")}`);
  process.exit(problems.length > 0 || (check && pending.length > 0) ? 1 : 0);
}
