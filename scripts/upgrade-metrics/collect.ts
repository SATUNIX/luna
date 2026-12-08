#!/usr/bin/env node
/**
 * Structural metrics of a Luna checkout, for comparing two refs.
 *
 * Self-contained on purpose: it imports nothing from the tree it measures, so the same script
 * measures `main` and the upgrade branch. Point it at a checkout with dependencies installed.
 *
 *   node scripts/upgrade-metrics/collect.ts --root <checkout> [--out <file.json>] [--no-timings] [--no-dry-run]
 *
 * Every number is counted from files, never estimated. What each metric counts is stated in its
 * `how` field so a reader can check it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addToolDryRun } from "./add-tool-dryrun.ts";

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const ROOT = path.resolve(flag("--root") ?? process.cwd());
const OUT = flag("--out");
const TIMINGS = !args.includes("--no-timings");
const DRY_RUN = !args.includes("--no-dry-run");

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
const rel = (file: string): string => path.relative(ROOT, file).split(path.sep).join("/");
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function walk(dir: string, keep: (file: string) => boolean, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (["node_modules", ".git", "site", "dist", ".runtime", "results"].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, keep, out);
    else if (entry.isFile() && keep(full)) out.push(full);
  }
  return out;
}

const EXT_ROOTS = ["packages/extensions/src", "packages/extensions/third_party"].map((p) => path.join(ROOT, p));

interface Extension { id: string; dir: string; manifest: Json; tools: string[]; commands: string[] }

function extensions(): Extension[] {
  const out: Extension[] = [];
  for (const root of EXT_ROOTS) {
    if (!fs.existsSync(root)) continue;
    for (const id of fs.readdirSync(root).sort()) {
      const file = path.join(root, id, "extension.json");
      if (id.startsWith("_") || !fs.existsSync(file)) continue;
      const manifest = readJson(file);
      if (!isRecord(manifest)) continue;
      const registers = isRecord(manifest.registers) ? manifest.registers : {};
      // A tool is a name (old schema) or an object with a name (single-source schema).
      const names = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((t) => (typeof t === "string" ? [t] : isRecord(t) && typeof t.name === "string" ? [t.name] : [])) : []);
      out.push({ id, dir: path.join(root, id), manifest, tools: names(registers.tools), commands: names(registers.commands) });
    }
  }
  return out;
}

const isGeneratedCopy = (file: string): boolean => /\/shared\/[^/]+\.ts$/.test(file) && fs.readFileSync(file, "utf8").startsWith("// GENERATED");
const codeFiles = (): string[] => walk(path.join(ROOT, "packages"), (f) => f.endsWith(".ts") && !isGeneratedCopy(f));

// --- 1. taxonomies and manifest fields ---------------------------------------------------------

function manifestFields(exts: readonly Extension[]): Json {
  const schemaFile = path.join(ROOT, "packages/core/schema/extension.schema.json");
  const schema = readJson(schemaFile);
  const fields = isRecord(schema) && isRecord(schema.properties) ? Object.keys(schema.properties).filter((f) => f !== "$schema") : [];
  const code = [...codeFiles(), ...walk(path.join(ROOT, "tests"), (f) => f.endsWith(".ts"))]
    .filter((f) => !/\/(registry|reference|capability-matrix|skills-catalogue)\.ts$/.test(f))
    .map((f) => ({ file: rel(f), text: fs.readFileSync(f, "utf8") }));
  const perField: Record<string, { readers: number; drives: boolean }> = {};
  for (const field of fields) {
    // A reader accesses the field as a property (`.field`, `["field"]`) or destructures it from a manifest.
    const forms = [`.${field}`, `["${field}"]`, `'${field}'`, `{ ${field}`, ` ${field},`, ` ${field} }`];
    const readers = code.filter((c) => /extension\.json|manifest|ExtensionManifest|meta\b/i.test(c.text) && forms.some((f) => c.text.includes(f))).length;
    perField[field] = { readers, drives: readers > 0 };
  }
  const classification = ["category", "tier", "layer"].filter((f) => fields.includes(f));
  const skillCategories = new Set<string>();
  for (const file of walk(path.join(ROOT, "packages/kit/skills"), (f) => f.endsWith("SKILL.md"))) {
    const m = /^category:\s*(.+)$/m.exec(fs.readFileSync(file, "utf8"));
    if (m?.[1]) skillCategories.add(m[1].trim());
  }
  const missing = exts.filter((e) => classification.some((f) => e.manifest[f] === undefined)).map((e) => e.id);
  return {
    how: "taxonomies = classification fields in extension.schema.json (category, tier, layer) plus the skills category vocabulary; a field 'drives' when code or a test outside the doc generators reads it from a manifest",
    extensionTaxonomies: classification,
    taxonomyCount: classification.length + (skillCategories.size > 0 ? 1 : 0),
    skillCategoryValues: skillCategories.size,
    manifestFieldCount: fields.length,
    fieldsThatDrive: Object.values(perField).filter((f) => f.drives).length,
    fieldsThatDriveNothing: Object.entries(perField).filter(([, f]) => !f.drives).map(([name]) => name),
    extensionsMissingAClassification: missing,
    perField,
  };
}

// --- 2. cross-extension couplings ---------------------------------------------------------------

function couplings(exts: readonly Extension[]): Json {
  const re = /Symbol\.for\(\s*["'`](pi-kit\.[^"'`]+)["'`]\s*\)/g;
  const bySymbol: Record<string, { accesses: number; files: string[] }> = {};
  let undeclared = 0;
  const declaredBy = (file: string): Set<string> => {
    const owner = exts.find((e) => file.startsWith(`${rel(e.dir)}/`));
    const buses = new Set<string>();
    if (!owner) return buses;
    for (const key of ["provides", "consumes"]) for (const b of strings(owner.manifest[key])) buses.add(b.replace(/^bus:/, "").replace(/[@?].*$/, ""));
    return buses;
  };
  for (const file of codeFiles()) {
    const name = rel(file);
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(re)) {
      const symbol = m[1] ?? "";
      if (symbol.includes(".test.") || symbol.endsWith("*")) continue;
      const entry = (bySymbol[symbol] ??= { accesses: 0, files: [] });
      entry.accesses += 1;
      if (!entry.files.includes(name)) entry.files.push(name);
      // The one audited accessor may name registries; every other site must be declared by its owner.
      const isAccessor = /\/bus\.ts$/.test(name);
      if (!isAccessor && !declaredBy(name).has(symbol.replace(/^pi-kit\./, ""))) undeclared += 1;
    }
  }
  return {
    how: "every Symbol.for(\"pi-kit.*\") site in packages/**/*.ts (generated shared copies and test-only symbols excluded); a site is declared when the owning extension's manifest lists that bus under provides or consumes, or the site is the single bus accessor (bus.ts)",
    registries: Object.keys(bySymbol).length,
    accessSites: Object.values(bySymbol).reduce((n, s) => n + s.accesses, 0),
    undeclaredAccessSites: undeclared,
    bySymbol: Object.fromEntries(Object.entries(bySymbol).sort((a, b) => b[1].accesses - a[1].accesses).map(([k, v]) => [k, { accesses: v.accesses, files: v.files.length }])),
  };
}

// --- 3. where each extension id is referenced -----------------------------------------------------

function idReferences(exts: readonly Extension[]): Json {
  const files = walk(ROOT, (f) => /\.(ts|json|mjs|ya?ml)$/.test(f) && !f.endsWith("package-lock.json") && !isGeneratedCopyPath(f));
  const texts = files.map((f) => ({ file: rel(f), text: fs.readFileSync(f, "utf8") }));
  const rows = exts.map((e) => {
    const own = `${rel(e.dir)}/`;
    const forms = [`"${e.id}"`, `'${e.id}'`, `\`${e.id}\``, `/${e.id}/`];
    const hits = texts.filter((t) => !t.file.startsWith(own) && !t.file.startsWith("tests/") && !t.file.startsWith("docs/") && forms.some((f) => t.text.includes(f))).map((t) => t.file);
    return { id: e.id, files: hits.length, where: hits };
  }).sort((a, b) => b.files - a.files);
  return {
    how: "files outside the extension's own directory, tests/ and docs/ that name the id as a quoted string or path segment (code and configuration only)",
    top10: rows.slice(0, 10).map((r) => ({ id: r.id, files: r.files })),
    mean: Number((rows.reduce((n, r) => n + r.files, 0) / Math.max(rows.length, 1)).toFixed(2)),
    detailTop3: rows.slice(0, 3),
  };
}
const isGeneratedCopyPath = (f: string): boolean => /\/shared\/[^/]+\.ts$/.test(f);

// --- 4. names -------------------------------------------------------------------------------------

function style(name: string): string {
  if (name.includes(":")) return "colon-namespaced";
  if (name.includes(".")) return "dotted";
  if (name.includes("_")) return "snake_case";
  if (name.includes("-")) return "kebab-case";
  return "single-word";
}

function names(exts: readonly Extension[]): Json {
  const collide = (pick: (e: Extension) => string[]): Record<string, string[]> => {
    const owners = new Map<string, string[]>();
    for (const e of exts) for (const n of pick(e)) owners.set(n, [...(owners.get(n) ?? []), e.id]);
    return Object.fromEntries([...owners].filter(([, o]) => o.length > 1));
  };
  const styles = (all: string[]): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const n of all) out[style(n)] = (out[style(n)] ?? 0) + 1;
    return out;
  };
  const tools = exts.flatMap((e) => e.tools);
  const commands = exts.flatMap((e) => e.commands);
  const multiWord = commands.filter((c) => style(c) !== "single-word");
  return {
    how: "from every manifest's registers.tools and registers.commands; a collision is one name declared by two extensions; command styles are counted over multi-word commands only (a single word has no style to mix)",
    tools: tools.length,
    commands: commands.length,
    toolCollisions: collide((e) => e.tools),
    commandCollisions: collide((e) => e.commands),
    toolStyles: styles(tools),
    commandStyles: styles(commands),
    multiWordCommandStyles: Object.keys(styles(multiWord)).length,
  };
}

// --- 5. documentation drift -----------------------------------------------------------------------

/** Names a guide uses as an obvious example, not as a claim about the tree. */
const PLACEHOLDERS = ["my-extension", "foo", "bar", "name", "your-extension", "example"];

function docDrift(exts: readonly Extension[]): Json {
  const profiles = fs.readdirSync(path.join(ROOT, "packages/kit/profiles")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  const ids = new Set(exts.map((e) => e.id));
  const docs = [...walk(path.join(ROOT, "docs"), (f) => f.endsWith(".md")), ...fs.readdirSync(ROOT).filter((f) => f.endsWith(".md")).map((f) => path.join(ROOT, f))]
    .filter((f) => !/CHANGELOG|docs\/(upgrade|adr|proposals|roadmap|future-work|migration)/.test(rel(f)));
  const findings: string[] = [];
  for (const file of docs) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/`([a-z][a-z0-9-]+)`\s+profile\b|--profile[= ]([a-z][a-z0-9-]+)/g)) {
      const name = m[1] ?? m[2] ?? "";
      if (!profiles.includes(name) && !["blank", "name", "your-profile", "mine", "my-profile"].includes(name)) findings.push(`${rel(file)}: profile "${name}" does not exist`);
    }
    // A manifest example in a document: its "profiles" array names profiles too.
    for (const m of text.matchAll(/"profiles"\s*:\s*\[([^\]]*)\]/g)) {
      for (const q of (m[1] ?? "").matchAll(/"([a-z][a-z0-9-]+)"/g)) {
        if (!profiles.includes(q[1] ?? "")) findings.push(`${rel(file)}: profile "${q[1] ?? ""}" does not exist`);
      }
    }
    for (const m of text.matchAll(/packages\/extensions\/(?:src|third_party)\/([a-z][a-z0-9-]+)\b/g)) {
      const name = m[1] ?? "";
      if (!ids.has(name) && !PLACEHOLDERS.includes(name)) findings.push(`${rel(file)}: extension directory "${name}" does not exist`);
    }
  }
  const unique = [...new Set(findings)];
  const dupes: string[] = [];
  const authoring = ["docs/WRITING_EXTENSIONS.md", "docs/building-extensions.md"].filter((f) => fs.existsSync(path.join(ROOT, f)));
  if (authoring.length > 1) dupes.push(`${authoring.join(" and ")} both describe how to write an extension`);
  return {
    how: "documents under docs/ and the root (history, plans and upgrade notes excluded) that name a profile or an extension directory that does not exist, plus authoring guides that cover the same ground",
    driftCount: unique.length + dupes.length,
    findings: [...unique, ...dupes],
  };
}

// --- 6. size ----------------------------------------------------------------------------------------

function sizes(exts: readonly Extension[]): Json {
  const lines = (dir: string): number => walk(dir, (f) => f.endsWith(".ts") && !isGeneratedCopy(f)).reduce((n, f) => n + fs.readFileSync(f, "utf8").split("\n").length, 0);
  const rows = exts.map((e) => ({ id: e.id, lines: lines(e.dir) })).sort((a, b) => b.lines - a.lines);
  return {
    how: "TypeScript lines per extension directory, generated shared copies excluded",
    extensions: rows.length,
    total: rows.reduce((n, r) => n + r.lines, 0),
    perExtension: Object.fromEntries(rows.map((r) => [r.id, r.lines])),
  };
}

// --- 7. timings -------------------------------------------------------------------------------------

function timed(command: string, argv: string[], env: NodeJS.ProcessEnv = process.env): { ms: number; ok: boolean } {
  const start = process.hrtime.bigint();
  const r = spawnSync(command, argv, { cwd: ROOT, env, stdio: "ignore" });
  return { ms: Number((process.hrtime.bigint() - start) / 1_000_000n), ok: r.status === 0 };
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}

function timings(): Json {
  const profiles = fs.readdirSync(path.join(ROOT, "packages/kit/profiles")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  const node = process.execPath;
  const verifyRuns = [0, 1, 2].map(() => timed(node, ["packages/core/verify.ts"]));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "luna-metrics-"));
  const agent = path.join(temp, "agent");
  fs.mkdirSync(agent, { recursive: true });
  fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ packages: [ROOT] }));
  const env = { ...process.env, HOME: temp, USERPROFILE: temp, PI_CODING_AGENT_DIR: agent, PATH: `${path.join(ROOT, "node_modules", ".bin")}${path.delimiter}${process.env.PATH ?? ""}` };
  const switchMs: Record<string, number> = {};
  const loadMs: Record<string, number> = {};
  try {
    // First install primes the directory; each profile is then switched to three times.
    timed(node, ["packages/core/install.ts", "--profile", profiles[0] ?? "balanced", "--settings-only", "--yes", "--no-externals"], env);
    for (const p of profiles) {
      const runs: number[] = [];
      for (let i = 0; i < 3; i++) {
        timed(node, ["packages/core/install.ts", "--profile", profiles.find((x) => x !== p) ?? p, "--settings-only", "--yes", "--no-externals"], env);
        runs.push(timed(node, ["packages/core/install.ts", "--profile", p, "--settings-only", "--yes", "--no-externals"], env).ms);
      }
      switchMs[p] = median(runs);
      loadMs[p] = median([0, 1, 2].map(() => timed(node, ["packages/core/profile-check.ts", "--profile", p], env).ms));
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  return {
    how: "medians of three runs on this machine. verify = node packages/core/verify.ts. profileSwitch = the installer's --settings-only path that /profile drives, in a temporary agent directory, companions skipped. profileLoad = packages/core/profile-check.ts, which imports and registers every extension of the profile against the offline pi harness (a proxy for cold start; no model, no TUI)",
    verifyMs: median(verifyRuns.map((r) => r.ms)),
    verifyOk: verifyRuns.every((r) => r.ok),
    profileSwitchMs: switchMs,
    profileLoadMs: loadMs,
  };
}

// --- run --------------------------------------------------------------------------------------------

function gitRef(): string {
  try { return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim(); } catch { return "unknown"; }
}

const exts = extensions();
const result: Json = {
  ref: gitRef(),
  environment: { node: process.version, platform: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model ?? "unknown", memoryGb: Math.round(os.totalmem() / 2 ** 30) },
  manifestFields: manifestFields(exts),
  couplings: couplings(exts),
  idReferences: idReferences(exts),
  names: names(exts),
  docDrift: docDrift(exts),
  sizes: sizes(exts),
  ...(DRY_RUN ? { addTool: addToolDryRun(ROOT) } : {}),
  ...(TIMINGS ? { timings: timings() } : {}),
};
const text = `${JSON.stringify(result, null, 2)}\n`;
if (OUT) {
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(path.resolve(OUT), text);
  console.log(`upgrade-metrics: wrote ${OUT}`);
} else process.stdout.write(text);
