#!/usr/bin/env node
/**
 * The conformance suite: what every module, every bus and every shipped loadout must do, checked
 * by loading the real code (`npm run conformance`; `npm run verify` runs it too).
 *
 * `verify` reads manifests and source text. This loads each module into a stand-in pi, alone and
 * in a clean process, and each shipped profile as a whole, and compares what happened with what
 * the manifests declare:
 *
 *   module   it loads and starts a session with no other module present (so every bus it
 *            consumes is absent), in a parent and in a child session, without throwing; the
 *            tools, commands and events it registers are the ones its manifest declares; it
 *            reaches no bus it does not declare (the accessor throws under PI_KIT_BUS_CHECK).
 *   bus      the one provider of an exclusive process-wide bus has published it once loaded and
 *            started; a module never publishes a bus it does not provide.
 *   loadout  every module of a shipped profile loads into one pi in profile order and starts;
 *            no tool or command is registered twice; every locked protection is in the
 *            protections registry.
 *
 * A module that cannot meet a rule is listed in EXEMPT with the reason, and an exemption that no
 * longer applies fails the run, so the list cannot rot.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fakePi, isolateKitEnv, loadExtension, ROOT } from "./eval/harness.ts";
import { loadBuses, parseBusRef } from "./lib/buses.ts";
import { isRecord, parseJson } from "./lib/guard.ts";
import { loadModules, type Module } from "./lib/manifests.ts";
import { listProfiles, loadProfileDef } from "./lib/profiles.ts";

/** What one load reported: the surface a module (or a profile) registered, or why it failed. */
interface Observed {
  tools: string[];
  commands: string[];
  events: string[];
  /** Tool or command names registered more than once in this load. */
  repeated: string[];
  /** The process-wide buses that held a value after the session started. */
  buses: string[];
  /** The names in the protections registry after the session started. */
  protections: string[];
  error?: string;
}

/**
 * Rules a module cannot meet, each with the reason. Key: `<module id>:<rule>`. Rules: `child`
 * (loads in a child session), `surface:<name>` (a declared name the module registers only under
 * a condition the stand-in pi does not meet).
 */
const EXEMPT: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["session_start", "agent_start", "agent_end", "message_end", "session_shutdown"].map((event) => [`herdr:surface:${event}`, "herdr registers its hooks only inside a herdr pane (HERDR_ENV, HERDR_PANE_ID and HERDR_SOCKET_PATH set)"])),
  "subagent:surface:StructuredOutput": "registered by the child-only extension subagent passes to a child run that has a result schema, never in the parent",
};

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();
const entryOf = (module: Module): string => `${module.avenue === "first-party" ? "extensions" : "vendor"}/${module.id}/index.ts`;

/** A session context with the members modules read at session start; nothing here reaches a real pi. */
function sessionContext(cwd: string): Record<string, unknown> {
  const quiet = (): undefined => undefined;
  return {
    cwd,
    hasUI: false,
    ui: { notify: quiet, setStatus: quiet, setWidget: quiet, setFooter: quiet, setTitle: quiet, setEditorText: quiet, confirm: async () => false, select: async () => undefined, input: async () => undefined, theme: { fg: (_colour: string, text: string) => text, bold: (text: string) => text } },
    sessionManager: { getEntries: () => [], getBranch: () => [], getSessionFile: () => undefined, getSessionId: () => "conformance", getLeafId: () => undefined, getHeader: () => undefined },
    modelRegistry: { find: quiet, getAll: () => [], getAvailable: () => [] },
    model: undefined,
    isIdle: () => true,
    abort: quiet,
    hasPendingMessages: () => false,
    getContextUsage: quiet,
    getSystemPrompt: () => "",
    shutdown: quiet,
    compact: quiet,
  };
}

/** Load `modules` in order into one stand-in pi, start a session, and report what was registered. */
async function observe(modules: readonly Module[], child: boolean): Promise<Observed> {
  isolateKitEnv();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-conformance-"));
  const cwd = path.join(home, "work");
  fs.mkdirSync(cwd, { recursive: true });
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.PI_CODING_AGENT_DIR = path.join(home, "agent");
  if (child) process.env.PI_KIT_INTERNAL_CHILD = "1";
  process.chdir(cwd);

  const pi = fakePi({ cwd });
  const events = new Set<string>();
  const tools: string[] = [];
  const commands: string[] = [];
  const handlers = new Map<string, ((event: unknown, ctx: unknown) => unknown)[]>();
  const api = {
    ...pi.api,
    on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => {
      events.add(name);
      handlers.set(name, [...(handlers.get(name) ?? []), handler]);
    },
    registerTool: (tool: { name: string }) => void tools.push(tool.name),
    registerCommand: (name: string) => void commands.push(name),
    getAllTools: () => tools.map((name) => ({ name })),
    getCommands: () => commands.map((name) => ({ name })),
  };
  const result: Observed = { tools: [], commands: [], events: [], repeated: [], buses: [], protections: [] };
  try {
    for (const module of modules) {
      const register = await loadExtension(entryOf(module));
      await register(api);
    }
    const ctx = sessionContext(cwd);
    for (const handler of handlers.get("session_start") ?? []) await handler({ type: "session_start", reason: "startup" }, ctx);
  } catch (error) {
    result.error = error instanceof Error ? (error.stack ?? error.message).split("\n").slice(0, 4).join(" | ") : String(error);
  }
  result.tools = sorted(tools);
  result.commands = sorted(commands);
  result.events = sorted(events);
  result.repeated = sorted([...tools, ...commands].filter((name, index, all) => all.indexOf(name) !== index));
  result.buses = loadBuses().filter((bus) => bus.carrier === "global" && Reflect.get(globalThis, Symbol.for(bus.key)) !== undefined).map((bus) => bus.name);
  const registry: unknown = Reflect.get(globalThis, Symbol.for("pi-kit.protections"));
  if (registry instanceof Set) result.protections = sorted([...registry].filter((name): name is string => typeof name === "string"));
  fs.rmSync(home, { recursive: true, force: true });
  return result;
}

/** Run this file again as a worker and read the one JSON line it prints. */
function worker(args: readonly string[]): Promise<Observed> {
  return new Promise((resolve) => {
    // Each worker transpiles into its own directory, so two never rewrite a module the other is importing.
    // The directory is under node_modules so the transpiled modules resolve the packages they import.
    const caches = path.join(ROOT, "node_modules", ".cache");
    fs.mkdirSync(caches, { recursive: true });
    const cache = fs.mkdtempSync(path.join(caches, "pi-kit-conformance-"));
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PI_EVAL_CACHE_DIR: cache }, windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString("utf8")));
    child.on("close", (code) => {
      fs.rmSync(cache, { recursive: true, force: true });
      const line = out.split("\n").find((text) => text.startsWith("CONFORMANCE "));
      const parsed: unknown = line ? parseJson(line.slice("CONFORMANCE ".length)) : undefined;
      if (isRecord(parsed)) {
        const text = typeof parsed.error === "string" ? { error: parsed.error } : {};
        resolve({ tools: strings(parsed.tools), commands: strings(parsed.commands), events: strings(parsed.events), repeated: strings(parsed.repeated), buses: strings(parsed.buses), protections: strings(parsed.protections), ...text });
        return;
      }
      resolve({ tools: [], commands: [], events: [], repeated: [], buses: [], protections: [], error: `the worker printed no result (exit ${String(code)}): ${err.trim().split("\n").slice(-3).join(" | ")}` });
    });
  });
}

/** Run `tasks` with at most `limit` at once, keeping their order. */
async function pooled<T>(tasks: readonly (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const index = next++;
      const task = tasks[index];
      if (task) results[index] = await task();
    }
  }));
  return results;
}

const difference = (a: readonly string[], b: readonly string[]): string[] => a.filter((name) => !b.includes(name));

/** The problems of one module against what it did alone, as a parent and as a child. */
export function moduleProblems(module: Module, parent: Observed, child: Observed, used: Set<string>): string[] {
  const problems: string[] = [];
  const exempt = (rule: string): boolean => {
    const key = `${module.id}:${rule}`;
    if (!(key in EXEMPT)) return false;
    used.add(key);
    return true;
  };
  if (parent.error !== undefined) return [`${module.id}: does not load and start alone, with every bus it consumes absent: ${parent.error}`];
  if (child.error !== undefined && !exempt("child")) problems.push(`${module.id}: does not load and start in a child session: ${child.error}`);
  const declared = { tools: module.tools.map((tool) => tool.name), commands: module.commands, events: strings(module.manifest.hooks) };
  for (const kind of ["tools", "commands", "events"] as const) {
    const label = kind === "events" ? "hooks" : `registers.${kind}`;
    const undeclared = difference(parent[kind], declared[kind]);
    if (undeclared.length > 0) problems.push(`${module.id}: registers ${kind} its manifest does not declare (${label}): ${undeclared.join(", ")}`);
    const missing = difference(declared[kind], parent[kind]).filter((name) => !exempt(`surface:${name}`));
    if (missing.length > 0) problems.push(`${module.id}: declares ${kind} it did not register when loaded alone (${label}): ${missing.join(", ")}. Register them, remove them from the manifest, or list the condition in EXEMPT (packages/core/conformance.ts)`);
  }
  if (parent.repeated.length > 0) problems.push(`${module.id}: registers a name twice: ${parent.repeated.join(", ")}`);
  const buses = loadBuses().filter((bus) => bus.carrier === "global");
  const provides = module.provides.flatMap((text) => parseBusRef(text)?.name ?? []);
  for (const bus of buses) {
    const published = parent.buses.includes(bus.name);
    // A bus several modules may provide can be published on first use; one with a single provider is there from the start.
    if (provides.includes(bus.name) && bus.cardinality === "exclusive" && !published) problems.push(`${module.id}: is the one provider of bus "${bus.name}" but had not published it after a session started`);
    if (!provides.includes(bus.name) && published) problems.push(`${module.id}: published bus "${bus.name}", which it does not provide`);
  }
  return problems;
}

/** The problems of one shipped profile loaded whole. */
export function loadoutProblems(profile: string, modules: readonly Module[], seen: Observed): string[] {
  if (seen.error !== undefined) return [`profile ${profile}: its modules do not load and start together in profile order: ${seen.error}`];
  const problems: string[] = [];
  if (seen.repeated.length > 0) problems.push(`profile ${profile}: registered twice: ${seen.repeated.join(", ")}`);
  for (const module of modules) {
    if (module.protection.includes("locked") && !seen.protections.includes(module.id)) problems.push(`profile ${profile}: the locked protection ${module.id} is not in the protections registry after a session started`);
  }
  return problems;
}

async function main(): Promise<void> {
  const modules = loadModules();
  const byId = new Map(modules.map((module) => [module.id, module]));
  const [mode, name, flag] = process.argv.slice(2);
  if (mode === "--module" || mode === "--profile") {
    const picked = mode === "--module" ? modules.filter((module) => module.id === name) : strings(loadProfileDef(name ?? "").include).flatMap((id) => byId.get(id) ?? []);
    const seen = await observe(picked, flag === "child");
    console.log(`CONFORMANCE ${JSON.stringify(seen)}`);
    process.exit(0);
  }

  const jobs = Math.max(2, Math.min(8, os.availableParallelism()));
  const used = new Set<string>();
  const problems: string[] = [];
  const perModule = await pooled(modules.map((module) => async () => ({ module, parent: await worker(["--module", module.id]), child: await worker(["--module", module.id, "child"]) })), jobs);
  for (const { module, parent, child } of perModule) problems.push(...moduleProblems(module, parent, child, used));
  const profiles = listProfiles();
  const perProfile = await pooled(profiles.map((profile) => async () => ({ profile, seen: await worker(["--profile", profile]) })), jobs);
  for (const { profile, seen } of perProfile) problems.push(...loadoutProblems(profile, strings(loadProfileDef(profile).include).flatMap((id) => byId.get(id) ?? []), seen));
  for (const key of Object.keys(EXEMPT)) if (!used.has(key)) problems.push(`the exemption "${key}" no longer applies; remove it from EXEMPT (packages/core/conformance.ts)`);

  for (const problem of problems) console.error(`  FAIL: ${problem}`);
  if (problems.length > 0) {
    console.error(`[conformance] FAILED with ${String(problems.length)} problem(s)`);
    process.exit(1);
  }
  console.log(`[conformance] OK: ${String(modules.length)} modules alone (parent and child), ${String(loadBuses().filter((bus) => bus.carrier === "global").length)} process-wide buses, ${String(profiles.length)} profiles whole`);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
