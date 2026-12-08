#!/usr/bin/env node
/**
 * The bus contract (docs/adr/0003-bus-declarations.md): what a manifest may declare, what a loadout
 * must satisfy, what the source may do, and the run-time check in the accessor.
 *
 *   1. grammar: `bus:<name>@<version>[?refuse|hide|open]`, nothing else;
 *   2. a declaration is refused for an unknown bus, a wrong version, a suffix on a provider, `open`
 *      where the table forbids it, and a bus named twice;
 *   3. a loadout is refused when a required consumer has no provider, or an exclusive bus has two,
 *      and the message names the modules and the fix; an optional consumer never causes a refusal;
 *   4. the source check reports a written-out registry key, an undeclared use and a dead declaration;
 *   5. the accessor throws on an undeclared access when PI_KIT_BUS_CHECK=1 and checks nothing without it;
 *   6. the shipped tree: every module and every shipped profile passes, and `luna deps` reports it.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isolateKitEnv } from "../packages/core/eval/harness.ts";
import { busMap, declarationProblems, loadBuses, loadoutProblems, parseBusRef, sourceProblems, type Bus, type BusModule } from "../packages/core/lib/buses.ts";
import { runDepsCli } from "../packages/core/lib/deps-cli.ts";
import { loadModules } from "../packages/core/lib/manifests.ts";
import { PROFILES_DIR, WORKSPACE_ROOT } from "../packages/core/lib/paths.ts";

const restoreEnv = isolateKitEnv();
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-bus-contract-"));
let checks = 0;
const ok = (name: string): void => {
  checks++;
  console.log(`  OK: ${name}`);
};

const BUSES: Bus[] = [
  { name: "alpha", version: 2, carrier: "global", key: "pi-kit.test.alpha", cardinality: "exclusive", allowOpen: false, summary: "A fixture bus with one provider." },
  { name: "beta", version: 1, carrier: "global", key: "pi-kit.test.beta", cardinality: "multi", allowOpen: true, summary: "A fixture bus several modules share." },
];
const mod = (id: string, provides: string[] = [], consumes: string[] = []): BusModule => ({ id, provides, consumes });

try {
  // 1. grammar
  assert.deepEqual(parseBusRef("bus:effort@1"), { name: "effort", version: 1 });
  assert.deepEqual(parseBusRef("bus:input-owner@12?open"), { name: "input-owner", version: 12, whenAbsent: "open" });
  for (const bad of ["effort@1", "bus:effort", "bus:effort@0", "bus:effort@01", "bus:Effort@1", "bus:-x@1", "bus:1x@1", "bus:effort@1?", "bus:effort@1?maybe", "bus:effort@1?hide?open", "bus:a@1@2", "bus:@1"]) {
    assert.equal(parseBusRef(bad), null, `"${bad}" is not a bus reference`);
  }
  ok("grammar: name, integer version and one of three absence suffixes; everything else is rejected");

  // 2. declarations
  assert.deepEqual(declarationProblems(mod("m", ["bus:alpha@2"], ["bus:beta@1?open", "bus:alpha@2?refuse"]), BUSES), []);
  const declared = (m: BusModule): string => declarationProblems(m, BUSES).join("\n");
  assert.match(declared(mod("m", ["bus:gamma@1"])), /m: provides names the bus "gamma", which is not in packages\/core\/buses\.json \(known: alpha, beta\)/);
  assert.match(declared(mod("m", [], ["bus:alpha@1"])), /bus:alpha@1, but the bus is at version 2/);
  assert.match(declared(mod("m", ["bus:alpha@2?hide"])), /only a consumer says what it does without a provider/);
  assert.match(declared(mod("m", [], ["bus:alpha@2?open"])), /bus "alpha" does not allow a consumer to proceed without it/);
  assert.match(declared(mod("m", [], ["bus:beta@1", "bus:beta@1?hide"])), /names bus "beta" twice/);
  assert.match(declared(mod("m", [], ["beta"])), /is not in the form bus:<name>@<version>/);
  ok("declarations: unknown bus, wrong version, suffix on a provider, forbidden open, duplicate and malformed entries are each reported");

  // 3. loadouts
  const provider = mod("provider", ["bus:alpha@2"]);
  const second = mod("second-provider", ["bus:alpha@2"]);
  const needs = mod("needs", [], ["bus:alpha@2"]);
  const tolerates = mod("tolerates", [], ["bus:alpha@2?refuse"]);
  const all = [provider, second, needs, tolerates];
  assert.deepEqual(loadoutProblems([provider, needs, tolerates], all, BUSES), []);
  assert.deepEqual(loadoutProblems([tolerates], all, BUSES), [], "an optional consumer never causes a refusal");
  const missing = loadoutProblems([needs], all, BUSES);
  assert.equal(missing.length, 1);
  assert.match(missing[0] ?? "", /^needs requires bus "alpha", which nothing in the loadout provides; add provider or second-provider to the loadout, or remove needs$/);
  assert.match(loadoutProblems([needs], [needs], BUSES)[0] ?? "", /remove needs: no module provides this bus$/);
  const both = loadoutProblems([provider, second], all, BUSES);
  assert.deepEqual(both, ['bus "alpha" takes one provider but provider and second-provider are both loaded; remove all but one of them from the loadout']);
  assert.deepEqual(loadoutProblems([mod("a", ["bus:beta@1"]), mod("b", ["bus:beta@1"])], all, BUSES), [], "a multi bus takes several providers");
  ok("loadouts: a missing provider and a second exclusive provider are refused by name, with the fix; optional consumers and multi buses are not");

  // 4. source
  const moduleDir = path.join(scratch, "fixture");
  fs.mkdirSync(path.join(moduleDir, "shared"), { recursive: true });
  const source = (text: string, provides: string[], consumes: string[]): string[] => {
    fs.writeFileSync(path.join(moduleDir, "index.ts"), text);
    return sourceProblems({ id: "fixture", dir: moduleDir, shared: [], provides, consumes }, BUSES);
  };
  assert.deepEqual(source('const KEY = busKey("alpha", "provide");\n// Symbol.for("pi-kit.test.alpha") in a comment is prose\n', ["bus:alpha@2"], []), []);
  assert.match(source('const KEY = Symbol.for("pi-kit.test.alpha");\n', ["bus:alpha@2"], []).join("\n"), /index\.ts writes out the key of bus "alpha"; take it from the accessor instead/);
  assert.match(source('const v = readBus("beta");\n', [], []).join("\n"), /index\.ts uses bus "beta" but the manifest does not declare it/);
  assert.match(source("export {};\n", [], ["bus:beta@1?hide"]).join("\n"), /the manifest declares bus "beta" but the code never uses it/);
  fs.writeFileSync(path.join(moduleDir, "shared", "copy.ts"), 'const KEY = Symbol.for("pi-kit.test.alpha");\n');
  assert.deepEqual(source("export {};\n", [], []), [], "generated copies under shared/ are checked at their source, not here");
  ok("source: a written-out key, an undeclared use and a dead declaration are each reported; comments and shared copies are not scanned");

  // 5. the accessor's run-time check
  const accessorSource = fs.readFileSync(path.join(WORKSPACE_ROOT, "packages", "core", "shared", "bus.ts"), "utf8");
  const loadAccessor = async (name: string, manifest: Record<string, unknown>): Promise<{ busKey(bus: string, role: string): symbol; readBus(bus: string): unknown }> => {
    const dir = path.join(scratch, name);
    fs.mkdirSync(path.join(dir, "shared"), { recursive: true });
    fs.writeFileSync(path.join(dir, "extension.json"), JSON.stringify({ name, ...manifest }));
    fs.writeFileSync(path.join(dir, "shared", "bus.ts"), accessorSource);
    return (await import(pathToFileURL(path.join(dir, "shared", "bus.ts")).href)) as { busKey(bus: string, role: string): symbol; readBus(bus: string): unknown };
  };
  assert.equal(process.env.PI_KIT_BUS_CHECK, "1", "the test harness switches the check on");
  const declaring = await loadAccessor("declaring", { provides: ["bus:effort@1"], consumes: ["bus:security@1?hide", "bus:input-owner@1?open"] });
  assert.equal(declaring.busKey("effort", "provide"), Symbol.for("pi-kit.effort"), "the key is the one the registry always had");
  assert.equal(declaring.busKey("effort", "consume"), Symbol.for("pi-kit.effort"), "a provider may read what it provides");
  assert.equal(declaring.busKey("input-owner", "join"), Symbol.for("pi-kit.input-owner"));
  assert.equal(declaring.readBus("security"), undefined, "no provider loaded reads as undefined");
  assert.throws(() => declaring.busKey("security", "provide"), /declaring provides the bus "security" but its manifest does not declare it: add "bus:security@1" to "provides" in declaring\/extension\.json/);
  assert.throws(() => declaring.readBus("delegation"), /declaring uses the bus "delegation" but its manifest does not declare it: add "bus:delegation@1" to "consumes"/);
  const silent = await loadAccessor("silent", {});
  assert.throws(() => silent.busKey("effort", "consume"), /silent uses the bus "effort"/);
  Reflect.deleteProperty(process.env, "PI_KIT_BUS_CHECK");
  assert.equal(silent.busKey("effort", "consume"), Symbol.for("pi-kit.effort"), "with the variable unset nothing is checked");
  process.env.PI_KIT_BUS_CHECK = "1";
  ok("accessor: an undeclared provide or use throws with the line to add when PI_KIT_BUS_CHECK=1, and nothing is checked without it");

  // 6. the shipped tree
  const buses = loadBuses();
  const modules = loadModules();
  for (const module of modules) assert.deepEqual([...declarationProblems(module, buses), ...sourceProblems(module, buses)], [], `${module.id}: declarations and source agree`);
  const profiles = fs.readdirSync(PROFILES_DIR).filter((f) => f.endsWith(".json")).map((f) => path.basename(f, ".json")).sort();
  for (const profile of profiles) {
    const def = JSON.parse(fs.readFileSync(path.join(PROFILES_DIR, `${profile}.json`), "utf8")) as { include: string[] };
    assert.deepEqual(loadoutProblems(modules.filter((m) => def.include.includes(m.id)), modules, buses), [], `profile ${profile} is a complete loadout`);
    const lines: string[] = [];
    assert.equal(runDepsCli(["--check", profile], (line) => lines.push(line)), 0);
  }
  const map = busMap(modules, buses);
  for (const use of map) {
    if (use.bus.cardinality === "exclusive") assert.ok(use.providers.length <= 1, `exclusive bus ${use.bus.name} has one provider in the kit`);
    assert.ok(use.providers.length > 0, `bus ${use.bus.name} has a provider`);
  }
  assert.deepEqual(map.find((u) => u.bus.name === "context")?.consumers.filter((c) => c.whenAbsent !== "required"), [], "every consumer of the context bus requires it");
  const out: string[] = [];
  assert.equal(runDepsCli(["goal-core"], (line) => out.push(line)), 0);
  assert.match(out.join("\n"), /context@1 \(one provider\); required: a loadout without a provider is refused; provided by: context-sieve/);
  assert.equal(runDepsCli(["no-such-module"], () => undefined), 2);
  assert.equal(runDepsCli(["--check", "no-such-profile"], () => undefined), 2);
  ok(`shipped tree: ${modules.length} modules and ${profiles.length} profiles pass; luna deps reports them`);

  console.log(`[bus-contract-smoke] all ${checks} checks passed`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
  restoreEnv();
}
