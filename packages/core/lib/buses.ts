/**
 * Buses: the declared interfaces between modules (docs/adr/0003-bus-declarations.md).
 *
 * A bus is shared process state, or a shared file, that one module offers and others use. The table
 * of buses is `packages/core/buses.json`; a module declares what it offers and uses in its
 * manifest:
 *
 *   "provides": ["bus:effort@1"],
 *   "consumes": ["bus:effort@1", "bus:delegation@1?refuse", "bus:security@1?hide"]
 *
 * A consumer with no suffix requires its provider. A suffix makes it optional and says what the
 * consumer does when the provider is absent: `refuse` (the operation fails closed), `hide` (the
 * feature that reads the bus is silently absent) or `open` (it proceeds as if the bus imposes no
 * restriction; legal only on a bus whose row sets `allowOpen`).
 *
 * This file checks the declarations and a loadout (the set of modules a session loads). It is read
 * by verify, the profile check, the installer and `luna deps`; modules never read it. The same
 * rules, as text an operator can act on, are what a refusal prints.
 */
import fs from "node:fs";
import path from "node:path";
import { array, boolean, literal, number, object, optional, parseJsonAs, string, type Infer } from "./guard.ts";
import { CORE_DIR } from "./paths.ts";

export const BUSES_PATH = path.join(CORE_DIR, "buses.json");

const BusSchema = object({
  name: string({ minLength: 1 }),
  version: number(),
  carrier: literal("global", "ui", "file"),
  key: string({ minLength: 1 }),
  cardinality: literal("exclusive", "multi"),
  allowOpen: boolean(),
  summary: string({ minLength: 10 }),
});
const BusTableSchema = object({ $comment: optional(string()), version: number(), buses: array(BusSchema) });
export type Bus = Infer<typeof BusSchema>;

/** The bus table. An unknown table version is an error, never an empty table. */
export function loadBuses(file: string = BUSES_PATH): Bus[] {
  const table = parseJsonAs(BusTableSchema, fs.readFileSync(file, "utf8"), path.basename(file));
  if (table.version !== 1) throw new Error(`${file}: bus table version ${table.version} is not supported (this kit reads version 1)`);
  return table.buses;
}

export type AbsenceMode = "refuse" | "hide" | "open";
export interface BusRef {
  name: string;
  version: number;
  /** What an optional consumer does without a provider; undefined on a provider and on a required consumer. */
  whenAbsent?: AbsenceMode;
}

const NAME_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789-";
const isBusName = (text: string): boolean => text.length > 0 && text[0] !== "-" && !"0123456789".includes(text[0] ?? "") && text.split("").every((c) => NAME_CHARS.includes(c));
const isVersion = (text: string): boolean => text.length > 0 && text[0] !== "0" && text.split("").every((c) => "0123456789".includes(c));

/** Parse `bus:<name>@<version>[?refuse|hide|open]`; null when the text is not in that form. */
export function parseBusRef(text: string): BusRef | null {
  if (!text.startsWith("bus:")) return null;
  const [head, mode, ...extra] = text.slice(4).split("?");
  if (head === undefined || extra.length > 0) return null;
  const [name, version, ...more] = head.split("@");
  if (name === undefined || version === undefined || more.length > 0 || !isBusName(name) || !isVersion(version)) return null;
  if (mode === undefined) return { name, version: Number(version) };
  if (mode !== "refuse" && mode !== "hide" && mode !== "open") return null;
  return { name, version: Number(version), whenAbsent: mode };
}

/** What the bus checks need of a module: its id and the two declaration lists. */
export interface BusModule {
  readonly id: string;
  readonly provides: readonly string[];
  readonly consumes: readonly string[];
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** The bus declarations of a manifest. */
export function busModule(id: string, manifest: Readonly<Record<string, unknown>>): BusModule {
  return { id, provides: strings(manifest.provides), consumes: strings(manifest.consumes) };
}

const fixFor = (id: string): string => `packages/extensions/*/${id}/extension.json`;

/**
 * Problems with one module's declarations taken alone: a malformed entry, a bus or version the
 * table does not have, a provider with an absence suffix, `open` where the table forbids it, or
 * the same bus declared twice in one list.
 */
export function declarationProblems(module: BusModule, buses: readonly Bus[] = loadBuses()): string[] {
  const problems: string[] = [];
  const known = new Map(buses.map((bus) => [bus.name, bus]));
  for (const [list, entries] of [["provides", module.provides], ["consumes", module.consumes]] as const) {
    const seen = new Set<string>();
    for (const entry of entries) {
      const ref = parseBusRef(entry);
      if (ref === null) {
        problems.push(`${module.id}: ${list} entry "${entry}" is not in the form bus:<name>@<version>${list === "consumes" ? "[?refuse|hide|open]" : ""}`);
        continue;
      }
      const bus = known.get(ref.name);
      if (bus === undefined) {
        problems.push(`${module.id}: ${list} names the bus "${ref.name}", which is not in packages/core/buses.json (known: ${[...known.keys()].join(", ")})`);
        continue;
      }
      if (bus.version !== ref.version) problems.push(`${module.id}: ${list} names bus:${ref.name}@${ref.version}, but the bus is at version ${bus.version}; change the entry in ${fixFor(module.id)} once the module speaks version ${bus.version}`);
      if (list === "provides" && ref.whenAbsent !== undefined) problems.push(`${module.id}: provides entry "${entry}" carries an absence suffix; only a consumer says what it does without a provider`);
      if (ref.whenAbsent === "open" && !bus.allowOpen) problems.push(`${module.id}: consumes "${entry}", but bus "${ref.name}" does not allow a consumer to proceed without it; use ?refuse or ?hide, or drop the suffix to require the provider`);
      if (seen.has(ref.name)) problems.push(`${module.id}: ${list} names bus "${ref.name}" twice`);
      seen.add(ref.name);
    }
  }
  return problems;
}

/**
 * Problems with a loadout: a required consumer with no provider loaded, or an exclusive bus with
 * two providers loaded. Each message names the modules and the change that fixes it. Declarations
 * that are themselves malformed are reported by `declarationProblems`, not here.
 */
export function loadoutProblems(loaded: readonly BusModule[], all: readonly BusModule[] = loaded, buses: readonly Bus[] = loadBuses()): string[] {
  const problems: string[] = [];
  const cardinality = new Map(buses.map((bus) => [bus.name, bus.cardinality]));
  const providersOf = (modules: readonly BusModule[], name: string): string[] =>
    modules.filter((m) => m.provides.some((entry) => parseBusRef(entry)?.name === name)).map((m) => m.id).sort();
  const names = new Set<string>();
  for (const module of loaded) {
    for (const entry of [...module.provides, ...module.consumes]) {
      const ref = parseBusRef(entry);
      if (ref !== null && cardinality.has(ref.name)) names.add(ref.name);
    }
  }
  for (const name of [...names].sort()) {
    const providers = providersOf(loaded, name);
    if (cardinality.get(name) === "exclusive" && providers.length > 1) {
      problems.push(`bus "${name}" takes one provider but ${providers.join(" and ")} are both loaded; remove all but one of them from the loadout`);
    }
    if (providers.length > 0) continue;
    const requiring = loaded.filter((m) => m.consumes.some((entry) => {
      const ref = parseBusRef(entry);
      return ref !== null && ref.name === name && ref.whenAbsent === undefined;
    })).map((m) => m.id).sort();
    if (requiring.length === 0) continue;
    const available = providersOf(all, name);
    const fix = available.length > 0 ? `add ${available.join(" or ")} to the loadout, or remove ${requiring.join(", ")}` : `remove ${requiring.join(", ")}: no module provides this bus`;
    problems.push(`${requiring.join(", ")} ${requiring.length === 1 ? "requires" : "require"} bus "${name}", which nothing in the loadout provides; ${fix}`);
  }
  return problems;
}

export interface BusUse {
  bus: Bus;
  providers: string[];
  /** Consumers with what each does when the provider is absent (`required` when it has no suffix). */
  consumers: { id: string; whenAbsent: AbsenceMode | "required" }[];
}

/** Who provides and who consumes each bus, across `modules`; buses nobody declares are included, empty. */
export function busMap(modules: readonly BusModule[], buses: readonly Bus[] = loadBuses()): BusUse[] {
  return buses.map((bus) => ({
    bus,
    providers: modules.filter((m) => m.provides.some((entry) => parseBusRef(entry)?.name === bus.name)).map((m) => m.id).sort(),
    consumers: modules.flatMap((m) => m.consumes.flatMap((entry) => {
      const ref = parseBusRef(entry);
      return ref !== null && ref.name === bus.name ? [{ id: m.id, whenAbsent: ref.whenAbsent ?? ("required" as const) }] : [];
    })).sort((a, b) => a.id.localeCompare(b.id)),
  }));
}

// --- what the source does, against what the manifest says ------------------------------------------

/** What the source check needs of a module: where its files are and which shared copies it carries. */
export interface BusSourceModule extends BusModule {
  readonly dir: string;
  readonly shared: readonly string[];
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    // `shared/` holds generated copies: the accessor itself lives there and is checked at its source.
    if (entry.isDirectory()) {
      if (entry.name !== "shared") out.push(...sourceFiles(full));
    } else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out.sort();
}

/** The code of a file: comment lines dropped, so prose that mentions a key is not an access. */
function codeLines(text: string): string[] {
  return text.split("\n").filter((line) => {
    const start = line.trimStart();
    return !(start.startsWith("//") || start.startsWith("*") || start.startsWith("/*"));
  });
}

/** The first double-quoted string that follows each occurrence of `call` in `line`. */
function quotedArguments(line: string, call: string): string[] {
  const out: string[] = [];
  let at = line.indexOf(call);
  while (at !== -1) {
    const rest = line.slice(at + call.length);
    if (rest.startsWith('"')) {
      const end = rest.indexOf('"', 1);
      if (end > 0) out.push(rest.slice(1, end));
    }
    at = line.indexOf(call, at + call.length);
  }
  return out;
}

/** The calls through which a module names a bus: the accessor's two functions, and a local `registry(name)` wrapper around `readBus`. */
const ACCESS_CALLS = ["busKey(", "readBus(", "registry("] as const;

/**
 * Problems between a module's source and its bus declarations: a registry key written out instead
 * of taken from the accessor, a bus the code names but the manifest does not declare, and a
 * process-wide bus the manifest declares but the code never names. A bus named only through a
 * variable is not seen here; the run-time check in the accessor (PI_KIT_BUS_CHECK=1) covers that.
 */
export function sourceProblems(module: BusSourceModule, buses: readonly Bus[] = loadBuses()): string[] {
  const problems: string[] = [];
  const inProcess = buses.filter((bus) => bus.carrier !== "file");
  const declared = new Set([...module.provides, ...module.consumes].flatMap((entry) => parseBusRef(entry)?.name ?? []));
  const used = new Set<string>();
  // A shared helper the module lists is its code too: a bus the helper reaches is one the module
  // uses and must declare. The accessor itself names every bus and is not a use of any.
  const helpers = module.shared.filter((name) => name !== "bus.ts").map((name) => path.join(module.dir, "shared", name)).filter((file) => fs.existsSync(file));
  for (const file of [...sourceFiles(module.dir), ...helpers]) {
    const where = path.relative(module.dir, file).split(path.sep).join("/");
    for (const line of codeLines(fs.readFileSync(file, "utf8"))) {
      for (const bus of inProcess) {
        if (line.includes(`Symbol.for("${bus.key}")`)) problems.push(`${module.id}: ${where} writes out the key of bus "${bus.name}"; take it from the accessor instead: busKey("${bus.name}", "provide" | "consume") from ./shared/bus.ts`);
      }
      for (const call of ACCESS_CALLS) {
        for (const name of quotedArguments(line, call)) {
          if (!inProcess.some((bus) => bus.name === name)) continue;
          used.add(name);
          if (!declared.has(name)) problems.push(`${module.id}: ${where} uses bus "${name}" but the manifest does not declare it; add it to "provides" or "consumes" in ${fixFor(module.id)}`);
        }
      }
    }
  }
  for (const bus of inProcess) {
    if (declared.has(bus.name) && !used.has(bus.name)) problems.push(`${module.id}: the manifest declares bus "${bus.name}" but the code never uses it; remove the entry from ${fixFor(module.id)}`);
  }
  return problems;
}
