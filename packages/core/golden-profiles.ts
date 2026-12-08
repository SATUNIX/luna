#!/usr/bin/env node
/**
 * Golden profile snapshot: what every shipped profile resolves to.
 *
 * For each shipped profile this records the include list in load order, how each name resolves,
 * the extension patterns and skill and prompt filters the installer writes into pi's
 * settings.json, the gate (firewall mode and policy, security level, settings) and a digest of the
 * firewall's shipped tool policy with its per-tool decisions. A change to profile machinery must
 * leave this output identical, or the difference must be listed, with its reason, in
 * `tests/fixtures/golden-profiles.accepted.json`. `tests/golden-profiles-smoke.ts` pins it.
 *
 *   node packages/core/golden-profiles.ts            print the snapshot
 *   node packages/core/golden-profiles.ts --write    rewrite tests/fixtures/golden-profiles.json
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isRecord, parseJson } from "./lib/guard.ts";
import { EXTENSIONS_DIR, WORKSPACE_ROOT, extensionRelPath } from "./lib/paths.ts";
import {
  excludedPrompts, excludedSkills, firewallConfigFor, listProfiles, loadProfileDef, normalizeOverrides,
  profileSecurityLevel, promptFilterPatterns, skillFilterPatterns,
} from "./lib/profiles.ts";
import { resolveProfile } from "./lib/resolve.ts";

export const GOLDEN_PATH = path.join(WORKSPACE_ROOT, "tests", "fixtures", "golden-profiles.json");
export const ACCEPTED_PATH = path.join(WORKSPACE_ROOT, "tests", "fixtures", "golden-profiles.accepted.json");

export interface GoldenProfile {
  include: string[];
  resolved: Record<string, string>;
  extensionPatterns: string[];
  skillFilters: string[];
  promptFilters: string[];
  firewall: { mode: string; policy: string };
  securityLevel: string;
  settings: unknown;
  experimental: boolean;
  memento: boolean;
  pinnedCommands: string[];
}

export interface GoldenSnapshot {
  toolPolicy: { digest: string; unknown: unknown; tools: Record<string, string> };
  profiles: Record<string, GoldenProfile>;
}

/** The shipped tool policy as `name -> decision[/risk_class]`, with a digest of the whole file's parsed content. */
function toolPolicy(): GoldenSnapshot["toolPolicy"] {
  const file = path.join(EXTENSIONS_DIR, "src", "tool-firewall", "default-policy.json");
  const policy = parseJson(fs.readFileSync(file, "utf8"));
  if (!isRecord(policy) || !isRecord(policy.tools)) throw new Error(`${file}: no tools table`);
  const tools: Record<string, string> = {};
  for (const name of Object.keys(policy.tools).sort()) {
    const entry = policy.tools[name];
    if (typeof entry === "string") tools[name] = entry;
    else if (isRecord(entry)) tools[name] = [entry.decision, entry.risk_class].filter((v) => typeof v === "string").join("/");
  }
  // Key order and the prose comment are not behaviour: the digest is over the sorted content.
  const { _comment: _dropped, ...rest } = policy;
  const digest = crypto.createHash("sha256").update(JSON.stringify(sortKeys(rest))).digest("hex");
  return { digest, unknown: isRecord(policy.defaults) ? policy.defaults.unknown : undefined, tools };
}

/** The value with every object's keys sorted (arrays keep their order: rule order is behaviour). */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys(value[k])]));
}

export function goldenSnapshot(): GoldenSnapshot {
  const none = normalizeOverrides({});
  const profiles: Record<string, GoldenProfile> = {};
  for (const name of listProfiles()) {
    const def = loadProfileDef(name);
    const include = def.include ?? [];
    const resolved = resolveProfile(include);
    const firewall = firewallConfigFor(def, {});
    profiles[name] = {
      include: [...include],
      resolved: Object.fromEntries(resolved.map((r) => [r.name, r.avenue])),
      extensionPatterns: resolved.flatMap((r) => (r.avenue === "external" ? [] : [extensionRelPath(r.name, r.avenue)])),
      skillFilters: skillFilterPatterns(excludedSkills(def, none)),
      promptFilters: promptFilterPatterns(excludedPrompts(def, none)),
      firewall: { mode: firewall.mode, policy: firewall.policy },
      securityLevel: profileSecurityLevel(def),
      settings: def.settings ?? null,
      experimental: def.experimental === true,
      memento: def.memento === true,
      pinnedCommands: [...(def.pinnedCommands ?? [])],
    };
  }
  return { toolPolicy: toolPolicy(), profiles };
}

/** Every leaf that differs between two JSON values, as `path: before -> after` lines. */
export function diffJson(before: unknown, after: unknown, at = ""): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    const b = before.map((v) => JSON.stringify(v));
    const a = after.map((v) => JSON.stringify(v));
    const out: string[] = [];
    for (const v of b) if (!a.includes(v)) out.push(`${at}: removed ${v}`);
    for (const v of a) if (!b.includes(v)) out.push(`${at}: added ${v}`);
    if (out.length === 0) out.push(`${at}: order changed`);
    return out;
  }
  if (isRecord(before) && isRecord(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((k) => diffJson(before[k], after[k], at ? `${at}.${k}` : k));
  }
  return [`${at}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`];
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const text = `${JSON.stringify(goldenSnapshot(), null, 2)}\n`;
  if (process.argv.includes("--write")) {
    fs.writeFileSync(GOLDEN_PATH, text);
    console.log(`golden-profiles: wrote ${path.relative(WORKSPACE_ROOT, GOLDEN_PATH)}`);
  } else process.stdout.write(text);
}
