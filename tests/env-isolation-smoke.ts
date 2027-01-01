#!/usr/bin/env node
// Regression for kit env isolation. The autonomy runtime and a developer's shell export
// PI_KIT_* / PI_CODING_AGENT_DIR, which change firewall decisions and state paths, and an extension
// that finds no agent directory writes into the home directory. Smoke tests must call
// isolateKitEnv() (packages/core/eval/harness.ts) before loading the extension under test; eval
// fixtures must relocate their own state. This test proves both:
//   1. isolateKitEnv() clears kit-owned variables and points the home, agent and vault directories
//      at a scratch directory; its closure restores every variable exactly, absent ones included,
//      and removes the scratch (nested calls too, 1e), and installDelegation()'s cleanup restores
//      the caller's environment (1c/1d). Every environment variable the shipped code reads is
//      cleared or redirected, or listed in KEPT below with the reason it is not (1f);
//   2. the four smoke tests that inherited the ambient env pass under a polluted environment, and
//      leave the whole pi-kit/ state subtree unchanged under an isolated fallback HOME;
//   3. `npm run eval` leaves the whole pi-kit/ state subtree unchanged under the ambient
//      PI_CODING_AGENT_DIR;
//   4. tests/tool-firewall-smoke.ts leaves the whole pi-kit/ state subtree unchanged under an isolated HOME;
//   5. profile:check (every shipped profile, and a user profile through --user) and
//      tests/update-notice-smoke.ts write nothing at all under HOME when PI_CODING_AGENT_DIR is
//      unset, nor anywhere else when every variable of 1f names a place of the operator's, and leave
//      no scratch home behind.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, isolateKitEnv, rmWorkspace, setEnv, tmpWorkspace } from "../packages/core/eval/harness.ts";
import { installDelegation } from "../packages/core/eval/delegation.ts";
import { listProfiles } from "../packages/core/lib/profiles.ts";

// Recursively read a directory into a plain object of relativePath -> file contents, plus a
// "<dir>" sentinel for every directory (including the root as "." when it exists). A missing
// directory yields {}; symlinks are recorded as "<link>-><target>" and other non-file,
// non-directory entries (fifo, socket, device) as "<special>", so state leaked through a
// symlinked pi-kit/ path cannot evade the guard. Unreadable regular files (permissions, races)
// are still treated as absent, so a probe can assert the whole pi-kit/ state dir is byte-identical
// before and after a spawned child. This widens the guard beyond the single firewall-sessions path
// to every file tool-firewall writes: firewall.json, firewall-feedback.jsonl,
// firewall-judgements.jsonl, firewall-profile.json, firewall-rules.json and firewall-sessions/*.
// The directory sentinels keep the old existsSync-level guard: a child that only mkdirs an empty
// pi-kit/firewall-sessions with no files still changes the snapshot instead of yielding the same {}
// before and after.
function snapshotDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string, rel: string): void => {
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    if (rel === "") out["."] = "<dir>";
    for (const entry of entries) {
      const childAbs = path.join(abs, entry.name);
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        out[childRel] = "<dir>";
        walk(childAbs, childRel);
      } else if (entry.isFile()) {
        try {
          out[childRel] = fs.readFileSync(childAbs, "utf8");
        } catch {
          // Unreadable regular file: treat as absent.
        }
      } else if (entry.isSymbolicLink()) {
        let target = "?";
        try {
          target = fs.readlinkSync(childAbs);
        } catch {
          // Unreadable link target: keep the "?" placeholder.
        }
        out[childRel] = `<link>->${target}`;
      } else {
        // fifo, socket, device, or any other special entry.
        out[childRel] = "<special>";
      }
    }
  };
  walk(dir, "");
  return out;
}

/**
 * Environment variables the shipped code names that isolateKitEnv() leaves alone, each with the reason.
 * Anything that says where state, data, logs, tokens or configuration are kept does not belong here:
 * it belongs in the harness's AMBIENT_VARIABLE pattern.
 */
const KEPT: Readonly<Record<string, string>> = {
  PI_EVAL_CACHE_DIR: "the test run's own transpile cache, one per check-all worker",
  TMPDIR: "where the scratch home itself is made",
  PATH: "how a test finds node and git",
  TERM: "terminal type", NO_COLOR: "terminal output", WT_SESSION: "terminal detection", KITTY_WINDOW_ID: "terminal detection",
  CI: "says that this is a CI run", GITHUB_ACTIONS: "set by the CI runner", GITHUB_REF: "set by the CI runner", GITHUB_SHA: "set by the CI runner", GITHUB_STEP_SUMMARY: "set by the CI runner; only the coverage report writes there",
  FUZZ_RUNS: "chooses the inputs of a fuzz test", FUZZ_SEED: "chooses the inputs of a fuzz test",
  npm_config_registry: "npm's own setting: a registry to read", NPM_CONFIG_REGISTRY: "npm's own setting: a registry to read",
  GIT_SSH_COMMAND: "git's own setting: a program",
  GIT_EXEC_PATH: "where git's own programs are",
  LEAN_CTX_BIN: "a program", LMSTUDIO_BASE_URL: "a local inference endpoint; keeps nothing", DUAL_REVIEW_MODEL: "a model name",
  NOTIFY_SOCKET: "read only to be removed from a child's environment",
  AUTONOMY_ROOTLESS: "set for a run's container, never read on the host",
  CHECK_ID: "read inside a run's check container", CHECK_SHA: "read inside a run's check container", CHECK_BRANCH: "read inside a run's check container",
  CLAUDE_CONFIG_DIR: "a name the firewall looks for in a command; its value is never read", CODEX_HOME: "a name the firewall looks for in a command; its value is never read",
  BISECT_LOG: "not a variable: a file in git's directory",
};

/**
 * Every environment variable the shipped TypeScript names: a member of something called env (env.X,
 * env["X"], or destructured from process.env), an extension manifest's `env` list, and any string that
 * is a whole upper-case name ending in a word for a location, since a helper such as read("X_DIR")
 * takes the name as an argument.
 */
function shippedVariables(): Set<string> {
  const names = new Set<string>();
  const variable = /^(?:[A-Z][A-Z0-9_]*|[a-z]+_[a-z_]+)$/;
  const files = fs.globSync("packages/**/*.{ts,mts,js,mjs,json}", { cwd: ROOT }).filter((file) => !/(?:^|[\\/])(?:node_modules|tests|public)[\\/]/.test(file));
  assert.ok(files.length > 200, `the shipped code is found (${files.length} files)`);
  for (const file of files) {
    const manifest = path.basename(file) === "extension.json";
    if (file.endsWith(".json") && !manifest) continue;
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    const found = manifest
      ? [...(text.match(/"env":\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1])
      : [
          ...[...text.matchAll(/\b\w*env(?:ironment)?\s*\??(?:\.\s*([A-Za-z_]\w*)|(?:\.\s*)?\[\s*["'`]([^"'`]+)["'`]\s*\])/gi)].map((m) => m[1] ?? m[2]),
          ...[...text.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g)].flatMap((m) => (m[1] ?? "").split(",").map((part) => part.split(/[:=]/)[0]?.trim())),
          ...[...text.matchAll(/(["'`])([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_(?:CACHE|CONFIG|DATA|DATABASE|DB|DIR|DIRS|DIRECTORY|FILE|HOME|LEDGER|LOG|PATH|ROOT|SOCKET|STATE|STORE|TOKEN|VAULT|WORKSPACE))\1/g)].map((m) => m[2]),
        ];
    for (const name of found) if (name !== undefined && variable.test(name)) names.add(name);
  }
  return names;
}

/** True when `target` is strictly below the system temporary directory. */
function insideTmp(target: string | undefined): boolean {
  if (target === undefined || !path.isAbsolute(target)) return false;
  const rel = path.relative(os.tmpdir(), target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

// 1. Unit: isolateKitEnv clears kit-owned variables and redirects the directories, and the closure
// restores exactly.
{
  const redirected = ["HOME", "USERPROFILE", "PI_CODING_AGENT_DIR", "PI_KIT_VAULT"] as const;
  const restoreHome = setEnv("HOME", "sentinel-home");
  const restoreProfile = setEnv("USERPROFILE", undefined);
  const restoreVault = setEnv("PI_KIT_VAULT", "sentinel-vault");
  const restoreOffline = setEnv("PI_OFFLINE", undefined);
  const restoreXdg = setEnv("XDG_STATE_HOME", "sentinel-xdg-state");
  const restoreAutonomy = setEnv("PI_AUTONOMY_HOME", "sentinel-autonomy");
  const restorePolicy = setEnv("PI_KIT_FIREWALL_POLICY", "sentinel-policy");
  const restoreAgentDir = setEnv("PI_CODING_AGENT_DIR", "sentinel-agent-dir");
  const restoreUpdate = setEnv("PI_KIT_UPDATE_CHECK", "sentinel-update");
  const restoreSubagentChild = setEnv("PI_SUBAGENT_CHILD", "1");
  const restoreSubagentRepo = setEnv("PI_SUBAGENTS_WORKTREE_DIR", "sentinel-subagent-worktree");
  try {
    const restore = isolateKitEnv();
    assert.equal(process.env.PI_KIT_FIREWALL_POLICY, undefined, "PI_KIT_FIREWALL_POLICY must be cleared");
    const scratch = redirected.map((key) => process.env[key]);
    redirected.forEach((key, i) => assert.ok(insideTmp(scratch[i]), `${key} must resolve inside os.tmpdir(), not ${String(scratch[i])}`));
    assert.ok(insideTmp(os.homedir()), `os.homedir() must follow the redirect, not ${os.homedir()}`);
    assert.equal(process.env.PI_CODING_AGENT_DIR, path.join(os.homedir(), ".pi", "agent"), "the agent directory is where an extension's own fallback finds it");
    assert.equal(process.env.PI_KIT_VAULT, path.join(os.homedir(), ".pi", "vault"), "the vault is where an extension's own fallback finds it");
    assert.equal(process.env.PI_OFFLINE, "1", "PI_OFFLINE must be 1, so no update check reaches the network");
    assert.equal(process.env.XDG_STATE_HOME, undefined, "XDG_STATE_HOME must be cleared, or state escapes the scratch home");
    assert.equal(process.env.PI_AUTONOMY_HOME, undefined, "PI_AUTONOMY_HOME must be cleared, or run state escapes the scratch home");
    fs.mkdirSync(path.join(os.homedir(), ".pi", "agent"), { recursive: true });
    const scratchHome = os.homedir();
    assert.equal(process.env.PI_KIT_UPDATE_CHECK, undefined, "PI_KIT_UPDATE_CHECK must be cleared");
    assert.equal(process.env.PI_SUBAGENT_CHILD, undefined, "PI_SUBAGENT_CHILD must be cleared (kit extensions skip in provider children)");
    assert.equal(process.env.PI_SUBAGENTS_WORKTREE_DIR, undefined, "PI_SUBAGENTS_* must be cleared");
    restore();
    assert.ok(!fs.existsSync(path.dirname(scratchHome)), `the closure must remove the scratch directory (${path.dirname(scratchHome)})`);
    assert.equal(process.env.HOME, "sentinel-home", "the closure must restore HOME exactly");
    assert.equal(process.env.PI_KIT_VAULT, "sentinel-vault", "the closure must restore PI_KIT_VAULT exactly");
    assert.equal(process.env.XDG_STATE_HOME, "sentinel-xdg-state", "the closure must restore XDG_STATE_HOME exactly");
    assert.equal(process.env.PI_AUTONOMY_HOME, "sentinel-autonomy", "the closure must restore PI_AUTONOMY_HOME exactly");
    assert.ok(!("USERPROFILE" in process.env), "a USERPROFILE that was absent must be absent again");
    assert.ok(!("PI_OFFLINE" in process.env), "a PI_OFFLINE that was absent must be absent again");
    assert.equal(process.env.PI_KIT_FIREWALL_POLICY, "sentinel-policy", "the closure must restore PI_KIT_FIREWALL_POLICY exactly");
    assert.equal(process.env.PI_CODING_AGENT_DIR, "sentinel-agent-dir", "the closure must restore PI_CODING_AGENT_DIR exactly");
    assert.equal(process.env.PI_KIT_UPDATE_CHECK, "sentinel-update", "the closure must restore PI_KIT_UPDATE_CHECK exactly");
    assert.equal(process.env.PI_SUBAGENT_CHILD, "1", "the closure must restore PI_SUBAGENT_CHILD exactly");
    assert.equal(process.env.PI_SUBAGENTS_WORKTREE_DIR, "sentinel-subagent-worktree", "the closure must restore PI_SUBAGENTS_* exactly");
  } finally {
    restoreUpdate();
    restoreAgentDir();
    restorePolicy();
    restoreSubagentChild();
    restoreSubagentRepo();
    restoreAutonomy();
    restoreXdg();
    restoreOffline();
    restoreVault();
    restoreProfile();
    restoreHome();
  }
}

// 1e. Unit: nested calls (a test that isolates, then a helper that isolates again) each get a scratch
// home, and unwinding them returns to the outer one and then to the caller's environment.
{
  const callerHome = process.env.HOME;
  const outer = isolateKitEnv();
  const outerHome = process.env.HOME;
  const inner = isolateKitEnv();
  assert.notEqual(process.env.HOME, outerHome, "a nested call gets its own scratch home");
  inner();
  assert.equal(process.env.HOME, outerHome, "the inner closure returns to the outer scratch home");
  assert.ok(fs.existsSync(outerHome ?? ""), "the inner closure leaves the outer scratch in place");
  outer();
  assert.equal(process.env.HOME, callerHome, "the outer closure returns to the caller's home");
}

// 1f. Unit: the whole class, not the names above. Every variable the shipped code reads, and every XDG
// base directory and GIT_WORK_TREE, is set to a sentinel; isolateKitEnv() leaves none of them in place, and its closure
// puts all of them back. A new variable in the shipped code that the harness does not match fails here.
const shipped = shippedVariables();
const isolated = [...new Set([...shipped, "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "GIT_WORK_TREE"])].filter((name) => !Object.hasOwn(KEPT, name)).sort();
{
  for (const name of ["PI_CODING_AGENT_DIR", "PI_KIT_VAULT", "PENTEST_DATA_ROOT", "LUNA_AGENT_STATE_DIR", "LUNA_MAILBOX_DIR", "PI_AUTONOMY_HOME", "PI_REMOTE_STATE_DIR", "PI_CONSOLE_TOKEN_FILE", "GIT_DIR"]) assert.ok(isolated.includes(name), `the search of the shipped code finds ${name}`);
  assert.deepEqual(Object.keys(KEPT).filter((name) => !shipped.has(name)), [], "KEPT lists only variables the shipped code still names");
  const sentinel = (name: string): string => `/sentinel/${name}`;
  const restores = isolated.map((name) => setEnv(name, sentinel(name)));
  const cache = setEnv("PI_EVAL_CACHE_DIR", sentinel("PI_EVAL_CACHE_DIR"));
  try {
    const restore = isolateKitEnv();
    const survivors = isolated.filter((name) => process.env[name] === sentinel(name));
    const present = isolated.filter((name) => process.env[name] !== undefined);
    const keptCache = process.env.PI_EVAL_CACHE_DIR;
    restore();
    assert.deepEqual(survivors, [], "isolateKitEnv() must clear or redirect these: match them in AMBIENT_VARIABLE (packages/core/eval/harness.ts)");
    assert.deepEqual(present, ["HOME", "PI_CODING_AGENT_DIR", "PI_KIT_VAULT", "PI_OFFLINE"], "everything that is not redirected is absent");
    assert.equal(keptCache, sentinel("PI_EVAL_CACHE_DIR"), "a child of the test keeps its worker's own transpile cache");
    assert.deepEqual(isolated.filter((name) => process.env[name] !== sentinel(name)), [], "the closure must restore every one of them exactly");
  } finally {
    cache();
    for (const restore of restores) restore();
  }
}

// 1g. Unit: a relative TMPDIR still gives an absolute scratch home, so a test that changes directory
// keeps writing there and the closure still removes it.
{
  const relative = setEnv("TMPDIR", path.relative(process.cwd(), os.tmpdir()));
  try {
    const restore = isolateKitEnv();
    const home = process.env.HOME ?? "";
    restore();
    assert.ok(path.isAbsolute(home), `HOME must be absolute under a relative TMPDIR, not ${home}`);
  } finally {
    relative();
  }
}

// 1c. Unit: installDelegation() hands the caller's environment back when cleanup() runs. It
// points PI_CODING_AGENT_DIR at a temp dir and sets PI_KIT_EFFORT for the extensions it loads;
// cleanup() must remove those and restore whatever the caller had (or leave it absent).
{
  const restoreAgentDir = setEnv("PI_CODING_AGENT_DIR", "sentinel-agent-dir-delegation");
  const restoreEffort = setEnv("PI_KIT_EFFORT", "sentinel-effort-delegation");
  const restorePolicy = setEnv("PI_KIT_FIREWALL_POLICY", "sentinel-policy-delegation");
  try {
    const delegation = await installDelegation();
    assert.notEqual(process.env.PI_CODING_AGENT_DIR, "sentinel-agent-dir-delegation", "installDelegation must point PI_CODING_AGENT_DIR at its temp dir while installed");
    assert.equal(process.env.PI_KIT_EFFORT, "exhaustive", "installDelegation must set the requested tier while installed");
    delegation.cleanup();
    assert.equal(process.env.PI_CODING_AGENT_DIR, "sentinel-agent-dir-delegation", "cleanup must restore the pre-call PI_CODING_AGENT_DIR exactly");
    assert.equal(process.env.PI_KIT_EFFORT, "sentinel-effort-delegation", "cleanup must restore the pre-call PI_KIT_EFFORT exactly");
    assert.equal(process.env.PI_KIT_FIREWALL_POLICY, "sentinel-policy-delegation", "cleanup must restore the pre-call PI_KIT_FIREWALL_POLICY exactly");
  } finally {
    restorePolicy();
    restoreEffort();
    restoreAgentDir();
  }
}

// 1d. Unit: the same holds when the caller had neither variable: cleanup() must leave them absent.
{
  const hadAgentDir = process.env.PI_CODING_AGENT_DIR;
  const hadEffort = process.env.PI_KIT_EFFORT;
  delete process.env.PI_CODING_AGENT_DIR;
  delete process.env.PI_KIT_EFFORT;
  try {
    const delegation = await installDelegation();
    assert.ok(process.env.PI_CODING_AGENT_DIR, "installDelegation must set PI_CODING_AGENT_DIR even when it was absent");
    delegation.cleanup();
    assert.equal(process.env.PI_CODING_AGENT_DIR, undefined, "cleanup must leave an absent PI_CODING_AGENT_DIR absent");
    assert.equal(process.env.PI_KIT_EFFORT, undefined, "cleanup must leave an absent PI_KIT_EFFORT absent");
  } finally {
    if (hadAgentDir !== undefined) process.env.PI_CODING_AGENT_DIR = hadAgentDir;
    if (hadEffort !== undefined) process.env.PI_KIT_EFFORT = hadEffort;
  }
}

// 1b. Unit: the step-2b fallback probe predicate must be falsifiable. A real spawned child
// changes fallback pi-kit/ state under its own HOME, and the parent must observe the exact
// widened predicate the step-2b loop asserts on (snapshotDir of path.join(home, ".pi", "agent",
// "pi-kit")) transition true -> false. Three writers are exercised: one that writes firewall.json,
// one that only mkdirs an empty pi-kit/firewall-sessions with no files, and one that creates a
// symlink. The second writer is the regression the file-only snapshot missed, so it must be
// caught by the "<dir>" sentinel; the third is the regression the file/dir-only snapshot missed,
// so it must be caught by the "<link>-><target>" record. If the widened predicate were
// tautological, the assertions below would fail, so this self-test cannot silently pass.
{
  const fakeHome = tmpWorkspace("pi-kit-env-isolation-selftest-");
  const piKitDir = path.join(fakeHome, ".pi", "agent", "pi-kit");
  try {
    const writerEnv: NodeJS.ProcessEnv = { ...process.env, HOME: fakeHome };
    delete writerEnv.PI_CODING_AGENT_DIR;
    delete writerEnv.PI_KIT_FIREWALL_SESSIONS_DIR;
    const before = snapshotDir(piKitDir);
    assert.deepEqual(before, {}, `self-test: the fallback pi-kit dir must start absent (${piKitDir})`);
    const fileWriter = spawnSync(
      process.execPath,
      [
        "-e",
        'const fs=require("node:fs"),p=require("node:path"),d=p.join(process.env.HOME,".pi","agent","pi-kit");fs.mkdirSync(p.join(d,"firewall-sessions"),{recursive:true});fs.writeFileSync(p.join(d,"firewall.json"),"x");',
      ],
      { env: writerEnv, encoding: "utf8", timeout: 60000 },
    );
    assert.equal(fileWriter.status, 0, `self-test file writer must exit 0: status=${fileWriter.status}\n${fileWriter.stderr ?? ""}`);
    const afterFile = snapshotDir(piKitDir);
    assert.notDeepEqual(
      afterFile,
      before,
      `self-test: the widened pi-kit snapshot predicate must observe the spawned file writer's firewall state (${piKitDir})`,
    );
    assert.equal(
      afterFile["firewall.json"],
      "x",
      `self-test: the snapshot must capture the spawned writer's firewall.json (${piKitDir})`,
    );
    rmWorkspace(piKitDir);
    assert.deepEqual(
      snapshotDir(piKitDir),
      before,
      `self-test: the widened pi-kit snapshot predicate must clear once the pi-kit dir is removed (${piKitDir})`,
    );

    // Directory-only writer: mkdirs an empty firewall-sessions dir and writes no files. The old
    // file-only snapshot returned the same {} before and after, so the sentinel must carry it.
    const dirWriter = spawnSync(
      process.execPath,
      [
        "-e",
        'const fs=require("node:fs"),p=require("node:path"),d=p.join(process.env.HOME,".pi","agent","pi-kit");fs.mkdirSync(p.join(d,"firewall-sessions"),{recursive:true});',
      ],
      { env: writerEnv, encoding: "utf8", timeout: 60000 },
    );
    assert.equal(dirWriter.status, 0, `self-test dir writer must exit 0: status=${dirWriter.status}\n${dirWriter.stderr ?? ""}`);
    const afterDir = snapshotDir(piKitDir);
    assert.notDeepEqual(
      afterDir,
      before,
      `self-test: the "<dir>" sentinel must observe an empty pi-kit/firewall-sessions dir (${piKitDir})`,
    );
    assert.equal(
      afterDir["firewall-sessions"],
      "<dir>",
      `self-test: the snapshot must record the empty firewall-sessions dir as a "<dir>" sentinel (${piKitDir})`,
    );
    rmWorkspace(piKitDir);
    assert.deepEqual(
      snapshotDir(piKitDir),
      before,
      `self-test: the widened pi-kit snapshot predicate must clear once the mkdir-only pi-kit dir is removed (${piKitDir})`,
    );

    // Symlink writer: mkdirs firewall-sessions and drops a symlink under pi-kit/. The file/dir-only
    // snapshot returned the same representation as the dir writer, so the "<link>-><target>" record
    // must carry it.
    const linkWriter = spawnSync(
      process.execPath,
      [
        "-e",
        'const fs=require("node:fs"),p=require("node:path"),d=p.join(process.env.HOME,".pi","agent","pi-kit");fs.mkdirSync(p.join(d,"firewall-sessions"),{recursive:true});fs.symlinkSync("target-elsewhere",p.join(d,"leak-link"));',
      ],
      { env: writerEnv, encoding: "utf8", timeout: 60000 },
    );
    assert.equal(linkWriter.status, 0, `self-test symlink writer must exit 0: status=${linkWriter.status}\n${linkWriter.stderr ?? ""}`);
    const afterLink = snapshotDir(piKitDir);
    assert.notDeepEqual(
      afterLink,
      before,
      `self-test: the widened pi-kit snapshot predicate must observe the spawned symlink writer's state (${piKitDir})`,
    );
    assert.match(
      afterLink["leak-link"] ?? "",
      /^<link>->/,
      `self-test: the snapshot must record the symlink as "<link>-><target>" (${piKitDir})`,
    );
    assert.equal(
      afterLink["leak-link"],
      "<link>->target-elsewhere",
      `self-test: the snapshot must capture the symlink's exact target (${piKitDir})`,
    );
    rmWorkspace(piKitDir);
    assert.deepEqual(
      snapshotDir(piKitDir),
      before,
      `self-test: the widened pi-kit snapshot predicate must clear once the symlink pi-kit dir is removed (${piKitDir})`,
    );

    // Special-entry writer (optional): mkfifo availability is platform-dependent, so skip silently
    // when it is missing or fails. When available, a fifo must be recorded as "<special>".
    const fifoWriter = spawnSync(
      process.execPath,
      [
        "-e",
        'const fs=require("node:fs"),p=require("node:path"),cp=require("node:child_process"),d=p.join(process.env.HOME,".pi","agent","pi-kit");fs.mkdirSync(p.join(d,"firewall-sessions"),{recursive:true});const r=cp.spawnSync("mkfifo",[p.join(d,"leak-fifo")]);process.exit(r.status===0?0:3);',
      ],
      { env: writerEnv, encoding: "utf8", timeout: 60000 },
    );
    if (fifoWriter.status === 0) {
      const afterFifo = snapshotDir(piKitDir);
      assert.notDeepEqual(
        afterFifo,
        before,
        `self-test: the widened pi-kit snapshot predicate must observe a spawned fifo (${piKitDir})`,
      );
      assert.equal(
        afterFifo["leak-fifo"],
        "<special>",
        `self-test: the snapshot must record the fifo as a "<special>" entry (${piKitDir})`,
      );
      rmWorkspace(piKitDir);
      assert.deepEqual(
        snapshotDir(piKitDir),
        before,
        `self-test: the widened pi-kit snapshot predicate must clear once the fifo pi-kit dir is removed (${piKitDir})`,
      );
    }
  } finally {
    rmWorkspace(fakeHome);
  }
}

const ws = tmpWorkspace("pi-kit-env-isolation-");
const homeProbe = tmpWorkspace("pi-kit-env-isolation-home-");
const permissivePolicyPath = path.join(ws, "firewall.json");
const probe = tmpWorkspace("pi-kit-env-isolation-probe-");
const fallbackHomes: string[] = [];
try {
  fs.writeFileSync(
    permissivePolicyPath,
    JSON.stringify({ defaults: { unknown: "allow" }, tools: {}, command_rules: { deny: [], ask: [] } }),
  );

  // 2. Integration: the previously-failing smoke tests must pass with a polluted ambient env.
  const pollutedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PI_KIT_FIREWALL_POLICY: permissivePolicyPath,
    PI_KIT_AUTO_MODE: "0",
    PI_CODING_AGENT_DIR: path.join(ws, "agent"),
    PI_KIT_FIREWALL_ROOT_SESSION: "polluted-session",
    PI_KIT_INTERNAL_CHILD: "1",
    PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS: "120000",
  };
  for (const file of [
    "tests/auto-mode-smoke.ts",
    "tests/firewall-gate-smoke.ts",
    "tests/human-console-broker-smoke.ts",
    "tests/shutdown-hook-gating-smoke.ts",
  ]) {
    const result = spawnSync(process.execPath, [file], { cwd: ROOT, env: pollutedEnv, encoding: "utf8", timeout: 180000 });
    assert.equal(result.status, 0, `${file} must pass with ambient kit env: status=${result.status}\n${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  }
  console.log("[env-isolation-smoke] polluted smoke runs pass");

  // 2b. Fallback probe: with PI_CODING_AGENT_DIR unset, each smoke falls back to HOME; it must still
  // leave the whole pi-kit/ state subtree unchanged under the real agent dir. Fresh HOME per file so a
  // write (or a bare mkdir) is visible.
  for (const file of [
    "tests/auto-mode-smoke.ts",
    "tests/firewall-gate-smoke.ts",
    "tests/human-console-broker-smoke.ts",
    "tests/shutdown-hook-gating-smoke.ts",
  ]) {
    const freshHome = tmpWorkspace("pi-kit-env-isolation-fallback-");
    fallbackHomes.push(freshHome);
    const fallbackEnv: NodeJS.ProcessEnv = { ...pollutedEnv, HOME: freshHome };
    delete fallbackEnv.PI_CODING_AGENT_DIR;
    delete fallbackEnv.PI_KIT_FIREWALL_SESSIONS_DIR;
    const piKitDir = path.join(freshHome, ".pi", "agent", "pi-kit");
    const before = snapshotDir(piKitDir);
    const result = spawnSync(process.execPath, [file], { cwd: ROOT, env: fallbackEnv, encoding: "utf8", timeout: 180000 });
    assert.equal(result.status, 0, `${file} must pass with isolated fallback HOME: status=${result.status}\n${result.stdout ?? ""}\n${result.stderr ?? ""}`);
    const after = snapshotDir(piKitDir);
    assert.deepEqual(after, before, `${file} must not change the fallback pi-kit/ state dir (${piKitDir})`);
  }
  console.log("[env-isolation-smoke] fallback agent-dir probe passed");

  // 3. Eval isolation: the firewall fixture must not change the pi-kit/ state subtree under the
  // ambient agent dir.
  const evalPiKitDir = path.join(probe, "pi-kit");
  const evalBefore = snapshotDir(evalPiKitDir);
  const evalResult = spawnSync(process.execPath, ["packages/core/eval/run.ts"], {
    cwd: ROOT,
    env: { ...process.env, PI_CODING_AGENT_DIR: probe, PI_KIT_FIREWALL_POLICY: permissivePolicyPath },
    encoding: "utf8",
    timeout: 300000,
  });
  assert.equal(evalResult.status, 0, `npm run eval must pass with ambient kit env: status=${evalResult.status}\n${evalResult.stdout ?? ""}\n${evalResult.stderr ?? ""}`);
  assert.deepEqual(
    snapshotDir(evalPiKitDir),
    evalBefore,
    `eval must not change the pi-kit/ state dir under PI_CODING_AGENT_DIR (${evalPiKitDir})`,
  );

  // 4. Smoke isolation: tool-firewall-smoke.ts must not change the pi-kit/ state subtree under HOME.
  const homeEnv: NodeJS.ProcessEnv = { ...process.env, HOME: homeProbe };
  delete homeEnv.PI_CODING_AGENT_DIR;
  delete homeEnv.PI_KIT_FIREWALL_SESSIONS_DIR;
  const homePiKitDir = path.join(homeProbe, ".pi", "agent", "pi-kit");
  const homeBefore = snapshotDir(homePiKitDir);
  const smokeResult = spawnSync(process.execPath, ["tests/tool-firewall-smoke.ts"], {
    cwd: ROOT,
    env: homeEnv,
    encoding: "utf8",
    timeout: 180000,
  });
  assert.equal(smokeResult.status, 0, `tool-firewall-smoke.ts must pass with ambient HOME: status=${smokeResult.status}\n${smokeResult.stdout ?? ""}\n${smokeResult.stderr ?? ""}`);
  assert.deepEqual(
    snapshotDir(homePiKitDir),
    homeBefore,
    `tool-firewall-smoke.ts must not change the pi-kit/ state dir under HOME (${homePiKitDir})`,
  );

  // 5. The home directory stays empty. Both of these used to fall back to it: profile:check loads
  // every extension of a profile and fires session_start, and update-notice-smoke's background check
  // could outlive the environment it started in. A scratch TMPDIR shows that the isolated homes are
  // removed too, although profile:check never restores.
  const sentinel = tmpWorkspace("pi-kit-env-isolation-sentinel-");
  const movedHome = tmpWorkspace("pi-kit-env-isolation-moved-");
  const scratchTmp = tmpWorkspace("pi-kit-env-isolation-tmp-");
  fallbackHomes.push(sentinel, movedHome, scratchTmp);
  const bareEnv: NodeJS.ProcessEnv = { ...process.env, HOME: sentinel, USERPROFILE: sentinel, TMPDIR: scratchTmp, TEMP: scratchTmp, TMP: scratchTmp };
  for (const key of Object.keys(bareEnv)) if ((isolated.includes(key) || /^(?:PI_|LUNA_|XDG_.*_HOME$)/.test(key)) && key !== "HOME" && key !== "PI_EVAL_CACHE_DIR") Reflect.deleteProperty(bareEnv, key);
  // The operator who has moved everything: each variable names a place of its own under a second
  // sentinel. HERDR_ENV is a switch: only "1" makes the terminal integration report. The two environments of a row run side by side, so this one has a transpile cache of its own,
  // under node_modules, where a compiled module still resolves the repository's imports.
  const movedCache = path.join(ROOT, "node_modules", ".cache", `pi-kit-env-isolation-${process.pid}`);
  fallbackHomes.push(movedCache);
  const movedEnv: NodeJS.ProcessEnv = { ...bareEnv, ...Object.fromEntries(isolated.map((name) => [name, path.join(movedHome, "moved", name)])), HOME: movedHome, USERPROFILE: movedHome, HERDR_ENV: "1", PI_EVAL_CACHE_DIR: movedCache };
  // A user profile is read only from a directory and parent its owner alone can write, which the system's /tmp is not.
  const userProfile = path.join(scratchTmp, "mine", "profiles", "mine.json");
  fs.mkdirSync(path.dirname(userProfile), { recursive: true, mode: 0o700 });
  fs.writeFileSync(userProfile, JSON.stringify({ name: "mine", extends: "balanced" }), { mode: 0o600 });
  const profiles = listProfiles();
  assert.ok(profiles.length > 0, "at least one shipped profile");
  for (const args of [...profiles.map((name) => ["packages/core/profile-check.ts", "--profile", name]), ["packages/core/profile-check.ts", "--user", userProfile], ["tests/update-notice-smoke.ts"]]) {
    const runs = await Promise.all(([["HOME", bareEnv, sentinel], ["a place the environment names", movedEnv, movedHome]] as const).map(async ([where, env, dir]) => {
      const child = spawn(process.execPath, args, { cwd: ROOT, env, timeout: 180000 });
      let output = "";
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
      const status = await new Promise((resolve) => child.on("close", resolve));
      return { where, dir, status, output };
    }));
    for (const { where, dir, status, output } of runs) {
      assert.deepEqual(snapshotDir(dir), { ".": "<dir>" }, `${args.join(" ")} must write nothing under ${where} (${dir})`);
      assert.equal(status, 0, `${args.join(" ")} must pass: status=${String(status)}\n${output}`);
    }
    assert.deepEqual(fs.readdirSync(scratchTmp).filter((name) => name.startsWith("pi-kit-isolated-")), [], `${args.join(" ")} must remove its isolated home`);
  }
  console.log("[env-isolation-smoke] nothing written under HOME or a moved directory by profile:check or update-notice-smoke");

  console.log("[env-isolation-smoke] OK");
} finally {
  rmWorkspace(ws);
  rmWorkspace(probe);
  rmWorkspace(homeProbe);
  for (const dir of fallbackHomes) rmWorkspace(dir);
}
