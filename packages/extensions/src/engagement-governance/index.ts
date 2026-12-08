import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadConsoleKey, requestDigest, verifyAnswer } from "./console-auth.ts";
import { cardTimeoutMs, showWhenFree } from "./shared/input-owner.ts";
import { appendFileSafe, ensureDirSafe, piWorkspaceOf, piWorkspaceOptions, writeFileSafe, type SafeWriteOptions } from "./shared/safe-fs.ts";
import { busKey } from "./shared/bus.ts";

type ToolMetadata = {
  action_type?: string;
  risk_class?: string;
  approval_class?: string;
  expected_evidence?: string;
  server?: string;
  tool_name?: string;
};

type ToolPolicyMetadata = {
  tools?: Record<string, ToolMetadata>;
};

type ScopeRoe = {
  scope_hash: string | null;
  roe_hash: string | null;
  allowed_hosts: string[];
  denied_hosts: string[];
  allowed_url_prefixes: string[];
  denied_url_prefixes: string[];
  allowed_methods: string[];
  always_denied: string[];
  timezone: string;
  testing_windows: Array<{ days: string[]; start: string; end: string }>;
  errors: string[];
};

type ScopeCheck = {
  ok: boolean;
  reason: string;
  target?: string | undefined;
  method?: string | undefined;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** `obj[key]` when `obj` is an object, else undefined. */
function field(obj: unknown, key: string): unknown {
  return isRecord(obj) ? obj[key] : undefined;
}

/** A field read as a string, or undefined when it is absent or not a string. */
function strField(obj: unknown, key: string): string | undefined {
  const value = field(obj, key);
  return typeof value === "string" ? value : undefined;
}

/**
 * `String(value)` for loosely typed data (parsed JSON, tool inputs). Such a value is null,
 * undefined or has a `toString`, so this matches what `String()` did before typing: a non-string
 * field is still stringified and scanned, never dropped.
 */
function stringOf(value: unknown): string {
  if (value === null || value === undefined) return String(value);
  return (value as { toString(): string }).toString();
}

const CAPABILITY_ID = "pi-system";
const LEDGER_SCHEMA_VERSION = 1;
const READ_ONLY_TOOLS = new Set(["read", "grep", "find", "ls", "glob"]);
// This kit's own first-party, tool-firewall-governed bookkeeping tools (delegation,
// task/verdict/memory/skill/branch state). They don't touch an engagement target and are
// already gated by tool-firewall (which composes before this extension), so MCP-only
// mode - designed to force *target-touching* actions through the audited governance
// MCP path - must not also swallow them. Without this exemption, profiles that load
// both this extension and the kit's native orchestration extensions (balanced,
// long-horizon, autonomous, self-improving all do) could not use their own delegation,
// task, verdict, or memory tools, or even the plain `todo` list, by default (F-02).
const KIT_FIRST_PARTY_TOOLS = new Set([
  "todo",
  "subagent",
  "dual_review",
  "task_create", "task_update", "task_complete", "task_list", "task_next", "task_clear",
  "record_verdict", "verdict_status",
  "memory_store", "memory_delete", "memory_search", "memory_stats",
  "local_memory_store", "local_memory_delete", "local_memory_search", "local_memory_stats",
  "mem0_add", "mem0_search",
  "skill_synthesise", "skill_archive", "skill_score",
  "branch_create", "branch_switch", "branch_discard", "branch_merge", "branch_list",
  "workflow_status", "workflow_control", "ask_human",
]);
const GOVERNANCE_MCP_SERVER = "pi_system_governance";
const GOVERNANCE_MCP_TOOLS = new Set([
  "evidence_append",
  "note_append",
  "checkpoint_append",
  "task_state_read",
  "task_state_update",
  "memory_append",
  "verification_append",
  "state_summary",
]);

const DESTRUCTIVE_COMMANDS = [
  /\brm\s+(?:-\S*\s+)*-(?:[a-zA-Z]*[rR][a-zA-Z]*|-recursive)\b/i,
  /\bshred\b/i,
  /\bdd\s+if=/i,
  /\bmkfs\b/i,
  /\bchmod\s+777\b/i,
  /\bchown\b[^\n]*\s\/(?:\s|$)/i,
  /\bfind\b[^\n]*\s-delete\b/i,
  /\bkubectl\s+delete\b/i,
  /\bdocker\s+(?:rm|rmi|system\s+prune|volume\s+rm)\b/i,
  /\btruncate\s+-s\s+0\b/i,
];

const PROTECTED_PATTERNS = [
  ".env",
  ".git/",
  "engagement/scope.yaml",
  "engagement/roe.yaml",
  "engagement/tool-policy.yaml",
  "engagement/tool-policy.json",
  "workspace/evidence/",
  "workspace/audit/",
  "/srv/data/pi-system/evidence/",
  "/srv/data/pi-system/audit/",
  ".pi/human-console/",
  ".pi/human-console-audit.jsonl",
  ".pi/engagement/",
  ".pi/engagement/audit/",
  ".pi/engagement/checkpoints/",
  ".pi/engagement/evidence/",
  ".pi/engagement/findings/",
  ".pi/engagement/hypotheses/",
  ".pi/engagement/memory/",
  ".pi/engagement/reports/",
  ".pi/engagement/tasks/",
  ".pi/engagement/verification/",
  // The data root before the rename; protected for as long as an existing engagement keeps using it.
  ".pi/pentest/",
  ".pi/pentest/audit/",
  ".pi/pentest/checkpoints/",
  ".pi/pentest/evidence/",
  ".pi/pentest/findings/",
  ".pi/pentest/hypotheses/",
  ".pi/pentest/memory/",
  ".pi/pentest/reports/",
  ".pi/pentest/tasks/",
  ".pi/pentest/verification/",
];

// Env-configured control paths are resolved per call and deliberately kept OUT of the
// literal PROTECTED_PATTERNS array above: verify.ts extracts that array verbatim to
// enforce secret-guard superset parity, so the static list must stay pure literals.
// Fail-closed: any PI_KIT_HUMAN_CONSOLE_DIR override is protected in addition to defaults.
function dynamicProtectedPaths(): string[] {
  const configured = process.env.PI_KIT_HUMAN_CONSOLE_DIR?.trim();
  if (!configured) return [];
  return [normalizePath(path.resolve(configured))];
}

const TARGET_ACTION_PATTERNS = [
  /\bhttp\b/i,
  /\bweb\./i,
  /\bburp\b/i,
  /\brequest\b/i,
  /\breplay\b/i,
  /\bscan\b/i,
  /\bfuzz\b/i,
  /\bexploit\b/i,
  /\bnetwork\b/i,
  /\btarget\b/i,
  /\brecon\b/i,
];

const TARGET_KEY_PATTERNS = [
  /url/i,
  /uri/i,
  /host/i,
  /hostname/i,
  /target/i,
  /endpoint/i,
  /baseUrl/i,
  /account/i,
  /port/i,
];

let cachedPolicy: ToolPolicyMetadata | null = null;
let cachedScopeRoe: ScopeRoe | null = null;
let policyMtime = 0;
let scopeMtime = 0;

/**
 * The data root before the rename (`.pi/pentest`), when it is the one in use: no operator root is set,
 * `.pi/engagement` does not exist yet, and `.pi/pentest` holds an audit chain. An existing engagement
 * keeps appending to its chain there instead of silently starting a second one.
 */
function legacyDataRoot(): string | undefined {
  if (process.env.PENTEST_DATA_ROOT) return undefined;
  const base = path.join(process.cwd(), ".pi");
  if (fs.existsSync(path.join(base, "engagement"))) return undefined;
  const legacy = path.join(base, "pentest");
  return fs.existsSync(path.join(legacy, "audit", "audit.jsonl")) ? legacy : undefined;
}

function dataRoot(): string {
  return process.env.PENTEST_DATA_ROOT || legacyDataRoot() || path.join(process.cwd(), ".pi", "engagement");
}

// The data root is the operator's (PENTEST_DATA_ROOT) or `.pi/engagement` in the workspace. Either way
// it bounds the write: the operator-set root itself is trusted as given (it may be a link the
// operator made), but a link or non-directory at any component below it is refused, so a
// repository that ships `<root>/evidence -> elsewhere` cannot redirect the data directories or the
// audit ledger. The default root is bounded by the workspace.
function dataWriteOptions(): SafeWriteOptions {
  return { root: process.env.PENTEST_DATA_ROOT || process.cwd() };
}

function ensureDirs(): void {
  for (const dir of [
    path.join(dataRoot(), "audit"),
    path.join(dataRoot(), "checkpoints"),
    path.join(dataRoot(), "evidence", "artifacts"),
    path.join(dataRoot(), "findings"),
    path.join(dataRoot(), "hypotheses"),
    path.join(dataRoot(), "memory"),
    path.join(dataRoot(), "reports"),
    path.join(dataRoot(), "tasks"),
    path.join(dataRoot(), "verification"),
  ]) {
    ensureDirSafe(dir, dataWriteOptions());
  }
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortJson(value), null, 2);
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, nested]) => [key, sortJson(nested)])
  );
}

function hashValue(value: unknown): string {
  return crypto.createHash("sha256").update(stableJson(value)).digest("hex");
}

function hashAction(toolName: string, input: unknown): string {
  return hashValue({ toolName, input });
}

function fileHash(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    return crypto.createHash("sha256").update(fs.readFileSync(candidate)).digest("hex");
  }
  return null;
}

function firstExistingPath(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function readTextIfExists(candidates: string[]): string {
  const candidate = firstExistingPath(candidates);
  return candidate ? fs.readFileSync(candidate, "utf8") : "";
}

function statMtime(paths: string[]): number {
  let newest = 0;
  for (const candidate of paths) {
    try {
      newest = Math.max(newest, fs.statSync(candidate).mtimeMs);
    } catch { /* missing candidate: ignored */ }
  }
  return newest;
}

function yamlScalar(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "");
}

function parseInlineList(value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) return [];
  return trimmed
    .slice(1, -1)
    .split(",")
    .map((item) => yamlScalar(item))
    .filter(Boolean);
}

function collectYamlList(text: string, pathKeys: string[]): string[] {
  const lines = text.split(/\r?\n/);
  const values: string[] = [];
  const stack: Array<{ indent: number; key: string }> = [];

  for (const rawLine of lines) {
    const withoutComment = rawLine.replace(/\s+#.*$/, "");
    if (!withoutComment.trim()) continue;
    const indent = withoutComment.search(/\S/);
    while (stack.length && indent <= (stack.at(-1)?.indent ?? -1)) stack.pop();

    const keyMatch = withoutComment.match(/^\s*([A-Za-z0-9_-]+):\s*(.*)$/);
    if (keyMatch) {
      const key = keyMatch[1] ?? "";
      const rest = (keyMatch[2] ?? "").trim();
      const candidatePath = [...stack.map((entry) => entry.key), key];
      if (candidatePath.join(".") === pathKeys.join(".")) values.push(...parseInlineList(rest));
      stack.push({ indent, key });
      continue;
    }

    const listMatch = withoutComment.match(/^\s*-\s*(.+?)\s*$/);
    if (listMatch?.[1] !== undefined && stack.map((entry) => entry.key).join(".") === pathKeys.join(".")) values.push(yamlScalar(listMatch[1]));
  }

  return values;
}

function collectYamlScalar(text: string, key: string, fallback: string): string {
  const match = text.match(new RegExp(`(?:^|\\n)${key}:\\s*([^\\r\\n#]+)`));
  return match?.[1] !== undefined ? yamlScalar(match[1]) : fallback;
}

function collectTestingWindows(text: string): Array<{ days: string[]; start: string; end: string }> {
  const lines = text.split(/\r?\n/);
  const windows: Array<{ days: string[]; start: string; end: string }> = [];
  let inWindows = false;
  let current: { days: string[]; start: string; end: string } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+#.*$/, "");
    if (/^testing_windows:\s*$/.test(line)) {
      inWindows = true;
      continue;
    }
    if (inWindows && /^\S/.test(line) && !/^testing_windows:/.test(line)) {
      if (current) windows.push(current);
      break;
    }
    if (!inWindows || !line.trim()) continue;

    const itemDays = line.match(/^\s*-\s*days:\s*(\[.*\])\s*$/);
    if (itemDays?.[1] !== undefined) {
      if (current) windows.push(current);
      current = { days: parseInlineList(itemDays[1]), start: "", end: "" };
      continue;
    }
    const start = line.match(/^\s*start:\s*(.+?)\s*$/);
    if (start?.[1] !== undefined && current) current.start = yamlScalar(start[1]);
    const end = line.match(/^\s*end:\s*(.+?)\s*$/);
    if (end?.[1] !== undefined && current) current.end = yamlScalar(end[1]);
  }

  if (current) windows.push(current);
  return windows.filter((window) => window.days.length && window.start && window.end);
}

function policyPaths(): string[] {
  return [
    path.join(process.cwd(), "engagement", "tool-policy.json"),
    path.join(process.cwd(), "engagement", "tool-policy.example.json"),
  ];
}

function scopeRoePaths(): string[] {
  return [
    path.join(process.cwd(), "engagement", "scope.yaml"),
    path.join(process.cwd(), "engagement", "scope.example.yaml"),
    path.join(process.cwd(), "engagement", "roe.yaml"),
    path.join(process.cwd(), "engagement", "roe.example.yaml"),
  ];
}

function loadPolicy(): ToolPolicyMetadata {
  for (const candidate of policyPaths()) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf8")) as unknown;
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      audit({ event: "policy_metadata_load_error", path: candidate, error: String(error) });
      return {};
    }
  }
  return {};
}

function loadScopeRoe(): ScopeRoe {
  const scopeCandidates = [
    path.join(process.cwd(), "engagement", "scope.yaml"),
    path.join(process.cwd(), "engagement", "scope.example.yaml"),
  ];
  const roeCandidates = [
    path.join(process.cwd(), "engagement", "roe.yaml"),
    path.join(process.cwd(), "engagement", "roe.example.yaml"),
  ];
  const scopeText = readTextIfExists(scopeCandidates);
  const roeText = readTextIfExists(roeCandidates);
  const errors: string[] = [];

  if (!scopeText) errors.push("scope_overlay_missing");
  if (!roeText) errors.push("roe_overlay_missing");

  const scopeRoe = {
    scope_hash: fileHash(scopeCandidates),
    roe_hash: fileHash(roeCandidates),
    allowed_hosts: collectYamlList(scopeText, ["allowed_assets", "web", "hosts"]).map((item) => item.toLowerCase()),
    denied_hosts: collectYamlList(scopeText, ["denied_assets", "hosts"]).map((item) => item.toLowerCase()),
    allowed_url_prefixes: collectYamlList(scopeText, ["allowed_assets", "web", "url_prefixes"]),
    denied_url_prefixes: collectYamlList(scopeText, ["denied_assets", "url_prefixes"]),
    allowed_methods: collectYamlList(scopeText, ["allowed_assets", "web", "methods"]).map((item) => item.toUpperCase()),
    always_denied: collectYamlList(roeText, ["always_denied"]).map((item) => item.toLowerCase()),
    timezone: collectYamlScalar(roeText, "timezone", "UTC"),
    testing_windows: collectTestingWindows(roeText),
    errors,
  };

  if (!scopeRoe.allowed_hosts.length && !scopeRoe.allowed_url_prefixes.length) errors.push("scope_allowed_web_targets_missing");
  if (!scopeRoe.testing_windows.length) errors.push("roe_testing_windows_missing");
  return scopeRoe;
}

function getPolicy(): ToolPolicyMetadata {
  const mtime = statMtime(policyPaths());
  if (cachedPolicy === null || mtime !== policyMtime) {
    cachedPolicy = loadPolicy();
    policyMtime = mtime;
  }
  return cachedPolicy;
}

function getScopeRoe(): ScopeRoe {
  const mtime = statMtime(scopeRoePaths());
  if (cachedScopeRoe === null || mtime !== scopeMtime) {
    cachedScopeRoe = loadScopeRoe();
    scopeMtime = mtime;
  }
  return cachedScopeRoe;
}

function readLastChainRecord(file: string): { sequence: number; record_hash: string } {
  if (!fs.existsSync(file)) return { sequence: 0, record_hash: "" };
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  const last = lines.at(-1);
  if (!last) return { sequence: 0, record_hash: "" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(last);
  } catch (error) {
    // Fail closed: a corrupt audit-chain tail must not silently reset the sequence
    // (that would re-use sequence numbers) nor crash with an opaque SyntaxError.
    throw new Error(`corrupt audit chain record in ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  // Every record this file writes has a positive integer sequence and a record hash. A tail
  // without them (null, a number, a string, an array, a stray object) is corruption too:
  // reading it as "sequence 0" would re-use sequence numbers and restart the hash chain.
  const sequence = field(parsed, "sequence");
  const recordHash = field(parsed, "record_hash");
  if (!isRecord(parsed) || typeof sequence !== "number" || !Number.isInteger(sequence) || sequence < 1 || typeof recordHash !== "string" || !recordHash) {
    throw new Error(`corrupt audit chain record in ${file}: not a chained record`);
  }
  return { sequence, record_hash: recordHash };
}

function appendChainedJsonl(file: string, record: Record<string, unknown>): void {
  ensureDirs();
  const previous = readLastChainRecord(file);
  const chained = { schema_version: LEDGER_SCHEMA_VERSION, sequence: previous.sequence + 1, previous_hash: previous.record_hash, ...record };
  // Written without following a committed symlink below the data root (./shared/safe-fs.ts).
  appendFileSafe(file, `${JSON.stringify({ ...chained, record_hash: hashValue(chained) })}\n`, dataWriteOptions());
}

// Returns whether the record reached the evidence chain. Never throws: a corrupt or
// unwritable chain must not crash the host or strand a broker promise. Informational and
// block events stay best-effort; every path that lets an action run goes through
// auditOrBlock so an action is never allowed without its audit record.
function audit(event: Record<string, unknown>): boolean {
  try {
    appendChainedJsonl(path.join(dataRoot(), "audit", "audit.jsonl"), {
      timestamp: new Date().toISOString(),
      capability_id: CAPABILITY_ID,
      ...event,
    });
    return true;
  } catch (error) {
    process.stderr.write(`[engagement-governance] audit write failed: ${error instanceof Error ? error.message : String(error)}\n`);
    return false;
  }
}

// Fail closed: an allow/approve decision that cannot be recorded blocks the action.
function auditOrBlock(event: Record<string, unknown>): { block: true; reason: string } | undefined {
  if (audit(event)) return undefined;
  return { block: true, reason: "Engagement audit chain is not writable; action blocked because it could not be recorded" };
}

function normalizePath(value: string): string {
  return value.replace(/\\/g, "/").replace(/\/+/g, "/");
}

function extractCandidatePath(input: unknown): unknown {
  return field(input, "path") || field(input, "file") || field(input, "filePath") || field(input, "target") || field(input, "targetFile");
}

function isProtectedPath(candidate: unknown): boolean {
  if (!candidate) return false;
  // A non-string path could not be normalised and threw here before typing; keep throwing so
  // pi refuses the tool call rather than treating an unreadable path as unprotected.
  if (typeof candidate !== "string") throw new Error("engagement-governance: tool path is not a string");
  const normalized = normalizePath(candidate);
  // `.env` protection targets secret files; checked-in templates use a well-known suffix and
  // carry no secrets, so they are exempt. Real `.env`, `.env.local`, `.env.production` etc.
  // still match the substring scan below.
  const base = normalized.split("/").pop() ?? "";
  if (base === ".env.example" || base === ".env.sample") return false;
  if (PROTECTED_PATTERNS.some((pattern) => normalized === pattern || normalized.includes(pattern))) return true;
  const absolute = normalizePath(path.resolve(candidate));
  return dynamicProtectedPaths().some((prefix) => absolute === prefix || absolute.startsWith(`${prefix}/`));
}

function isDestructiveBash(input: unknown): boolean {
  const command = stringOf(field(input, "command") || "");
  return DESTRUCTIVE_COMMANDS.some((pattern) => pattern.test(command));
}

function commandTouchesProtectedPath(input: unknown): boolean {
  // Strip template filenames first: `cat .env.example` is safe, but `cp .env.example .env`
  // still leaves a real `.env` token and is blocked by the substring scan below.
  const command = normalizePath(stringOf(field(input, "command") || "")).replace(/\.env\.(example|sample)\b/g, "");
  if (PROTECTED_PATTERNS.some((pattern) => command.includes(normalizePath(pattern).replace(/\*\*$/, "")))) return true;
  const prefixes = dynamicProtectedPaths();
  if (!prefixes.length) return false;
  if (prefixes.some((prefix) => command.includes(prefix))) return true;
  for (const rawToken of command.split(/\s+/)) {
    const token = rawToken.replace(/^["']|["']$/g, "");
    if (!token) continue;
    const resolved = normalizePath(path.resolve(process.cwd(), token));
    if (prefixes.some((prefix) => resolved === prefix || resolved.startsWith(`${prefix}/`))) return true;
  }
  return false;
}

function flattenInputStrings(value: unknown, keyPath = ""): Array<{ keyPath: string; value: string }> {
  if (typeof value === "string") return [{ keyPath, value }];
  if (Array.isArray(value)) return value.flatMap((nested, index) => flattenInputStrings(nested, `${keyPath}[${index}]`));
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) =>
      flattenInputStrings(nested, keyPath ? `${keyPath}.${key}` : key)
    );
  }
  return [];
}

function targetCandidates(input: unknown): string[] {
  const candidates = new Set<string>();
  for (const entry of flattenInputStrings(input)) {
    const keyLooksTargeted = TARGET_KEY_PATTERNS.some((pattern) => pattern.test(entry.keyPath));
    const urlMatches = entry.value.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
    for (const url of urlMatches) candidates.add(url);
    if (keyLooksTargeted && entry.value.trim()) candidates.add(entry.value.trim());
  }
  return [...candidates];
}

function extractMethod(input: unknown): string | undefined {
  for (const entry of flattenInputStrings(input)) {
    if (/(^|\.)method$/i.test(entry.keyPath)) {
      const method = entry.value.trim().toUpperCase();
      if (/^[A-Z]{3,10}$/.test(method)) return method;
    }
  }
  return undefined;
}

// Parse a target exactly once and derive both the host to bind against and a normalized
// origin+pathname for prefix matching. URL parsing already ignores userinfo when
// reporting `.hostname`, so `https://allowed.test@evil/` binds to `evil`, not to the
// prefix before `@`. We additionally lowercase protocol/host and drop default ports, so
// `https://host:443/admin/x` and `https://HOST/admin/x` collapse onto the same canonical
// form as the configured `https://host/admin/x` prefix instead of slipping past it.
// Bare hosts (no scheme) keep host-only matching; they can never satisfy a URL prefix.
function parseTarget(target: string): { host: string; url: string } | null {
  const trimmed = target.trim();
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const defaultPort = (protocol === "http:" && parsed.port === "80") || (protocol === "https:" && parsed.port === "443");
    const port = defaultPort ? "" : parsed.port;
    return { host, url: `${protocol}//${host}${port ? `:${port}` : ""}${parsed.pathname || "/"}` };
  } catch {
    const host = trimmed.replace(/:\d+$/, "").toLowerCase();
    if (!/^[a-z0-9.-]+$/.test(host)) return null;
    return { host, url: `//${host}` };
  }
}

function normalizeUrlPrefix(prefix: string): string | null {
  const parsed = parseTarget(prefix);
  return parsed ? parsed.url : null;
}

function targetInScope(target: string, scopeRoe: ScopeRoe): boolean {
  const parsed = parseTarget(target);
  if (!parsed) return false;
  if (scopeRoe.denied_hosts.includes(parsed.host)) return false;
  // Denied and allowed prefixes are both tested against the same normalized
  // origin+pathname, so a denial cannot be laundered away by normalization (nor by a
  // port/userinfo/case variant the raw `startsWith` check previously missed).
  const matchesPrefix = (prefix: string): boolean => {
    const normalized = normalizeUrlPrefix(prefix);
    return normalized !== null && parsed.url.startsWith(normalized);
  };
  if (scopeRoe.denied_url_prefixes.some(matchesPrefix)) return false;
  if (scopeRoe.allowed_url_prefixes.length && scopeRoe.allowed_url_prefixes.some(matchesPrefix)) return true;
  return scopeRoe.allowed_hosts.includes(parsed.host);
}

function localTimeParts(timezone: string): { day: string; minutes: number } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const hour = Number(values.hour);
    const minute = Number(values.minute);
    if (!values.weekday || Number.isNaN(hour) || Number.isNaN(minute)) return null;
    return { day: values.weekday, minutes: hour * 60 + minute };
  } catch {
    return null;
  }
}

function parseClock(value: string): number | null {
  const match = value.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function withinTestingWindow(scopeRoe: ScopeRoe): boolean {
  const current = localTimeParts(scopeRoe.timezone);
  if (!current) return false;
  return scopeRoe.testing_windows.some((window) => {
    if (!window.days.includes(current.day)) return false;
    const start = parseClock(window.start);
    const end = parseClock(window.end);
    if (start === null || end === null) return false;
    if (start <= end) return current.minutes >= start && current.minutes <= end;
    return current.minutes >= start || current.minutes <= end;
  });
}

function capabilityFor(toolName: string, input: unknown): string {
  if (toolName === "mcp") {
    const tool = field(input, "tool");
    if (typeof tool === "string") return `mcp.tool.${tool}`;
    if (typeof field(input, "search") === "string") return "mcp.search";
    if (field(input, "list") || field(input, "tools")) return "mcp.list";
    const describe = field(input, "describe");
    if (typeof describe === "string") return `mcp.describe.${describe}`;
    const connect = field(input, "connect");
    if (typeof connect === "string") return `mcp.connect.${connect}`;
    return "mcp.unknown";
  }
  if (toolName === "bash") return "shell.execute";
  if (toolName === "write") return "file.write";
  if (toolName === "edit") return "file.edit";
  return toolName;
}

function metadataFor(policy: ToolPolicyMetadata, capability: string): ToolMetadata {
  const direct = policy.tools?.[capability];
  if (direct) return direct;
  const unprefixed = policy.tools?.[capability.replace(/^mcp\.tool\./, "")];
  if (unprefixed) return unprefixed;
  return {};
}

function riskClassFor(toolName: string, capability: string, metadata: ToolMetadata): string {
  if (metadata.risk_class) return metadata.risk_class;
  if (READ_ONLY_TOOLS.has(toolName) || capability === "mcp.search" || capability === "mcp.list" || capability.startsWith("mcp.describe.")) return "read_only";
  return "active";
}

function containsDeniedRoeAction(input: unknown, capability: string, metadata: ToolMetadata, scopeRoe: ScopeRoe): string | null {
  const haystack = stableJson({ capability, action_type: metadata.action_type || "", risk_class: metadata.risk_class || "", input }).toLowerCase();
  for (const denied of scopeRoe.always_denied) {
    const normalized = denied.replace(/_/g, " ");
    if (haystack.includes(denied) || haystack.includes(normalized)) return denied;
  }
  return null;
}

type EngagementState = "none" | "partial" | "complete";

// "No engagement" means BOTH overlays absent. Exactly one overlay present is a partial
// (broken) engagement and must fail closed; both present is complete regardless of any
// remaining content errors, which are surfaced separately by `scopeRoe.errors`.
function engagementState(scopeRoe: ScopeRoe): EngagementState {
  const scopeMissing = scopeRoe.errors.includes("scope_overlay_missing");
  const roeMissing = scopeRoe.errors.includes("roe_overlay_missing");
  if (scopeMissing && roeMissing) return "none";
  if (scopeMissing || roeMissing) return "partial";
  return "complete";
}

function targetScopeRequired(capability: string, input: unknown, metadata: ToolMetadata, riskClass: string): boolean {
  if (riskClass === "read_only" || riskClass === "unknown") return false;
  // Local filesystem mutations are never network target actions. `targetCandidates()`
  // scrapes any string in the tool input for URLs, so ordinary source/doc edits whose
  // *content* merely mentions a URL (comments, README links) were misclassified as
  // target actions and blocked whenever no engagement scope/ROE existed (F-03, cf. F-02
  // which fixed the same misfire for MCP-only mode). Scope/ROE still gates every real
  // target action (MCP/network calls) exactly as before.
  if (capability === "file.write" || capability === "file.edit") return false;
  const actionText = `${capability} ${metadata.action_type || ""} ${metadata.server || ""} ${metadata.tool_name || ""}`;
  if (TARGET_ACTION_PATTERNS.some((pattern) => pattern.test(actionText))) return true;
  return targetCandidates(input).length > 0;
}

function checkScopeRoe(capability: string, input: unknown, metadata: ToolMetadata, riskClass: string): ScopeCheck {
  const scopeRoe = getScopeRoe();
  const denied = containsDeniedRoeAction(input, capability, metadata, scopeRoe);
  if (denied) return { ok: false, reason: `roe_always_denied:${denied}` };
  if (!targetScopeRequired(capability, input, metadata, riskClass)) return { ok: true, reason: "scope_not_required_for_local_or_non_target_action" };
  // No engagement configured = ordinary coding / local work. Scope and ROE overlays only
  // have meaning against an authorised target set, so without them there is nothing to
  // enforce. Enforcement turns on the moment a real engagement exists (scope.yaml +
  // roe.yaml), preserving the engagement gate while unblocking general development (F-04,
  // cf. F-02 for MCP-only mode and F-03 for local file mutations). A *partial* engagement
  // (exactly one overlay present) is a broken configuration, not "no engagement": it
  // must fail closed instead of silently disabling scope/ROE enforcement.
  if (engagementState(scopeRoe) === "none") {
    return { ok: true, reason: "scope_roe_not_required_no_engagement" };
  }
  if (scopeRoe.errors.length) return { ok: false, reason: `scope_roe_invalid:${scopeRoe.errors.join(",")}` };
  if (!withinTestingWindow(scopeRoe)) return { ok: false, reason: "outside_testing_window" };

  const method = extractMethod(input);
  if (method && scopeRoe.allowed_methods.length && !scopeRoe.allowed_methods.includes(method)) return { ok: false, reason: `method_out_of_scope:${method}`, method };

  const targets = targetCandidates(input);
  if (!targets.length) return { ok: false, reason: "target_missing_for_target_action" };
  const accepted = targets.find((target) => targetInScope(target, scopeRoe));
  if (!accepted) return { ok: false, reason: "target_out_of_scope", target: targets[0], method };
  return { ok: true, reason: "target_in_scope", target: accepted, method };
}

// MCP-only lockdown exists to force target-touching actions through the audited
// governance MCP path during an active engagement. Defaulting it "on" whenever
// this extension merely loads - which several general coding profiles (balanced,
// long-horizon, autonomous, self-improving) do for its other features (protected-path
// checks, destructive-bash denial, audit trail) - blocked ordinary write/edit/bash use
// with no documented way out (F-02). Default MCP-only to the presence of a real,
// complete engagement configuration (engagement/scope.yaml + engagement/roe.yaml, both
// valid); PI_ALLOW_DIRECT_TOOLS remains an explicit operator override in either
// direction ("1" force-allow even mid-engagement, "0" force-lockdown even without one).
function directToolsAllowed(): boolean {
  const override = process.env.PI_ALLOW_DIRECT_TOOLS;
  if (override === "1") return true;
  if (override === "0") return false;
  // Only a genuinely absent engagement leaves direct tools enabled. A partial or
  // otherwise invalid engagement is not "no engagement": it locks down (fail closed)
  // rather than disabling scope/ROE enforcement (previously any error, including a
  // lone missing roe.yaml, flipped this to true).
  return engagementState(getScopeRoe()) === "none";
}

function isGovernanceMcpTool(toolName: string, input: unknown, metadata: ToolMetadata): boolean {
  const tool = field(input, "tool");
  if (toolName !== "mcp" || typeof tool !== "string") return false;
  if (field(input, "server") !== GOVERNANCE_MCP_SERVER) return false;
  const originalToolName = stringOf(metadata.tool_name || tool.replace(`${GOVERNANCE_MCP_SERVER}_`, ""));
  return metadata.server === GOVERNANCE_MCP_SERVER && GOVERNANCE_MCP_TOOLS.has(originalToolName);
}

function approvalEnvelope(toolName: string, capability: string, input: unknown, riskClass: string, metadata: ToolMetadata): Record<string, unknown> {
  const scopeRoe = getScopeRoe();
  const actionHash = hashAction(toolName, input);
  const envelope = {
    schema_version: 1,
    capability_id: CAPABILITY_ID,
    timestamp: new Date().toISOString(),
    tool_name: toolName,
    capability,
    mcp_tool_name: toolName === "mcp" ? strField(input, "tool") ?? null : null,
    server_identity: toolName === "mcp" ? strField(input, "server") ?? null : null,
    risk_class: riskClass,
    approval_class: metadata.approval_class || riskClass,
    action_type: metadata.action_type || "unknown",
    expected_side_effects: riskClass === "read_only" ? "none" : "operator-reviewed active effects",
    expected_evidence: metadata.expected_evidence || "operator-reviewed evidence record when target-derived",
    action_hash: actionHash,
    scope_hash: scopeRoe.scope_hash,
    roe_hash: scopeRoe.roe_hash,
    scope_roe_summary: {
      allowed_hosts: scopeRoe.allowed_hosts,
      allowed_url_prefixes: scopeRoe.allowed_url_prefixes,
      denied_hosts: scopeRoe.denied_hosts,
      denied_url_prefixes: scopeRoe.denied_url_prefixes,
      timezone: scopeRoe.timezone,
      testing_windows: scopeRoe.testing_windows,
      always_denied: scopeRoe.always_denied,
      errors: scopeRoe.errors,
    },
    exact_input: sortJson(input),
  };
  return { ...envelope, envelope_hash: hashValue(envelope) };
}

function actionCard(toolName: string, capability: string, input: unknown, riskClass: string, actionHash: string): string {
  return [`Tool: ${toolName}`, `Capability: ${capability}`, `Risk: ${riskClass}`, `Action hash: ${actionHash}`, "", stableJson(input)].join("\n");
}

function humanConsoleWriteOptions(file: string): SafeWriteOptions {
  const configured = process.env.PI_KIT_HUMAN_CONSOLE_DIR?.trim();
  return configured && piWorkspaceOf(configured) === undefined ? { root: configured } : piWorkspaceOptions(file);
}

function humanConsoleApproval(ctx: ExtensionContext, toolName: string, input: unknown, riskClass: string, body: string, signal?: AbortSignal): Promise<{ approved: boolean; timedOut: boolean }> {
  const root = process.env.PI_KIT_HUMAN_CONSOLE_DIR?.trim() || path.join(process.cwd(), ".pi", "human-console");
  const pending = path.join(root, "pending"); const resolved = path.join(root, "resolved");
  const id = crypto.randomUUID(); const timeoutMs = cardTimeoutMs();
  // Only an answer the console signed for these exact bytes counts (console-auth.ts); no usable key, no approval.
  const key = loadConsoleKey({ create: false });
  if (!key.ok) { audit({ event: "human_console_key_unusable", toolName, id, why: key.why }); return Promise.resolve({ approved: false, timedOut: true }); }
  const pendingText = JSON.stringify({ id, kind: "approval", createdAt: new Date().toISOString(), requester: { pid: process.pid, sessionId: field(ctx, "sessionId") || null, agent: field(field(ctx, "agent"), "name") || field(ctx, "agentName") || "root" }, toolName, input, riskClass, reason: "engagement_action", title: "Approve engagement action?", body, autoModeRationale: null, timeoutMs });
  const digest = requestDigest(pendingText);
  try {
    ensureDirSafe(pending, humanConsoleWriteOptions(pending));
    ensureDirSafe(resolved, humanConsoleWriteOptions(resolved));
    writeFileSafe(path.join(pending, `${id}.json`), pendingText, humanConsoleWriteOptions(pending));
  } catch (error) {
    audit({ event: "human_console_request_unfilable", toolName, id, why: error instanceof Error ? error.message : String(error) });
    return Promise.resolve({ approved: false, timedOut: true });
  }
  audit({ event: "human_console_pending", toolName, id });
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const finish = (result: { approved: boolean; timedOut: boolean }) => {
      clearInterval(timer);
      try { fs.unlinkSync(path.join(pending, `${id}.json`)); } catch { /* already gone */ }
      try { fs.unlinkSync(path.join(resolved, `${id}.json`)); } catch { /* already gone */ }
      resolve(result);
    };
    const timer = setInterval(() => {
      let value: unknown;
      try { value = JSON.parse(fs.readFileSync(path.join(resolved, `${id}.json`), "utf8")); } catch { value = undefined; /* waiting */ }
      if (value !== undefined) {
        const checked = verifyAnswer(key.key, { id, requestDigest: digest }, value);
        if (checked.ok) { finish({ approved: checked.approved, timedOut: false }); audit({ event: "human_console_resolved", toolName, id, approved: checked.approved }); return; }
        audit({ event: "human_console_answer_rejected", toolName, id, why: checked.why }); // forged or foreign: dropped, the wait goes on
        try { fs.unlinkSync(path.join(resolved, `${id}.json`)); } catch { /* already gone */ }
      }
      if (signal?.aborted || Date.now() >= deadline) { finish({ approved: false, timedOut: true }); audit({ event: "human_console_timeout", toolName, id }); }
    }, 1000);
    timer.unref?.();
  });
}

// Protections registry (shared, in-process): a child started under this profile must load this
// governance layer too, so it records its name once its hooks are installed. Extensions are
// self-contained, so each carries this same small helper (see tool-firewall). It is a consistency
// check for launchers, not a boundary against code running in the same process.
const PROTECTIONS_KEY = busKey("protections", "provide");
/** What another protection may already have stored under the key (every copy of this helper stores a Set). */
interface RegistryLike extends Iterable<unknown> {
  add(name: string): unknown;
  has(name: string): unknown;
  list?: unknown;
}

function isRegistryLike(value: unknown): value is RegistryLike {
  return (typeof value === "object" || typeof value === "function") && value !== null
    && "add" in value && typeof value.add === "function"
    && "has" in value && typeof value.has === "function"
    && Symbol.iterator in value && typeof value[Symbol.iterator] === "function";
}

function registerProtection(name: string): void {
  try {
    const g = globalThis as Record<symbol, unknown>;
    const existing = g[PROTECTIONS_KEY];
    let reg: RegistryLike;
    if (isRegistryLike(existing)) reg = existing;
    else {
      reg = new (class ProtectionRegistry extends Set<string> {})();
      g[PROTECTIONS_KEY] = reg;
    }
    reg.add(name);
    if (typeof reg.list !== "function") Object.defineProperty(reg, "list", { value: () => [...reg].map(String).sort(), enumerable: false, configurable: true });
  } catch {
    /* the registry must never break the protection itself */
  }
}

export default function engagementGovernance(pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    ensureDirs();
    cachedPolicy = loadPolicy();
    policyMtime = statMtime(policyPaths());
    cachedScopeRoe = loadScopeRoe();
    scopeMtime = statMtime(scopeRoePaths());
    audit({ event: "session_start" });
    ctx.ui?.notify?.("engagement-governance: loaded", "info");
    const legacy = legacyDataRoot();
    if (legacy) {
      ctx.ui?.notify?.(`engagement-governance: continuing the existing audit chain under ${legacy}. To use .pi/engagement, move that directory there (mv .pi/pentest .pi/engagement).`, "warning");
    }
  });

  pi.on("tool_call", async (event, ctx) => {
    const toolName = stringOf(event.toolName || field(event, "name") || "unknown");
    const input: unknown = event.input || {};
    const capability = capabilityFor(toolName, input);
    const actionHash = hashAction(toolName, input);

    if (READ_ONLY_TOOLS.has(toolName)) {
      audit({ event: "tool_allowed", toolName, capability, actionHash, reason: "read_only_builtin" });
      return undefined;
    }

    // workflow_control is exempt only for the actions that stop work: resume and skip let a run go on.
    const launchingControl = toolName === "workflow_control" && !["pause", "stop"].includes(stringOf(field(input, "action")));
    if (KIT_FIRST_PARTY_TOOLS.has(toolName) && !launchingControl) {
      return auditOrBlock({ event: "tool_allowed", toolName, capability, actionHash, reason: "kit_first_party_tool" });
    }

    if (toolName !== "mcp" && !directToolsAllowed()) {
      audit({ event: "tool_blocked", toolName, capability, actionHash, reason: "mcp_only_mode" });
      return { block: true, reason: "MCP-only mode is enabled; direct tools require PI_ALLOW_DIRECT_TOOLS=1" };
    }

    if ((toolName === "write" || toolName === "edit") && isProtectedPath(extractCandidatePath(input))) {
      audit({ event: "tool_blocked", toolName, capability, actionHash, reason: "protected_path" });
      return { block: true, reason: "Protected engagement path cannot be modified by model tools" };
    }

    if (toolName === "bash" && isDestructiveBash(input)) {
      audit({ event: "tool_blocked", toolName, capability, actionHash, reason: "destructive_command" });
      return { block: true, reason: "Destructive command denied by engagement governance" };
    }

    if (toolName === "bash" && commandTouchesProtectedPath(input)) {
      audit({ event: "tool_blocked", toolName, capability, actionHash, reason: "protected_path_shell_command" });
      return { block: true, reason: "Shell command touches protected evidence, audit, engagement, or repository control paths" };
    }

    const metadata = metadataFor(getPolicy(), capability);
    const riskClass = riskClassFor(toolName, capability, metadata);
    const envelope = approvalEnvelope(toolName, capability, input, riskClass, metadata);

    if (isGovernanceMcpTool(toolName, input, metadata)) {
      return auditOrBlock({ event: "tool_allowed", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, reason: "local_governance_mcp_tool" });
    }

    const scopeCheck = checkScopeRoe(capability, input, metadata, riskClass);
    if (!scopeCheck.ok) {
      audit({
        event: "tool_blocked",
        toolName,
        capability,
        actionHash,
        approval_envelope: envelope,
        risk_class: riskClass,
        reason: "scope_roe_enforcement",
        scope_roe_reason: scopeCheck.reason,
        target: scopeCheck.target || null,
        method: scopeCheck.method || null,
      });
      return { block: true, reason: `Scope/ROE enforcement blocked action: ${scopeCheck.reason}` };
    }

    if (!targetScopeRequired(capability, input, metadata, riskClass)) {
      return auditOrBlock({ event: "tool_allowed", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, reason: scopeCheck.reason });
    }

    audit({ event: "approval_requested", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, scope_roe_reason: scopeCheck.reason });
    // The wait for a human can outlast the answer above: a testing window closes, a scope file changes.
    // Ask again after the wait, so an approval never runs on a stale answer.
    const scopeChanged = (): { block: true; reason: string } | undefined => {
      const again = checkScopeRoe(capability, input, metadata, riskClass);
      if (again.ok) return undefined;
      audit({ event: "tool_blocked", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, reason: "scope_roe_changed", scope_roe_reason: again.reason, target: again.target || null, method: again.method || null });
      return { block: true, reason: `Scope/ROE enforcement blocked action: ${again.reason}` };
    };
    if (!ctx.hasUI || !ctx.ui?.confirm) {
      const outcome = await humanConsoleApproval(ctx, toolName, input, riskClass, actionCard(toolName, capability, input, riskClass, actionHash), ctx.signal);
      if (outcome.approved) {
        const changed = scopeChanged();
        if (changed) return changed;
        return auditOrBlock({ event: "tool_approved", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, approval: "once" });
      }
      audit({ event: "tool_blocked", toolName, capability, actionHash, approval_envelope: envelope, reason: "approval_required_without_ui" });
      return { block: true, reason: "Human approval required, but no interactive UI is available" };
    }

    // This card starts on Yes: a key typed into an open overlay must not answer it (V-02). The hold and
    // the card share the console's timeout, so an overlay left open fails closed instead of parking this.
    const asked = await showWhenFree(
      async (card) => {
        const beforeCard = scopeChanged();
        if (beforeCard) return { blocked: beforeCard };
        const deadline = Date.now() + card.timeout;
        const approved = await ctx.ui.confirm("Approve engagement action?", actionCard(toolName, capability, input, riskClass, actionHash), card);
        return { approved, deadline };
      },
      { signal: ctx.signal, rawTimeout: true, onHeld: (holder) => ctx.ui.notify?.(`engagement-governance: ${toolName} is waiting for approval; close ${holder} to see it.`, "warning") },
    );
    if (asked.kind !== "shown") {
      const aborted = asked.kind === "aborted";
      audit({ event: "tool_blocked", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, reason: aborted ? "aborted_while_input_held" : "timed_out_while_input_held" });
      return { block: true, reason: aborted ? "Request aborted before the approval card could be shown" : "Human approval required, but an open overlay held the card until the timeout" };
    }
    if ("blocked" in asked.value) return asked.value.blocked;
    if (!asked.value.approved) {
      // pi dismisses the card at the deadline or on an abort, and both read as No here.
      const reason = ctx.signal?.aborted ? "aborted_at_approval" : Date.now() >= asked.value.deadline ? "approval_timeout" : "operator_denied";
      audit({ event: "tool_blocked", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, reason });
      return { block: true, reason: reason === "operator_denied" ? "Operator denied engagement action" : "Human approval required, but no answer arrived" };
    }
    const afterYes = scopeChanged();
    if (afterYes) return afterYes;

    return auditOrBlock({ event: "tool_approved", toolName, capability, actionHash, approval_envelope: envelope, risk_class: riskClass, approval: "once" });
  });

  pi.registerCommand("engagement:reload-policy", {
    description: "Reload engagement policy metadata and scope/ROE files from disk immediately",
    handler: async (_args, ctx) => {
      cachedPolicy = null;
      cachedScopeRoe = null;
      policyMtime = 0;
      scopeMtime = 0;
      ctx.ui.notify("engagement-governance: policy metadata and scope/ROE cache cleared", "info");
    },
  });

  pi.registerCommand("engagement:status", {
    description: "Show engagement data-root and governance status",
    handler: async (_args, ctx) => {
      ensureDirs();
      const scope = getScopeRoe();
      ctx.ui.notify(`Engagement data root: ${dataRoot()} scope_errors=${scope.errors.join(",") || "none"}`, "info");
    },
  });

  pi.registerCommand("engagement:actions", {
    description: "Show where action approvals are audited",
    handler: async (_args, ctx) => {
      ctx.ui.notify(`Audit log: ${path.join(dataRoot(), "audit", "audit.jsonl")}`, "info");
    },
  });

  registerProtection("engagement-governance");
}
