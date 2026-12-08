#!/usr/bin/env node
/**
 * The slash-command contract (packages/core/lib/command-contract.ts), which `npm run verify`
 * enforces. Two layers:
 *
 *   1. the pure rule set, over hand-built fixtures: duplicate names, commands that shadow a prompt
 *      template or a pi built-in, and manifest/code drift;
 *   2. the checkout itself, plus a parity check of the built-in name copy in
 *      packages/core/lib/pi-builtins.ts against the installed pi dist: an exact match at the
 *      pinned pi, and a superset of the installed names at any other supported pi.
 *
 * Hermetic and offline: it reads repository and node_modules files only.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  bareCommandName,
  buildCommandContractInput,
  commandContractProblems,
  promptDescriptionProblems,
  registeredCommandsInSource,
  aliasDeclarationsInSource,
  type CommandContractInput,
} from "../packages/core/lib/command-contract.ts";
import {
  PI_BUILTIN_EXTENSION_COMMANDS,
  PI_BUILTIN_SLASH_COMMANDS,
  PI_BUILTIN_TESTED_VERSION,
  piBuiltinCommandNames,
} from "../packages/core/lib/pi-builtins.ts";
import { PI_BUILTIN_SLASH_COMMANDS as HUB_BUILTINS } from "../packages/extensions/src/control-center/builtins.ts";
import { isRecord, parseJson } from "../packages/core/lib/guard.ts";

const ROOT = path.resolve(".");
const PI_DIR = path.join(ROOT, "node_modules", "@earendil-works", "pi-coding-agent");

/** A minimal clean input: one extension, no collisions. */
function input(overrides: Partial<CommandContractInput> = {}): CommandContractInput {
  return {
    extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: ["effort"], codeCommands: ["effort"], aliasDescriptions: [] }],
    promptTemplates: ["code-plan"],
    builtinCommands: piBuiltinCommandNames(),
    ...overrides,
  };
}

const codes = (problems: ReturnType<typeof commandContractProblems>): string[] => problems.map((p) => p.code);

function testCleanInputHasNoProblems() {
  assert.deepEqual(commandContractProblems(input()), [], "a consistent input must produce no problems");
}

function testLeadingSlashIsNormalised() {
  assert.equal(bareCommandName("/effort"), "effort");
  assert.equal(bareCommandName("effort"), "effort");
  const problems = commandContractProblems(
    input({ extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: ["/effort"], codeCommands: ["effort"], aliasDescriptions: [] }] }),
  );
  assert.deepEqual(problems, [], "a manifest '/' prefix must not read as drift");
}

function testDuplicateCommandIsReported() {
  const problems = commandContractProblems(
    input({
      extensions: [
        { label: "first-party/alpha", name: "alpha", manifestCommands: ["shared"], codeCommands: ["shared"], aliasDescriptions: [] },
        { label: "third-party/beta", name: "beta", manifestCommands: ["shared"], codeCommands: ["shared"], aliasDescriptions: [] },
      ],
    }),
  );
  assert.ok(codes(problems).includes("duplicate-command"), `expected duplicate-command in ${codes(problems).join(",")}`);
  const message = problems.find((p) => p.code === "duplicate-command")?.message ?? "";
  assert.match(message, /first-party\/alpha/);
  assert.match(message, /third-party\/beta/);
}

function testPromptShadowIsReported() {
  const problems = commandContractProblems(
    input({ promptTemplates: ["effort"], extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: ["effort"], codeCommands: ["effort"], aliasDescriptions: [] }] }),
  );
  assert.deepEqual(codes(problems), ["shadows-prompt"], "a command named like a prompt template must be reported");
}

function testBuiltinShadowIsReported() {
  const problems = commandContractProblems(
    input({
      builtinCommands: ["compact"],
      extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: ["compact"], codeCommands: ["compact"], aliasDescriptions: [] }],
    }),
  );
  assert.deepEqual(codes(problems), ["shadows-builtin"], "a command named like a pi built-in must be reported");
}

function testManifestDriftIsReported() {
  const missing = commandContractProblems(
    input({ extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: [], codeCommands: ["effort"], aliasDescriptions: [] }] }),
  );
  assert.deepEqual(codes(missing), ["manifest-drift"], "a command registered in code but absent from extension.json must be reported");
  const extra = commandContractProblems(
    input({ extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: ["effort"], codeCommands: [], aliasDescriptions: [] }] }),
  );
  assert.deepEqual(codes(extra), ["manifest-drift"], "a command declared but not registered must be reported");
}

function testNameGrammar() {
  const ext = (commands: string[], aliasDescriptions: { command: string; description: string }[] = []) =>
    input({ extensions: [{ label: "first-party/alpha", name: "alpha", manifestCommands: commands, codeCommands: commands, aliasDescriptions }] });
  assert.deepEqual(codes(commandContractProblems(ext(["effort", "plan-mode", "a1-b2"]))), [], "lower-case words joined by hyphens pass");
  for (const bad of ["scope:status", "Effort", "snake_case", "trailing-", "double--hyphen", "9lives"]) {
    assert.deepEqual(codes(commandContractProblems(ext([bad]))), ["bad-name"], `${bad} is refused`);
  }
  const alias = ext(["scope-status", "scope:status"], [{ command: "scope:status", description: "Alias of /scope-status. Deprecated." }]);
  assert.deepEqual(codes(commandContractProblems(alias)), [], "a deprecated alias is the one exemption");
  const fake = ext(["scope:status"], [{ command: "scope:status", description: "Shows the scope" }]);
  assert.deepEqual(codes(commandContractProblems(fake)), ["bad-name"], "a description that is not an alias description exempts nothing");
}

function testRegisteredCommandsInSource() {
  const src = `
    pi.registerCommand("one", { description: "a" });
    // pi.registerCommand("commented-out", {});
    pi.registerCommand('two', {});
    pi.registerCommand(variableName, {});
  `;
  assert.deepEqual(registeredCommandsInSource(src), ["one", "two"], "only literal registerCommand names are collected");
}

function testAliasTargetIsReported() {
  const valid = commandContractProblems(
    input({
      extensions: [
        {
          label: "first-party/alpha",
          name: "alpha",
          manifestCommands: ["effort"],
          codeCommands: ["effort"],
          aliasDescriptions: [{ command: "effort-alias", description: "Alias of /effort" }],
        },
      ],
    }),
  );
  assert.deepEqual(valid, [], "an alias whose target is a registered command must not be reported");

  const missing = commandContractProblems(
    input({
      extensions: [
        {
          label: "first-party/alpha",
          name: "alpha",
          manifestCommands: [],
          codeCommands: [],
          aliasDescriptions: [{ command: "ghost-alias", description: "Alias of /ghost" }],
        },
      ],
    }),
  );
  assert.deepEqual(codes(missing), ["alias-target-missing"], "an alias to an unknown command must be reported");

  const builtin = commandContractProblems(
    input({
      builtinCommands: ["compact"],
      extensions: [
        {
          label: "first-party/alpha",
          name: "alpha",
          manifestCommands: [],
          codeCommands: [],
          aliasDescriptions: [{ command: "compact-alias", description: "Alias of /compact" }],
        },
      ],
    }),
  );
  assert.deepEqual(builtin, [], "an alias whose target is a built-in must not be reported");

  const prompt = commandContractProblems(
    input({
      extensions: [
        {
          label: "first-party/alpha",
          name: "alpha",
          manifestCommands: [],
          codeCommands: [],
          aliasDescriptions: [{ command: "plan-alias", description: "Alias of /code-plan" }],
        },
      ],
    }),
  );
  assert.deepEqual(prompt, [], "an alias whose target is a prompt template must not be reported");
}

function testNonAliasDescriptionIsNotFlagged() {
  const problems = commandContractProblems(
    input({
      extensions: [
        {
          label: "first-party/alpha",
          name: "alpha",
          manifestCommands: ["effort"],
          codeCommands: ["effort"],
          aliasDescriptions: [{ command: "effort", description: "Choose how deep the agent works" }],
        },
      ],
    }),
  );
  assert.deepEqual(problems, [], "only descriptions starting exactly with 'Alias of /' are alias-checked");
}

function testAliasDeclarationsInSource() {
  const src = [
    '    pi.registerCommand("one", { description: "Alias of /workflows. x" });',
    '    pi.registerCommand("no-description", { handler: async () => { doThing({ description: "Alias of /ghost" }); } });',
    '    // pi.registerCommand("commented", { description: "Alias of /ghost" });',
    '    pi.registerCommand("menu", {',
    '      description: "Real menu",',
    '      getArgumentCompletions: (p) => [{ description: "nested" }],',
    '      handler: open,',
    '    });',
  ].join("\n");
  const aliases = aliasDeclarationsInSource(src);
  assert.deepEqual(aliases.map((a) => a.command), ["one", "menu"], "commented-out and description-less registrations are skipped");
  assert.equal(aliases[0]?.description, "Alias of /workflows. x", "the command's own description is read");
  assert.equal(aliases[1]?.description, "Real menu", "a nested description is not attributed to the command");
}

function testCheckoutHasNoContractProblems() {
  const problems = commandContractProblems(buildCommandContractInput());
  assert.deepEqual(
    problems.map((p) => p.message),
    [],
    "the checkout must satisfy the command contract (manifest command names normalised to bare, no duplicates, no shadows)",
  );
}

/** The pi version the repository pins in the root package.json `devDependencies`. */
function pinnedPiVersion(): string {
  const pkg = parseJson(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const dev = isRecord(pkg) && isRecord(pkg.devDependencies) ? pkg.devDependencies : {};
  const pin = dev["@earendil-works/pi-coding-agent"];
  return typeof pin === "string" ? pin : "";
}

/** The installed pi's version, from its package.json. */
function installedPiVersion(): string {
  const pkg = parseJson(fs.readFileSync(path.join(PI_DIR, "package.json"), "utf8"));
  return isRecord(pkg) && typeof pkg.version === "string" ? pkg.version : "";
}

/** The names in the installed pi's `BUILTIN_SLASH_COMMANDS` (dist/core/slash-commands.js). */
function installedSlashCommands(): string[] {
  const distFile = path.join(PI_DIR, "dist", "core", "slash-commands.js");
  assert.ok(fs.existsSync(distFile), `installed pi dist not found at ${distFile}`);
  const src = fs.readFileSync(distFile, "utf8");
  const start = src.indexOf("BUILTIN_SLASH_COMMANDS");
  assert.ok(start >= 0, "BUILTIN_SLASH_COMMANDS not found in the installed pi dist");
  const end = src.indexOf("];", start);
  assert.ok(end > start, "BUILTIN_SLASH_COMMANDS array has no terminator");
  const block = src.slice(start, end);
  return [...block.matchAll(/name:\s*"([^"]+)"/g)].map((m) => m[1]).filter((n): n is string => typeof n === "string");
}

/** The literal `registerCommand("...")` names in the installed pi's built-in extensions (dist/extensions/<name>/index.js). */
function installedExtensionCommands(): string[] {
  const extDir = path.join(PI_DIR, "dist", "extensions");
  assert.ok(fs.existsSync(extDir), `installed pi built-in extensions not found at ${extDir}`);
  const names: string[] = [];
  for (const entry of fs.readdirSync(extDir, { withFileTypes: true })) {
    const indexFile = path.join(extDir, entry.name, "index.js");
    if (!entry.isDirectory() || !fs.existsSync(indexFile)) continue;
    names.push(...registeredCommandsInSource(fs.readFileSync(indexFile, "utf8")));
  }
  return names;
}

const sorted = (names: readonly string[]): string[] => [...new Set(names)].sort((a, b) => a.localeCompare(b));

/**
 * At the pinned pi the copy must match exactly: that is the signal to refresh it after a pi
 * upgrade. At any other supported pi (the pi-compat lane installs the floor over the pin)
 * the installed names must be a subset of the copy, so that a kit command shadowing a built-in on
 * any supported pi is still rejected; a pi that adds a built-in the copy lacks still fails.
 */
function testBuiltinListMatchesInstalledPi() {
  const pinned = pinnedPiVersion();
  assert.equal(PI_BUILTIN_TESTED_VERSION, pinned, "PI_BUILTIN_TESTED_VERSION must name the pi version pinned in devDependencies");
  assert.ok(PI_BUILTIN_EXTENSION_COMMANDS.length > 0, "the built-in extension command list must not be empty");
  // The control centre carries its own copy (an extension cannot import core); it must agree.
  assert.deepEqual(sorted(HUB_BUILTINS), sorted(PI_BUILTIN_SLASH_COMMANDS), "control-center/builtins.ts must match packages/core/lib/pi-builtins.ts");
  const slash = installedSlashCommands();
  const ext = installedExtensionCommands();
  assert.ok(slash.length > 0, "no BUILTIN_SLASH_COMMANDS names parsed from the installed pi dist");
  if (installedPiVersion() === pinned) {
    assert.deepEqual(
      sorted(slash),
      sorted(PI_BUILTIN_SLASH_COMMANDS),
      "packages/core/lib/pi-builtins.ts is stale: update it to the installed pi's BUILTIN_SLASH_COMMANDS and bump PI_BUILTIN_TESTED_VERSION",
    );
    assert.deepEqual(
      sorted(ext),
      sorted(PI_BUILTIN_EXTENSION_COMMANDS),
      "PI_BUILTIN_EXTENSION_COMMANDS is stale: update it to the installed pi's built-in extension commands",
    );
    return;
  }
  assert.deepEqual(
    slash.filter((n) => !PI_BUILTIN_SLASH_COMMANDS.includes(n)),
    [],
    "the installed pi has built-in slash commands missing from packages/core/lib/pi-builtins.ts",
  );
  assert.deepEqual(
    ext.filter((n) => !PI_BUILTIN_EXTENSION_COMMANDS.includes(n)),
    [],
    "the installed pi has built-in extension commands missing from PI_BUILTIN_EXTENSION_COMMANDS",
  );
}

function testPromptDescriptions(): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-kit-prompts-"));
  try {
    fs.writeFileSync(path.join(dir, "good.md"), '---\ndescription: "Plan a change"\n---\n\n# Good\n');
    fs.writeFileSync(path.join(dir, "bare.md"), "---\nargument-hint: \"[x]\"\n---\n\n# Bare\n");
    fs.writeFileSync(path.join(dir, "APPEND_SYSTEM.md"), "# not a template\n");
    assert.deepEqual(promptDescriptionProblems(dir), ["prompt template bare has no description: front-matter line"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(promptDescriptionProblems(), [], "every shipped prompt template has a description");
}

const tests: Array<[name: string, fn: () => void]> = [
  ["a consistent input produces no problems", testCleanInputHasNoProblems],
  ["a leading '/' in a manifest is normalised", testLeadingSlashIsNormalised],
  ["a command registered by two extensions is reported", testDuplicateCommandIsReported],
  ["a command named like a prompt template is reported", testPromptShadowIsReported],
  ["a command named like a pi built-in is reported", testBuiltinShadowIsReported],
  ["manifest/code drift is reported in both directions", testManifestDriftIsReported],
  ["an alias target must be a registered command, prompt template or built-in", testAliasTargetIsReported],
  ["a non-alias description is not alias-checked", testNonAliasDescriptionIsNotFlagged],
  ["aliasDeclarationsInSource reads own descriptions only", testAliasDeclarationsInSource],
  ["a name outside the grammar is refused unless it is a deprecated alias", testNameGrammar],
  ["registeredCommandsInSource collects literal names only", testRegisteredCommandsInSource],
  ["every prompt template carries a description", testPromptDescriptions],
  ["the checkout satisfies the command contract", testCheckoutHasNoContractProblems],
  ["the built-in copy matches the pinned pi dist and covers any other installed pi", testBuiltinListMatchesInstalledPi],
];

let failed = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    console.log(`  OK: ${name}`);
  } catch (error) {
    failed++;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${error instanceof Error ? error.stack || error.message : String(error)}`);
  }
}

if (failed > 0) {
  console.error(`\n[command-contract-smoke] ${failed}/${tests.length} FAILED`);
  process.exit(1);
}
console.log(`\n[command-contract-smoke] all ${tests.length} checks passed`);
