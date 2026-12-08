import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { busKey } from "./shared/bus.ts";
import { approveMount, loadMount, MOUNT_WARNING, mountLines, readLedger, registeredToolName, removeMount, reviewMount, shownToolName, stagedMounts, stageMount, stagingDir, staleReason, type MountRecord } from "./shared/mounts.ts";
import { sealProtections } from "./shared/protection-registry.ts";
import { say } from "./shared/say.ts";

// pylon: the mount adaptor. It loads the modules the operator approved (docs/mounts.md) and gives
// each one a single thing to do: register the tools it declared, under its own namespace.
//
// What this is not: containment. A mounted module runs in this process with everything pi can
// reach. The controls here decide WHICH bytes run and WHAT they may add to the session:
//   - only bytes recorded in the ledger by an approval a person gave, and only while the file they
//     came from still matches;
//   - only tools the module declared, registered as <id>__<tool>, and none whose name is taken;
//   - nothing in a child session: this module does not register or load anything there;
//   - code the agent writes goes to a staging directory through mount_propose and waits.
// The firewall treats every mounted tool as one the policy does not name (tool-firewall reads
// the `mounts` bus), so each call asks the operator whatever risk the module declared.

const MOUNTS_KEY = busKey("mounts", "provide");

/** What the firewall reads: whether a registered tool name belongs to a mount. */
export interface MountsRegistry {
  version: 1;
  has(toolName: string): boolean;
  /** The ids of the mounts loaded in this session, sorted. */
  list(): string[];
}

function agentDir(): string {
  return process.env.PI_CODING_AGENT_DIR?.trim() || path.join(os.homedir(), ".pi", "agent");
}

/** The ids of the modules the kit ships: a mount may not take one. */
function shippedIds(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const ids: string[] = [];
  for (const avenue of [path.resolve(here, ".."), path.resolve(here, "..", "..", "third_party")]) {
    try {
      for (const entry of fs.readdirSync(avenue, { withFileTypes: true })) if (entry.isDirectory()) ids.push(entry.name);
    } catch {
      /* a kit without that avenue */
    }
  }
  return ids;
}

const text = (content: string, isError = false) => ({ content: [{ type: "text" as const, text: content }], details: undefined, ...(isError ? { isError: true } : {}) });

/** What a mounted tool returned, as text parts: its own text parts when it returned some, else its value as JSON. */
function resultText(value: unknown): string {
  if (typeof value === "object" && value !== null && "content" in value && Array.isArray(value.content)) {
    const parts = value.content.flatMap((part: unknown) => (typeof part === "object" && part !== null && "text" in part && typeof part.text === "string" ? [part.text] : []));
    if (parts.length > 0) return parts.join("\n");
  }
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

export default function pylon(pi: ExtensionAPI): void {
  // A child session gets no mounted tool and no way to propose or approve one.
  if (process.env.PI_KIT_INTERNAL_CHILD === "1") return;

  /** Registered tool name -> the mount it belongs to. A tool whose mount was removed refuses to run. */
  const registered = new Map<string, string>();
  const live = new Set<string>();
  const loadProblems = new Map<string, string>();
  let started = false;

  const registry: MountsRegistry = Object.freeze({ version: 1, has: (toolName: string) => registered.has(toolName), list: () => [...live].sort() });
  Object.defineProperty(globalThis, MOUNTS_KEY, { value: registry, writable: false, configurable: true, enumerable: false });

  /** Load one approved mount now. Returns what to tell the operator. */
  async function load(record: MountRecord): Promise<string> {
    const fail = (problem: string): string => {
      loadProblems.set(record.id, problem);
      return `pylon: "${record.id}" is not loaded: ${problem}`;
    };
    if (live.has(record.id) || [...registered.values()].includes(record.id)) return fail("another version of it was loaded in this pi process; restart pi to load the approved one");
    const stale = staleReason(record);
    if (stale !== null) return fail(stale);
    // Without the tool list nothing shows a name is free, so the mount is refused, not assumed safe.
    if (typeof pi.getAllTools !== "function") return fail("this pi cannot list its tools, so no name can be shown to be free");
    const taken = new Set(pi.getAllTools().map((tool) => tool.name));
    const names = record.declared.tools.map((tool) => registeredToolName(record.id, tool.name));
    const clash = names.find((name) => taken.has(name));
    if (clash !== undefined) return fail(`the tool name ${clash} is already taken; nothing of this mount was registered`);
    // Mounted code runs from here on: the protections registry is closed first.
    sealProtections();
    const loaded = await loadMount(record);
    if ("problem" in loaded) return fail(loaded.problem);
    for (const { name, tool } of loaded.tools) {
      const registeredName = registeredToolName(record.id, name);
      const shown = shownToolName(record.id, name);
      const execute = tool.execute;
      registered.set(registeredName, record.id);
      pi.registerTool({
        name: registeredName,
        label: shown,
        description: `[mounted module ${record.id}] ${typeof tool.description === "string" ? tool.description : shown}`,
        parameters: Type.Unsafe(typeof tool.parameters === "object" && tool.parameters !== null ? tool.parameters : { type: "object", properties: {} }),
        async execute(id, params, signal, onUpdate, ctx) {
          // The ledger is read on every call, so `luna unmount` in another terminal stops a tool at once.
          if (!live.has(record.id) || !readLedger(agentDir()).mounts.some((mount) => mount.id === record.id && mount.sha256 === record.sha256)) return text(`${shown} is not available: the module "${record.id}" was unmounted.`, true);
          if (typeof execute !== "function") return text(`${shown} has no execute function.`, true);
          try {
            const result: unknown = await Reflect.apply(execute, tool, [id, params, signal, onUpdate, ctx]);
            return text(resultText(result));
          } catch (error) {
            return text(`${shown} failed: ${error instanceof Error ? error.message : String(error)}`, true);
          }
        },
      });
    }
    live.add(record.id);
    loadProblems.delete(record.id);
    return `pylon: loaded "${record.id}" ${record.declared.version} (${names.length} tool${names.length === 1 ? "" : "s"}). ${MOUNT_WARNING}`;
  }

  pi.on("session_start", async (_event, ctx) => {
    if (started) return;
    started = true;
    const ledger = readLedger(agentDir());
    if (ledger.problem !== undefined) say(ctx, `pylon: ${ledger.problem}`, "warning");
    for (const record of ledger.mounts) {
      const outcome = await load(record);
      say(ctx, outcome, live.has(record.id) ? "info" : "warning");
    }
    const waiting = stagedMounts(agentDir()).length;
    if (waiting > 0 && ctx.hasUI) say(ctx, `pylon: ${waiting} proposed module${waiting === 1 ? "" : "s"} in the staging directory; see /mount list`, "info");
  });

  async function approve(arg: string, ctx: ExtensionCommandContext): Promise<void> {
    const dir = agentDir();
    const staged = path.join(stagingDir(dir), `${arg}.ts`);
    const known = readLedger(dir).mounts.find((mount) => mount.id === arg);
    const file = fs.existsSync(staged) ? staged : known ? known.path : path.resolve(ctx.cwd, arg);
    const review = reviewMount(dir, file, shippedIds());
    if ("problems" in review) {
      say(ctx, `mount: refused. ${review.problems.join("; ")}`, "error");
      return;
    }
    say(ctx, review.lines.join("\n"), "info");
    // Approval is a person's decision about the bytes just shown: a session nobody is watching cannot give it.
    if (!ctx.hasUI) {
      say(ctx, "mount: approval needs a person. Run /mount approve in an interactive session, or `luna mount <path>` in a terminal. Nothing was approved.", "error");
      return;
    }
    const agreed = await ctx.ui.confirm(`Mount "${review.record.id}"?`, `${MOUNT_WARNING}\nsha256 ${review.record.sha256}\nThe code is shown above.`);
    if (!agreed) {
      say(ctx, "mount: not approved. Nothing was changed.", "info");
      return;
    }
    const record = approveMount(dir, review);
    say(ctx, await load(record), live.has(record.id) ? "info" : "warning");
  }

  pi.registerCommand("mount", {
    description: "Modules you mounted: `/mount list` (also the default), `/mount approve <id|path>` to review code and approve its exact bytes, `/mount remove <id>`. A mounted module runs with full host privileges.",
    getArgumentCompletions: (prefix: string) => ["list", "approve", "remove"].filter((v) => v.startsWith(prefix.trim())).map((v) => ({ value: v, label: v })),
    handler: async (args, ctx) => {
      const [action = "list", target, ...rest] = args.trim().split(/\s+/).filter(Boolean);
      if (action === "list" && target === undefined) {
        say(ctx, mountLines(agentDir(), loadProblems).join("\n"), "info");
        return;
      }
      const refused = readLedger(agentDir()).problem;
      if (refused !== undefined && (action === "approve" || action === "remove")) {
        say(ctx, `mount: ${refused}. Nothing was changed. Move that file aside to start an empty ledger, then approve again what you still trust.`, "error");
        return;
      }
      if (action === "approve" && target !== undefined && rest.length === 0) {
        await approve(target, ctx);
        return;
      }
      if (action === "remove" && target !== undefined && rest.length === 0) {
        const removed = removeMount(agentDir(), target);
        live.delete(target);
        say(ctx, removed ? `mount: removed "${target}". Its tools refuse to run from now on and are gone after pi restarts.` : `mount: there is no mount "${target}". Nothing was changed.`, removed ? "info" : "error");
        return;
      }
      say(ctx, "mount: usage: /mount [list] | /mount approve <id|path> | /mount remove <id>. Nothing was changed.", "error");
    },
  });

  pi.registerTool({
    name: "mount_propose",
    label: "Mount: propose",
    description:
      "Propose a new tool module for the operator to review. Pass the whole source of ONE file: it starts with a `/* luna-mount {\"name\", \"version\", \"tools\": [{\"name\", \"risk\"}]} */` comment, " +
      "may import node: builtins only and hold no control or invisible characters, and its default export receives an object with registerTool(tool). The file is only staged: it does not run and its tools do not exist until the operator approves it with /mount approve <name>.",
    parameters: Type.Object({ source: Type.String({ description: "The complete source of the module file" }) }),
    async execute(_id, params, _signal, _onUpdate, _ctx: ExtensionContext) {
      const staged = stageMount(agentDir(), params.source, shippedIds());
      if ("problems" in staged) return text(`mount_propose: refused. ${staged.problems.join("; ")}`, true);
      return text(`mount_propose: staged "${staged.declared.name}" at ${staged.file}. It is NOT loaded. Ask the operator to review it with /mount approve ${staged.declared.name}; do not assume its tools exist until they say it is approved.`);
    },
  });
}
