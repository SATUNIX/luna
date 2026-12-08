#!/usr/bin/env node
// Golden profile test: every shipped profile still resolves to the recorded extension list, load
// order, installer filters, gate and tool policy (packages/core/golden-profiles.ts). A difference
// passes only when tests/fixtures/golden-profiles.accepted.json lists that exact line with a
// reason; a listed line that no longer occurs is stale and fails too.
import assert from "node:assert/strict";
import fs from "node:fs";
import { ACCEPTED_PATH, GOLDEN_PATH, diffJson, goldenSnapshot } from "../packages/core/golden-profiles.ts";
import { isRecord, parseJson } from "../packages/core/lib/guard.ts";

const golden = parseJson(fs.readFileSync(GOLDEN_PATH, "utf8"));
const accepted = parseJson(fs.readFileSync(ACCEPTED_PATH, "utf8"));
assert.ok(isRecord(accepted) && Array.isArray(accepted.differences), "accepted file has a differences list");

const reasons = new Map<string, string>();
for (const entry of accepted.differences) {
  assert.ok(isRecord(entry) && typeof entry.difference === "string" && typeof entry.reason === "string", "an accepted difference has a difference and a reason");
  assert.ok(entry.reason.trim().length >= 20, `accepted difference "${entry.difference}" needs a real reason`);
  reasons.set(entry.difference, entry.reason);
}

const differences = diffJson(golden, goldenSnapshot());
const unexplained = differences.filter((d) => !reasons.has(d));
const stale = [...reasons.keys()].filter((d) => !differences.includes(d));
for (const d of differences) console.log(`  ${reasons.has(d) ? "accepted" : "UNEXPLAINED"}: ${d}`);
assert.deepEqual(unexplained, [], "every difference from the golden snapshot is listed with a reason");
assert.deepEqual(stale, [], "no accepted difference is stale");
console.log(`golden-profiles: ${String(differences.length)} accepted difference(s), 0 unexplained`);
