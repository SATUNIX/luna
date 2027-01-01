#!/usr/bin/env node
// How many times does the firewall stop an ordinary session to ask? A gate that asks about routine
// work teaches people to press "allow" without reading, so a change that makes it stricter has a
// budget: at most MAX_CARDS of these 60 calls may stop in manual mode.
//
// The fixture is a synthetic transcript of a feature branch on a Node project (orient, edit, test,
// commit, push, open a pull request). Nothing in it runs. It is counted twice, against the same budget:
//
//   replay  packages/core/firewall-replay.ts reads it exactly as it reads a real session. It rates each
//           call by itself with the classifier and the shipped policy's tool entries and default, and
//           lists each call that stops with the reason.
//   gate    the extension's own handlers take the calls in order as one session, every card answered
//           "Allow once". This count also has what the gate adds to a rating: the policy's command
//           rules, what the session did before, and the approval itself.
//
// A medium or high call asks in manual mode and a critical one is refused: that stops the session as
// well, so it counts against the budget instead of hiding from it. Manual mode has no judge, so a call
// sent to one there is a failure.
//
// Both read the operator's configuration, known hosts and home, so they run here with an environment
// that holds none of them.
//
// Not covered: learning, remembered approvals and "allow for this session" (each card is answered
// once), the other guards, the judge's answers (auto mode's count is the calls that go straight to a
// person, and is printed only), and sessions unlike this one.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fakePi, isolateKitEnv, loadExtension, rmWorkspace, ROOT, setEnv, tmpWorkspace } from "../packages/core/eval/harness.ts";
import { array, literal, number, object, parseJsonAs, string, unknownValue } from "../packages/core/lib/guard.ts";

const MAX_CARDS = 12;
const CALLS = 60;
const FIXTURE = path.join(ROOT, "tests", "fixtures", "firewall-card-count", "session.jsonl");
// Pinned: swapping calls for quieter ones would lower the count without the firewall changing. One call names a
// dotenv file ending in "local", which the leak scan reads as a private host name, so its dot is written \u002e there.
const FIXTURE_SHA256 = "71e2ca514f1b686d1e6af850e713f55a992b3ab026e217473820220b2a2eea98";

const Replay = object({
  calls: number(),
  mode: string(),
  policy: string(),
  outcomes: object({ allow: number(), judge: number(), ask: number(), deny: number() }),
  rows: array(object({ tier: string(), outcome: literal("allow", "judge", "ask", "deny"), command: string(), why: string() })),
});

const Call = object({ message: object({ content: array(object({ name: string(), arguments: unknownValue() })) }) });

/** The session through the real gate, in one directory and one session of its own, each card answered "Allow once". */
async function gate(mode: "manual" | "auto", dir: string): Promise<{ cards: string[]; refused: string[]; judged: number }> {
  const app = path.join(dir, "app");
  const config = path.join(dir, "agent", "pi-kit", "firewall.json");
  for (const folder of [app, path.dirname(config)]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(config, JSON.stringify({ policy: "coding", mode, learn: false, knownHosts: [], source: "user" }));
  const state = { HOME: path.join(dir, "home"), PI_CODING_AGENT_DIR: path.join(dir, "agent"), PI_KIT_FIREWALL_AUDIT_LOG: path.join(dir, "audit.jsonl"), PI_KIT_AUTO_MODE_STATE_DIR: path.join(dir, "legacy"), PI_KIT_HUMAN_CONSOLE_DIR: path.join(dir, "console") };
  const restores = [isolateKitEnv(), ...Object.entries(state).map(([name, value]) => setEnv(name, value))];
  try {
    const cards: string[] = [];
    const refused: string[] = [];
    let judged = 0;
    const pi = fakePi();
    (await loadExtension("extensions/tool-firewall/index.ts"))(pi.api, { complete: () => { judged++; return Promise.resolve('{"verdict":"allow","reason":"fine"}'); } });
    await pi.handlers.get("session_start")({}, { cwd: app, ui: { notify() {} } });
    const calls = fs.readFileSync(FIXTURE, "utf8").trim().split("\n").slice(1).flatMap((line) => parseJsonAs(Call, line, FIXTURE).message.content);
    assert.equal(calls.length, CALLS, "the gate is given every call");
    for (const call of calls) {
      const shown = `${call.name} ${JSON.stringify(call.arguments)}`;
      const answer = (options: string[]): string | undefined => { cards.push(shown); return options.find((option) => /once/i.test(option)); };
      const context = { cwd: app, hasUI: true, sessionManager: { getSessionId: () => "card-count" }, ui: { notify() {}, setStatus() {}, select: (_title: string, options: string[]) => Promise.resolve(answer(options)), input: () => Promise.resolve("") } };
      const before = cards.length;
      const decision = await pi.handlers.get("tool_call")({ toolName: call.name, input: call.arguments }, context);
      assert.ok(!decision?.block || cards.length === before, `a call allowed once was then blocked: ${shown}: ${decision?.reason ?? ""}`);
      if (decision?.block) refused.push(`${shown}: ${decision.reason ?? ""}`);
    }
    return { cards, refused, judged };
  } finally {
    for (const restore of restores.reverse()) restore();
  }
}

const scratch = tmpWorkspace("pi-kit-card-count-");
try {
  assert.equal(crypto.createHash("sha256").update(fs.readFileSync(FIXTURE)).digest("hex"), FIXTURE_SHA256, "the 60-call session is not the reviewed one");

  const env = { ...Object.fromEntries(["PATH", "PI_EVAL_CACHE_DIR"].map((name) => [name, process.env[name]])), HOME: scratch, PI_CODING_AGENT_DIR: path.join(scratch, "agent"), TMPDIR: scratch };
  const replay = (mode: "manual" | "auto") => {
    const run = spawnSync(process.execPath, [path.join(ROOT, "packages", "core", "firewall-replay.ts"), "--sessions", path.dirname(FIXTURE), "--mode", mode, "--json"], { cwd: ROOT, encoding: "utf8", timeout: 120_000, env });
    assert.equal(run.status, 0, `firewall-replay --mode ${mode} failed: ${run.error?.message ?? run.stderr}`);
    const result = parseJsonAs(Replay, run.stdout, `firewall-replay --mode ${mode}`);
    const { allow, judge, ask, deny } = result.outcomes;
    assert.deepEqual([result.mode, result.policy], [mode, "coding"]);
    assert.equal(result.calls, CALLS, `${mode}: the replay read ${result.calls} calls, not ${CALLS}`);
    assert.equal(allow + judge + ask + deny, CALLS, `${mode}: every call has one outcome`);
    return result;
  };

  const manual = replay("manual");
  const auto = replay("auto");
  const stopped = manual.rows.filter((row) => row.outcome === "ask" || row.outcome === "deny");
  assert.equal(manual.outcomes.judge, 0, "manual mode has no judge: the replay sent calls to one, which would hide them from the count");
  const cards = manual.outcomes.ask + manual.outcomes.deny;
  assert.equal(stopped.length, cards, "every call that stops is listed");
  console.log(`  replay, manual: ${manual.outcomes.ask} of ${CALLS} calls ask, ${manual.outcomes.deny} are refused (at most ${MAX_CARDS} together)`);
  for (const row of stopped) console.log(`      ${row.outcome} (${row.tier}) ${row.command}: ${row.why}`);
  console.log(`  replay, auto:   ${auto.outcomes.ask} ask, ${auto.outcomes.judge} go to the judge, ${auto.outcomes.deny} are refused`);
  const gated = await gate("manual", path.join(scratch, "manual"));
  const gatedAuto = await gate("auto", path.join(scratch, "auto"));
  const stops = [...gated.cards.map((call) => `card: ${call}`), ...gated.refused.map((call) => `refused: ${call}`)];
  console.log(`  gate, manual: ${gated.cards.length} cards, ${gated.refused.length} are refused (at most ${MAX_CARDS} together)`);
  if (stops.length !== cards) for (const call of stops) console.log(`      ${call.slice(0, 200)}`);
  console.log(`  gate, auto:   ${gatedAuto.cards.length} cards, ${gatedAuto.judged} go to the judge, ${gatedAuto.refused.length} are refused`);
  assert.equal(gated.judged, 0, "manual mode has no judge: the gate asked one");
  // The gate adds to a rating and takes nothing from it, so a lower count means that it decided nothing.
  assert.ok(stops.length >= cards, `the gate stopped ${stops.length} calls and the replay ${cards}: the calls did not reach the gate`);
  const over = (count: number, by: string): string => `an ordinary ${CALLS}-call session now stops ${count} times in manual mode (${by}), over the budget of ${MAX_CARDS}: narrow the new rule to what executes or writes`;
  assert.ok(cards <= MAX_CARDS, over(cards, "replay"));
  assert.ok(stops.length <= MAX_CARDS, over(stops.length, "the gate"));
  console.log(`[firewall-card-count-smoke] OK: ${manual.outcomes.ask} approval cards in manual mode by replay and ${gated.cards.length} through the gate, ${auto.outcomes.ask} and ${gatedAuto.cards.length} in auto`);
} finally {
  rmWorkspace(scratch);
}
