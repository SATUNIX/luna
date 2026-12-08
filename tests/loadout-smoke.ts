#!/usr/bin/env node
/**
 * Profile inheritance and the loadout screen (docs/adr/0008-profile-inheritance.md).
 *
 * A shipped profile may extend one other. Its authored file (packages/kit/profile-sources) states
 * removals and placements; the generator writes the flat file the installed path always held.
 * `/loadout` and `luna loadout` render one screen from the same function.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakePi, isolateKitEnv, loadModule, rmWorkspace, ROOT, setEnv, type FakePiApi } from "../packages/core/eval/harness.ts";
import { generatedProfiles, pendingGeneration } from "../packages/core/generate.ts";
import { isRecord, parseJson } from "../packages/core/lib/guard.ts";
import { inheritance, loadoutLines, resolveInclude } from "../packages/core/shared/loadout.ts";
import type * as SessionHelpersModule from "../packages/extensions/src/session-helpers/index.ts";

const restoreKitEnv = isolateKitEnv();
const workspaces: string[] = [];
const tmp = (prefix: string): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  workspaces.push(dir);
  return dir;
};
const readInclude = (file: string): string[] => {
  const def = parseJson(fs.readFileSync(file, "utf8"));
  assert.ok(isRecord(def) && Array.isArray(def.include), `${file} has a module list`);
  return def.include.filter((id): id is string => typeof id === "string");
};
let passed = 0;
const check = (name: string): void => {
  passed++;
  console.log(`  OK: ${name}`);
};

try {
  // 1. Resolution: removals, placements in order, moves; every malformed spec is named.
  {
    const parent = ["a", "b", "c", "d"];
    assert.deepEqual(resolveInclude(parent, {}), { include: parent, problems: [] });
    assert.deepEqual(resolveInclude(parent, { remove: ["b"], place: [{ after: "a", ids: ["x", "y"] }, { after: "x", ids: ["d"] }] }).include, ["a", "x", "d", "y", "c"]);
    const problems = (spec: Parameters<typeof resolveInclude>[1]): string => resolveInclude(parent, spec).problems.join("\n");
    assert.match(problems({ remove: ["zz"] }), /removes "zz", which the parent does not load/);
    assert.match(problems({ place: [{ after: "nope", ids: ["x"] }] }), /places x after "nope", which is not in the list at that point/);
    assert.match(problems({ remove: ["b"], place: [{ after: "b", ids: ["x"] }] }), /after "b", which is not in the list/);
    assert.match(problems({ place: [{ after: "a", ids: ["x"] }, { after: "c", ids: ["x"] }] }), /places "x" twice/);
    assert.match(problems({ remove: ["b"], place: [{ after: "a", ids: ["b"] }] }), /removes and places "b"/);
    assert.match(problems({ place: [{ after: "a", ids: ["a"] }] }), /places "a" after itself/);
    assert.match(resolveInclude(["engagement-governance", "tool-firewall"], {}).problems.join("\n"), /tool-firewall after engagement-governance/);
    assert.deepEqual(inheritance([...parent, "e"], ["a", "x", "e", "c", "d"]), { added: ["x"], removed: ["b"], moved: ["e"] });
    check("resolution: removals and placements apply in order, a placed id moves, and each malformed spec is reported");
  }

  // 2. The shipped sources produce exactly the installed files, and the tree has no drift.
  {
    const { files, problems } = generatedProfiles();
    assert.deepEqual(problems, []);
    assert.deepEqual(files.map((g) => path.basename(g.file)).sort(), ["engagement.json", "long-horizon.json", "self-improving.json"]);
    for (const g of files) assert.equal(fs.readFileSync(g.file, "utf8"), g.text, `${path.basename(g.file)} is what its source generates`);
    assert.deepEqual(pendingGeneration().pending.map((g) => g.file), [], "nothing generated differs from disk");
    // The children changed order relative to balanced before inheritance existed; the sources keep it.
    const balanced = readInclude(path.join(ROOT, "packages/kit/profiles/balanced.json"));
    const engagement = readInclude(path.join(ROOT, "packages/kit/profiles/engagement.json"));
    assert.ok(engagement.indexOf("engagement-governance") === engagement.indexOf("human-console") + 1, "engagement-governance still loads directly after human-console");
    assert.ok(engagement.indexOf("tool-firewall") < engagement.indexOf("engagement-governance"), "the firewall decides before the governance gate");
    assert.deepEqual(inheritance(balanced, engagement).removed, ["secret-guard", "remote-control"]);
    for (const root of ["balanced", "lite"]) {
      const def = parseJson(fs.readFileSync(path.join(ROOT, "packages/kit/profiles", `${root}.json`), "utf8"));
      assert.ok(isRecord(def) && def.extends === undefined, `${root} extends nothing`);
    }
    check("the three authored sources generate the installed files byte for byte; balanced and lite stay roots");
  }

  // 3. A module added to the parent reaches every child; drift and bad sources are refused.
  {
    const dir = tmp("pi-kit-loadout-gen-");
    const profiles = path.join(dir, "profiles");
    const sources = path.join(dir, "sources");
    fs.mkdirSync(profiles);
    fs.mkdirSync(sources);
    const write = (file: string, value: unknown): void => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
    write(path.join(profiles, "base.json"), { name: "base", securityLevel: "balanced", firewall: { mode: "auto", policy: "coding" }, include: ["a", "b", "c"] });
    const child = { name: "child", securityLevel: "guarded", firewall: { mode: "manual", policy: "coding" }, extends: "base", include: { remove: ["b"], place: [{ after: "a", ids: ["x"] }] } };
    write(path.join(sources, "child.json"), child);
    const first = generatedProfiles(sources, profiles);
    assert.deepEqual(first.problems, []);
    const [flat] = first.files;
    assert.ok(flat);
    const parsed = parseJson(flat.text);
    assert.ok(isRecord(parsed));
    assert.deepEqual(parsed.include, ["a", "x", "c"]);
    assert.equal(parsed.extends, "base", "the flat file keeps the parent's name");
    assert.equal(parsed.securityLevel, "guarded", "the child's own gate is written, not the parent's");
    fs.writeFileSync(flat.file, flat.text);

    write(path.join(profiles, "base.json"), { name: "base", securityLevel: "balanced", firewall: { mode: "auto", policy: "coding" }, include: ["a", "b", "new", "c"] });
    const [after] = generatedProfiles(sources, profiles).files;
    assert.ok(after);
    assert.notEqual(after.text, fs.readFileSync(after.file, "utf8"), "a stale flat file differs from its source, which verify reports");
    const reparsed = parseJson(after.text);
    assert.deepEqual(isRecord(reparsed) ? reparsed.include : null, ["a", "x", "new", "c"], "the parent's new module reaches the child with no edit to the child");

    const bad = (value: Record<string, unknown>): string => {
      write(path.join(sources, "child.json"), value);
      return generatedProfiles(sources, profiles).problems.join("\n");
    };
    const { securityLevel: _level, ...noLevel } = child;
    assert.match(bad(noLevel), /must state its own "securityLevel"; only the module list is inherited/);
    const { firewall: _firewall, ...noFirewall } = child;
    assert.match(bad(noFirewall), /must state its own "firewall"/);
    assert.match(bad({ ...child, extends: "missing" }), /extends "missing", which is not a shipped profile/);
    assert.match(bad({ ...child, name: "other" }), /"name" must be "child"/);
    assert.match(bad({ ...child, include: ["a"] }), /must be an object with "extends"/);
    write(path.join(sources, "child.json"), child);
    write(path.join(sources, "grandchild.json"), { ...child, name: "grandchild", extends: "child" });
    assert.match(generatedProfiles(sources, profiles).problems.join("\n"), /extends "child", which itself extends a profile; inheritance is one level/);
    fs.rmSync(path.join(sources, "grandchild.json"));
    write(path.join(profiles, "orphan.json"), { name: "orphan", extends: "base", include: ["a"] });
    assert.match(generatedProfiles(sources, profiles).problems.join("\n"), /orphan\.json: states "extends" but has no source/);
    check("generation: a parent's new module reaches the child, a stale file is detected, and every bad source is refused with its reason");
  }

  // 4. The screen: parent, adds, removes, moves, overrides, and how the live list differs.
  {
    const lines = loadoutLines({
      profile: "child",
      include: ["a", "x", "e", "c", "d"],
      parent: { name: "base", include: ["a", "b", "c", "d", "e"] },
      securityLevel: "guarded",
      firewall: "manual approvals, coding policy",
      omits: ["secret-guard"],
      overrides: { add: ["extra"], remove: ["c"] },
      loaded: ["a", "x", "e", "d", "extra", "stray"],
      loadedFrom: "from settings.json",
    });
    assert.deepEqual(lines, [
      "Loadout: child, which extends base",
      "Security level: guarded. Firewall: manual approvals, coding policy.",
      "From base: 4 of its 5 modules",
      "  adds: x (1)",
      "  removes: b (1)",
      "  loads in a different place: e (1)",
      "Protections it leaves out by design: secret-guard (the profile file says why)",
      "Your overrides (applied to every profile):",
      "  add: extra (1)",
      "  remove: c (1)",
      "Loaded now: 6 modules (from settings.json)",
      "  loaded but not in the profile or your overrides: stray (1)",
    ]);
    const exact = loadoutLines({ profile: "root", include: ["a"], overrides: { add: [], remove: [] }, loaded: ["a"], loadedFrom: "x" });
    assert.ok(exact.includes("Modules in the profile: 1") && exact.includes("  matches the profile with your overrides"));
    assert.ok(lines.length <= 24, "the loadout fits one screen");
    check("the screen names the parent, what the profile adds, removes and moves, the overrides, and any difference from what is loaded");
  }

  // 5. `/loadout` inside pi and `luna loadout` outside it show the same profile from real files.
  {
    const home = tmp("pi-kit-loadout-home-");
    const agent = path.join(home, "agent");
    fs.mkdirSync(path.join(agent, "pi-kit"), { recursive: true });
    const restore = [setEnv("HOME", home), setEnv("PI_CODING_AGENT_DIR", agent), setEnv("PI_KIT_ROOT", ROOT)];
    try {
      const engagement = readInclude(path.join(ROOT, "packages/kit/profiles/engagement.json"));
      const applied = [...engagement.filter((id) => id !== "caveman"), "plan-mode"];
      const entry = (id: string): string[] => ["src", "third_party"].filter((avenue) => fs.existsSync(path.join(ROOT, "packages/extensions", avenue, id))).map((avenue) => `packages/extensions/${avenue}/${id}/index.ts`);
      // pi-readseek is a separate package: the kit's settings entry never lists it.
      fs.writeFileSync(path.join(agent, "settings.json"), JSON.stringify({ packages: [{ source: ROOT, extensions: applied.flatMap(entry) }] }));
      fs.writeFileSync(path.join(agent, ".pi-kit.json"), JSON.stringify({ profile: "engagement", scope: "global", kitSource: ROOT, extensions: applied }));
      fs.writeFileSync(path.join(agent, "pi-kit", "overrides.json"), JSON.stringify({ extensions: { add: ["plan-mode"], remove: ["caveman"] } }));

      const mod = await loadModule<Omit<typeof SessionHelpersModule, "default"> & { default: (api: FakePiApi) => void }>("extensions/session-helpers/index.ts");
      const pi = fakePi();
      mod.default(pi.api);
      const notes: { message: string; level: string | undefined }[] = [];
      const ctx = { hasUI: true, cwd: home, ui: { notify: (message: string, level?: string) => notes.push({ message, level }), setStatus: () => undefined } };
      await pi.commands.get("loadout").handler("", ctx);
      const shown = notes.at(-1)?.message ?? "";
      assert.match(shown, /^Loadout: engagement, which extends balanced\n/);
      assert.match(shown, /Security level: guarded\. Firewall: manual approvals, engagement policy\./);
      assert.match(shown, /adds: engagement-governance, trigger-compact, .*conductor \(9\)/);
      assert.match(shown, /removes: secret-guard, remote-control \(2\)/);
      assert.match(shown, /loads in a different place: goal-core, caveman \(2\)/);
      assert.match(shown, /Protections it leaves out by design: secret-guard/);
      assert.match(shown, /add: plan-mode \(1\)\n {2}remove: caveman \(1\)/);
      assert.match(shown, /Loaded now: 40 modules \(from .*settings\.json\)\n {2}not counted, because pi loads them as separate packages: pi-readseek\n {2}matches the profile with your overrides$/);

      await pi.commands.get("loadout").handler("lite", ctx);
      const other = notes.at(-1)?.message ?? "";
      assert.match(other, /^Loadout: lite\n/);
      assert.match(other, /Loaded now: unknown \(not the active profile; switch with \/profile lite\)/);
      await pi.commands.get("loadout").handler("nope", ctx);
      assert.equal(notes.at(-1)?.level, "error");
      assert.match(notes.at(-1)?.message ?? "", /usage: \/loadout \[/);

      const cli = spawnSync(process.execPath, [path.join(ROOT, "packages/core/luna.ts"), "loadout"], { cwd: home, encoding: "utf8", env: { ...process.env } });
      assert.equal(cli.status, 0, cli.stderr);
      const inside = shown.split("\n");
      const outside = cli.stdout.trimEnd().split("\n");
      assert.deepEqual(outside.slice(0, 10), inside.slice(0, 10), "the CLI prints the same profile, inheritance and overrides as /loadout");
      assert.match(outside[10] ?? "", /^Loaded now: 40 modules \(as last installed, from .*\.pi-kit\.json\)$/);
      const named = spawnSync(process.execPath, [path.join(ROOT, "packages/core/luna.ts"), "loadout", "long-horizon"], { cwd: home, encoding: "utf8", env: { ...process.env } });
      assert.equal(named.status, 0, named.stderr);
      assert.match(named.stdout, /^Loadout: long-horizon, which extends balanced\n/);
      assert.match(named.stdout, /removes: none/);
      const unknown = spawnSync(process.execPath, [path.join(ROOT, "packages/core/luna.ts"), "loadout", "nope"], { cwd: home, encoding: "utf8", env: { ...process.env } });
      assert.equal(unknown.status, 2);
      assert.match(unknown.stderr, /"nope" is not a shipped profile/);
    } finally {
      for (const undo of restore.reverse()) undo();
    }
    check("/loadout and luna loadout show the active profile, its parent, the overrides and the live difference; an unknown profile changes nothing");
  }

  console.log(`[loadout-smoke] all ${passed} checks passed`);
} finally {
  for (const dir of workspaces) rmWorkspace(dir);
  restoreKitEnv();
}
