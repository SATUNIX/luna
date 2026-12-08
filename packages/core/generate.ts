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
 *   protection lists      packages/core/shared/protections.ts, from every manifest `protection`
 *                         (modules then carry it as a shared copy)
 *   bus accessor table    the marked block in packages/core/shared/bus.ts, from
 *                         packages/core/buses.json
 *   module READMEs        the marked "Interface" block of <module>/README.md, from its manifest
 *                         (a module without a README gets one: its summary and the block)
 *   inherited profiles    packages/kit/profiles/<name>.json for every authored
 *                         packages/kit/profile-sources/<name>.json (a profile that extends
 *                         another: its module list is resolved and written flat, so the
 *                         installed file is what it always was)
 *
 *   node packages/core/generate.ts           write what differs
 *   node packages/core/generate.ts --check   exit 1 when anything differs, change nothing
 */
import fs from "node:fs";
import path from "node:path";
import { loadBuses, parseBusRef } from "./lib/buses.ts";
import { isRecord, parseJson } from "./lib/guard.ts";
import { loadModules, TOOL_RISKS, type Module } from "./lib/manifests.ts";
import { FIRST_PARTY_DIR, POLICIES_DIR, PROFILES_DIR, WORKSPACE_ROOT } from "./lib/paths.ts";
import { scriptTargets } from "./lib/wiring.ts";
import { resolveInclude, type Placement } from "./shared/loadout.ts";

const POLICY_BASE = path.join(FIRST_PARTY_DIR, "tool-firewall", "policy-base.json");
const POLICY_OUT = path.join(FIRST_PARTY_DIR, "tool-firewall", "default-policy.json");
const POLICY_MIRROR = path.join(POLICIES_DIR, "default.json");
const PACKAGE_JSON = path.join(WORKSPACE_ROOT, "package.json");
const PROTECTIONS_OUT = path.join(WORKSPACE_ROOT, "packages", "core", "shared", "protections.ts");
const BUS_ACCESSOR = path.join(WORKSPACE_ROOT, "packages", "core", "shared", "bus.ts");
const PROFILE_SOURCES = path.join(WORKSPACE_ROOT, "packages", "kit", "profile-sources");
const BUS_BLOCK_BEGIN = "// BEGIN GENERATED BUSES\n";
const BUS_BLOCK_END = "// END GENERATED BUSES\n";

const rel = (file: string): string => path.relative(WORKSPACE_ROOT, file).split(path.sep).join("/");

/**
 * Problems with the tools the manifests declare: an unknown risk, a name already pinned in the
 * base, an alias that does not match its target, or one name owned by two modules. pi keeps the
 * first tool registered under a name and drops the second silently, so a shared name is allowed
 * only when all but one module declare it as a deprecated alias (`aliasOf`), which that module
 * registers only if nobody owns the name (docs/adr/0006-memory-interface.md).
 */
export function declaredToolProblems(modules: readonly Module[] = loadModules(), baseTools: Readonly<Record<string, unknown>> = policyBase().tools): string[] {
  const problems: string[] = [];
  const owners = new Map<string, string[]>();
  for (const module of modules) {
    for (const tool of module.tools) {
      if (!TOOL_RISKS.some((risk) => risk === tool.risk)) problems.push(`${module.id}: tool "${tool.name}" declares the risk "${tool.risk}"; known risks: ${TOOL_RISKS.join(", ")}`);
      if (tool.aliasOf === undefined) owners.set(tool.name, [...(owners.get(tool.name) ?? []), module.id]);
      else {
        const target = module.tools.find((other) => other.name === tool.aliasOf && other.aliasOf === undefined);
        if (target === undefined) problems.push(`${module.id}: tool "${tool.name}" is an alias of "${tool.aliasOf}", which the module does not declare`);
        else if (target.risk !== tool.risk || target.decision !== tool.decision) problems.push(`${module.id}: alias "${tool.name}" must carry the same risk and decision as "${tool.aliasOf}"`);
      }
      if (Object.hasOwn(baseTools, tool.name)) problems.push(`${module.id}: tool "${tool.name}" is also pinned in ${rel(POLICY_BASE)}; a module's tool is declared in its manifest only`);
    }
  }
  for (const [name, ids] of owners) {
    if (ids.length > 1) problems.push(`tool "${name}" is declared by ${ids.join(" and ")}: pi would keep one and silently drop the other. Rename one, or declare it there as a deprecated alias ("aliasOf")`);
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
      // A name may appear twice only as an owner plus deprecated aliases (declaredToolProblems);
      // the entries must agree, and policyConflicts reports it when they do not.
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

/**
 * The order protected modules are listed in: their load order in the `balanced` profile, the order
 * every shipped profile is tested with; a protected module `balanced` does not load follows, by id.
 */
function protectedOrder(modules: readonly Module[]): Module[] {
  const balanced = parseJson(fs.readFileSync(path.join(PROFILES_DIR, "balanced.json"), "utf8"));
  const include: unknown[] = isRecord(balanced) && Array.isArray(balanced.include) ? balanced.include : [];
  const rank = (module: Module): number => {
    const at = include.indexOf(module.id);
    return at === -1 ? include.length : at;
  };
  return modules.filter((module) => module.protection.length > 0).sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
}

/** packages/core/shared/protections.ts: every protection list, from the manifests' `protection` flags. */
export function generatedProtections(modules: readonly Module[] = loadModules()): string {
  const ordered = protectedOrder(modules);
  const list = (flag: Module["protection"][number]): string => JSON.stringify(ordered.filter((m) => m.protection.includes(flag)).map((m) => m.id)).replaceAll(",", ", ");
  return `/**
 * The protection lists. GENERATED by packages/core/generate.ts from the \`protection\` field of every
 * module manifest: do not edit; change a manifest and run \`npm run catalog\`. A module that needs
 * these lists carries a copy of this file (\`shared\` in its manifest), because modules may not
 * import core. docs/adr/0004-protection-field.md states what each rule means.
 *
 * These are loader contracts that stop accidents. They are not a security boundary: code running
 * in the same process can bypass them.
 */

/** A user profile or override that removes one of these is refused. */
export const LOCKED: readonly string[] = ${list("locked")};

/** Every install loads these; a removal is ignored with a warning. */
export const EVERY_INSTALL: readonly string[] = ${list("every-install")};

/** A child session must load each of these that its parent has. */
export const CHILD: readonly string[] = ${list("child")};

/** What a profile built on nothing loads: every-install and locked modules, in load order. */
export const BLANK_INCLUDE: readonly string[] = ${JSON.stringify(ordered.filter((m) => m.protection.includes("every-install") || m.protection.includes("locked")).map((m) => m.id)).replaceAll(",", ", ")};
`;
}

/** packages/core/shared/bus.ts with its marked table rewritten from packages/core/buses.json. */
export function generatedBusAccessor(): string {
  const current = fs.readFileSync(BUS_ACCESSOR, "utf8");
  const begin = current.indexOf(BUS_BLOCK_BEGIN);
  const end = current.indexOf(BUS_BLOCK_END);
  if (begin === -1 || end === -1 || end < begin) throw new Error(`${rel(BUS_ACCESSOR)}: the generated block markers are missing`);
  const rows = loadBuses().filter((bus) => bus.carrier !== "file").map((bus) => `  ${JSON.stringify(bus.name)}: { key: ${JSON.stringify(bus.key)}, version: ${bus.version} },\n`);
  return `${current.slice(0, begin)}${BUS_BLOCK_BEGIN}const BUSES = {\n${rows.join("")}} as const;\n${current.slice(end)}`;
}

export interface Generated { file: string; text: string }

const strings = (value: unknown): string[] | null => (Array.isArray(value) && value.every((entry) => typeof entry === "string") ? value : null);

/** The `include.place` of an authored profile, or null when it is not a list of `{ after, ids }`. */
function placements(value: unknown): Placement[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const out: Placement[] = [];
  for (const entry of value) {
    const ids = isRecord(entry) ? strings(entry.ids) : null;
    if (!isRecord(entry) || typeof entry.after !== "string" || ids === null) return null;
    out.push({ after: entry.after, ids });
  }
  return out;
}

/**
 * The flat profile files the authored sources produce (docs/adr/0008-profile-inheritance.md).
 * A source extends one profile that extends nothing, inherits only its module list, and states its
 * own `securityLevel` and `firewall`. The flat file keeps `extends`, which is how `/loadout` and a
 * reader of the installed file know where the list came from.
 */
export function generatedProfiles(sourcesDir: string = PROFILE_SOURCES, profilesDir: string = PROFILES_DIR): { files: Generated[]; problems: string[] } {
  const files: Generated[] = [];
  const problems: string[] = [];
  const sources = fs.existsSync(sourcesDir) ? fs.readdirSync(sourcesDir).filter((file) => file.endsWith(".json")).sort() : [];
  const sourceNames = new Set(sources.map((file) => file.slice(0, -".json".length)));
  for (const file of sources) {
    const where = rel(path.join(sourcesDir, file));
    const name = file.slice(0, -".json".length);
    const fail = (problem: string): void => { problems.push(`${where}: ${problem}`); };
    let source: unknown;
    try {
      source = parseJson(fs.readFileSync(path.join(sourcesDir, file), "utf8"));
    } catch (error) {
      fail(`is not JSON (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    if (!isRecord(source) || typeof source.extends !== "string" || !isRecord(source.include)) {
      fail('must be an object with "extends" (a profile name) and "include" ({ "remove": [...], "place": [{ "after", "ids" }] })');
      continue;
    }
    if (source.name !== name) fail(`"name" must be "${name}", the file's name`);
    for (const key of ["securityLevel", "firewall"]) if (source[key] === undefined) fail(`must state its own "${key}"; only the module list is inherited`);
    const parentFile = path.join(profilesDir, `${source.extends}.json`);
    if (sourceNames.has(source.extends) || !fs.existsSync(parentFile)) {
      fail(`extends "${source.extends}", which ${sourceNames.has(source.extends) ? "itself extends a profile; inheritance is one level" : "is not a shipped profile"}`);
      continue;
    }
    const parent: unknown = parseJson(fs.readFileSync(parentFile, "utf8"));
    const parentInclude = isRecord(parent) ? strings(parent.include) : null;
    const remove = source.include.remove === undefined ? [] : strings(source.include.remove);
    const place = placements(source.include.place);
    if (parentInclude === null || remove === null || place === null) {
      fail(parentInclude === null ? `${rel(parentFile)} has no module list` : '"include.remove" must be a list of ids and "include.place" a list of { "after", "ids" }');
      continue;
    }
    const resolved = resolveInclude(parentInclude, { remove, place });
    for (const problem of resolved.problems) fail(problem);
    files.push({ file: path.join(profilesDir, file), text: `${JSON.stringify({ ...source, include: resolved.include }, null, 2)}\n` });
  }
  // A flat file that says it extends something is an output: without a source it can only drift.
  for (const file of fs.readdirSync(profilesDir).filter((entry) => entry.endsWith(".json"))) {
    const flat: unknown = parseJson(fs.readFileSync(path.join(profilesDir, file), "utf8"));
    if (isRecord(flat) && flat.extends !== undefined && !sourceNames.has(file.slice(0, -".json".length))) {
      problems.push(`${rel(path.join(profilesDir, file))}: states "extends" but has no source in ${rel(sourcesDir)}; author it there, or delete the key`);
    }
  }
  return { files, problems };
}

const README_OPEN = "<!-- generated:interface -->";
const README_CLOSE = "<!-- /generated:interface -->";

/** The interface block of a module's README: what its manifest declares, as one table. */
export function readmeInterface(module: Module): string {
  const text = (key: string): string => (typeof module.manifest[key] === "string" ? module.manifest[key] : "");
  const list = (key: string): string[] => strings(module.manifest[key]) ?? [];
  const code = (values: readonly string[]): string => (values.length === 0 ? "none" : values.map((value) => `\`${value}\``).join(", "));
  const bus = (entry: string): string => {
    const ref = parseBusRef(entry);
    if (!ref) return entry;
    return ref.whenAbsent === undefined ? `${ref.name} (required)` : `${ref.name} (when absent: ${ref.whenAbsent})`;
  };
  const rows: [string, string][] = [
    ["Status", text("status")],
    ["Category", text("category")],
    ["Tools", module.tools.length === 0 ? "none" : module.tools.map((tool) => `\`${tool.name}\` (${tool.aliasOf === undefined ? tool.risk : `deprecated alias of \`${tool.aliasOf}\``})`).join(", ")],
    ["Commands", code(module.commands.map((name) => `/${name}`))],
    ["Hooks", code(list("hooks"))],
    ["Provides", module.provides.length === 0 ? "none" : module.provides.map((entry) => parseBusRef(entry)?.name ?? entry).join(", ")],
    ["Consumes", module.consumes.length === 0 ? "none" : module.consumes.map(bus).join(", ")],
    ["Protection", module.protection.length === 0 ? "none" : module.protection.join(", ")],
    ["Environment", code(list("env"))],
    ["Tests", code(module.tests)],
  ];
  return [
    README_OPEN,
    "## Interface",
    "",
    "Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are",
    "described in `docs/system/icd/`.",
    "",
    "| | |",
    "|---|---|",
    ...rows.map(([name, value]) => `| ${name} | ${value} |`),
    README_CLOSE,
  ].join("\n");
}

/** Every module's README with its interface block current: the block is replaced, or added to a README that has none, or the README is created. */
export function generatedReadmes(modules: readonly Module[] = loadModules()): Generated[] {
  return modules.map((module) => {
    const file = path.join(module.dir, "README.md");
    const block = readmeInterface(module);
    const summary = typeof module.manifest.summary === "string" ? module.manifest.summary : "";
    const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : `# ${module.id}\n\n${summary}\n`;
    const open = existing.indexOf(README_OPEN);
    const close = existing.indexOf(README_CLOSE);
    const text = open >= 0 && close > open
      ? `${existing.slice(0, open)}${block}${existing.slice(close + README_CLOSE.length)}`
      : `${existing.trimEnd()}\n\n${block}\n`;
    return { file, text };
  });
}

/** Every generated file whose content differs from what is on disk now. */
export function pendingGeneration(): { pending: Generated[]; problems: string[] } {
  const modules = loadModules();
  const problems = [...declaredToolProblems(modules), ...policyConflicts(modules)];
  const policy = generatedPolicy(modules);
  const scripts = packageJsonWithTestScripts(modules);
  problems.push(...scripts.problems);
  const profiles = generatedProfiles();
  problems.push(...profiles.problems);
  const wanted: Generated[] = [
    ...profiles.files,
    { file: POLICY_OUT, text: policy },
    { file: POLICY_MIRROR, text: policy },
    { file: PROTECTIONS_OUT, text: generatedProtections(modules) },
    { file: BUS_ACCESSOR, text: generatedBusAccessor() },
    ...generatedReadmes(modules),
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
    if (check) console.error(`[generate] ${rel(file)} differs from what its sources generate (run npm run catalog)`);
    else fs.writeFileSync(file, text);
  }
  if (!check && pending.length > 0) console.log(`[generate] wrote ${pending.map((g) => rel(g.file)).join(", ")}`);
  process.exit(problems.length > 0 || (check && pending.length > 0) ? 1 : 0);
}
