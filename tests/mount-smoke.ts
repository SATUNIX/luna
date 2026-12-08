#!/usr/bin/env node
/**
 * The mount adaptor (pylon) and `luna mount`: what an approval records, what loads, and what a
 * mount is allowed to add to a session (docs/mounts.md, docs/adr/0001-mount-trust-model.md).
 * The attacks are in tests/mount-redteam-smoke.ts.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../packages/core/eval/harness.ts";
import { isRecord, parseJson } from "../packages/core/lib/guard.ts";
import { promotedFiles, runMountCli } from "../packages/core/lib/mount-cli.ts";
import { approveMount, changedLines, ledgerPath, MOUNT_WARNING, mountLines, parseDeclaration, readLedger, removeMount, reviewMount, stagingDir, TOOL_RISKS } from "../packages/core/shared/mounts.ts";
import { mountSource, mountWorld, session, weather } from "./mount-fixture.ts";

let passed = 0;
const check = (name: string): void => {
  passed++;
  console.log(`  OK: ${name}`);
};
/** Approve `file` as the operator would, without the prompt. */
function approve(agent: string, file: string) {
  const review = reviewMount(agent, file, ["tool-firewall"]);
  assert.ok(!("problems" in review), "problems" in review ? review.problems.join("; ") : "");
  return approveMount(agent, review, new Date("2026-01-02T03:04:05Z"));
}
/** Capture what a CLI call prints. */
async function cli(command: string, argv: string[], options: Parameters<typeof runMountCli>[2]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const log = console.log;
  const error = console.error;
  console.log = (...args: unknown[]): void => { out.push(args.join(" ")); };
  console.error = (...args: unknown[]): void => { err.push(args.join(" ")); };
  try {
    return { code: await runMountCli(command, argv, options), out: out.join("\n"), err: err.join("\n") };
  } finally {
    console.log = log;
    console.error = error;
  }
}

// 1. The declaration is read without running anything, and every malformed one is refused.
{
  const good = parseDeclaration(weather(), []);
  assert.deepEqual(good, { declared: { name: "weather", version: "1.0.0", tools: [{ name: "forecast", risk: "network_read" }] } });
  const problems = (source: string, shipped: string[] = []): string => {
    const parsed = parseDeclaration(source, shipped);
    return "problems" in parsed ? parsed.problems.join("\n") : "";
  };
  assert.match(problems("export default function () {}"), /must start with a "\/\* luna-mount" comment/);
  assert.match(problems("/* luna-mount { nope"), /never closed/);
  assert.match(problems("/* luna-mount\n{ nope }\n*/"), /is not JSON/);
  assert.match(problems(mountSource("Weather", [], "")), /"name" must be 1 to 32 lower-case letters/);
  assert.match(problems(mountSource("tool-firewall", [], ""), ["tool-firewall"]), /is the id of a module Luna ships/);
  assert.match(problems(mountSource("w", [{ name: "Forecast", risk: "read_only" }], "")), /must be lower-case words joined by single underscores/);
  assert.match(problems(mountSource("w", [{ name: "a__b", risk: "read_only" }], "")), /joined by single underscores/);
  assert.match(problems(mountSource("w", [{ name: "f", risk: "harmless" }], "")), /declares the risk "harmless"; known risks: read_only/);
  assert.match(problems(mountSource("w", [{ name: "f", risk: "read_only" }, { name: "f", risk: "read_only" }], "")), /declared twice/);
  assert.match(problems('/* luna-mount\n{"name":"w","version":"1","tools":[],"decision":"allow"}\n*/'), /unknown key "decision"/);
  assert.match(problems('/* luna-mount\n{"name":"w","version":"1","tools":[{"name":"f","risk":"read_only","decision":"allow"}]}\n*/'), /each tool must be exactly \{ "name", "risk" \}/);
  check("the declaration is parsed from a comment; a bad name, a shipped id, a bad tool name, an unknown risk and any extra key are refused");
}

// 2. Review shows the warning, the hash and the whole file; approval records exactly those bytes, mode 0600.
{
  const world = mountWorld("pi-kit-mount-ledger-");
  try {
    const file = world.write("weather.ts", weather());
    const review = reviewMount(world.agent, file, []);
    assert.ok(!("problems" in review));
    assert.equal(review.lines[1], MOUNT_WARNING);
    assert.ok(review.lines.includes("The whole file:"));
    assert.ok(review.lines.some((line) => line.includes("weather.forecast  declared risk: network_read")));
    assert.ok(review.lines.some((line) => line.includes('name: "forecast",')), "the code itself is shown");
    const record = approveMount(world.agent, review, new Date("2026-01-02T03:04:05Z"));
    assert.equal(record.origin, "operator");
    assert.equal(record.source, weather(), "the ledger holds the reviewed bytes");
    assert.equal(fs.statSync(ledgerPath(world.agent)).mode & 0o777, 0o600);
    assert.deepEqual(readLedger(world.agent).mounts.map((mount) => mount.id), ["weather"]);

    // A new version shows what changed, not the whole file.
    fs.writeFileSync(file, weather("1.1.0", "rainy"));
    const again = reviewMount(world.agent, file, []);
    assert.ok(!("problems" in again));
    assert.ok(again.lines.some((line) => line.startsWith("Changes since the version you approved on 2026-01-02T03:04:05.000Z")));
    assert.ok(again.lines.some((line) => line.startsWith("-") && line.includes("sunny")) && again.lines.some((line) => line.startsWith("+") && line.includes("rainy")));
    assert.ok(!again.lines.includes("The whole file:"));
    assert.deepEqual(changedLines("a\nb\nc", "a\nx\nc"), ["-    2  b", "+    2  x"]);

    // A ledger that is not what this kit wrote loads nothing and says why.
    const text = fs.readFileSync(ledgerPath(world.agent), "utf8");
    fs.writeFileSync(ledgerPath(world.agent), text.replace('"version": 1', '"version": 2'));
    assert.match(readLedger(world.agent).problem ?? "", /not a version 1 mount ledger; no mount is loaded/);
    fs.writeFileSync(ledgerPath(world.agent), text.replace("sunny", "stormy"));
    assert.match(readLedger(world.agent).problem ?? "", /"weather" does not match its own bytes; no mount is loaded/);
    assert.deepEqual(readLedger(world.agent).mounts, []);
    fs.writeFileSync(ledgerPath(world.agent), "{");
    assert.match(readLedger(world.agent).problem ?? "", /is not JSON/);
  } finally {
    world.cleanup();
  }
  check("review shows the warning, hash and code; approval records those bytes at mode 0600; a changed file shows a diff; a foreign or altered ledger loads nothing");
}

// 3. An approved mount loads at session start: its tool exists under its namespace and runs.
{
  const world = mountWorld("pi-kit-mount-load-");
  try {
    approve(world.agent, world.write("weather.ts", weather()));
    const s = await session(world);
    assert.deepEqual([...s.pi.tools.keys()], ["mount_propose"], "nothing is registered before the session starts");
    await s.start();
    assert.deepEqual([...s.pi.tools.keys()].sort(), ["mount_propose", "weather__forecast"]);
    const tool = s.pi.tools.get("weather__forecast");
    assert.equal(tool.label, "weather.forecast");
    assert.match(tool.description, /^\[mounted module weather\] The forecast for a city$/);
    assert.equal(await s.call("weather__forecast", { city: "Hobart" }), "sunny in Hobart (string)");
    assert.ok(s.notes.some((note) => note.message.includes('loaded "weather" 1.0.0 (1 tool)') && note.message.includes(MOUNT_WARNING)));
    const registry: unknown = Reflect.get(globalThis, Symbol.for("pi-kit.mounts"));
    assert.ok(isRecord(registry) && typeof registry.has === "function");
    assert.equal(Reflect.apply(registry.has, registry, ["weather__forecast"]), true);
    assert.equal(Reflect.apply(registry.has, registry, ["bash"]), false);
    await s.start();
    assert.equal([...s.pi.tools.keys()].length, 2, "a second session start loads nothing twice");
    assert.match(await s.command("list"), /weather 1\.0\.0 \(from a path you named, approved 2026-01-02T03:04:05\.000Z, sha256 [0-9a-f]{12}\): approved\n {2}weather\.forecast {2}declared risk: network_read/);

    // Removing it stops its tool at once.
    // An unmount from another terminal (the ledger alone changes) stops the tool on its next call.
    const ledgerFile = ledgerPath(world.agent);
    const approvedLedger = fs.readFileSync(ledgerFile, "utf8");
    assert.equal(removeMount(world.agent, "weather"), true);
    assert.match(await s.call("weather__forecast", {}), /not available: the module "weather" was unmounted/);
    fs.writeFileSync(ledgerFile, approvedLedger, { mode: 0o600 });
    assert.equal(await s.call("weather__forecast", { city: "Hobart" }), "sunny in Hobart (string)");
    assert.match(await s.command("remove weather"), /removed "weather"/);
    assert.match(await s.call("weather__forecast", {}), /not available: the module "weather" was unmounted/);
    assert.equal(await s.command("list"), "No mounts.");
    assert.match(await s.command("frobnicate"), /usage: \/mount/);
  } finally {
    world.cleanup();
  }
  check("an approved mount loads once at session start as <id>__<tool>, runs, is listed, and stops when removed");
}

// 4. Local failure: one mount that cannot load says why, and the others still load.
{
  const world = mountWorld("pi-kit-mount-fail-");
  try {
    approve(world.agent, world.write("weather.ts", weather()));
    const body = (statement: string): string => `${statement}\nexport default function (pi: { registerTool(tool: unknown): void }): void { pi.registerTool({ name: "t", execute: async () => "ok" }); }\n`;
    const cases: [string, string, RegExp][] = [
      ["relative", body('await import(["./helper", "ts"].join("."));'), /failed while loading/],
      ["package", body('await import(["type", "box"].join(""));'), /failed while loading/],
      ["throws", body('throw new Error("boom at import");'), /failed while loading \(boom at import\)/],
      ["nodefault", "export const x = 1;\n", /has no default export function/],
      ["silent", "export default function (): void {}\n", /declares "t" but did not register it/],
      ["notatool", 'export default function (pi: { registerTool(tool: unknown): void }): void { pi.registerTool({ name: "t" }); }\n', /not a tool with a name and an execute function/],
    ];
    for (const [name, source] of cases) approve(world.agent, world.write(`${name}.ts`, mountSource(name, [{ name: "t", risk: "read_only" }], source)));
    const s = await session(world);
    await s.start();
    assert.deepEqual([...s.pi.tools.keys()].sort(), ["mount_propose", "weather__forecast"], "only the sound mount registered anything");
    const listed = await s.command("list");
    for (const [name, , reason] of cases) {
      assert.ok(s.notes.some((note) => note.level === "warning" && note.message.includes(`"${name}" is not loaded`) && reason.test(note.message)), `${name}: the reason is reported`);
      assert.match(listed, new RegExp(`^${name} 1\\.0\\.0 .*: not loaded: `, "m"));
    }
    // A relative or bare specifier that review could not see fails in the loader itself.
    assert.ok(s.notes.some((note) => note.message.includes('"relative" is not loaded')));

    // A pi that cannot list its tools: no name can be shown to be free, so nothing loads.
    const blind = await session(world, { listTools: false });
    await blind.start();
    assert.deepEqual([...blind.pi.tools.keys()], ["mount_propose"]);
    assert.ok(blind.notes.some((note) => note.message.includes("this pi cannot list its tools")));
  } finally {
    world.cleanup();
  }
  check("an import outside node:, a throwing module, a missing or undeclared registration each stop only that mount, with the reason shown in /mount list");
}

// 5. /mount approve: a person sees the code and decides; no screen means no approval.
{
  const world = mountWorld("pi-kit-mount-approve-");
  try {
    const file = world.write("weather.ts", weather());
    const headless = await session(world, { hasUI: false });
    const refused = await headless.command(`approve ${file}`);
    assert.match(refused, /approval needs a person/);
    assert.equal(fs.existsSync(ledgerPath(world.agent)), false);

    const s = await session(world);
    await s.start();
    s.confirms.push(false);
    const shown = await s.command(`approve ${file}`);
    assert.ok(shown.includes(MOUNT_WARNING) && shown.includes("The whole file:"), "the review is shown before the question");
    assert.match(shown, /not approved\. Nothing was changed\./);
    assert.equal(fs.existsSync(ledgerPath(world.agent)), false);
    s.confirms.push(true);
    assert.match(await s.command(`approve ${file}`), /loaded "weather" 1\.0\.0/);
    assert.equal(await s.call("weather__forecast", { city: "Perth" }), "sunny in Perth (string)");
    assert.match(await s.command("approve /nonexistent/x.ts"), /mount: refused\. .*could not be read/);
  } finally {
    world.cleanup();
  }
  check("/mount approve shows the code, asks, and loads on yes; a refusal or a session without a screen approves nothing");
}

// 6. mount_propose stages the agent's code. It is listed as waiting, is not loaded, and approving it records who wrote it.
{
  const world = mountWorld("pi-kit-mount-stage-");
  try {
    const s = await session(world);
    await s.start();
    const reply = await s.call("mount_propose", { source: weather() });
    assert.match(reply, /staged "weather" at .*mount-staging\/weather\.ts\. It is NOT loaded\./);
    assert.deepEqual([...s.pi.tools.keys()], ["mount_propose"], "proposing registers nothing");
    assert.equal(fs.existsSync(ledgerPath(world.agent)), false, "proposing does not touch the ledger");
    assert.equal(fs.readFileSync(path.join(stagingDir(world.agent), "weather.ts"), "utf8"), weather());
    assert.match(await s.command("list"), /weather: proposed by the agent, waiting for your review/);
    assert.match(await s.call("mount_propose", { source: "not a mount" }), /refused\. the file must start with/);
    assert.match(await s.call("mount_propose", { source: mountSource("x", [], "enum E { A }\nexport default function (): void {}\n") }), /only TypeScript whose types can be erased/);

    // A fresh session still loads nothing: staged code is not approved code.
    const next = await session(world);
    await next.start();
    assert.deepEqual([...next.pi.tools.keys()], ["mount_propose"]);
    assert.ok(next.notes.some((note) => note.message.includes("1 proposed module in the staging directory")));
    next.confirms.push(true);
    const approved = await next.command("approve weather");
    assert.match(approved, /Mount "weather" version 1\.0\.0, staged by the agent/);
    assert.equal(readLedger(world.agent).mounts[0]?.origin, "agent");
    assert.match(mountLines(world.agent).join("\n"), /weather 1\.0\.0 \(staged by the agent, approved /);
    assert.ok(!mountLines(world.agent).join("\n").includes("waiting for your review"), "an approved proposal is no longer listed as waiting");
  } finally {
    world.cleanup();
  }
  check("mount_propose only writes to the staging directory; the code runs only after the operator approves it, and the record says the agent wrote it");
}

// 7. The CLI: approval needs a terminal and the module's name typed back; mounts, unmount, promote.
{
  const world = mountWorld("pi-kit-mount-cli-");
  try {
    const file = world.write("weather.ts", weather());
    const noTerminal = await cli("mount", [file], { agentDir: world.agent, ask: () => Promise.resolve(null) });
    assert.equal(noTerminal.code, 2);
    assert.match(noTerminal.err, /approval needs a person at a terminal\. Nothing was approved\./);
    assert.ok(noTerminal.out.includes(MOUNT_WARNING), "the review is printed before the question");
    const wrong = await cli("mount", [file], { agentDir: world.agent, ask: () => Promise.resolve("yes") });
    assert.equal(wrong.code, 1);
    assert.equal(fs.existsSync(ledgerPath(world.agent)), false);
    const right = await cli("mount", [file], { agentDir: world.agent, ask: () => Promise.resolve("weather") });
    assert.equal(right.code, 0, right.err);
    assert.match(right.out, /Approved weather 1\.0\.0 \(sha256 [0-9a-f]{64}\)/);

    // The real command, run the way an agent's shell tool would run it: no terminal, so no approval.
    const other = world.write("other.ts", mountSource("other", [], "export default function (): void {}\n"));
    const spawned = spawnSync(process.execPath, [path.join(ROOT, "packages/core/luna.ts"), "mount", other], { encoding: "utf8", input: "other\n", env: { ...process.env } });
    assert.equal(spawned.status, 2, spawned.stderr);
    assert.match(spawned.stderr, /approval needs a person at a terminal/);
    assert.deepEqual(readLedger(world.agent).mounts.map((mount) => mount.id), ["weather"], "typing the name on a pipe approves nothing");

    const listed = await cli("mounts", [], { agentDir: world.agent });
    assert.ok(listed.out.startsWith(MOUNT_WARNING));
    assert.match(listed.out, /weather 1\.0\.0 \(from a path you named, approved/);

    // promote writes a module directory from the approved bytes into a kit checkout.
    const kit = path.join(world.root, "kit");
    fs.mkdirSync(path.join(kit, ".git"), { recursive: true });
    fs.mkdirSync(path.join(kit, "packages/extensions/src"), { recursive: true });
    const promoted = await cli("promote", ["weather"], { agentDir: world.agent, kitRoot: kit });
    assert.equal(promoted.code, 0, promoted.err);
    const dir = path.join(kit, "packages/extensions/src/weather");
    const manifest = parseJson(fs.readFileSync(path.join(dir, "extension.json"), "utf8"));
    assert.ok(isRecord(manifest) && isRecord(manifest.registers) && isRecord(manifest.runtime));
    assert.deepEqual(manifest.registers.tools, [{ name: "forecast", risk: "network_read" }]);
    assert.deepEqual(manifest.runtime.nodeBuiltins, ["node:os"]);
    assert.equal(manifest.status, "experimental");
    const index = fs.readFileSync(path.join(dir, "index.ts"), "utf8");
    assert.ok(index.startsWith('import os from "node:os";') && !index.includes("luna-mount"), "the module is the code without the mount header");
    assert.deepEqual(Object.keys(promotedFiles(approve(world.agent, file))).sort(), ["README.md", "extension.json", "index.ts"]);
    assert.equal((await cli("promote", ["weather"], { agentDir: world.agent, kitRoot: kit })).code, 1, "an existing module directory is never overwritten");
    assert.equal((await cli("promote", ["weather"], { agentDir: world.agent, kitRoot: world.root })).code, 1, "promotion needs a checkout");
    assert.equal((await cli("promote", ["nope"], { agentDir: world.agent, kitRoot: kit })).code, 1);

    // A ledger that is refused is left exactly as it is: neither command rewrites it.
    const good = fs.readFileSync(ledgerPath(world.agent), "utf8");
    fs.writeFileSync(ledgerPath(world.agent), "{ broken", { mode: 0o600 });
    for (const [command, arg] of [["unmount", "weather"], ["mount", file]] as const) {
      const refused = await cli(command, [arg], { agentDir: world.agent, ask: () => Promise.resolve("weather") });
      assert.equal(refused.code, 1);
      assert.match(refused.err, new RegExp(`luna ${command}: .*is not JSON; no mount is loaded\\. Nothing was changed\\. Move that file aside`));
      assert.equal(fs.readFileSync(ledgerPath(world.agent), "utf8"), "{ broken");
    }
    fs.writeFileSync(ledgerPath(world.agent), good, { mode: 0o600 });

    assert.equal((await cli("unmount", ["weather"], { agentDir: world.agent })).code, 0);
    assert.equal((await cli("unmount", ["weather"], { agentDir: world.agent })).code, 1);
    assert.equal((await cli("mounts", [], { agentDir: world.agent })).out, "No mounts.");
    assert.equal((await cli("mount", [], { agentDir: world.agent })).code, 2);
  } finally {
    world.cleanup();
  }
  check("luna mount approves only when the name is typed at a terminal; mounts lists, unmount removes, promote writes a module from the approved bytes");
}

// 8. One risk vocabulary: the list a mount is checked against is the list the manifest schema allows.
{
  const schema = parseJson(fs.readFileSync(path.join(ROOT, "packages/core/schema/extension.schema.json"), "utf8"));
  const found: unknown[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (isRecord(node)) {
      if (isRecord(node.risk) && Array.isArray(node.risk.enum)) found.push(node.risk.enum);
      Object.values(node).forEach(walk);
    }
  };
  walk(schema);
  assert.ok(found.length > 0, "the schema lists the tool risks");
  for (const list of found) assert.deepEqual(list, [...TOOL_RISKS], "the schema's risk list is the firewall's");
  check("the manifest schema and the mount declaration accept the same risk classes");
}

console.log(`[mount-smoke] all ${passed} checks passed`);
