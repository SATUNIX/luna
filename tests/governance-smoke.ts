#!/usr/bin/env node
/**
 * F-02 regression coverage: engagement-governance's MCP-only mode must not block
 * this kit's own first-party tools, and must not lock down general coding profiles
 * (balanced/long-horizon/autonomous/self-improving) by default absent a configured
 * engagement. Fully offline - no live pi, no network.
 */
import type { ToolCallEventResult } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadExtension, fakePi, isolateKitEnv } from "../packages/core/eval/harness.ts";
import { answerPending, startConsole } from "./console-answer.ts";

function withCwd<T>(cwd: string, fn: () => T | Promise<T>): Promise<T> {
  const previous = process.cwd();
  process.chdir(cwd);
  return Promise.resolve(fn()).finally(() => process.chdir(previous));
}

function setEnv(name: string, value: string | undefined): () => void {
  const previous = process.env[name];
  if (value === undefined) Reflect.deleteProperty(process.env, name);
  else process.env[name] = value;
  return () => {
    if (previous === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = previous;
  };
}

function writeCompleteEngagement(workspace: string): void {
  const dir = path.join(workspace, "engagement");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "scope.yaml"),
    "allowed_assets:\n  web:\n    hosts:\n      - example.test\n    url_prefixes:\n      - https://example.test/\n    methods:\n      - GET\n",
  );
  fs.writeFileSync(
    path.join(dir, "roe.yaml"),
    "timezone: UTC\nalways_denied: []\ntesting_windows:\n  - days: [Mon, Tue, Wed, Thu, Fri, Sat, Sun]\n    start: \"00:00\"\n    end: \"23:59\"\n",
  );
}

type FakePi = ReturnType<typeof fakePi>;
/** The governance gate's tool_call decision: a block always carries its reason. */
type Decision = ToolCallEventResult & { reason: string };

async function loadGovernance(_workspace: string): Promise<FakePi> {
  const register = await loadExtension("extensions/engagement-governance/index.ts");
  const pi = fakePi();
  register(pi.api);
  await pi.handlers.get("session_start")({}, { ui: { notify() {} } });
  return pi;
}

async function callTool(pi: FakePi, toolName: string, input: Record<string, unknown> = {}): Promise<Decision | undefined> {
  return (await pi.handlers.get("tool_call")({ toolName, input }, { hasUI: false, ui: {} })) as Decision | undefined;
}

// 1. No engagement configured: write/edit/bash must NOT be blocked by MCP-only mode
// by default - this is what broke "balanced" (an everyday driver, not engagement-only).
async function testNoEngagementAllowsDirectTools() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-noeng-"));
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    const result = await callTool(pi, "write", { path: "notes.md", content: "x" });
    assert.equal(result, undefined, "write must be allowed with no engagement configured");
    const bashResult = await callTool(pi, "bash", { command: "echo hi" });
    assert.equal(bashResult, undefined, "bash must be allowed with no engagement configured");
  });
}

// 2. First-party kit tools (including plain `todo`) must never be blocked by MCP-only
// mode, engagement or not - this is F-02's exact repro (`todo` blocked by default).
async function testFirstPartyToolsAlwaysExempt() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-firstparty-"));
  writeCompleteEngagement(workspace);
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    for (const toolName of ["todo", "subagent", "task_create", "record_verdict", "memory_store"]) {
      const result = await callTool(pi, toolName, { text: "x" });
      assert.equal(result, undefined, `${toolName} must be exempt from MCP-only mode`);
    }
  });
}

// The default data root is `.pi/engagement`: its audit chain and evidence are protected from the
// write/edit tools and from bash by the gate itself, not only by the other protections. The
// pre-rename root stays protected, and an existing chain there keeps being used with a notice.
async function testEngagementDataRootIsProtected() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-root-"));
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    for (const root of [".pi/engagement", ".pi/pentest"]) {
      for (const sub of ["audit/audit.jsonl", "evidence/artifacts/x.txt", "findings/f.json"]) {
        const file = `${root}/${sub}`;
        for (const tool of ["write", "edit"]) {
          const result = await callTool(pi, tool, { path: file, content: "x" });
          assert.equal(result?.block, true, `${tool} to ${file} must be blocked`);
        }
        const bash = await callTool(pi, "bash", { command: `echo forged >> ${file}` });
        assert.equal(bash?.block, true, `bash writing ${file} must be blocked`);
      }
    }
  });
  const existing = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-legacy-"));
  fs.mkdirSync(path.join(existing, ".pi", "pentest", "audit"), { recursive: true });
  fs.writeFileSync(path.join(existing, ".pi", "pentest", "audit", "audit.jsonl"), "");
  await withCwd(existing, async () => {
    const notes: string[] = [];
    const register = await loadExtension("extensions/engagement-governance/index.ts");
    const pi = fakePi();
    register(pi.api);
    await pi.handlers.get("session_start")({}, { ui: { notify(message: string) { notes.push(message); } } });
    assert.ok(notes.some((n) => /continuing the existing audit chain under .*\.pi[\\/]pentest/.test(n)), `a notice names the old root: ${notes.join(" | ")}`);
    assert.ok(fs.statSync(path.join(existing, ".pi", "pentest", "audit", "audit.jsonl")).size > 0, "the old chain is appended to");
    assert.ok(!fs.existsSync(path.join(existing, ".pi", "engagement")), "no second chain is started");
  });
}

// 3. A real, complete engagement configured: MCP-only activates by default and blocks
// direct write/edit/bash - the actual security posture this extension exists for.
async function testConfiguredEngagementLocksDownDirectTools() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-eng-"));
  writeCompleteEngagement(workspace);
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    const result = await callTool(pi, "write", { path: "notes.md", content: "x" });
    assert.equal(result?.block, true, "write must be blocked once a real engagement is configured");
    assert.match(result.reason, /MCP-only/);
  });
}

// 4. PI_ALLOW_DIRECT_TOOLS is an explicit override in both directions.
async function testOperatorOverrideBothDirections() {
  const noEngagement = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-ov1-"));
  const withEngagement = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-ov2-"));
  writeCompleteEngagement(withEngagement);

  let restore = setEnv("PI_ALLOW_DIRECT_TOOLS", "0");
  try {
    await withCwd(noEngagement, async () => {
      const pi = await loadGovernance(noEngagement);
      const result = await callTool(pi, "bash", { command: "echo hi" });
      assert.equal(result?.block, true, "PI_ALLOW_DIRECT_TOOLS=0 must force lockdown even without an engagement");
    });
  } finally {
    restore();
  }

  restore = setEnv("PI_ALLOW_DIRECT_TOOLS", "1");
  try {
    await withCwd(withEngagement, async () => {
      const pi = await loadGovernance(withEngagement);
      const result = await callTool(pi, "bash", { command: "echo hi" });
      assert.equal(result, undefined, "PI_ALLOW_DIRECT_TOOLS=1 must force-allow even mid-engagement");
    });
  } finally {
    restore();
  }
}

// Scope/ROE is deterministic and must reject an out-of-scope target before the
// broker is even created, regardless of any hypothetical approval response.
async function testOutOfScopeNeverReachesBroker() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-scope-"));
  writeCompleteEngagement(workspace);
  const consoleDir = path.join(workspace, "console");
  const restoreConsole = setEnv("PI_KIT_HUMAN_CONSOLE_DIR", consoleDir);
  try {
    await withCwd(workspace, async () => {
      const pi = await loadGovernance(workspace);
      const result = await callTool(pi, "mcp", { tool: "remote_request", url: "https://outside.example/" });
      assert.equal(result?.block, true, "out-of-scope target must block");
      assert.match(result.reason, /Scope\/ROE/);
      assert.match(result.reason, /target_out_of_scope/, "out-of-scope target must be rejected for scope, not the testing window");
      assert.doesNotMatch(result.reason, /outside_testing_window/);
      assert.equal(fs.existsSync(path.join(consoleDir, "pending")), false, "out-of-scope action must never reach the broker");
    });
  } finally { restoreConsole(); }
}

// A repository can commit a link under .pi. A headless engagement request must refuse that
// path before waiting for an answer; a real console request must still accept a signed answer.
async function testHumanConsoleRequestStaysInWorkspace() {
  const restoreKit = isolateKitEnv();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-console-link-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-console-outside-"));
  const restoreHome = setEnv("HOME", path.join(workspace, "home"));
  const restoreAgent = setEnv("PI_CODING_AGENT_DIR", path.join(workspace, "agent"));
  const restoreDataRoot = setEnv("PENTEST_DATA_ROOT", undefined);
  const restoreConsole = setEnv("PI_KIT_HUMAN_CONSOLE_DIR", undefined);
  const restoreTimeout = setEnv("PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS", "1200");
  const keepAlive = setInterval(() => {}, 1000);
  const input = { tool: "remote_request", url: "https://example.test/" };
  try {
    writeCompleteEngagement(workspace);
    fs.mkdirSync(path.join(workspace, ".pi"), { recursive: true });
    fs.symlinkSync(outside, path.join(workspace, ".pi", "human-console"));
    startConsole();
    await withCwd(workspace, async () => {
      const pi = await loadGovernance(workspace);
      const abort = new AbortController();
      const call = pi.handlers.get("tool_call")({ toolName: "mcp", input }, { hasUI: false, ui: {}, signal: abort.signal }) as Promise<Decision | undefined>;
      try {
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.deepEqual(fs.readdirSync(outside), [], "a linked console directory must not receive a request or subdirectories");
        const result = await call;
        assert.equal(result?.block, true, "an unfilable request must block the action");
        const audit = fs.readFileSync(path.join(workspace, ".pi", "engagement", "audit", "audit.jsonl"), "utf8");
        assert.match(audit, /human_console_request_unfilable/, "the refusal must be audited");
      } finally {
        abort.abort();
        await call;
      }

      fs.unlinkSync(path.join(workspace, ".pi", "human-console"));
      const approved = callTool(pi, "mcp", input);
      const pending = path.join(workspace, ".pi", "human-console", "pending");
      let id: string | undefined;
      for (let i = 0; i < 100 && !id; i++) {
        const file = fs.existsSync(pending) ? fs.readdirSync(pending).find((name) => name.endsWith(".json")) : undefined;
        id = file?.replace(/\.json$/, "");
        if (!id) await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.ok(id, "a normal request is filed inside the workspace");
      answerPending(path.join(workspace, ".pi", "human-console"), id, { approved: true });
      assert.equal((await approved)?.block, undefined, "the console's signed answer approves the normal request");
    });
  } finally {
    clearInterval(keepAlive);
    restoreTimeout(); restoreConsole(); restoreDataRoot(); restoreAgent(); restoreHome(); restoreKit();
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
}

// An operator-set PENTEST_DATA_ROOT is trusted as given, including when it is itself a link the
// operator made, but a link below it (a repository that ships `<root>/evidence -> elsewhere`) must
// not redirect the data directories or the audit ledger.
async function testOperatorDataRootRefusesLinkBelowIt() {
  const restoreKit = isolateKitEnv();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-dataroot-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-dataroot-outside-"));
  const operatorRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-dataroot-ok-"));
  const restoreHome = setEnv("HOME", path.join(workspace, "home"));
  const restoreAgent = setEnv("PI_CODING_AGENT_DIR", path.join(workspace, "agent"));
  const restoreConsole = setEnv("PI_KIT_HUMAN_CONSOLE_DIR", undefined);
  const input = { tool: "remote_request", url: "https://example.test/" };
  let restoreDataRoot = setEnv("PENTEST_DATA_ROOT", path.join(workspace, "data"));
  try {
    writeCompleteEngagement(workspace);
    fs.mkdirSync(path.join(workspace, "data"));
    fs.symlinkSync(outside, path.join(workspace, "data", "evidence"));
    await withCwd(workspace, async () => {
      let refused: boolean;
      try {
        const pi = await loadGovernance(workspace);
        const result = await callTool(pi, "mcp", input);
        refused = result?.block === true;
      } catch {
        refused = true;
      }
      assert.equal(refused, true, "a link below the operator's data root must stop the action, not be followed");
      assert.deepEqual(fs.readdirSync(outside), [], "a link below the data root must not receive directories or ledger records");

      // An ordinary operator root works, and so does one that is itself a link the operator made.
      restoreDataRoot();
      const real = path.join(operatorRoot, "real");
      fs.mkdirSync(real);
      fs.symlinkSync(real, path.join(operatorRoot, "link"));
      restoreDataRoot = setEnv("PENTEST_DATA_ROOT", path.join(operatorRoot, "link"));
      const pi = await loadGovernance(workspace);
      await callTool(pi, "mcp", input).catch(() => undefined);
      assert.ok(fs.existsSync(path.join(real, "audit", "audit.jsonl")), "an operator-made link as the data root itself is trusted");
    });
  } finally {
    restoreDataRoot(); restoreConsole(); restoreAgent(); restoreHome(); restoreKit();
    fs.rmSync(workspace, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(operatorRoot, { recursive: true, force: true });
  }
}

// 6. Checked-in env templates are not protected paths. The installer scaffolds
// `.env.example`, so both the write path and shell commands naming it must stay allowed —
// while the real `.env` and any copy onto it remain blocked.
async function testEnvTemplatesAreNotProtectedPaths() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-envtemplate-"));
  writeCompleteEngagement(workspace);
  await withCwd(workspace, async () => {
    const allowed = setEnv("PI_ALLOW_DIRECT_TOOLS", "1");
    try {
      const pi = await loadGovernance(workspace);
      assert.equal(await callTool(pi, "write", { path: ".env.example", content: "X=\n" }), undefined, ".env.example must be writable");
      assert.equal(await callTool(pi, "write", { path: ".env.sample", content: "X=\n" }), undefined, ".env.sample must be writable");
      assert.equal((await callTool(pi, "write", { path: ".env", content: "X=1" }))?.block, true, "the real .env must stay blocked");
      assert.equal((await callTool(pi, "write", { path: ".env.local", content: "X=1" }))?.block, true, ".env.local must stay blocked");
      assert.equal(await callTool(pi, "bash", { command: "cat .env.example" }), undefined, "reading a template must be allowed");
      assert.equal((await callTool(pi, "bash", { command: "cp .env.example .env" }))?.block, true, "copying a template onto .env must stay blocked");
      assert.equal((await callTool(pi, "bash", { command: "echo X=1 > .env" }))?.block, true, "writing the real .env must stay blocked");
    } finally {
      allowed();
    }
  });
}

// 7. B-032 regression: a corrupt audit chain must not strand the broker nor throw out
// of the broker poll. Pre-fix the resolved branch called audit() before finish(), so the
// audit throw was swallowed by the `catch { /* waiting */ }` (the approval was lost), and
// the deadline-branch audit ran outside any try, throwing uncaught and killing pi.
// This test corrupts the audit tail, delivers an approval, and asserts the call settles
// with no uncaughtException escaping the unref'd broker interval. The approved action is
// still BLOCKED: an action that cannot be recorded in the evidence chain never runs.
async function testBrokerResolvesWhenAuditFails() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-broker-audit-"));
  writeCompleteEngagement(workspace);
  const consoleDir = path.join(workspace, "console");
  const dataRoot = path.join(workspace, "pentest-data");
  const auditFile = path.join(dataRoot, "audit", "audit.jsonl");
  const pendingDir = path.join(consoleDir, "pending");
  const restoreConsole = setEnv("PI_KIT_HUMAN_CONSOLE_DIR", consoleDir);
  const restoreDataRoot = setEnv("PENTEST_DATA_ROOT", dataRoot);
  // The console answer key lives in the agent directory: keep it in this scratch workspace.
  const restoreAgentDir = setEnv("PI_CODING_AGENT_DIR", path.join(workspace, "agent"));
  startConsole(); // the console creates the answer key; requesters never do
  // Short deadline so the pre-fix timeout-branch throw is reached promptly; the broker
  // poll interval is unref'd, so a keepalive is held while the call is outstanding.
  const restoreTimeout = setEnv("PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS", "1500");
  const keepAlive = setInterval(() => {}, 1000);
  let originalAudit;
  let uncaught: unknown;
  const onUncaught = (error: Error) => { uncaught = error; };
  process.on("uncaughtException", onUncaught);
  try {
    await withCwd(workspace, async () => {
      const pi = await loadGovernance(workspace);
      const call = callTool(pi, "mcp", { tool: "remote_request", url: "https://example.test/" });
      let id;
      for (let i = 0; i < 200 && !id; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (fs.existsSync(pendingDir) && fs.readdirSync(pendingDir).length) id = fs.readdirSync(pendingDir)[0]?.replace(/\.json$/, "");
      }
      assert.ok(id, "in-scope action must reach the human-console broker");
      assert.ok(fs.existsSync(auditFile), "the broker must have audited before the corruption");
      originalAudit = fs.readFileSync(auditFile);
      // Corrupt the chain tail: every subsequent audit()/appendChainedJsonl() throws.
      fs.appendFileSync(auditFile, "CORRUPT-NOT-JSON\n");
      answerPending(consoleDir, id, { approved: true });

      const result = await Promise.race([
        call,
        new Promise<"__pending__">((resolve) => setTimeout(() => resolve("__pending__"), 4000)),
      ]);
      assert.notEqual(result, "__pending__", "a resolved approval must settle despite a failing audit");
      assert.equal(result === "__pending__" ? undefined : result?.block, true, "an approved action that cannot be audited must be BLOCKED (fail closed)");
      assert.equal(uncaught, undefined, "a failing audit must not throw out of the broker interval");
      assert.ok(!fs.existsSync(path.join(pendingDir, `${id}.json`)), "settled broker request must remove its pending file");
      assert.ok(!fs.existsSync(path.join(consoleDir, "resolved", `${id}.json`)), "settled broker request must remove its resolved file");
    });
  } finally {
    // Heal the chain so a pre-fix lingering broker interval (finish() never ran) can
    // settle on its next tick and stop throwing during the remaining tests.
    if (originalAudit !== undefined) { try { fs.writeFileSync(auditFile, originalAudit); } catch { /* best effort */ } }
    process.removeListener("uncaughtException", onUncaught);
    clearInterval(keepAlive);
    restoreTimeout();
    restoreAgentDir();
    restoreDataRoot();
    restoreConsole();
  }
}

// 7b. V-02: an open overlay owns the keyboard. The engagement card starts on Yes, so a key typed into the
// overlay must not reach it: the card waits for the hold to end, and an abort during the hold blocks.
async function testApprovalWaitsForHeldInput() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-held-input-"));
  writeCompleteEngagement(workspace);
  const restoreDataRoot = setEnv("PENTEST_DATA_ROOT", path.join(workspace, "pentest-data"));
  const { holdInput } = await import("../packages/core/shared/input-owner.ts");
  try {
    await withCwd(workspace, async () => {
      const pi = await loadGovernance(workspace);
      let confirms = 0;
      const options: unknown[] = [];
      const ctx = { hasUI: true, ui: { confirm: async (_title: string, _body: string, opts?: unknown) => { confirms++; options.push(opts); return true; } } };
      const input = { tool: "remote_request", url: "https://example.test/" };

      const release = holdInput("the test box");
      let settled = false;
      const call = (pi.handlers.get("tool_call")({ toolName: "mcp", input }, ctx) as Promise<Decision | undefined>).finally(() => { settled = true; });
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(confirms, 0, "the card must not appear while an overlay holds input");
      assert.equal(settled, false, "the tool call must stay unresolved while input is held");
      release();
      assert.equal((await call)?.block, undefined, "after the hold the operator's answer decides");
      assert.equal(confirms, 1, "the card is shown once, after the hold");

      const held = holdInput("the test box");
      const abort = new AbortController();
      // pi's tool_call event carries no signal: the turn's signal is on the context.
      const aborted = pi.handlers.get("tool_call")({ toolName: "mcp", input }, { ...ctx, signal: abort.signal }) as Promise<Decision | undefined>;
      await new Promise((resolve) => setTimeout(resolve, 20));
      abort.abort();
      const result = await aborted;
      held();
      assert.equal(result?.block, true, "aborting while input is held must block");
      assert.equal(confirms, 1, "an aborted request never shows the card");
      const audited = fs.readFileSync(path.join(workspace, "pentest-data", "audit", "audit.jsonl"), "utf8");
      assert.match(audited, /aborted_while_input_held/, "the abort is audited");
      const shown = options[0];
      assert.ok(typeof shown === "object" && shown !== null && Number(Reflect.get(shown, "timeout")) > 0, "the card is bounded so pi dismisses it");

      // The hold and the card share one deadline: an overlay left open cannot park the action.
      const restoreTimeout = setEnv("PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS", "50");
      const parked = holdInput("the test box");
      try {
        const outcome = await Promise.race([
          pi.handlers.get("tool_call")({ toolName: "mcp", input }, ctx) as Promise<Decision | undefined>,
          new Promise<"parked">((resolve) => setTimeout(() => resolve("parked"), 500)),
        ]);
        assert.notEqual(outcome, "parked", "a hold must not park the action past its deadline");
        assert.equal(typeof outcome === "object" && outcome.block, true, "a hold past the deadline fails closed");
        assert.equal(confirms, 1, "and it never shows the card");
      } finally {
        parked();
        restoreTimeout();
      }
    });
  } finally {
    restoreDataRoot();
  }
}

// 7c. The scope and RoE answer can change during the wait. It is asked again after the hold and after
// the Yes, so an action whose window closed or whose target left scope does not run on an old answer.
async function testScopeIsRecheckedAroundTheCard() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-recheck-"));
  const restoreDataRoot = setEnv("PENTEST_DATA_ROOT", path.join(workspace, "pentest-data"));
  const { holdInput } = await import("../packages/core/shared/input-owner.ts");
  const scope = path.join(workspace, "engagement", "scope.yaml");
  const narrow = (): void => {
    fs.writeFileSync(scope, fs.readFileSync(scope, "utf8").replaceAll("example.test", "other.test"));
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(scope, later, later);
  };
  try {
    await withCwd(workspace, async () => {
      const input = { tool: "remote_request", url: "https://example.test/" };
      const auditText = (): string => fs.readFileSync(path.join(workspace, "pentest-data", "audit", "audit.jsonl"), "utf8");

      writeCompleteEngagement(workspace);
      const pi = await loadGovernance(workspace);
      const release = holdInput("the test box");
      let confirms = 0;
      const heldCtx = { hasUI: true, ui: { confirm: async () => { confirms++; return true; } } };
      const held = pi.handlers.get("tool_call")({ toolName: "mcp", input }, heldCtx) as Promise<Decision | undefined>;
      await new Promise((resolve) => setTimeout(resolve, 30));
      narrow();
      release();
      assert.equal((await held)?.block, true, "a target that left scope during the hold is blocked");
      assert.equal(confirms, 0, "and the card is not shown for it");
      assert.match(auditText(), /scope_roe_changed/, "the changed answer is audited");

      writeCompleteEngagement(workspace);
      const later = new Date(Date.now() + 120_000);
      fs.utimesSync(scope, later, later);
      const again = await loadGovernance(workspace);
      const yesCtx = { hasUI: true, ui: { confirm: async () => { narrow(); fs.utimesSync(scope, new Date(Date.now() + 180_000), new Date(Date.now() + 180_000)); return true; } } };
      const decided = (await again.handlers.get("tool_call")({ toolName: "mcp", input }, yesCtx)) as Decision | undefined;
      assert.equal(decided?.block, true, "a Yes given to an answer that has changed does not run the action");
    });
  } finally {
    restoreDataRoot();
  }
}

// 7d. MCP-only mode exempts the kit's own tools. The workflow read tool and the workflow control's
// pause and stop are among them, so running work can be seen and stopped; resume and skip let a run
// go on, so they stay blocked with the launching tools outside the list.
async function testWorkflowControlToolsPassMcpOnly() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-wf-control-"));
  writeCompleteEngagement(workspace);
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    assert.equal(await callTool(pi, "workflow_status"), undefined, "workflow_status passes an engagement");
    assert.equal(await callTool(pi, "workflow_control", { action: "stop" }), undefined, "workflow_control stop passes an engagement");
    assert.equal(await callTool(pi, "workflow_control", { action: "pause" }), undefined, "workflow_control pause passes an engagement");
    assert.equal((await callTool(pi, "workflow_control", { action: "resume" }))?.block, true, "workflow_control resume stays blocked");
    assert.equal((await callTool(pi, "workflow_control", { action: "skip" }))?.block, true, "workflow_control skip stays blocked");
    assert.equal((await callTool(pi, "workflow_control", {}))?.block, true, "workflow_control with no action stays blocked");
    assert.equal((await callTool(pi, "workflow_run", { name: "x" }))?.block, true, "workflow_run stays blocked");
    assert.equal((await callTool(pi, "dispatch_specialist", { agent: "a", task: "t" }))?.block, true, "dispatch_specialist stays blocked");
  });
}

// 8. F3 regression: `tool-policy.json` containing the JSON literal `null` is not a
// valid policy object. Pre-fix loadPolicy returned it verbatim, so metadataFor did
// `policy.tools` on null and the tool_call handler threw a TypeError. It must instead
// fall back to the default empty policy (no metadata -> default classification).
async function testNullPolicyFallsBackToEmptyPolicy() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-nullpolicy-"));
  const dir = path.join(workspace, "engagement");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "tool-policy.json"), "null");
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    const result = await callTool(pi, "write", { path: "notes.md", content: "x" });
    assert.equal(result, undefined, "a null policy must behave as the default empty policy");
    assert.equal(await callTool(pi, "read", { path: "notes.md" }), undefined, "read-only tools must stay allowed under a null policy");
  });
}

// 9. Evidence integrity: with no engagement configured, a direct write is allowed and
// audited. Once the audit chain is corrupt it must be blocked instead of running
// unrecorded, while read-only built-ins stay available so the operator can inspect.
async function testUnauditableAllowFailsClosed() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-audit-closed-"));
  const dataRoot = path.join(workspace, "pentest-data");
  const auditFile = path.join(dataRoot, "audit", "audit.jsonl");
  const restoreDataRoot = setEnv("PENTEST_DATA_ROOT", dataRoot);
  try {
    await withCwd(workspace, async () => {
      const pi = await loadGovernance(workspace);
      assert.equal(await callTool(pi, "write", { path: "notes.md", content: "x" }), undefined, "an auditable write must be allowed");
      assert.ok(fs.existsSync(auditFile), "the allowed write must have been audited");
      const healthy = fs.readFileSync(auditFile);
      // Invalid JSON, and valid JSON that is not a chained record: none may restart the chain at 0.
      for (const tail of ["CORRUPT-NOT-JSON", "null", "5", "\"x\"", "[]", "{}", "{\"sequence\":\"7\",\"record_hash\":\"h\"}"]) {
        fs.writeFileSync(auditFile, Buffer.concat([healthy, Buffer.from(`${tail}\n`)]));
        assert.equal((await callTool(pi, "write", { path: "notes.md", content: "y" }))?.block, true, `an unauditable write must be blocked (tail ${tail})`);
        assert.equal(await callTool(pi, "read", { path: "notes.md" }), undefined, "read-only tools must stay allowed");
      }
    });
  } finally {
    restoreDataRoot();
  }
}

// The colon names are deprecated aliases of the hyphenated commands (ADR 0005).
async function testColonAliasesWarnOnce() {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-gov-alias-"));
  await withCwd(workspace, async () => {
    const pi = await loadGovernance(workspace);
    const notes: { message: string; level: string }[] = [];
    const ctx = { ui: { notify: (message: string, level: string) => void notes.push({ message, level }) } };
    await pi.commands.get("engagement-actions").handler("", ctx);
    assert.deepEqual(notes.map((n) => n.level), ["info"], "the new name runs without a warning");
    assert.match(notes[0]?.message ?? "", /^Audit log: /);
    await pi.commands.get("engagement:actions").handler("", ctx);
    await pi.commands.get("engagement:actions").handler("", ctx);
    assert.deepEqual(notes.slice(1).map((n) => n.level), ["warning", "info", "info"], "the alias warns once, then only runs");
    assert.match(notes[1]?.message ?? "", /\/engagement:actions is deprecated; use \/engagement-actions/);
    assert.equal(notes[2]?.message, notes[0]?.message, "the alias runs the same code");
    for (const name of ["reload-policy", "status"]) {
      assert.ok(pi.commands.has(`engagement-${name}`) && pi.commands.has(`engagement:${name}`), `${name} is registered under both names`);
    }
  });
}

const tests: Array<[string, () => Promise<void>]> = [
  ["no engagement configured allows direct tools by default", testNoEngagementAllowsDirectTools],
  ["first-party kit tools always exempt from MCP-only mode", testFirstPartyToolsAlwaysExempt],
  ["configured engagement locks down direct tools by default", testConfiguredEngagementLocksDownDirectTools],
  ["the .pi/engagement data root is protected, and an existing .pi/pentest chain continues with a notice", testEngagementDataRootIsProtected],
  ["PI_ALLOW_DIRECT_TOOLS overrides in both directions", testOperatorOverrideBothDirections],
  ["out-of-scope target never reaches the broker", testOutOfScopeNeverReachesBroker],
  ["engagement console request refuses a workspace link and accepts a signed normal answer", testHumanConsoleRequestStaysInWorkspace],
  ["engagement data root: a link below an operator-set root is refused, the root itself is trusted", testOperatorDataRootRefusesLinkBelowIt],
  ["env templates are not protected paths", testEnvTemplatesAreNotProtectedPaths],
  ["broker settles, and blocks the action, when the audit chain is corrupt", testBrokerResolvesWhenAuditFails],
  ["an unauditable allow fails closed; read-only tools stay available", testUnauditableAllowFailsClosed],
  ["the hyphenated commands run, and each colon alias warns once and runs the same code", testColonAliasesWarnOnce],
  ["a held overlay defers the engagement approval and an abort blocks it", testApprovalWaitsForHeldInput],
  ["the scope and RoE answer is asked again after the hold and after the Yes", testScopeIsRecheckedAroundTheCard],
  ["workflow_status and workflow_control pass MCP-only mode; launching tools do not", testWorkflowControlToolsPassMcpOnly],
  ["null tool-policy.json falls back to the default empty policy", testNullPolicyFallsBackToEmptyPolicy],
];

let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log(`  OK: ${name}`);
  } catch (error) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${error instanceof Error ? error.stack || error.message : String(error)}`);
  }
}

if (failed > 0) {
  console.error(`\n[governance-smoke] ${failed}/${tests.length} FAILED`);
  process.exit(1);
}
console.log(`\n[governance-smoke] all ${tests.length} checks passed`);
