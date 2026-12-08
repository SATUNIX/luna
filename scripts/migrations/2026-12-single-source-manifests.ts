#!/usr/bin/env node
/**
 * One-off migration: move each module's facts into its own manifest.
 *
 * Run once, on the tree as it was before the single-source manifest (kept for the record and so the
 * change can be reproduced from `main`):
 *
 *   node scripts/migrations/2026-12-single-source-manifests.ts
 *
 * For every `extension.json` under packages/extensions/{src,third_party}:
 *   - `registers.tools` becomes a list of `{ name, risk[, decision] }`, the risk and decision copied
 *     from the tool's entry in the firewall's hand-kept table;
 *   - `shared` lists the shared helpers the module holds a copy of, from the hand-kept
 *     SHARED_COPIES table in gen-shared.ts (read from the copies on disk);
 *   - `tests` lists the test entry points named after the module;
 *   - `profiles` is removed: membership is read from the profile files, never written back.
 * It also writes `tool-firewall/policy-base.json`: the firewall's policy without the entries that
 * now come from manifests.
 *
 * Idempotent: a manifest already in the new form is left as it is.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8")) as unknown;

const policyFile = path.join(ROOT, "packages/extensions/src/tool-firewall/default-policy.json");
const baseFile = path.join(ROOT, "packages/extensions/src/tool-firewall/policy-base.json");
const policy = readJson(policyFile);
if (!isRecord(policy) || !isRecord(policy.tools)) throw new Error("default-policy.json has no tools table");
const policyTools = policy.tools;

/** Test files a module owns by name: `<id>-…-smoke.ts`, plus the prefixes that differ from the id. */
const TEST_PREFIX: Readonly<Record<string, readonly string[]>> = {
  "tool-firewall": ["tool-firewall", "firewall"],
  subagent: ["subagent", "workflow"],
  "session-helpers": ["session-commands", "profile-command", "profile-transaction", "compaction-state"],
  "control-center": ["control-center", "command-menu", "launch-screen"],
  "custom-footer": ["status-bar"],
  "memory-vault": ["memory-vault", "memory-recall"],
  "trigger-compact": ["trigger-compact"],
  "auto-commit-on-exit": ["auto-commit"],
  "kit-update": ["kit-update", "update-notice"],
  "human-console": ["human-console"],
  "autonomy-run": ["autonomy-command"],
  "remote-control": ["remote-control-extension"],
  "web-console": ["web-console-open"],
};
const testFiles = fs.readdirSync(path.join(ROOT, "tests")).filter((f) => /-smoke\.ts$/.test(f)).sort();
const scripts = ((): string => {
  const pkg = readJson(path.join(ROOT, "package.json"));
  return isRecord(pkg) && isRecord(pkg.scripts) ? Object.values(pkg.scripts).join("\n") : "";
})();

let changed = 0;
const owned = new Set<string>();
for (const avenue of ["src", "third_party"]) {
  const base = path.join(ROOT, "packages/extensions", avenue);
  for (const id of fs.readdirSync(base).sort()) {
    const file = path.join(base, id, "extension.json");
    if (!fs.existsSync(file)) continue;
    const manifest = readJson(file);
    if (!isRecord(manifest)) continue;
    const registers = isRecord(manifest.registers) ? manifest.registers : {};
    const tools = (Array.isArray(registers.tools) ? registers.tools : []).map((tool: unknown): unknown => {
      if (typeof tool !== "string") return tool;
      const entry = policyTools[tool];
      const risk = isRecord(entry) && typeof entry.risk_class === "string" ? entry.risk_class : "read_only";
      const decision = isRecord(entry) && entry.decision === "ask" ? { decision: "ask" } : {};
      owned.add(tool);
      return { name: tool, risk, ...decision };
    });
    for (const tool of tools) if (isRecord(tool) && typeof tool.name === "string") owned.add(tool.name);
    const sharedDir = path.join(base, id, "shared");
    const shared = fs.existsSync(sharedDir)
      ? fs.readdirSync(sharedDir).filter((f) => f.endsWith(".ts") && fs.readFileSync(path.join(sharedDir, f), "utf8").startsWith("// GENERATED from packages/core/shared/")).sort()
      : [];
    const prefixes = id.startsWith("_") ? [] : (TEST_PREFIX[id] ?? [id]);
    const tests = testFiles
      .filter((f) => prefixes.some((p) => f === `${p}-smoke.ts` || f.startsWith(`${p}-`)) && scripts.includes(`tests/${f}`))
      .map((f) => `tests/${f}`);
    const next: Json = {};
    for (const [key, value] of Object.entries(manifest)) {
      if (key === "profiles") continue;
      next[key] = key === "registers" ? { ...registers, tools } : value;
      if (key === "registers") {
        if (shared.length && manifest.shared === undefined) next.shared = shared;
        if (tests.length && manifest.tests === undefined) next.tests = tests;
      }
    }
    const text = `${JSON.stringify(next, null, 2)}\n`;
    if (text !== fs.readFileSync(file, "utf8")) {
      fs.writeFileSync(file, text);
      changed += 1;
    }
  }
}

if (!fs.existsSync(baseFile)) {
  const foreign = Object.fromEntries(Object.entries(policyTools).filter(([name]) => !owned.has(name)));
  fs.writeFileSync(baseFile, `${JSON.stringify({ ...policy, tools: foreign }, null, 2)}\n`);
  console.log(`wrote ${path.relative(ROOT, baseFile)} with ${String(Object.keys(foreign).length)} tool entries no module owns`);
}
console.log(`migrated ${String(changed)} manifest(s)`);
