// Shared eval harness helpers. Deterministic and fully offline — extensions are transpiled
// with the TypeScript compiler and driven with a fake pi API. No model, no network.
import fs from "node:fs";
import { execFile } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { createEventBus, type EventBusController } from "@earendil-works/pi-coding-agent";
import type {
  AgentBeforeSettleEventResult,
  AgentToolResult,
  BeforeAgentStartEventResult,
  ContextEventResult,
  ExecOptions,
  ExecResult,
  ExtensionAPI,
  InputEventResult,
  MessageEndEventResult,
  RegisteredCommand,
  ResourcesDiscoverResult,
  SessionBeforeCompactResult,
  SessionBeforeForkResult,
  SessionBeforeSwitchResult,
  SessionBeforeTreeResult,
  SlashCommandInfo,
  ToolCallEventResult,
  ToolDefinition,
  ToolResultEventResult,
  TurnEndEventResult,
  UserBashEventResult,
} from "@earendil-works/pi-coding-agent";
import { WORKSPACE_ROOT } from "../lib/paths.ts";

export const ROOT = WORKSPACE_ROOT;
// `check-all --jobs` gives each concurrent worker its own cache directory through this variable,
// so two checks never rewrite (or import) the same cached module. A sequential run keeps the
// shared checkout cache. isolateKitEnv() keeps this variable, the one PI_* name it does: the cache
// is infrastructure of the test run, not configuration of an installation.
const CACHE_DIR = process.env.PI_EVAL_CACHE_DIR
  ? path.resolve(process.env.PI_EVAL_CACHE_DIR)
  : path.join(ROOT, "node_modules", ".cache", "pi-kit-eval");

/** The directory this process transpiles modules into (per-worker under `check-all --jobs`). */
export function evalCacheDir(): string {
  return CACHE_DIR;
}

const TS_COMPILER_OPTIONS = {
  module: ts.ModuleKind.ES2022,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2022,
  esModuleInterop: true,
};

const flatName = (relPath: string): string => relPath.replace(/[\\/:]/g, "_").replace(/\.ts$/, ".mjs");

// Transpile a single .ts module into CACHE_DIR, recursing into sibling ".ts" imports.
// Returns the compiled file path. Every module is rewritten on each call (no
// `existsSync` short-circuit): a stale sibling cache previously survived an edit to
// that sibling, so tests could silently run against old code. Sibling output names are
// derived from their repo-relative path (not `path.basename`), so two different
// extensions that each own a same-named sibling (e.g. several `todo-read.ts` copies)
// can no longer overwrite/reuse each other's compiled module.
const compiledThisRun = new Set<string>();
function compileModule(absSource: string): string {
  const relToRoot = path.relative(ROOT, absSource).split(path.sep).join("/");
  const outPath = path.join(CACHE_DIR, flatName(relToRoot));
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (compiledThisRun.has(absSource)) return outPath;
  compiledThisRun.add(absSource);

  const srcDir = path.dirname(absSource);
  let out = ts.transpileModule(fs.readFileSync(absSource, "utf8"), { compilerOptions: TS_COMPILER_OPTIONS }).outputText;

  // Sibling .ts modules imported with an explicit ".ts" specifier (e.g. vendor/subagent/
  // index.ts's `from "./agents.ts"`) must also be transpiled, not merely copied: Node
  // refuses native type-stripping for anything under node_modules (CACHE_DIR lives under
  // node_modules/.cache), so an un-transpiled .ts sibling would fail to load there even
  // though it loads fine from the real source tree. Rewrite the specifier to the
  // compiled sibling's flat filename and transpile it into CACHE_DIR too.
  out = out.replace(/from\s+(["'])(\.[^"']*)\.ts\1/g, (match: string, quote: string, specifier: string) => {
    const siblingSource = path.resolve(srcDir, `${specifier}.ts`);
    if (!fs.existsSync(siblingSource)) return match;
    compileModule(siblingSource);
    const siblingRel = path.relative(ROOT, siblingSource).split(path.sep).join("/");
    return `from ${quote}./${flatName(siblingRel)}${quote}`;
  });

  // Resolve import.meta.url to the *source* file, not the cache copy: extensions locate kit
  // resources relative to themselves (e.g. subagent -> packages/kit/agents), which only exist
  // relative to the real tree. Sibling assets are still copied below for older call sites.
  out = out.replace(/\bimport\.meta\.url\b/g, JSON.stringify(pathToFileURL(absSource).href));

  fs.writeFileSync(outPath, out);
  return outPath;
}

function compile(relativePath: string): string {
  // Logical paths used by tests/profile-check ("extensions/<name>/...", "vendor/<name>/...")
  // map onto the monorepo's package layout; real relative paths pass through.
  const normalized = relativePath.startsWith("extensions/")
    ? `packages/extensions/src/${relativePath.slice("extensions/".length)}`
    : relativePath.startsWith("vendor/")
      ? `packages/extensions/third_party/${relativePath.slice("vendor/".length)}`
      : relativePath;
  const sourcePath = path.join(ROOT, normalized);
  const outPath = compileModule(sourcePath);
  const srcDir = path.dirname(sourcePath);
  // Copy sibling assets so relative filesystem access based on import.meta.url resolves
  // from CACHE_DIR the same way it does from the real source directory: non-.ts files
  // (e.g. tool-firewall/default-policy.json), and sibling data DIRECTORIES (e.g.
  // orchestrator/agents/*.md, static templates read via fs.readdirSync at runtime, not
  // imported as modules).
  for (const f of fs.readdirSync(srcDir)) {
    const srcPath = path.join(srcDir, f);
    if (f.endsWith(".json") && f !== "extension.json") {
      fs.copyFileSync(srcPath, path.join(CACHE_DIR, f));
    } else if (fs.statSync(srcPath).isDirectory()) {
      fs.cpSync(srcPath, path.join(CACHE_DIR, f), { recursive: true });
    }
  }
  return outPath;
}

/**
 * Load a module through the transpile cache and return it whole (default + named exports).
 *
 * The caller states the module's shape as `T` (typically `typeof M` for an `import type * as M`
 * of the same source file): a loaded module cannot be validated against its own type at run time,
 * so this is where the test takes responsibility for it.
 */
export async function loadModule<T>(relativePath: string): Promise<T> {
  const compiled = compile(relativePath);
  // The one sanctioned dynamic import of a computed specifier (typescript-quality-plan.md,
  // "Dynamic code"): this function is the eval module loader. The specifier is always a file
  // this harness just wrote into CACHE_DIR from a repository path; the query string defeats
  // Node's module cache so each load sees the current source.
  const loaded: unknown = await import(`${pathToFileURL(compiled).href}?v=${Date.now()}-${Math.random()}`);
  return loaded as T;
}

/**
 * An extension's default export as the harness sees it: a function a test calls with a pi API
 * (usually `fakePi().api`, sometimes a test's own stand-in) and any extra dependencies the
 * extension takes. Which API members it uses is the extension's business, so `api` is unknown.
 */
export type ExtensionFactory = (api: unknown, ...deps: unknown[]) => unknown;

/** The default export of an extension module (`F` when the test states a different shape). */
export async function loadExtension<F = ExtensionFactory>(relativePath: string): Promise<F> {
  return (await loadModule<{ default: F }>(relativePath)).default;
}

/**
 * What a handler returns, per pi event, in pi's own types. Other events (pi's result-less ones
 * and any custom event) are `unknown`: the harness makes no claim about them.
 */
export interface PiEventResults {
  resources_discover: ResourcesDiscoverResult;
  session_before_switch: SessionBeforeSwitchResult;
  session_before_fork: SessionBeforeForkResult;
  session_before_compact: SessionBeforeCompactResult;
  session_before_tree: SessionBeforeTreeResult;
  context: ContextEventResult;
  context_with_system: ContextEventResult;
  before_agent_start: BeforeAgentStartEventResult;
  turn_end: TurnEndEventResult;
  agent_before_settle: AgentBeforeSettleEventResult;
  message_end: MessageEndEventResult;
  tool_call: ToolCallEventResult;
  tool_result: ToolResultEventResult;
  user_bash: UserBashEventResult;
  input: InputEventResult;
}

export type EventResult<K extends string> = K extends keyof PiEventResults ? PiEventResults[K] : unknown;

/**
 * An event handler as a test invokes it. Tests pass hand-built partial events and contexts, so
 * both are `unknown` here; the result is pi's result type for the event.
 */
export type FakeHandler<K extends string> = (event?: unknown, ctx?: unknown) => EventResult<K> | undefined | Promise<EventResult<K> | undefined>;

/** Any handler an extension registered with `pi.on`. */
export type RegisteredHandler = (event?: unknown, ctx?: unknown) => unknown;

/** A tool result as kit tools return it: pi's shape plus the `isError` flag pi passes through. */
export type FakeToolResult = AgentToolResult<unknown> & { isError?: boolean };

/** A tool an extension registered, with `execute` widened to accept the tests' fake contexts (and a null signal). */
export type FakeTool = Omit<ToolDefinition, "execute"> & {
  execute: (toolCallId: string, params: unknown, signal?: AbortSignal | null, onUpdate?: unknown, ctx?: unknown) => Promise<FakeToolResult>;
};

/**
 * The text of a tool result's content item (the first by default). Throws when that item is
 * missing or is not text, so a test reads text only where the tool produced it.
 */
export function textOf(result: Pick<AgentToolResult<unknown>, "content">, index = 0): string {
  const item = result.content[index];
  if (item?.type !== "text") throw new Error(`tool result content[${index}] is ${item ? item.type : "missing"}, not text`);
  return item.text;
}

/** A command an extension registered, with `handler` widened to accept the tests' fake contexts. */
export type FakeCommand = Omit<RegisteredCommand, "name" | "sourceInfo" | "handler"> & {
  handler: (args: string, ctx?: unknown) => Promise<void>;
};

/**
 * A registry keyed by name whose `get` returns the registered value or throws: a test that looks
 * up something the extension never registered fails with the name instead of "not a function".
 * `find` is the lookup that tolerates absence (undefined), for code where registration is optional.
 */
export class Registry<V> extends Map<string, V> {
  readonly kind: string;
  constructor(kind: string) {
    super();
    this.kind = kind;
  }

  override get(name: string): V {
    const value = super.get(name);
    if (value === undefined) throw new Error(`no ${this.kind} registered as "${name}"`);
    return value;
  }

  find(name: string): V | undefined {
    return super.get(name);
  }
}

/** Handlers by event name; `get` returns the handler typed by the event's pi result type. */
export class HandlerRegistry extends Registry<RegisteredHandler> {
  constructor() {
    super("handler");
  }

  override get<K extends string>(event: K): FakeHandler<K> {
    // pi's contract for a handler registered on `event` is that it returns EventResult<event>.
    return super.get(event) as FakeHandler<K>;
  }

  override find<K extends string>(event: K): FakeHandler<K> | undefined {
    return super.find(event) as FakeHandler<K> | undefined;
  }
}

export type SteerMessage = Parameters<ExtensionAPI["sendUserMessage"]>[0] | Parameters<ExtensionAPI["sendMessage"]>[0];
/** The options of either call, merged: each key belongs to one of them, and absent keys read as undefined. */
export interface SteerOptions {
  deliverAs?: "steer" | "followUp" | "nextTurn";
  expandPromptTemplates?: boolean;
  triggerTurn?: boolean;
}

/** A message an extension sent with `sendUserMessage` or `sendMessage`. */
export interface Steer {
  message: SteerMessage;
  opts: SteerOptions | undefined;
}

export type FlagOptions = Parameters<ExtensionAPI["registerFlag"]>[1];

/** A model handed to `setModel`. `_setModelResult: false` simulates a model with no auth configured. */
export type SelectedModel = Parameters<ExtensionAPI["setModel"]>[0] & { _setModelResult?: boolean };

/** `pi.exec`'s result as the fake produces it (it never reports `killed`). */
export type FakeExecResult = Omit<ExecResult, "killed">;

/** A shortcut an extension registered, with the context handler pi would call. */
export interface FakeShortcut {
  description?: string;
  handler: (ctx: unknown) => unknown;
}

/** The subset of pi's ExtensionAPI the fake implements. */
export interface FakePiApi {
  on: (name: string, handler: RegisteredHandler) => unknown;
  events: EventBusController;
  registerTool: (tool: FakeTool) => unknown;
  registerCommand: (name: string, cmd: FakeCommand) => unknown;
  registerShortcut: (shortcut: string, options: FakeShortcut) => unknown;
  getCommands: () => Pick<SlashCommandInfo, "name">[];
  getActiveTools: () => string[];
  registerFlag: (name: string, opts?: FlagOptions) => unknown;
  getFlag: (name: string) => boolean | string | undefined;
  sendUserMessage: (message: SteerMessage, opts?: SteerOptions) => Promise<unknown>;
  sendMessage: (message: SteerMessage, opts?: SteerOptions) => unknown;
  exec: (command: string, args: string[], execOptions?: ExecOptions) => Promise<FakeExecResult>;
  setModel: (model: SelectedModel) => Promise<boolean>;
  setThinkingLevel: (level: string) => void;
}

/** A fake pi API and everything extensions registered or sent through it. */
export interface FakePi {
  api: FakePiApi;
  handlers: HandlerRegistry;
  flags: Map<string, boolean | string | undefined>;
  tools: Registry<FakeTool>;
  commands: Registry<FakeCommand>;
  shortcuts: Map<string, FakeShortcut>;
  steers: Steer[];
  modelSelections: SelectedModel[];
  thinkingLevelSelections: string[];
}

export interface FakePiOptions {
  /** Working directory for `pi.exec` when the call does not pass one. */
  cwd?: string;
}

/** What each fake pi had already carried, so `startRun` reports only the note a call added. */
const carriedSeen = new WeakMap<object, number>();

/**
 * One run's start as pi performs it: `before_agent_start`, then the `context` event for the first
 * request. Returns the message that start added to the request, a returned message or a note the
 * extension carries through `context` (never stored in the session), or undefined when it added none.
 */
export async function startRun(pi: FakePi, event: unknown, ctx: unknown): Promise<{ message: { customType: string; content: string; display: boolean } } | undefined> {
  const result: unknown = await pi.handlers.get("before_agent_start")(event, ctx);
  const returned = isMessageResult(result) ? result.message : undefined;
  if (returned) return { message: returned };
  const onContext = pi.handlers.find("context");
  if (!onContext) return undefined;
  const out: unknown = await onContext({ messages: [] }, ctx);
  const notes = typeof out === "object" && out !== null && Array.isArray(Reflect.get(out, "messages")) ? (Reflect.get(out, "messages") as unknown[]).filter(isCarried) : [];
  const added = notes.slice(carriedSeen.get(pi) ?? 0);
  carriedSeen.set(pi, notes.length);
  const last = added[added.length - 1];
  return last ? { message: last } : undefined;
}

type StartedMessage = { customType: string; content: string; display: boolean };
function isCarried(value: unknown): value is StartedMessage {
  return typeof value === "object" && value !== null && typeof Reflect.get(value, "customType") === "string" && typeof Reflect.get(value, "content") === "string";
}
function isMessageResult(value: unknown): value is { message?: StartedMessage } {
  return typeof value === "object" && value !== null;
}

export function fakePi(options: FakePiOptions = {}): FakePi {
  const handlers = new HandlerRegistry();
  const tools = new Registry<FakeTool>("tool");
  const commands = new Registry<FakeCommand>("command");
  const shortcuts = new Map<string, FakeShortcut>();
  const steers: Steer[] = [];
  const flags = new Map<string, boolean | string | undefined>();
  const modelSelections: SelectedModel[] = [];
  const thinkingLevelSelections: string[] = [];
  return {
    api: {
      on: (name, handler) => handlers.set(name, handler),
      events: createEventBus(),
      registerTool: (tool) => tools.set(tool.name, tool),
      registerCommand: (name, cmd) => commands.set(name, cmd),
      registerShortcut: (shortcut, opts) => shortcuts.set(shortcut, opts),
      getCommands: () => [...commands.keys()].map((name) => ({ name })),
      getActiveTools: () => ["read", "bash", "write", "edit", "subagent"],
      registerFlag: (name, opts) => flags.set(name, opts?.default),
      getFlag: (name) => flags.get(name),
      sendUserMessage: async (message, opts) => steers.push({ message, opts }),
      sendMessage: (message, opts) => steers.push({ message, opts }),
      exec: (command, args, execOptions = {}) => new Promise((resolve) => {
        execFile(command, args, {
          cwd: execOptions.cwd ?? options.cwd ?? process.cwd(),
          shell: false,
          windowsHide: true,
        }, (error, stdout, stderr) => resolve({
          stdout,
          stderr,
          code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
        }));
      }),
      // Matches the real pi.setModel(model): Promise<boolean> contract - returns false
      // if no auth is configured. Tests can inject a `_setModelResult: false` on a fake
      // model to simulate that path.
      setModel: async (model) => {
        modelSelections.push(model);
        return model?._setModelResult !== false;
      },
      setThinkingLevel: (level) => {
        thinkingLevelSelections.push(level);
      },
    },
    handlers,
    flags,
    tools,
    commands,
    shortcuts,
    steers,
    modelSelections,
    thinkingLevelSelections,
  };
}

/** The identity a fake registry model needs; tests add whatever else the code under test reads. */
export interface ModelKey {
  provider: string;
  id: string;
}

// A minimal ctx.modelRegistry stand-in (find/getAll only - the documented public
// surface extensions are expected to use). `models` is an array of
// { provider, id, ...extra }.
export function fakeModelRegistry<M extends ModelKey>(models: M[]): { find: (provider: string, id: string) => M | undefined; getAll: () => M[] } {
  return {
    find: (provider, id) => models.find((m) => m.provider === provider && m.id === id),
    getAll: () => models,
  };
}

export function setEnv(name: string, value: string | undefined): () => void {
  const previous = process.env[name];
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
  return () => {
    if (previous === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = previous;
  };
}

// Every scratch home isolateKitEnv() created in this process. The exit hook removes them all again,
// restored or not: a test that ends through process.exit() never restores, and work an extension
// left running can recreate a directory after the restore removed it.
const isolatedHomes = new Set<string>();

// The variables that belong to an installation rather than to a test: everything named by the kit, by
// pi, or by a service the kit reports to or stores memories in, the XDG base directories, and the names
// git exports to a hook for the repository it runs in. They choose a firewall policy, or say where
// state, logs, tokens and configuration are kept, which repository a test's git commands write to, or
// which live service receives them. Matching by prefix covers a new variable automatically, and
// tests/env-isolation-smoke.ts fails when the shipped code reads one that is neither matched here
// nor listed there with a reason.
const AMBIENT_VARIABLE = /^(?:PI_|LUNA_|PENTEST_|HERDR_|MEM0_|MEMORY_MCP_|XDG_[A-Z]+_HOME$|GIT_(?:DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY)$)/;

// Neither ambient kit configuration nor a real installation's state may reach a test. Every variable
// above is cleared. An extension that finds no PI_CODING_AGENT_DIR falls back to the home directory,
// so clearing is not enough: HOME (USERPROFILE on Windows, which is what os.homedir() reads there),
// the agent directory and the memory vault are pointed at a scratch directory laid out like a real
// home, and PI_OFFLINE=1 stops an update check. Tests call isolateKitEnv() before loading the
// extension under test, then setEnv() only what that test needs; one that tests the online path, or
// another reason for staying offline, unsets PI_OFFLINE itself and injects its fetch and git. The
// returned closure puts back every variable changed here, absent ones included, and removes the
// scratch directory; nested calls must be restored innermost first. Pinned by
// tests/env-isolation-smoke.ts.
export function isolateKitEnv(): () => void {
  const root = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), "pi-kit-isolated-"));
  if (isolatedHomes.size === 0) process.on("exit", () => { for (const dir of isolatedHomes) rmWorkspace(dir); });
  isolatedHomes.add(root);
  const home = path.join(root, "home");
  fs.mkdirSync(home);
  const redirected: Record<string, string> = {
    HOME: home,
    USERPROFILE: home,
    PI_CODING_AGENT_DIR: path.join(home, ".pi", "agent"),
    PI_KIT_VAULT: path.join(home, ".pi", "vault"),
    PI_OFFLINE: "1",
  };
  const saved = new Map<string, string | undefined>();
  const change = (key: string, value: string | undefined): void => {
    if (!saved.has(key)) saved.set(key, process.env[key]);
    setEnv(key, value);
  };
  for (const key of Object.keys(process.env)) {
    if (AMBIENT_VARIABLE.test(key) && key !== "PI_EVAL_CACHE_DIR") change(key, undefined);
  }
  for (const [key, value] of Object.entries(redirected)) change(key, value);
  return () => {
    for (const [key, value] of saved) setEnv(key, value);
    rmWorkspace(root);
  };
}

export function tmpWorkspace(prefix = "pi-kit-eval-"): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Remove a scratch directory, best effort (an absent `dir` is a no-op, as a failed removal is). */
export function rmWorkspace(dir: string | undefined): void {
  if (dir === undefined) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

export function assert(cond: unknown, message?: string): asserts cond {
  if (!cond) throw new Error(message || "assertion failed");
}
