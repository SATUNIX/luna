/**
 * `luna mount`: approve a module's exact bytes so the mount adaptor (pylon) loads it.
 *
 *   luna mount <path>     show the file's declaration and code, then ask you to approve it
 *   luna mounts           the approved mounts, and what the agent has proposed
 *   luna unmount <id>     remove a mount
 *   luna promote <id>     copy an approved mount into the kit checkout as a module
 *
 * A mounted module runs with full host privileges (docs/mounts.md). Approval is a person's
 * decision about the bytes shown, so `luna mount` asks at a terminal and refuses without one.
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { loadModules } from "./manifests.ts";
import { FIRST_PARTY_DIR, WORKSPACE_ROOT } from "./paths.ts";
import { globalAgentDir } from "./settings.ts";
import { approveMount, MOUNT_WARNING, mountLines, readLedger, removeMount, reviewMount, type MountRecord } from "../shared/mounts.ts";

const USAGE = "usage: luna mount <path> | luna mounts | luna unmount <id> | luna promote <id>";

/** Ask the person at the terminal a question; null when there is no terminal to ask at. */
export type Ask = (question: string) => Promise<string | null>;

const askAtTerminal: Ask = async (question) => {
  if (!process.stdin.isTTY || !process.stdout.isTTY) return null;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
};

const shippedIds = (): string[] => loadModules().map((module) => module.id);

async function mount(target: string, agentDir: string, ask: Ask): Promise<number> {
  const review = reviewMount(agentDir, target, shippedIds());
  if ("problems" in review) {
    for (const problem of review.problems) console.error(`luna mount: ${problem}`);
    return 1;
  }
  console.log(review.lines.join("\n"));
  const answer = await ask(`\nType the module's name (${review.record.id}) to approve these bytes, anything else to refuse: `);
  if (answer === null) {
    console.error("luna mount: approval needs a person at a terminal. Nothing was approved.");
    return 2;
  }
  if (answer.trim() !== review.record.id) {
    console.error("luna mount: not approved. Nothing was changed.");
    return 1;
  }
  const record = approveMount(agentDir, review);
  console.log(`Approved ${record.id} ${record.declared.version} (sha256 ${record.sha256}). It loads when pi next starts a session with the pylon module in its loadout.`);
  return 0;
}

const NODE_IMPORT = /["'](node:[a-z_/]+)["']/g;

/** The module directory `luna promote` writes for an approved mount: its files by name. */
export function promotedFiles(record: MountRecord): Record<string, string> {
  const end = record.source.indexOf("*/");
  const body = record.source.slice(end + 2).replace(/^\s*\n/, "");
  const builtins = [...new Set([...record.source.matchAll(NODE_IMPORT)].flatMap((match) => (match[1] === undefined ? [] : [match[1]])))].sort();
  const manifest = {
    $schema: "../../../core/schema/extension.schema.json",
    name: record.id,
    summary: `Promoted from the mount "${record.id}" ${record.declared.version}. Replace this with what the module does.`,
    category: "execution",
    entry: "index.ts",
    hooks: [],
    registers: { tools: record.declared.tools.map((tool) => ({ name: tool.name, risk: tool.risk })), commands: [] },
    runtime: { nodeBuiltins: builtins },
    env: [],
    status: "experimental",
  };
  const readme = `# ${record.id}\n\nPromoted from a mount (sha256 ${record.sha256}). Describe what it does, what it does not cover, and the test that pins it.\n`;
  return { "index.ts": body, "extension.json": `${JSON.stringify(manifest, null, 2)}\n`, "README.md": readme };
}

function promote(id: string, agentDir: string, kitRoot: string): number {
  const ledger = readLedger(agentDir);
  const record = ledger.mounts.find((mount) => mount.id === id);
  if (ledger.problem !== undefined || !record) {
    console.error(`luna promote: ${ledger.problem ?? `there is no approved mount "${id}"`}`);
    return 1;
  }
  if (!fs.existsSync(path.join(kitRoot, ".git"))) {
    console.error(`luna promote: ${kitRoot} is not a checkout of the kit. Promote from a clone you can commit to.`);
    return 1;
  }
  const dir = path.join(kitRoot, path.relative(WORKSPACE_ROOT, FIRST_PARTY_DIR), id);
  if (fs.existsSync(dir)) {
    console.error(`luna promote: ${dir} already exists. Nothing was changed.`);
    return 1;
  }
  fs.mkdirSync(dir);
  for (const [name, content] of Object.entries(promotedFiles(record))) fs.writeFileSync(path.join(dir, name), content, { flag: "wx" });
  console.log([
    `Wrote ${dir} from the approved bytes of "${id}".`,
    "As a module its tools take the names it declared, without the mount's prefix, and the firewall reads their risk from its manifest.",
    "Next:",
    "  1. fill in the summary and README, and add a test named by a smoke:* script;",
    "  2. npm run catalog && npm run verify;",
    "  3. add it to a profile if it should ship in one;",
    `  4. luna unmount ${id}, once the module is what loads.`,
  ].join("\n"));
  return 0;
}

/** Run a `luna mount|mounts|unmount|promote` command; returns the exit code. */
export async function runMountCli(command: string, argv: readonly string[], options: { agentDir?: string; ask?: Ask; kitRoot?: string } = {}): Promise<number> {
  const agentDir = options.agentDir ?? globalAgentDir();
  const [target, ...rest] = argv;
  if (rest.length > 0 || target?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  if (command === "mounts" && target === undefined) {
    console.log(mountLines(agentDir).join("\n"));
    return 0;
  }
  if (target === undefined) {
    console.error(USAGE);
    return 2;
  }
  // A ledger that is refused is never rewritten: the operator moves it aside and decides what to approve again.
  const refused = readLedger(agentDir).problem;
  if (refused !== undefined && (command === "mount" || command === "unmount")) {
    console.error(`luna ${command}: ${refused}. Nothing was changed. Move that file aside to start an empty ledger, then mount again what you still trust.`);
    return 1;
  }
  if (command === "mount") return mount(target, agentDir, options.ask ?? askAtTerminal);
  if (command === "unmount") {
    const removed = removeMount(agentDir, target);
    console.log(removed ? `Removed "${target}". A pi that is already running refuses its tools from the next call and drops them when it restarts.` : `There is no mount "${target}".`);
    return removed ? 0 : 1;
  }
  if (command === "promote") return promote(target, agentDir, options.kitRoot ?? WORKSPACE_ROOT);
  console.error(`${USAGE}\n${MOUNT_WARNING}`);
  return 2;
}
