/**
 * `luna deps`: what a module offers other modules and what it needs from them.
 *
 *   luna deps                 every bus: who provides it, who consumes it
 *   luna deps <module>        one module: its buses, who is on the other end, the profiles it is in
 *   luna deps --check <profile>
 *                             whether a shipped profile's loadout is complete; exit 1 when it is not
 *
 * It reads the module manifests and packages/core/buses.json, the same data `npm run verify` and
 * the installer check (lib/buses.ts). It changes nothing.
 */
import fs from "node:fs";
import path from "node:path";
import { busMap, declarationProblems, loadBuses, loadoutProblems, parseBusRef, type Bus } from "./buses.ts";
import { isRecord, parseJson } from "./guard.ts";
import { loadModules, type Module } from "./manifests.ts";
import { PROFILES_DIR } from "./paths.ts";

const USAGE = "usage: luna deps [<module> | --check <profile>]";

function profileIncludes(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of fs.readdirSync(PROFILES_DIR).filter((f) => f.endsWith(".json")).sort()) {
    const def = parseJson(fs.readFileSync(path.join(PROFILES_DIR, file), "utf8"));
    const include: unknown[] = isRecord(def) && Array.isArray(def.include) ? def.include : [];
    out.set(path.basename(file, ".json"), include.filter((item): item is string => typeof item === "string"));
  }
  return out;
}

const list = (items: readonly string[]): string => (items.length > 0 ? items.join(", ") : "none");

function describeBus(bus: Bus): string {
  return `${bus.name}@${bus.version} (${bus.cardinality === "exclusive" ? "one provider" : "several providers"})`;
}

function allBuses(modules: readonly Module[], buses: readonly Bus[]): string[] {
  const lines: string[] = [];
  for (const use of busMap(modules, buses)) {
    lines.push(`${describeBus(use.bus)}: ${use.bus.summary}`);
    lines.push(`  provided by: ${list(use.providers)}`);
    lines.push(`  consumed by: ${list(use.consumers.map((c) => `${c.id} (${SHORT[c.whenAbsent] ?? c.whenAbsent})`))}`);
  }
  return lines;
}

const SHORT: Readonly<Record<string, string>> = { required: "required", refuse: "refuses without it", hide: "absent without it", open: "unrestricted without it" };

const ABSENT: Readonly<Record<string, string>> = {
  required: "required: a loadout without a provider is refused",
  refuse: "optional: without a provider the operation is refused",
  hide: "optional: without a provider the feature is absent",
  open: "optional: without a provider it proceeds unrestricted",
};

function oneModule(module: Module, modules: readonly Module[], buses: readonly Bus[]): string[] {
  const lines: string[] = [`${module.id} (${module.rel})`];
  const map = busMap(modules, buses);
  const others = (ids: readonly string[]): string => list(ids.filter((id) => id !== module.id));
  lines.push("provides:");
  if (module.provides.length === 0) lines.push("  nothing");
  for (const entry of module.provides) {
    const use = map.find((u) => u.bus.name === parseBusRef(entry)?.name);
    if (use) lines.push(`  ${describeBus(use.bus)}; consumed by: ${others(use.consumers.map((c) => c.id))}`);
  }
  lines.push("consumes:");
  if (module.consumes.length === 0) lines.push("  nothing");
  for (const entry of module.consumes) {
    const ref = parseBusRef(entry);
    const use = map.find((u) => u.bus.name === ref?.name);
    if (use) lines.push(`  ${describeBus(use.bus)}; ${ABSENT[ref?.whenAbsent ?? "required"] ?? ""}; provided by: ${others(use.providers)}`);
  }
  const profiles = [...profileIncludes()].filter(([, include]) => include.includes(module.id)).map(([name]) => name);
  lines.push(`in profiles: ${list(profiles)}`);
  for (const problem of declarationProblems(module, buses)) lines.push(`problem: ${problem}`);
  return lines;
}

/** Run `luna deps`; returns the process exit code. */
export function runDepsCli(argv: readonly string[], print: (line: string) => void = console.log): number {
  const buses = loadBuses();
  const modules = loadModules();
  const [first, second, ...rest] = argv;
  if (first === undefined) {
    for (const line of allBuses(modules, buses)) print(line);
    return 0;
  }
  if (first === "--help" || first === "-h") {
    print(USAGE);
    return 0;
  }
  if (first === "--check") {
    const include = second === undefined ? undefined : profileIncludes().get(second);
    if (include === undefined || rest.length > 0) {
      print(second === undefined ? USAGE : `luna deps: no shipped profile named "${second}" (profiles: ${list([...profileIncludes().keys()])})`);
      return 2;
    }
    const problems = loadoutProblems(modules.filter((m) => include.includes(m.id)), modules, buses);
    for (const problem of problems) print(`problem: ${problem}`);
    if (problems.length === 0) print(`${second}: every required bus has a provider, and no exclusive bus has two`);
    return problems.length === 0 ? 0 : 1;
  }
  const module = modules.find((m) => m.id === first);
  if (module === undefined || second !== undefined) {
    print(module === undefined ? `luna deps: no module named "${first}" (run \`luna deps\` to see every bus and who is on it)` : USAGE);
    return 2;
  }
  for (const line of oneModule(module, modules, buses)) print(line);
  return 0;
}
