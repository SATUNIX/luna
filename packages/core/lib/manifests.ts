/**
 * The module manifests (`extension.json`), read once and in one way.
 *
 * A module's manifest is the single source of its facts: the tools it registers and their
 * firewall risk, the shared helpers it carries a copy of, its test entry points. Everything that
 * used to restate those facts elsewhere (the firewall's tool table, the shared-copy list, the
 * change-to-check map, the catalogues) is generated from what this file returns, by
 * `packages/core/generate.ts`. Nothing is written back into a manifest.
 */
import fs from "node:fs";
import path from "node:path";
import { isRecord, parseJson } from "./guard.ts";
import { FIRST_PARTY_DIR, PROFILES_DIR, THIRD_PARTY_DIR, WORKSPACE_ROOT } from "./paths.ts";

/** The firewall risk classes a tool may declare (the `risk_class` values the shipped policy uses). */
export const TOOL_RISKS = [
  "read_only", "network_read", "task_state", "memory_write", "skill_write", "branch_write", "file_write",
  "delegation", "verdict", "human_interaction", "tool_discovery", "process_control", "code_exec", "shell",
] as const;
export type ToolRisk = (typeof TOOL_RISKS)[number];

/** How the firewall treats a declared tool: `allow` (content still analysed) or `ask` (always a human). */
export type ToolDecision = "allow" | "ask";

export interface DeclaredTool {
  name: string;
  risk: string;
  decision: ToolDecision;
  /** Set when this name is a deprecated alias of another tool the same module declares. */
  aliasOf?: string;
}

export interface Module {
  /** The stable id: the directory name and the manifest's `name`. */
  id: string;
  avenue: "first-party" | "third-party";
  /** Absolute directory. */
  dir: string;
  /** Repository-relative directory, posix. */
  rel: string;
  manifest: Record<string, unknown>;
  tools: DeclaredTool[];
  commands: string[];
  /** File names under packages/core/shared/ this module carries a generated copy of. */
  shared: string[];
  /** Repository-relative test entry points this module owns. */
  tests: string[];
  /** The safety rules this module is under (`protection` in the manifest); empty for most modules. */
  protection: ProtectionFlag[];
  /** The buses this module offers and uses (`bus:<name>@<version>[?mode]`), as the manifest states them. */
  provides: string[];
  consumes: string[];
}

/** The independent safety rules a module may be under (docs/adr/0004-protection-field.md). */
export const PROTECTION_FLAGS = ["locked", "every-install", "child"] as const;
export type ProtectionFlag = (typeof PROTECTION_FLAGS)[number];

/** The protection flags a manifest declares; unknown values are dropped (the schema rejects them). */
export function declaredProtection(manifest: Record<string, unknown>): ProtectionFlag[] {
  const list: unknown[] = Array.isArray(manifest.protection) ? manifest.protection : [];
  return PROTECTION_FLAGS.filter((flag) => list.includes(flag));
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/** The tools a manifest declares. A bare name (the retired form) reads as an unclassified tool. */
export function declaredTools(manifest: Record<string, unknown>): DeclaredTool[] {
  const registers = isRecord(manifest.registers) ? manifest.registers : {};
  const list = Array.isArray(registers.tools) ? registers.tools : [];
  return list.flatMap((tool): DeclaredTool[] => {
    if (typeof tool === "string") return [{ name: tool, risk: "unknown", decision: "ask" }];
    if (!isRecord(tool) || typeof tool.name !== "string") return [];
    return [{ name: tool.name, risk: typeof tool.risk === "string" ? tool.risk : "unknown", decision: tool.decision === "ask" ? "ask" : "allow", ...(typeof tool.aliasOf === "string" ? { aliasOf: tool.aliasOf } : {}) }];
  });
}

/** Every module under the two in-repo avenues, sorted by id. `_template` and other `_` names are skipped. */
export function loadModules(roots: readonly { dir: string; avenue: Module["avenue"] }[] = [
  { dir: FIRST_PARTY_DIR, avenue: "first-party" },
  { dir: THIRD_PARTY_DIR, avenue: "third-party" },
]): Module[] {
  const out: Module[] = [];
  for (const { dir: root, avenue } of roots) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root)) {
      if (name.startsWith("_") || name.startsWith(".")) continue;
      const file = path.join(root, name, "extension.json");
      if (!fs.existsSync(file)) continue;
      let manifest: unknown;
      try {
        manifest = parseJson(fs.readFileSync(file, "utf8"));
      } catch (error) {
        throw new Error(`invalid JSON in ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
      if (!isRecord(manifest)) continue;
      const registers = isRecord(manifest.registers) ? manifest.registers : {};
      const dir = path.join(root, name);
      out.push({
        id: typeof manifest.name === "string" ? manifest.name : name,
        avenue,
        dir,
        rel: path.relative(WORKSPACE_ROOT, dir).split(path.sep).join("/"),
        manifest,
        tools: declaredTools(manifest),
        commands: strings(registers.commands).map((c) => c.replace(/^\//, "")),
        shared: strings(manifest.shared),
        tests: strings(manifest.tests),
        protection: declaredProtection(manifest),
        provides: strings(manifest.provides),
        consumes: strings(manifest.consumes),
      });
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Which shipped profiles load each name, from the profile files' own `include` lists (the one place
 * a module is added to a profile). `resolveInclude` turns a profile name into its resolved list.
 */
export function profileMembership(resolveInclude: (profile: string) => readonly string[], profilesDir: string = PROFILES_DIR): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const profiles = fs.readdirSync(profilesDir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  for (const profile of profiles) {
    for (const name of resolveInclude(profile)) {
      const members = out.get(name) ?? [];
      if (!members.includes(profile)) members.push(profile);
      out.set(name, members);
    }
  }
  return out;
}
