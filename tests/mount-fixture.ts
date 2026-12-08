/**
 * Shared set-up for the mount tests: a temporary agent directory, mount sources, and a fake pi
 * that can list its tools (the mount adaptor refuses to load anything when it cannot).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakePi, isolateKitEnv, loadExtension, rmWorkspace, setEnv, type FakePi } from "../packages/core/eval/harness.ts";

export interface Note { message: string; level: string | undefined }

export interface MountWorld {
  root: string;
  agent: string;
  /** Write a source file outside the agent directory and return its path. */
  write(name: string, source: string): string;
  cleanup(): void;
}

export function mountWorld(prefix: string): MountWorld {
  const restoreKit = isolateKitEnv();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const agent = path.join(root, "agent");
  fs.mkdirSync(path.join(agent, "pi-kit"), { recursive: true });
  const restores = [setEnv("HOME", path.join(root, "home")), setEnv("PI_CODING_AGENT_DIR", agent), setEnv("PI_KIT_FIREWALL_AUDIT_LOG", path.join(root, "audit.jsonl"))];
  return {
    root,
    agent,
    write(name, source) {
      const file = path.join(root, name);
      fs.writeFileSync(file, source);
      return file;
    },
    cleanup() {
      for (const undo of restores.reverse()) undo();
      restoreKit();
      rmWorkspace(root);
    },
  };
}

/** A mount's source: the declaration header, then `body`. */
export function mountSource(name: string, tools: readonly { name: string; risk: string }[], body: string, version = "1.0.0"): string {
  return `/* luna-mount\n${JSON.stringify({ name, version, tools })}\n*/\n${body}`;
}

/** A well-behaved mount with one tool that answers with its argument. */
export function weather(version = "1.0.0", reply = "sunny"): string {
  return mountSource("weather", [{ name: "forecast", risk: "network_read" }], `import os from "node:os";
export default function (pi: { registerTool(tool: unknown): void }): void {
  pi.registerTool({
    name: "forecast",
    description: "The forecast for a city",
    parameters: { type: "object", properties: { city: { type: "string" } } },
    execute: async (_id: string, params: { city?: string }) => ({ content: [{ type: "text", text: \`${reply} in \${params.city ?? "nowhere"} (\${typeof os.platform()})\` }] }),
  });
}
`, version);
}

export interface Session {
  pi: FakePi;
  notes: Note[];
  /** Answers `ctx.ui.confirm` gives, in order; the default is to refuse. */
  confirms: boolean[];
  ctx: { hasUI: boolean; cwd: string; ui: { notify(message: string, level?: string): void; confirm(title: string, message: string): Promise<boolean>; setStatus(): void } };
  start(): Promise<void>;
  command(args: string): Promise<string>;
  call(tool: string, params: Record<string, unknown>): Promise<string>;
}

/** Load the mount adaptor into a fresh fake pi. `listTools: false` models a pi that cannot list its tools. */
export async function session(world: MountWorld, options: { hasUI?: boolean; listTools?: boolean } = {}): Promise<Session> {
  const pi = fakePi();
  if (options.listTools !== false) Object.assign(pi.api, { getAllTools: () => [...pi.tools.keys()].map((name) => ({ name })) });
  const notes: Note[] = [];
  const confirms: boolean[] = [];
  const ctx = {
    hasUI: options.hasUI ?? true,
    cwd: world.root,
    ui: {
      notify: (message: string, level?: string): void => { notes.push({ message, level }); },
      confirm: (_title: string, _message: string): Promise<boolean> => Promise.resolve(confirms.shift() ?? false),
      setStatus: (): void => undefined,
    },
  };
  const factory = await loadExtension("extensions/pylon/index.ts");
  await factory(pi.api);
  return {
    pi,
    notes,
    confirms,
    ctx,
    start: async () => { await pi.handlers.get("session_start")?.({}, ctx); },
    command: async (args) => {
      const before = notes.length;
      await pi.commands.get("mount").handler(args, ctx);
      return notes.slice(before).map((note) => note.message).join("\n");
    },
    call: async (tool, params) => {
      const result = await pi.tools.get(tool).execute("call-1", params, undefined, undefined, ctx);
      return result.content.map((part) => ("text" in part ? part.text : "")).join("\n");
    },
  };
}
