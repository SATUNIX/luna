#!/usr/bin/env node
/**
 * Dry run: add one new tool, with one firewall entry, to one profile, and count what it took.
 *
 * The checkout is copied to a throwaway directory (its `node_modules` linked, not copied), the
 * steps a contributor follows are applied one at a time, and `verify` runs after each. The run is
 * done when `verify` passes and three probes hold: the manifest declares the tool, the `balanced`
 * profile loads the module, and the firewall's shipped policy classifies the tool as
 * `network_read`. Hand edits and generator output are counted separately, from `git status`.
 *
 * The recipe is chosen from the checkout itself: when the manifest schema carries the tool's risk
 * (`registers.tools[].risk`) the single-source recipe applies, otherwise the central-list recipe.
 *
 *   node scripts/upgrade-metrics/add-tool-dryrun.ts --root <checkout>
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(file, "utf8")) as unknown;

const MODULE = "metric-probe";
const TOOL = "metric_probe";

const TOOL_SOURCE = `import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "${TOOL}",
    label: "Metric probe",
    description: "Fetch a status line from a fixed address (dry-run probe).",
    parameters: Type.Object({}),
    async execute() {
      return { content: [{ type: "text", text: "ok" }], details: {} };
    },
  });
}
`;

interface Step { kind: "command" | "edit"; what: string; run: (dir: string) => void }

const edit = (dir: string, file: string, change: (text: string) => string): void => {
  const full = path.join(dir, file);
  fs.writeFileSync(full, change(fs.readFileSync(full, "utf8")));
};

function npm(dir: string, script: string, extra: string[] = []): void {
  const r = spawnSync("npm", ["run", "-s", script, ...(extra.length ? ["--", ...extra] : [])], { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`npm run ${script} failed:\n${r.stdout}\n${r.stderr}`);
}

const moduleDir = `packages/extensions/src/${MODULE}`;
const profileLine = (text: string): string => text.replace(/"include"\s*:\s*\[\s*/, (m) => `${m}"${MODULE}", `);

/** Central-list recipe: the tool's facts are restated in the firewall's two policy files. */
const CENTRAL: Step[] = [
  { kind: "command", what: `npm run new ${MODULE} (scaffold; also regenerates the catalogue)`, run: (d) => { npm(d, "new", [MODULE]); } },
  { kind: "edit", what: `${moduleDir}/index.ts: register the tool`, run: (d) => { fs.writeFileSync(path.join(d, moduleDir, "index.ts"), TOOL_SOURCE); } },
  { kind: "edit", what: `${moduleDir}/extension.json: declare the tool, drop the unused hook, set the status`, run: (d) => { edit(d, `${moduleDir}/extension.json`, (t) => t.replace('"tools": []', `"tools": ["${TOOL}"]`).replace(/"hooks":\s*\[\s*"tool_call"\s*\]/, '"hooks": []').replace('"status": "experimental"', '"status": "beta"').replace('"piPeers": []', '"piPeers": ["@earendil-works/pi-coding-agent"]').replace('"npm": []', '"npm": ["typebox"]')); } },
  { kind: "edit", what: "packages/kit/profiles/balanced.json: add the module to include", run: (d) => { edit(d, "packages/kit/profiles/balanced.json", profileLine); } },
  { kind: "edit", what: "packages/extensions/src/tool-firewall/default-policy.json: add the tool with risk network_read", run: (d) => { edit(d, "packages/extensions/src/tool-firewall/default-policy.json", (t) => t.replace(/"tools"\s*:\s*\{/, (m) => `${m}\n    "${TOOL}": { "decision": "allow", "risk_class": "network_read" },`)); } },
  { kind: "edit", what: "packages/core/policies/default.json: repeat the same entry in the mirror", run: (d) => { fs.copyFileSync(path.join(d, "packages/extensions/src/tool-firewall/default-policy.json"), path.join(d, "packages/core/policies/default.json")); } },
  { kind: "command", what: "npm run catalog (writes profiles back into extension.json and regenerates the catalogues)", run: (d) => { npm(d, "catalog"); } },
];

/** Single-source recipe: the manifest carries the risk; everything else is generated. */
const SINGLE_SOURCE: Step[] = [
  { kind: "command", what: `npm run new ${MODULE} (scaffold)`, run: (d) => { npm(d, "new", [MODULE]); } },
  { kind: "edit", what: `${moduleDir}/index.ts: register the tool`, run: (d) => { fs.writeFileSync(path.join(d, moduleDir, "index.ts"), TOOL_SOURCE); } },
  { kind: "edit", what: `${moduleDir}/extension.json: declare the tool with its risk, drop the unused hook, set the status`, run: (d) => { edit(d, `${moduleDir}/extension.json`, (t) => t.replace('"tools": []', `"tools": [{ "name": "${TOOL}", "risk": "network_read" }]`).replace(/"hooks":\s*\[\s*"tool_call"\s*\]/, '"hooks": []').replace('"status": "experimental"', '"status": "beta"').replace('"piPeers": []', '"piPeers": ["@earendil-works/pi-coding-agent"]').replace('"npm": []', '"npm": ["typebox"]')); } },
  { kind: "edit", what: "packages/kit/profiles/balanced.json: add the module to include", run: (d) => { edit(d, "packages/kit/profiles/balanced.json", profileLine); } },
  { kind: "command", what: "npm run catalog (generates the firewall table and the catalogues from the manifests)", run: (d) => { npm(d, "catalog"); } },
];

function isSingleSource(root: string): boolean {
  const schema = readJson(path.join(root, "packages/core/schema/extension.schema.json"));
  return JSON.stringify(schema).includes('"risk"');
}

function probes(dir: string): Record<string, boolean> {
  const manifestFile = path.join(dir, moduleDir, "extension.json");
  const manifest = fs.existsSync(manifestFile) ? readJson(manifestFile) : {};
  const tools = isRecord(manifest) && isRecord(manifest.registers) && Array.isArray(manifest.registers.tools) ? manifest.registers.tools : [];
  const profile = readJson(path.join(dir, "packages/kit/profiles/balanced.json"));
  const policy = readJson(path.join(dir, "packages/extensions/src/tool-firewall/default-policy.json"));
  const entry = isRecord(policy) && isRecord(policy.tools) ? policy.tools[TOOL] : undefined;
  return {
    manifestDeclaresTool: tools.some((t) => t === TOOL || (isRecord(t) && t.name === TOOL)),
    profileLoadsModule: isRecord(profile) && Array.isArray(profile.include) && profile.include.includes(MODULE),
    firewallClassifiesTool: isRecord(entry) && entry.risk_class === "network_read",
  };
}

function verify(dir: string): { ok: boolean; firstFailure: string | null } {
  const r = spawnSync(process.execPath, ["packages/core/verify.ts"], { cwd: dir, encoding: "utf8" });
  const failure = /^\s*(?:FAIL|ERROR)[: ].*$/m.exec(`${r.stdout}\n${r.stderr}`);
  return { ok: r.status === 0, firstFailure: r.status === 0 ? null : (failure?.[0].trim().slice(0, 240) ?? "verify failed") };
}

const git = (dir: string, argv: string[]): string => execFileSync("git", argv, { cwd: dir, encoding: "utf8" });

export function addToolDryRun(root: string): Json {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "luna-add-tool-"));
  try {
    fs.cpSync(root, dir, { recursive: true, filter: (src) => !/(^|[\\/])(node_modules|\.git|site|results)$/.test(src) });
    fs.symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"), "dir");
    git(dir, ["init", "-q"]);
    git(dir, ["add", "-A"]);
    git(dir, ["-c", "user.name=metrics", "-c", "user.email=metrics@localhost", "commit", "-q", "-m", "base"]);

    const recipe = isSingleSource(root) ? SINGLE_SOURCE : CENTRAL;
    const handEdited = new Set<string>();
    const log: Array<{ step: string; kind: string; verifyOk: boolean; firstFailure: string | null }> = [];
    let done = false;
    for (const step of recipe) {
      step.run(dir);
      if (step.kind === "edit") {
        // The file an edit step names is the one hand edit it makes.
        const named = /^([^:]+):/.exec(step.what)?.[1];
        if (named) handEdited.add(named);
      }
      const v = verify(dir);
      log.push({ step: step.what, kind: step.kind, verifyOk: v.ok, firstFailure: v.firstFailure });
      done = v.ok && Object.values(probes(dir)).every(Boolean);
      if (done) break;
    }
    const touched = git(dir, ["status", "--porcelain", "-uall"]).split("\n").filter(Boolean).map((l) => l.slice(3).trim()).filter((f) => f !== "node_modules");
    const generated = touched.filter((f) => !handEdited.has(f));
    const outsideModule = [...handEdited].filter((f) => !f.startsWith(`${moduleDir}/`));
    return {
      how: "a scripted dry run on a throwaway copy: recipe steps applied in order with verify after each, until verify passes and the tool is declared, loaded by balanced and classified network_read by the shipped firewall policy",
      recipe: recipe === SINGLE_SOURCE ? "single-source" : "central-list",
      completed: done,
      manualSteps: log.length,
      commands: log.filter((l) => l.kind === "command").length,
      handEdits: log.filter((l) => l.kind === "edit").length,
      handEditedFiles: [...handEdited].sort(),
      handEditedFilesOutsideModule: outsideModule.sort(),
      generatedFilesTouched: generated.sort(),
      filesTouchedTotal: touched.length,
      probes: probes(dir),
      steps: log,
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const i = process.argv.indexOf("--root");
  const root = path.resolve(i >= 0 ? (process.argv[i + 1] ?? ".") : ".");
  process.stdout.write(`${JSON.stringify(addToolDryRun(root), null, 2)}\n`);
}
