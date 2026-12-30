#!/usr/bin/env node
/**
 * The suite runner behind `npm run test:security` (packages/core/check-all-suite.ts):
 *   - the real script, with every suite swapped for a stand-in, runs all of them after one fails and
 *     names every failure;
 *   - a suite that is missing or dies on a signal is a failure, and the rest still run; skipped cases
 *     are repeated at the end; a suite that leaves a process holding its output does not stall the
 *     run; no file, an empty name or an option is a usage error, never an empty pass;
 *   - the list in package.json is complete: every file exists and is its own check, none of the
 *     suites below has dropped out, and every firewall suite is in it.
 * And packages/core/check-all-root.sh, which runs a check as uid 0 with a long temporary directory:
 * what it hands npm, that npm's exit code is its own, and that nobody but root may run it.
 * Hermetic: stand-in files in a temporary directory; no suite of the repository is run.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { object, parseJsonAs, record, string } from "../packages/core/lib/guard.ts";
import * as wiring from "../packages/core/lib/wiring.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUNNER = path.join(ROOT, "packages", "core", "check-all-suite.ts");
const { scripts } = parseJsonAs(object({ scripts: record(string()) }), fs.readFileSync(path.join(ROOT, "package.json"), "utf8"), "package.json");
const command = scripts["test:security"] ?? "";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-check-suite-"));
let checks = 0;
const ok = (name: string): void => { checks++; console.log(`  ok  ${name}`); };

/** A stand-in suite: it records that it ran, then does `then`. */
const log = path.join(work, "ran.log");
function standIn(name: string, then = ""): string {
  const file = path.join(work, `${name}.ts`);
  fs.writeFileSync(file, `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(log)}, ${JSON.stringify(`${name}\n`)});\n${then}\n`);
  return file;
}
const ran = (): string[] => { const names = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []; fs.rmSync(log, { force: true }); return names; };
const runner = (...args: string[]) => spawnSync(process.execPath, [RUNNER, ...args], { cwd: ROOT, encoding: "utf8", timeout: 60_000 });

try {
  // 1. The script as package.json has it, with each suite swapped for a stand-in: the 2nd and 4th fail.
  {
    const names: string[] = [];
    const swapped = command.replace(/tests\/[\w-]+\.ts/g, () => {
      const name = `suite-${String(names.length + 1)}`;
      names.push(name);
      return standIn(name, names.length === 2 || names.length === 4 ? "process.exitCode = 3;" : "");
    });
    assert.ok(names.length > 40, `the script names its suites (got ${String(names.length)})`);
    const run = spawnSync("sh", ["-c", swapped], { cwd: ROOT, encoding: "utf8", timeout: 120_000, env: { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}` } });
    assert.deepEqual(ran(), names, "test:security runs every suite, whichever fails");
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, new RegExp(`check-all-suite: 2/${String(names.length)} FAILED\\n {2}- \\S*suite-2\\.ts \\(exit 3\\)\\n {2}- \\S*suite-4\\.ts \\(exit 3\\)\\n$`), "and lists every failure at the end");
    ok(`test:security runs all ${String(names.length)} suites after one fails and lists every failure`);
  }

  // 2. The other ways a suite can end, and what the summary repeats.
  {
    const missing = path.join(work, "missing-smoke.ts");
    const killed = standIn("killed", 'process.kill(process.pid, "SIGKILL");');
    const last = standIn("last", 'console.log("  SKIP: no bash here"); process.stdout.write("[last] SKIPPED: no engine");');
    const run = runner(standIn("first", 'console.log("nothing skipped");'), missing, killed, last);
    assert.equal(run.status, 1);
    assert.deepEqual(ran(), ["first", "killed", "last"]);
    assert.ok(run.stderr.endsWith(`check-all-suite: 2/4 FAILED\n  - ${missing} (exit 1)\n  - ${killed} (signal SIGKILL)\n`), run.stderr);
    assert.ok(run.stdout.includes(`check-all-suite: 2 skipped case(s)\n  - ${last}: SKIP: no bash here\n  - ${last}: [last] SKIPPED: no engine\n`), run.stdout);
    const green = runner(standIn("one"), standIn("two"));
    assert.equal(green.status, 0, green.stderr);
    assert.match(green.stdout, /check-all-suite: all 2 file\(s\) passed\n$/);
    assert.doesNotMatch(green.stdout, /skipped case/);
    ran();
    ok("a missing suite and one killed by a signal fail, the rest still run, and skipped cases are repeated at the end");
  }
  // A suite is over when its own process exits. What it left running holds the output open for longer than the runner may take.
  {
    const pids = path.join(work, "left.pid");
    const leave = `const { spawn } = await import("node:child_process"); const left = spawn(process.execPath, ["-e", "setTimeout(() => {}, 300_000)"], { detached: true, stdio: ["ignore", "inherit", "ignore"] }); left.unref(); fs.appendFileSync(${JSON.stringify(pids)}, String(left.pid) + "\\n");`;
    try {
      const passed = standIn("leaves", `${leave} console.log("  SKIP: said just before the end");`);
      const failed = standIn("leaves-and-fails", `${leave} process.exitCode = 3;`);
      const run = runner(passed, failed, standIn("after"));
      assert.equal(run.status, 1, `the run ends without waiting for the processes left behind (${String(run.error)})`);
      assert.deepEqual(ran(), ["leaves", "leaves-and-fails", "after"]);
      assert.ok(run.stderr.endsWith(`check-all-suite: 1/3 FAILED\n  - ${failed} (exit 3)\n`), run.stderr);
      for (const file of [passed, failed]) assert.ok(run.stdout.includes(`check-all-suite: ${file} left a process running that holds its output open`), run.stdout);
      assert.ok(run.stdout.includes(`check-all-suite: 1 skipped case(s)\n  - ${passed}: SKIP: said just before the end\n`), run.stdout);
    } finally {
      for (const pid of fs.existsSync(pids) ? fs.readFileSync(pids, "utf8").trim().split("\n") : []) { try { process.kill(Number(pid), "SIGKILL"); } catch { /* gone */ } }
    }
    ok("a suite that leaves a process holding its output is judged by its own exit code and does not stall the rest");
  }
  // A suite node cannot be started for is a failure; and a runner called through a linked path still runs, instead of exiting 0.
  {
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", `process.execPath = "/nonexistent/node"; const m = await import(${JSON.stringify(RUNNER)}); process.exitCode = await m.runSuite(["tests/a.ts"]);`], { cwd: ROOT, encoding: "utf8", timeout: 60_000 });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /1\/1 FAILED\n {2}- tests\/a\.ts \(spawn error: [^\n]*ENOENT\)\n$/);
    const link = path.join(work, "checkout");
    fs.symlinkSync(ROOT, link, "junction");
    const linked = (script: string, ...args: string[]) => spawnSync(process.execPath, [path.join(link, "packages", "core", script), ...args], { cwd: ROOT, encoding: "utf8", timeout: 60_000 });
    assert.equal(linked("check-all-suite.ts", standIn("by-link", "process.exitCode = 3;")).status, 1);
    assert.deepEqual(ran(), ["by-link"], "a runner called through a linked directory runs its files");
    assert.match(linked("check-all.ts", "--list").stdout, /check run\(s\) would run/, "and so does check-all");
    ok("a suite that cannot start fails, and both runners work when called through a symbolic link");
  }
  for (const args of [[], ["--list"], [standIn("never"), "--only=never"], [""], [standIn("never"), " "]]) {
    const run = runner(...args);
    assert.equal(run.status, 2, `check-all-suite ${args.join(" ")} is a usage error`);
    assert.deepEqual(ran(), [], "and runs nothing");
  }
  ok("no file, an empty name or an option exits 2 and runs nothing");

  // 3. suiteFiles reads the list only from a command that is the runner and its files.
  const list = wiring.suiteFiles(command) ?? [];
  assert.deepEqual(wiring.suiteFiles("node packages/core/check-all-suite.ts tests/a.ts  tests/b.ts"), ["tests/a.ts", "tests/b.ts"]);
  for (const other of ["node packages/core/check-all-suite.ts", "node packages/core/check-all-suite.ts --x tests/a.ts", "node packages/core/check-all-suite.ts tests/a.ts && echo done", "node packages/core/check-all-suite.ts tests/a.ts > log", "node tests/a.ts tests/b.ts", "node tests/a.ts && node tests/b.ts"]) assert.equal(wiring.suiteFiles(other), null, other);
  ok("suiteFiles reads the runner's files and nothing else");

  // 4. The repository's list. A name leaves SECURITY_SUITES only when the suite itself is removed or renamed.
  const SECURITY_SUITES = ["security-level", "tool-firewall", "firewall-shell", "firewall-exec-oracle", "firewall-autoload", "firewall-path-fields", "protected-paths-corpus", "firewall-gate", "secret-guard", "firewall-preauth",
    "firewall-noeffect", "firewall-approvals", "firewall-workflow-approvals", "firewall-outcomes", "firewall-unattended", "human-console-auth", "protections-registry", "untrusted-input-guards", "delegation-guard", "web-ui-security",
    "web-ui-bind-policy", "web-ui-rpc", "remote-host", "remote-control-extension", "profile-protections", "autonomy-review-inputs", "compose-policy", "companion-integrity", "ledger-anchor", "workspace-symlink",
    "redaction-corpus", "autonomy-gate-overlay", "remote-pairing-controls", "web-ui-spawn-validate", "kit-root-trust", "project-trust", "firewall-must-block-corpus", "firewall-delegation", "agent-mailbox", "user-profiles",
    "user-packages"];
  const firewall = fs.readdirSync(path.join(ROOT, "tests")).filter((f) => /^firewall-.*-smoke\.ts$/.test(f)).map((f) => `tests/${f}`);
  assert.ok(firewall.length >= 15, `the firewall suites are found (got ${String(firewall.length)})`);
  const leftOut = [...SECURITY_SUITES.map((name) => `tests/${name}-smoke.ts`), ...firewall].filter((file) => !list.includes(file));
  assert.deepEqual(leftOut, [], "security suites that test:security does not run: append them to the script in package.json");
  assert.equal(new Set(list).size, list.length, "no suite is listed twice");
  for (const file of list) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), `test:security lists a file that does not exist: ${file}`);
    assert.ok(Object.values(scripts).includes(`node ${file}`), `${file} has a script of its own, so check:all need not repeat test:security`);
    assert.doesNotMatch(fs.readFileSync(path.join(ROOT, file), "utf8"), /console\.log\(["'`]\s*NOTE:/, `${file}: print a case that is left out as "SKIP: ...", which the end of the run repeats; a NOTE is lost`);
  }
  ok(`test:security lists ${String(list.length)} suites: each exists and is its own check, and no known or firewall suite is left out; what one leaves out it calls SKIP`);

  // 5. The root runner, with a stand-in npm (and a stand-in `id`, so the case also runs as an ordinary user).
  {
    const bin = path.join(work, "bin");
    const seen = path.join(work, "seen");
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh\n{ printf '%s\\n' "$@"; env; [ -d "$TMPDIR" ] && [ -d "$PI_CODING_AGENT_DIR" ] && echo scratch=ready; } > '${seen}'\nexit 7\n`, { mode: 0o755 });
    const asUid = (uid: string, ...args: string[]) => {
      fs.writeFileSync(path.join(bin, "id"), `#!/bin/sh\necho ${uid}\n`, { mode: 0o755 });
      fs.rmSync(seen, { force: true });
      return spawnSync("bash", [path.join(ROOT, "packages", "core", "check-all-root.sh"), ...args], { cwd: work, encoding: "utf8", timeout: 60_000, env: { PATH: `${bin}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH ?? ""}`, PI_KIT_AUTO_MODE: "1", HOME: "/nonexistent" } });
    };
    const run = asUid("0", "check:all", "--", "--shard=1/4");
    assert.equal(run.status, 7, `npm's exit code is the script's (${run.stderr})`);
    const lines = fs.readFileSync(seen, "utf8").trim().split("\n");
    assert.deepEqual(lines.slice(0, 5), ["run", "-s", "check:all", "--", "--shard=1/4"]);
    const env = new Map(lines.slice(5).map((l): [string, string] => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    assert.ok(Buffer.byteLength(env.get("TMPDIR") ?? "") > 108, `TMPDIR is longer than a socket address: ${env.get("TMPDIR") ?? "unset"}`);
    assert.equal(env.get("scratch"), "ready", "its directories exist");
    assert.ok(!env.has("PI_KIT_AUTO_MODE") && env.get("HOME") !== "/nonexistent", "nothing of the caller's environment is passed on");
    assert.equal(fs.existsSync(env.get("HOME") ?? "/"), false, "the scratch directory is removed afterwards");
    for (const [uid, args] of [["1000", ["check:all"]], ["0", []]] as const) {
      assert.equal(asUid(uid, ...args).status, 2, "not root, or no script named: refused");
      assert.equal(fs.existsSync(seen), false, "and nothing is run");
    }
    ok("check-all-root.sh runs one npm script as uid 0 only, in an empty environment with a TMPDIR over 108 bytes");
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(`[check-all-suite-smoke] OK (${String(checks)} checks)`);
