#!/usr/bin/env node
/**
 * One-off migration: declare the buses each module provides and consumes.
 *
 * Run once, on the tree as it was after the protection-field migration (kept for the record and so
 * the change can be reproduced):
 *
 *   node scripts/migrations/2026-12-declared-buses.ts
 *
 * For every `extension.json` named below:
 *   - `provides` and `consumes` are written from the inventory in docs/upgrade/SPIKES.md (spike 6).
 *     A consumer whose code already tolerates a missing provider is optional, with the behaviour it
 *     already has (`?refuse`, `?hide` or `?open`), so no loadout that ran before gains a refusal;
 *   - `profileRequires: ["context-sieve"]` becomes a required consumer of the `context` bus, which
 *     `context-sieve` provides: one dependency mechanism instead of two;
 *   - a module that reaches a process-wide bus lists `bus.ts` under `shared` (the generated
 *     accessor) and `fs` under `runtime.nodeBuiltins` (the accessor imports it).
 *
 * Idempotent: a manifest already in the new form is left as it is.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);

interface Declared { provides?: string[]; consumes?: string[] }
const bus = (name: string, mode?: "refuse" | "hide" | "open"): string => `bus:${name}@1${mode === undefined ? "" : `?${mode}`}`;

const DECLARED: Readonly<Record<string, Declared>> = {
  effort: { provides: [bus("effort"), bus("protections")], consumes: [bus("input-owner", "open")] },
  "delegation-guard": { provides: [bus("delegation"), bus("protections")], consumes: [bus("effort", "refuse")] },
  "tool-firewall": { provides: [bus("security"), bus("unattended"), bus("protections")], consumes: [bus("effort", "hide"), bus("input-owner", "open"), bus("remote-mirror", "hide")] },
  "secret-guard": { provides: [bus("protections")] },
  "protected-paths": { provides: [bus("protections")] },
  "engagement-governance": { provides: [bus("protections")], consumes: [bus("input-owner", "open")] },
  "session-helpers": { provides: [bus("compaction")], consumes: [bus("remote-mirror", "hide")] },
  subagent: { provides: [bus("subagents"), bus("workflow-control"), bus("input-owner")], consumes: [bus("delegation", "refuse"), bus("effort", "refuse")] },
  "control-center": {
    provides: [bus("controls"), bus("input-owner")],
    consumes: [bus("effort", "hide"), bus("protections", "hide"), bus("delegation", "hide"), bus("compaction", "hide"), bus("unattended", "hide"), bus("subagents", "hide"), bus("security", "hide"), bus("remote-mirror", "hide")],
  },
  "custom-footer": { consumes: [bus("effort", "hide"), bus("security", "hide"), bus("unattended", "hide"), bus("compaction", "hide"), bus("subagents", "hide")] },
  "human-console": { provides: [bus("input-owner")], consumes: [bus("workflow-control", "refuse")] },
  "remote-control": { provides: [bus("remote-mirror")] },
  conductor: { consumes: [bus("delegation", "refuse"), bus("input-owner", "open")] },
  "verify-gate": { consumes: [bus("delegation", "refuse"), bus("effort", "hide")] },
  "dual-review": { consumes: [bus("delegation", "refuse"), bus("effort", "hide")] },
  orchestrator: { consumes: [bus("effort", "hide")] },
  "progress-guard": { consumes: [bus("effort", "hide")] },
  "recovery-orchestrator": { consumes: [bus("effort", "hide")] },
  "context-sieve": { provides: [bus("context")] },
};

/** A bus carried by a file needs no accessor: only these reach process state. */
const usesAccessor = (declared: Declared): boolean => [...(declared.provides ?? []), ...(declared.consumes ?? [])].some((entry) => !entry.startsWith("bus:context@"));

let changed = 0;
for (const avenue of ["src", "third_party"]) {
  const root = path.join(ROOT, "packages/extensions", avenue);
  for (const name of fs.readdirSync(root).sort()) {
    const file = path.join(root, name, "extension.json");
    if (!fs.existsSync(file)) continue;
    const manifest: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!isRecord(manifest)) continue;
    const before = JSON.stringify(manifest);

    const declared: Declared = { provides: [...(DECLARED[name]?.provides ?? [])], consumes: [...(DECLARED[name]?.consumes ?? [])] };
    const requires: unknown[] = Array.isArray(manifest.profileRequires) ? manifest.profileRequires : [];
    const alreadyConsumesContext = Array.isArray(manifest.consumes) && manifest.consumes.includes(bus("context"));
    if (requires.includes("context-sieve") || alreadyConsumesContext) declared.consumes?.push(bus("context"));
    if (requires.some((entry) => entry !== "context-sieve")) throw new Error(`${name}: profileRequires names something other than context-sieve; map it to a bus first`);

    const out: Json = {};
    for (const [key, value] of Object.entries(manifest)) {
      if (key === "profileRequires" || key === "provides" || key === "consumes") continue;
      if (key === "shared" && usesAccessor(declared)) {
        const listed: unknown[] = Array.isArray(value) ? value : [];
        out.shared = [...new Set([...listed.filter((entry) => typeof entry === "string"), "bus.ts"])].sort();
        continue;
      }
      if (key === "runtime" && usesAccessor(declared) && isRecord(value)) {
        const builtins: unknown[] = Array.isArray(value.nodeBuiltins) ? value.nodeBuiltins : [];
        const hasFs = builtins.some((b) => b === "fs" || b === "node:fs");
        out.runtime = { ...value, nodeBuiltins: hasFs ? builtins : [...builtins, builtins.some((b) => typeof b === "string" && b.startsWith("node:")) ? "node:fs" : "fs"].sort() };
        continue;
      }
      out[key] = value;
      // The bus declarations follow what the module registers; `shared` follows them.
      if (key === "registers") {
        if ((declared.provides?.length ?? 0) > 0) out.provides = declared.provides;
        if ((declared.consumes?.length ?? 0) > 0) out.consumes = declared.consumes;
        if (manifest.shared === undefined && usesAccessor(declared)) out.shared = ["bus.ts"];
      }
    }
    if (JSON.stringify(out) === before) continue;
    fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
    changed++;
  }
}
console.log(`migrated ${changed} manifest(s)`);
