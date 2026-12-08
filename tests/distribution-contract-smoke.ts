#!/usr/bin/env node
/**
 * Pins the derived distribution contract (mission ADR 2): every shipped profile carries the
 * every-install base, every bus a capability requires has a provider wherever the capability
 * ships, and no two modules own the same tool name. The contract is a derivation of package.json,
 * distribution.json, extension.json files and profiles/*.json, so these checks read derived data
 * rather than a hand-kept fixture.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isRecord } from "../packages/core/lib/guard.ts";
import { buildDistributionContract, distributionContractProblems, readDistributionMetadata } from "../packages/core/distribution-contract.ts";
import { declaredToolProblems } from "../packages/core/generate.ts";
import { loadModules } from "../packages/core/lib/manifests.ts";

const contract = buildDistributionContract();
assert.deepEqual(distributionContractProblems(contract), [], "every shipped profile must compose its declared contracts");
assert.equal(contract.profiles.length, 5);
assert.ok(isRecord(contract.distribution.git));
assert.equal(contract.distribution.git.source, "git:github.com/SATUNIX/luna");
assert.deepEqual(contract.distribution.git.previousSources, ["git:github.com/SATUNIX/pi-system"]);
assert.deepEqual(buildDistributionContract(), contract, "derivation is deterministic");

// The same validation is used by verify and distribution:inspect, including file reads.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "pi-contract-previous-"));
try {
  const file = path.join(scratch, "distribution.json");
  for (const previousSources of [null, "wrong", [42], [""], ["npm:luna"]]) {
    const bad = structuredClone(contract);
    bad.distribution.git = { previousSources };
    assert.ok(distributionContractProblems(bad).some((problem) => problem.includes("git.previousSources")));
    fs.writeFileSync(file, JSON.stringify(bad.distribution));
    assert.throws(() => readDistributionMetadata(file), /git.previousSources/);
  }
  const good = structuredClone(contract);
  good.distribution.git = { source: "git:github.com/SATUNIX/luna", previousSources: ["git:github.com/SATUNIX/pi-system"] };
  fs.writeFileSync(file, JSON.stringify(good.distribution));
  assert.deepEqual(readDistributionMetadata(file), good.distribution);
  assert.deepEqual(distributionContractProblems(good), []);
} finally { fs.rmSync(scratch, { recursive: true, force: true }); }

const required = contract.distribution.requiredProfileExtensions ?? [];

for (const profile of contract.profiles) {
  for (const name of required) {
    const bad = structuredClone(contract);
    const target = bad.profiles.find((candidate) => candidate.name === profile.name);
    assert.ok(target, `profile ${profile.name} is present in the clone`);
    target.include = profile.include.filter((included) => included !== name);
    assert.ok(distributionContractProblems(bad).includes(`${profile.name}: missing distribution base ${name}`), `${profile.name} must retain ${name}`);
  }
}

const missingReader = structuredClone(contract);
const lean = missingReader.profiles.find((profile) => profile.name === "lite");
assert.ok(lean, "lite is a shipped profile");
lean.include = lean.include.filter((name) => name !== "context-sieve");
assert.ok(distributionContractProblems(missingReader).some((problem) => problem.startsWith("lite: caveman, goal-core, progress-guard require bus \"context\", which nothing in the loadout provides; add context-sieve to the loadout")), "a profile may not silently discard goal instructions");

// A tool name declared by two modules: pi keeps only one, silently. The check covers the whole
// tree (generate.ts), so no selection, shipped or narrowed, can load two owners of a name. A
// deprecated alias (`aliasOf`) is the one permitted repeat: memory-local keeps `memory_search` as
// an alias beside memory-vault's tool of that name, and registers it only when the name is free.
const modules = loadModules();
assert.deepEqual(declaredToolProblems(modules), [], "the shipped tree declares each tool name once");
const vault = modules.find((module) => module.id === "memory-vault");
const local = modules.find((module) => module.id === "memory-local");
assert.ok(vault && local, "memory-vault and memory-local ship");
assert.ok(local.tools.some((tool) => tool.name === "memory_search" && tool.aliasOf === "local_memory_search"), "memory-local declares memory_search as an alias");
const twoOwners = modules.map((module) => (module.id === "memory-local" ? { ...module, tools: module.tools.map(({ aliasOf: _alias, ...tool }) => tool) } : module));
assert.ok(
  declaredToolProblems(twoOwners).some((problem) => problem.startsWith('tool "memory_search" is declared by ') && problem.includes("memory-local") && problem.includes("memory-vault")),
  "a tool name owned by two modules must be reported",
);

const unknown = structuredClone(contract);
const first = unknown.profiles[0];
assert.ok(first, "the contract has at least one profile");
first.include.push("missing-capability");
assert.ok(distributionContractProblems(unknown).some((problem) => problem.includes("unknown capability")));

const invalid = structuredClone(contract);
delete invalid.distribution.requiredProfileExtensions;
assert.match(distributionContractProblems(invalid)[0] ?? "", /nonempty set/);

console.log("[distribution-contract-smoke] base protections, context-producer composition and unique tool names pass for every shipped profile");
