// GENERATED from packages/core/shared/mounts.ts by packages/core/gen-shared.ts. Do not edit this copy:
// change the source and run `npm run gen:shared` (`npm run verify` fails when a copy differs).
/**
 * Mounts: code the kit did not ship, loaded into pi because the operator approved its exact bytes
 * (docs/adr/0001-mount-trust-model.md, docs/mounts.md).
 *
 * A mount is one file. It starts with a declaration the kit can read without running anything:
 *
 *   /* luna-mount
 *   { "name": "weather", "version": "1.0.0", "tools": [{ "name": "forecast", "risk": "network_read" }] }
 *   *\/
 *   export default function (pi) { pi.registerTool({ name: "forecast", ... }); }
 *
 * Approval records the bytes in the ledger (`<agent dir>/pi-kit/mounts.json`), and the ledger's
 * copy is what loads (its types erased), from a `data:` URL. Review refuses a file whose import
 * statements name anything but `node:` builtins, and a bare or relative specifier does not resolve
 * from a `data:` URL; but code can still load other files while it runs (an absolute `file:` URL,
 * `createRequire`), and the hash does not cover those. Review points at the lines that can. If the
 * file at the recorded path no longer matches, the mount does not load until it is approved again.
 *
 * None of this contains the code. It runs in pi's process with everything pi can reach, and every
 * surface that shows a mount says so in MOUNT_WARNING.
 *
 * Shared by `luna mount` (packages/core/lib/mount-cli.ts) and the pylon module; only `node:`
 * builtins and the kit's own shared helpers.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";
import { isInside, writeFileSafe } from "./safe-fs.ts";

/** The one sentence every mount surface shows. */
export const MOUNT_WARNING = "Runs with full host privileges: files, network, processes, credentials. You are trusting its author.";

/** What a tool may be declared to do: the firewall's risk vocabulary (a module manifest uses the same list). */
export const TOOL_RISKS = [
  "read_only", "network_read", "task_state", "memory_write", "skill_write", "branch_write", "file_write",
  "delegation", "verdict", "human_interaction", "tool_discovery", "process_control", "code_exec", "shell",
] as const;

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const TOOL_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const HEADER = "/* luna-mount";
const MAX_SOURCE_BYTES = 256 * 1024;
const MAX_DIFF_CELLS = 16_000_000;

/**
 * Characters that can make a terminal show something other than the text: C0 and C1 controls other
 * than tab and line feed (escape sequences, carriage return), the line and paragraph separators,
 * bidirectional controls, and zero-width characters. A file or path that has one is refused, so
 * what the operator reads at review is what loads.
 */
const hides = (code: number): boolean =>
  (code <= 0x1f && code !== 0x09 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f) || code === 0x061c
  || (code >= 0x200b && code <= 0x200f) || (code >= 0x2028 && code <= 0x202e) || (code >= 0x2060 && code <= 0x2069) || code === 0xfeff;

/** Where `text` holds a character that can hide code from a reader, or null. */
export function hidingCharacter(text: string): string | null {
  let line = 1;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code === 0x0a) line++;
    else if (hides(code)) return `line ${line} holds the character U+${code.toString(16).toUpperCase().padStart(4, "0")}, which can hide code when the file is shown`;
  }
  return null;
}

// A specifier in an import or re-export statement, or a literal one in import() or require(). Each
// repetition is bounded, and the source is at most MAX_SOURCE_BYTES.
const BARE_IMPORT = /(?:^|[;{}\n])[ \t]*import[ \t]*["']([^"'\n]{1,400})["']/g;
const STATIC_SPECIFIER = /\b(?:import|export)\b[\w$*{},\s]{1,2000}?\bfrom\s{0,20}["']([^"'\n]{1,400})["']/g;
const CALL_SPECIFIER = /\b(?:import|require)[ \t]*\([ \t]*["'`]([^"'`\n]{1,400})["'`]/g;
/** Ways code loads or builds other code while it runs. The hash does not cover what they load. */
const LOADS_AT_RUNTIME = /\bimport[ \t]*\(|\brequire[ \t]*\(|\bcreateRequire\b|\beval[ \t]*\(|\bnew[ \t]+Function\b|node:(?:module|vm|child_process|worker_threads)\b|\bprocess\.(?:binding|dlopen)\b/;

/** Import specifiers in `source` that are not `node:` builtins. */
export function foreignImports(source: string): string[] {
  const found = new Set<string>();
  for (const pattern of [BARE_IMPORT, STATIC_SPECIFIER, CALL_SPECIFIER]) {
    for (const match of source.matchAll(pattern)) if (match[1] !== undefined && !match[1].startsWith("node:")) found.add(match[1]);
  }
  return [...found].sort();
}

/** The 1-based numbers of the lines that can load or build other code while the module runs. */
export function runtimeLoadingLines(source: string): number[] {
  return source.split("\n").flatMap((line, index) => (LOADS_AT_RUNTIME.test(line) ? [index + 1] : []));
}

export interface MountTool { name: string; risk: string }
export interface MountDeclaration { name: string; version: string; tools: MountTool[] }
export type MountOrigin = "operator" | "agent";

/** One approved mount. `source` is what the operator reviewed; it is what loads, with its types erased. */
export interface MountRecord {
  id: string;
  path: string;
  sha256: string;
  origin: MountOrigin;
  approvedAt: string;
  declared: MountDeclaration;
  source: string;
}

/**
 * `source` as JavaScript: its type annotations replaced by spaces. Throws on TypeScript that needs
 * more than erasing. Node marks this function experimental and warns once per process; that one
 * warning is dropped here so it does not land in the middle of pi's screen.
 */
function eraseTypes(source: string): string {
  const emitWarning: unknown = Reflect.get(process, "emitWarning");
  if (typeof emitWarning !== "function") return stripTypeScriptTypes(source, { mode: "strip" });
  process.emitWarning = (...args: unknown[]): void => {
    if (args[1] !== "ExperimentalWarning") Reflect.apply(emitWarning, process, args);
  };
  try {
    return stripTypeScriptTypes(source, { mode: "strip" });
  } finally {
    Reflect.set(process, "emitWarning", emitWarning);
  }
}

export const ledgerPath = (agentDir: string): string => path.join(agentDir, "pi-kit", "mounts.json");
/** Where code the agent proposes waits for the operator. Nothing here runs. */
export const stagingDir = (agentDir: string): string => path.join(agentDir, "pi-kit", "mount-staging");

/** The name a mounted tool is registered under, and the name the operator is shown. */
export const registeredToolName = (id: string, tool: string): string => `${id}__${tool}`;
export const shownToolName = (id: string, tool: string): string => `${id}.${tool}`;

export const sha256 = (text: string): string => crypto.createHash("sha256").update(text, "utf8").digest("hex");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The declaration at the top of a mount's source, or why it cannot be used. `shipped` are the kit's own module ids. */
export function parseDeclaration(source: string, shipped: readonly string[]): { declared: MountDeclaration } | { problems: string[] } {
  if (!source.startsWith(HEADER)) return { problems: [`the file must start with a "${HEADER}" comment holding its declaration as JSON`] };
  const end = source.indexOf("*/");
  if (end === -1) return { problems: ["the declaration comment is never closed"] };
  let value: unknown;
  try {
    value = JSON.parse(source.slice(HEADER.length, end));
  } catch (error) {
    return { problems: [`the declaration is not JSON (${error instanceof Error ? error.message : String(error)})`] };
  }
  if (!isRecord(value)) return { problems: ["the declaration must be a JSON object"] };
  const problems: string[] = [];
  for (const key of Object.keys(value)) if (!["name", "version", "tools"].includes(key)) problems.push(`the declaration has an unknown key "${key}"`);
  const { name, version } = value;
  if (typeof name !== "string" || !ID.test(name)) problems.push('"name" must be 1 to 32 lower-case letters, digits and hyphens, starting with a letter');
  else if (shipped.includes(name)) problems.push(`"${name}" is the id of a module Luna ships; choose another name`);
  if (typeof version !== "string" || version.length === 0 || version.length > 32) problems.push('"version" must be a short string');
  const tools: MountTool[] = [];
  if (!Array.isArray(value.tools)) problems.push('"tools" must be a list of { "name", "risk" }');
  else {
    for (const entry of value.tools) {
      if (!isRecord(entry) || typeof entry.name !== "string" || typeof entry.risk !== "string" || Object.keys(entry).length !== 2) {
        problems.push('each tool must be exactly { "name", "risk" }');
        continue;
      }
      if (!TOOL_NAME.test(entry.name) || entry.name.length > 48) problems.push(`tool name "${entry.name}" must be lower-case words joined by single underscores`);
      if (!TOOL_RISKS.some((risk) => risk === entry.risk)) problems.push(`tool "${entry.name}" declares the risk "${entry.risk}"; known risks: ${TOOL_RISKS.join(", ")}`);
      if (tools.some((tool) => tool.name === entry.name)) problems.push(`tool "${entry.name}" is declared twice`);
      tools.push({ name: entry.name, risk: entry.risk });
    }
  }
  if (problems.length > 0 || typeof name !== "string" || typeof version !== "string") return { problems };
  return { declared: { name, version, tools } };
}

/** The ledger's records, and why it could not be read when it could not. An unreadable ledger loads nothing. */
export function readLedger(agentDir: string): { mounts: MountRecord[]; problem?: string } {
  const file = ledgerPath(agentDir);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (isRecord(error) && error.code === "ENOENT") return { mounts: [] };
    return { mounts: [], problem: `${file} could not be read (${error instanceof Error ? error.message : String(error)}); no mount is loaded` };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { mounts: [], problem: `${file} is not JSON; no mount is loaded` };
  }
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.mounts)) {
    return { mounts: [], problem: `${file} is not a version 1 mount ledger; no mount is loaded` };
  }
  const mounts: MountRecord[] = [];
  for (const entry of value.mounts) {
    const declared = isRecord(entry) ? entry.declared : undefined;
    if (!isRecord(entry) || !isRecord(declared) || typeof entry.id !== "string" || typeof entry.path !== "string" || typeof entry.sha256 !== "string"
      || (entry.origin !== "operator" && entry.origin !== "agent") || typeof entry.approvedAt !== "string" || typeof entry.source !== "string") {
      return { mounts: [], problem: `${file} holds a record that is not a mount; no mount is loaded` };
    }
    const parsed = parseDeclaration(entry.source, []);
    if ("problems" in parsed || parsed.declared.name !== entry.id || sha256(entry.source) !== entry.sha256) {
      return { mounts: [], problem: `${file}: the record "${entry.id}" does not match its own bytes; no mount is loaded` };
    }
    mounts.push({ id: entry.id, path: entry.path, sha256: entry.sha256, origin: entry.origin, approvedAt: entry.approvedAt, declared: parsed.declared, source: entry.source });
  }
  return { mounts };
}

function writeLedger(agentDir: string, mounts: readonly MountRecord[]): void {
  writeFileSafe(ledgerPath(agentDir), `${JSON.stringify({ version: 1, mounts }, null, 2)}\n`, { root: agentDir, mode: 0o600 });
}

/** Lines only in `before` (prefixed "-") and only in `after` (prefixed "+"), in order, with their line numbers. */
export function changedLines(before: string, after: string): string[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const width = b.length + 1;
  // The table is quadratic. Past this size (about 64 MiB) every new line is shown instead of a comparison.
  if ((a.length + 1) * width > MAX_DIFF_CELLS) return ["(too many lines to compare with the approved version; the whole new file follows)", ...b.map((line, index) => `+ ${String(index + 1).padStart(4)}  ${line}`)];
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < b.length && (i === a.length || (table[i * width + j + 1] ?? 0) > (table[(i + 1) * width + j] ?? 0))) {
      out.push(`+ ${String(j + 1).padStart(4)}  ${b[j] ?? ""}`);
      j++;
    } else {
      out.push(`- ${String(i + 1).padStart(4)}  ${a[i] ?? ""}`);
      i++;
    }
  }
  return out;
}

/** A mount read from disk and checked, ready to be shown to the operator and then approved. */
export interface MountReview {
  record: Omit<MountRecord, "approvedAt">;
  /** The approved record this would replace, if any. */
  previous?: MountRecord;
  /** What the operator is shown before deciding: the warning, the declaration, and the code or its changes. */
  lines: string[];
}

/**
 * Read the file at `sourcePath` once and prepare it for approval. The bytes read here are the bytes
 * shown and the bytes recorded: nothing is read again between review and approval.
 */
export function reviewMount(agentDir: string, sourcePath: string, shipped: readonly string[]): MountReview | { problems: string[] } {
  const file = path.resolve(sourcePath);
  let source: string;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return { problems: [`${file} is not a file; a mount is one file`] };
    if (stat.size > MAX_SOURCE_BYTES) return { problems: [`${file} is larger than ${MAX_SOURCE_BYTES / 1024} KiB`] };
    source = fs.readFileSync(file, "utf8");
  } catch (error) {
    return { problems: [`${file} could not be read (${error instanceof Error ? error.message : String(error)})`] };
  }
  const hiddenInPath = hidingCharacter(file);
  if (hiddenInPath !== null) return { problems: ["the path given holds a character that can hide text when it is shown; rename the file"] };
  const hidden = hidingCharacter(source);
  if (hidden !== null) return { problems: [`${file}: ${hidden}. Remove it (write it as an escape inside a string if the code needs it)`] };
  const parsed = parseDeclaration(source, shipped);
  if ("problems" in parsed) return { problems: parsed.problems.map((problem) => `${file}: ${problem}`) };
  const foreign = foreignImports(source);
  if (foreign.length > 0) return { problems: [`${file}: it imports ${foreign.map((name) => JSON.stringify(name)).join(", ")}; a mount is one file and may import node: builtins only`] };
  try {
    eraseTypes(source);
  } catch (error) {
    return { problems: [`${file}: only TypeScript whose types can be erased is accepted (${error instanceof Error ? error.message : String(error)})`] };
  }
  const { declared } = parsed;
  const ledger = readLedger(agentDir);
  if (ledger.problem !== undefined) return { problems: [ledger.problem] };
  const previous = ledger.mounts.find((mount) => mount.id === declared.name);
  const origin: MountOrigin = isInside(stagingDir(agentDir), file) ? "agent" : "operator";
  const digest = sha256(source);
  const loading = runtimeLoadingLines(source);
  const lines = [
    `Mount "${declared.name}" version ${declared.version}, ${origin === "agent" ? "staged by the agent" : "from a path outside the agent's staging directory (the kit cannot tell who wrote it)"}`,
    MOUNT_WARNING,
    `File: ${file}`,
    `sha256: ${digest}`,
    declared.tools.length === 0 ? "Tools: none" : "Tools (each call still asks you; the declared risk is the author's claim, not a limit):",
    ...declared.tools.map((tool) => `  ${shownToolName(declared.name, tool.name)}  declared risk: ${tool.risk}`),
    "The hash covers this one file. Its import statements name node: builtins only.",
    loading.length === 0
      ? "Nothing in it was recognised as loading other code while it runs; read it yourself, the check is a text search."
      : `It can load or build other code while it runs, which the hash does not cover: see line${loading.length === 1 ? "" : "s"} ${loading.join(", ")}.`,
  ];
  if (previous?.sha256 === digest) lines.push("These are the bytes already approved.");
  else if (previous) lines.push(`Changes since the version you approved on ${previous.approvedAt}:`, ...changedLines(previous.source, source));
  else lines.push("The whole file:", ...source.split("\n").map((line, index) => `  ${String(index + 1).padStart(4)}  ${line}`));
  return { record: { id: declared.name, path: file, sha256: digest, origin, declared, source }, ...(previous ? { previous } : {}), lines };
}

/** Record a reviewed mount as approved. Call it only after a person has seen `review.lines` and agreed. */
export function approveMount(agentDir: string, review: MountReview, now: Date = new Date()): MountRecord {
  const ledger = readLedger(agentDir);
  if (ledger.problem !== undefined) throw new Error(ledger.problem);
  const record: MountRecord = { ...review.record, approvedAt: now.toISOString() };
  writeLedger(agentDir, [...ledger.mounts.filter((mount) => mount.id !== record.id), record].sort((a, b) => a.id.localeCompare(b.id)));
  return record;
}

/** Remove a mount from the ledger. False when it was not there. */
export function removeMount(agentDir: string, id: string): boolean {
  const ledger = readLedger(agentDir);
  if (ledger.problem !== undefined) throw new Error(ledger.problem);
  if (!ledger.mounts.some((mount) => mount.id === id)) return false;
  writeLedger(agentDir, ledger.mounts.filter((mount) => mount.id !== id));
  return true;
}

/** Why an approved mount may not load now, or null when the file at its path is still the approved bytes. */
export function staleReason(record: MountRecord): string | null {
  let current: string;
  try {
    current = fs.readFileSync(record.path, "utf8");
  } catch {
    return `its file ${record.path} is gone; mount it again from where it now is, or unmount it`;
  }
  return sha256(current) === record.sha256 ? null : `${record.path} has changed since you approved it; review and approve the new version`;
}

/** Stage code the agent wrote. It is only written to the staging directory: nothing is approved and nothing runs. */
export function stageMount(agentDir: string, source: string, shipped: readonly string[]): { file: string; declared: MountDeclaration } | { problems: string[] } {
  if (Buffer.byteLength(source, "utf8") > MAX_SOURCE_BYTES) return { problems: [`the source is larger than ${MAX_SOURCE_BYTES / 1024} KiB`] };
  const hidden = hidingCharacter(source);
  if (hidden !== null) return { problems: [`${hidden}. Remove it (write it as an escape inside a string if the code needs it)`] };
  const parsed = parseDeclaration(source, shipped);
  if ("problems" in parsed) return parsed;
  const foreign = foreignImports(source);
  if (foreign.length > 0) return { problems: [`it imports ${foreign.map((name) => JSON.stringify(name)).join(", ")}; a mount is one file and may import node: builtins only`] };
  try {
    eraseTypes(source);
  } catch (error) {
    return { problems: [`only TypeScript whose types can be erased is accepted (${error instanceof Error ? error.message : String(error)})`] };
  }
  const file = path.join(stagingDir(agentDir), `${parsed.declared.name}.ts`);
  writeFileSafe(file, source, { root: agentDir, mode: 0o600 });
  return { file, declared: parsed.declared };
}

/** The files waiting in the staging directory. */
export function stagedMounts(agentDir: string): string[] {
  try {
    return fs.readdirSync(stagingDir(agentDir)).filter((name) => name.endsWith(".ts")).sort().map((name) => path.join(stagingDir(agentDir), name));
  } catch {
    return [];
  }
}

/** Every mount and proposal as lines for `luna mounts`, `/mount list` and `/loadout`. `loadProblems` are this session's load failures. */
export function mountLines(agentDir: string, loadProblems: ReadonlyMap<string, string> = new Map()): string[] {
  const ledger = readLedger(agentDir);
  const lines: string[] = [];
  if (ledger.problem !== undefined) lines.push(ledger.problem);
  for (const mount of ledger.mounts) {
    const stale = staleReason(mount);
    const failed = loadProblems.get(mount.id);
    const state = stale !== null ? `not loaded: ${stale}` : failed !== undefined ? `not loaded: ${failed}` : "approved";
    lines.push(`${mount.id} ${mount.declared.version} (${mount.origin === "agent" ? "staged by the agent" : "from a path you named"}, approved ${mount.approvedAt}, sha256 ${mount.sha256.slice(0, 12)}): ${state}`);
    for (const tool of mount.declared.tools) lines.push(`  ${shownToolName(mount.id, tool.name)}  declared risk: ${tool.risk}`);
  }
  const approved = new Map(ledger.mounts.map((mount) => [mount.path, mount.sha256]));
  for (const file of stagedMounts(agentDir)) {
    let digest: string | null = null;
    try {
      digest = sha256(fs.readFileSync(file, "utf8"));
    } catch {
      /* listed as waiting */
    }
    if (digest !== null && approved.get(file) === digest) continue;
    lines.push(`${path.basename(file, ".ts")}: proposed by the agent, waiting for your review (${file})`);
  }
  if (lines.length === 0) return ["No mounts."];
  return [MOUNT_WARNING, ...lines];
}

/** What a mounted module is given instead of pi: it may register tools and nothing else. */
export interface CollectedTool { name: string; tool: Record<string, unknown> }

/**
 * Load an approved mount's recorded code and collect the tools it registers. The code runs here,
 * with full privileges. A tool it did not declare, a tool registered twice, or anything that is
 * not a tool with an `execute` function rejects the whole mount.
 */
export async function loadMount(record: MountRecord): Promise<{ tools: CollectedTool[] } | { problem: string }> {
  const collected: CollectedTool[] = [];
  const problems: string[] = [];
  const facade = Object.freeze({
    registerTool(tool: unknown): void {
      if (!isRecord(tool) || typeof tool.name !== "string" || typeof tool.execute !== "function") {
        problems.push("it registered something that is not a tool with a name and an execute function");
        return;
      }
      if (!record.declared.tools.some((declared) => declared.name === tool.name)) problems.push(`it registered the tool "${tool.name}", which it does not declare`);
      else if (collected.some((seen) => seen.name === tool.name)) problems.push(`it registered the tool "${tool.name}" twice`);
      else collected.push({ name: tool.name, tool });
    },
  });
  try {
    if (sha256(record.source) !== record.sha256) return { problem: "its recorded bytes do not match its recorded hash" };
    // The one place the kit imports code it did not ship: the approved bytes, from memory. Bare and
    // relative specifiers do not resolve from a data: URL; what the code loads while it runs is its own.
    const loaded: unknown = await import(`data:text/javascript;base64,${Buffer.from(eraseTypes(record.source), "utf8").toString("base64")}`);
    const entry: unknown = isRecord(loaded) ? loaded.default : undefined;
    if (typeof entry !== "function") return { problem: "it has no default export function" };
    const running: unknown = Reflect.apply(entry, undefined, [facade]);
    await running;
  } catch (error) {
    return { problem: `it failed while loading (${error instanceof Error ? error.message : String(error)})` };
  }
  if (problems.length > 0) return { problem: problems.join("; ") };
  const missing = record.declared.tools.filter((declared) => !collected.some((seen) => seen.name === declared.name));
  if (missing.length > 0) return { problem: `it declares ${missing.map((tool) => `"${tool.name}"`).join(", ")} but did not register ${missing.length === 1 ? "it" : "them"}` };
  return { tools: collected };
}
