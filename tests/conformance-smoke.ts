#!/usr/bin/env node
/**
 * The rules of the conformance suite (packages/core/conformance.ts), on made-up observations.
 * The suite itself runs against the real tree in `npm run verify`; this pins that each rule
 * reports a breach, so a suite that passes is not a suite that checks nothing.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadoutProblems, moduleProblems } from "../packages/core/conformance.ts";
import { ROOT } from "../packages/core/eval/harness.ts";
import { loadBuses } from "../packages/core/lib/buses.ts";
import type { Module } from "../packages/core/lib/manifests.ts";
import { listProfiles } from "../packages/core/lib/profiles.ts";
import { MOUNT_WARNING } from "../packages/core/shared/mounts.ts";

let passed = 0;
const check = (name: string): void => {
  passed++;
  console.log(`  OK: ${name}`);
};

const seen = (over: Partial<Parameters<typeof loadoutProblems>[2]> = {}): Parameters<typeof loadoutProblems>[2] => ({ tools: [], commands: [], events: [], repeated: [], buses: [], protections: [], ...over });
const module = (over: Partial<Module> = {}): Module => ({
  id: "alpha",
  avenue: "first-party",
  dir: "/nowhere/alpha",
  rel: "packages/extensions/src/alpha",
  manifest: { hooks: ["session_start"] },
  tools: [{ name: "alpha_read", risk: "read_only", decision: "allow" }],
  commands: ["alpha"],
  shared: [],
  tests: [],
  protection: [],
  provides: [],
  consumes: [],
  ...over,
});
const matching = seen({ tools: ["alpha_read"], commands: ["alpha"], events: ["session_start"] });
const problems = (m: Module, parent = matching, child = matching): string[] => moduleProblems(m, parent, child, new Set());

assert.deepEqual(problems(module()), [], "a module that registers exactly what it declares passes");
check("a module whose surface matches its manifest has no problem");

assert.match(problems(module(), seen({ error: "boom" }))[0] ?? "", /alpha: does not load and start alone, with every bus it consumes absent: boom/);
assert.match(problems(module(), matching, seen({ error: "boom" }))[0] ?? "", /does not load and start in a child session: boom/);
check("a module that throws alone, or in a child session, is reported with its error");

assert.match(problems(module(), seen({ ...matching, tools: ["alpha_read", "alpha_write"] })).join("\n"), /registers tools its manifest does not declare \(registers\.tools\): alpha_write/);
assert.match(problems(module(), seen({ ...matching, commands: [] })).join("\n"), /declares commands it did not register when loaded alone \(registers\.commands\): alpha/);
assert.match(problems(module(), seen({ ...matching, events: ["session_start", "tool_call"] })).join("\n"), /registers events its manifest does not declare \(hooks\): tool_call/);
assert.match(problems(module(), seen({ ...matching, repeated: ["alpha"] })).join("\n"), /registers a name twice: alpha/);
check("an undeclared tool, a declared command that is not registered, an undeclared hook and a repeated name are each reported");

assert.match(problems(module({ provides: ["bus:effort@1"] })).join("\n"), /is the one provider of bus "effort" but had not published it/);
assert.match(problems(module(), seen({ ...matching, buses: ["effort"] })).join("\n"), /published bus "effort", which it does not provide/);
assert.deepEqual(problems(module({ provides: ["bus:effort@1"] }), seen({ ...matching, buses: ["effort"] })), []);
assert.deepEqual(problems(module({ provides: ["bus:input-owner@1"] })), [], "a bus several modules provide may be published on first use");
check("an exclusive bus its provider did not publish, and a bus published by a module that does not provide it, are reported");

const guard = module({ id: "guard", protection: ["locked"] });
assert.deepEqual(loadoutProblems("p", [guard], seen({ protections: ["guard"] })), []);
assert.match(loadoutProblems("p", [guard], seen()).join("\n"), /profile p: the locked protection guard is not in the protections registry/);
assert.match(loadoutProblems("p", [guard], seen({ protections: ["guard"], repeated: ["todo"] })).join("\n"), /profile p: registered twice: todo/);
assert.match(loadoutProblems("p", [guard], seen({ error: "boom" })).join("\n"), /do not load and start together in profile order: boom/);
check("a profile that does not load whole, registers a name twice or misses a locked protection is reported");

// The document set follows the code: one interface document per bus, and diagrams that name every
// bus and every shipped profile.
{
  const icd = path.join(ROOT, "docs", "system", "icd");
  const buses = loadBuses().map((bus) => bus.name).sort();
  const documented = fs.readdirSync(icd).flatMap((file) => /^bus-(.+)\.md$/.exec(file)?.[1] ?? []).sort();
  assert.deepEqual(documented, buses, "docs/system/icd/bus-<name>.md exists for exactly the buses in packages/core/buses.json");
  const index = fs.readFileSync(path.join(icd, "index.md"), "utf8");
  for (const name of buses) assert.ok(index.includes(`(bus-${name}.md)`), `the ICD index links bus-${name}.md`);
  const diagram = (name: string): string => fs.readFileSync(path.join(ROOT, "docs", "system", "diagrams", name), "utf8");
  const busMap = diagram("bus-map.html");
  for (const name of buses) assert.ok(busMap.includes(`>${name}<`), `the bus map names the bus ${name}`);
  const tree = diagram("inheritance-tree.html");
  for (const profile of listProfiles()) assert.ok(tree.includes(`>${profile}<`), `the inheritance diagram names the profile ${profile}`);
  for (const file of ["architecture.html", "bus-map.html", "mount-trust-flow.html", "inheritance-tree.html"]) {
    const html = diagram(file);
    assert.ok(html.includes("<svg") && !html.includes("<script") && !/(src|href)\s*=\s*["']https?:/.test(html), `${file} is self-contained: inline SVG, no script, no external resource`);
  }
  assert.ok(diagram("mount-trust-flow.html").includes(MOUNT_WARNING), "the mount trust diagram prints the warning sentence");
  check("every bus has an interface document; the diagrams name every bus and profile and load nothing external");
}

console.log(`[conformance-smoke] all ${String(passed)} checks passed`);
