#!/usr/bin/env node
/**
 * One-off migration: one protection field, and no manifest field that drives nothing.
 *
 * Run once, on the tree as it was after the single-source manifest migration (kept for the record
 * and so the change can be reproduced):
 *
 *   node scripts/migrations/2026-12-protection-and-dead-fields.ts
 *
 * For every `extension.json` under packages/extensions/{src,third_party} (and `_template`):
 *   - `protection` is written from the three hand-kept lists it replaces: the modules an operator
 *     cannot switch off (`locked`), the modules every install loads (`every-install`), and the
 *     modules a child session must load when its parent has them (`child`, which was
 *     `childGovernance: true`);
 *   - `childGovernance` is removed;
 *   - fields nothing reads are removed: `tier`, `layer`, `platforms`, `pulls`, `provenance`,
 *     `enabledByDefault`, a null `homeRepo`, and every key of `runtime` except `nodeBuiltins`.
 * For the three shipped profiles that go without `secret-guard`, the recorded reason moves from
 * packages/core/lib/protection-coverage.ts into the profile's own file as `omits`.
 *
 * Idempotent: a manifest or profile already in the new form is left as it is.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8")) as unknown;

/** The lists as they stood, each in the file named. */
const LOCKED = ["tool-firewall", "secret-guard", "protected-paths"]; // MANDATORY_PROTECTIONS, packages/core/shared/user-profile.ts
const EVERY_INSTALL = ["tool-firewall", "protected-paths", "delegation-guard", "effort", "session-helpers"]; // requiredProfileExtensions, packages/core/distribution.json

const SECRET_GUARD_OPT_IN =
  "secret-guard blocks every write to a path containing 'secret' or 'credentials', which breaks ordinary work in this profile; " +
  "the tool firewall's classifier still treats credential-file reads as credential reads. Enable it with extensions.add in overrides.json.";
/** PROTECTION_EXEMPTIONS, packages/core/lib/protection-coverage.ts. */
const OMITS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  lite: { "secret-guard": SECRET_GUARD_OPT_IN },
  "self-improving": { "secret-guard": `${SECRET_GUARD_OPT_IN} Self-improvement cycles edit the kit itself, including secret-guard's own source.` },
  engagement: { "secret-guard": `${SECRET_GUARD_OPT_IN} engagement-governance enforces the same protected-path list (parity checked by packages/core/verify.ts).` },
};

const DEAD = ["tier", "layer", "platforms", "pulls", "provenance", "enabledByDefault", "childGovernance"];

let changed = 0;
for (const avenue of ["src", "third_party"]) {
  const root = path.join(ROOT, "packages/extensions", avenue);
  for (const name of fs.readdirSync(root).sort()) {
    const file = path.join(root, name, "extension.json");
    if (!fs.existsSync(file)) continue;
    const manifest = readJson(file);
    if (!isRecord(manifest)) continue;
    const before = JSON.stringify(manifest);

    const flags: string[] = [];
    if (LOCKED.includes(name)) flags.push("locked");
    if (EVERY_INSTALL.includes(name)) flags.push("every-install");
    if (manifest.childGovernance === true || (Array.isArray(manifest.protection) && manifest.protection.includes("child"))) flags.push("child");

    const out: Json = {};
    for (const [key, value] of Object.entries(manifest)) {
      if (DEAD.includes(key) || key === "protection") continue;
      if (key === "homeRepo" && value === null) continue;
      if (key === "runtime") {
        out.runtime = { nodeBuiltins: isRecord(value) && Array.isArray(value.nodeBuiltins) ? value.nodeBuiltins : [] };
        continue;
      }
      out[key] = value;
      // The protection flags sit straight after the category, where the old classification fields were.
      if (key === "category" && flags.length > 0) out.protection = flags;
    }
    if (JSON.stringify(out) === before) continue;
    fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
    changed++;
  }
}

// The profile files are laid out by hand, so the new key is inserted as text, before `include`.
for (const [profile, omits] of Object.entries(OMITS)) {
  const file = path.join(ROOT, "packages/kit/profiles", `${profile}.json`);
  const text = fs.readFileSync(file, "utf8");
  const def = readJson(file);
  if (!isRecord(def) || def.omits !== undefined) continue;
  const anchor = '\n  "include": [';
  if (!text.includes(anchor)) throw new Error(`${file}: no include list to insert before`);
  fs.writeFileSync(file, text.replace(anchor, `\n  "omits": ${JSON.stringify(omits)},${anchor}`));
  changed++;
}

console.log(`migrated ${changed} file(s)`);
