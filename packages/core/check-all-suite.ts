#!/usr/bin/env node
/**
 * Run a named list of test files, every one of them, and report every failure.
 *
 * `npm run test:security` is this runner over the security suites. It replaces a chain of
 * `node a.ts && node b.ts && ...`, which stopped at the first failure: the suites after it never
 * ran, and nothing said so.
 *
 * Usage: node packages/core/check-all-suite.ts tests/a-smoke.ts tests/b-smoke.ts ...
 *
 * The arguments ARE the machine-readable list: `suiteFiles` (lib/wiring.ts) reads them from the
 * package.json script, for `coveredAggregates` (check-all.ts), which skips the suite when every file
 * is its own check, and for `scriptTargets`, which is how the wiring check and the changed-path plan
 * see each file. To add a file, append its path to the script. The list stays in package.json
 * `scripts` because a change there is a control change to an autonomous run (docs/autonomy.md).
 *
 * Each file runs with this Node in the current directory, one at a time, with its output streamed. A
 * file that does not exist, cannot start, exits non-zero or dies on a signal is a failure; the rest
 * still run. A file is over when its own process exits: a process it leaves running with its output
 * open is named and not waited for. The end of the output lists the cases the suites said they skipped,
 * then the failures. Exit 0 only when every file passed, 1 when any failed, 2 for a bad argument (no
 * file, an empty name or an option).
 * Pinned by tests/check-all-suite-smoke.ts.
 */
import { spawn } from "node:child_process";
import { isMainModule } from "./lib/wiring.ts";

interface SuiteResult { file: string; /** How it failed, or null when it passed. */ failure: string | null; seconds: string; skips: string[] }

/** A line in which a suite says it left something out: `  SKIP: no bash`, `[x-smoke] SKIPPED: no engine`. */
const SKIP_LINE = /^\s*(?:\[[^\]]*\]\s*)?SKIP(?:PED)?\b/;

/** How long the output of a suite that has exited is read for: all it printed is in the pipe by then. */
const DRAIN_MS = 2000;

/** Run one file, streaming its output, and resolve with how it ended. */
function runFile(file: string): Promise<SuiteResult> {
  return new Promise((resolve) => {
    const began = Date.now();
    const skips: string[] = [];
    let partial = "";
    let failure: string | null = "did not start";
    let drain: NodeJS.Timeout | undefined;
    const done = (): void => {
      clearTimeout(drain);
      if (SKIP_LINE.test(partial)) skips.push(partial.trim());
      partial = "";
      resolve({ file, failure, seconds: ((Date.now() - began) / 1000).toFixed(1), skips });
    };
    const child = spawn(process.execPath, [file], { stdio: ["inherit", "pipe", "inherit"] });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      process.stdout.write(chunk);
      const lines = (partial + chunk).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) if (SKIP_LINE.test(line)) skips.push(line.trim());
    });
    child.on("error", (error) => { failure = `spawn error: ${error.message}`; done(); });
    child.on("exit", (code, signal) => {
      failure = code === 0 ? null : code === null ? `signal ${String(signal)}` : `exit ${String(code)}`;
      drain = setTimeout(() => {
        child.stdout.destroy();
        console.log(`check-all-suite: ${file} left a process running that holds its output open; not waiting for it`);
        done();
      }, DRAIN_MS);
    });
    child.on("close", done); // after "exit", once nothing holds the output open
  });
}

/** Run every file in order and return the process exit code. */
export async function runSuite(files: readonly string[]): Promise<number> {
  const results: SuiteResult[] = [];
  for (const file of files) {
    console.log(`\n=== ${file}`);
    const result = await runFile(file);
    console.log(`--- ${file}: ${result.failure === null ? "OK" : `FAILED (${result.failure})`} (${result.seconds}s)`);
    results.push(result);
  }
  const skips = results.flatMap((r) => r.skips.map((line) => `  - ${r.file}: ${line}`));
  if (skips.length > 0) console.log(["", `check-all-suite: ${String(skips.length)} skipped case(s)`, ...skips].join("\n"));
  const failed = results.filter((r) => r.failure !== null);
  if (failed.length > 0) {
    console.error(`\ncheck-all-suite: ${String(failed.length)}/${String(files.length)} FAILED`);
    for (const r of failed) console.error(`  - ${r.file} (${r.failure ?? ""})`);
    return 1;
  }
  console.log(`\ncheck-all-suite: all ${String(files.length)} file(s) passed`);
  return 0;
}

if (isMainModule(import.meta.url)) {
  const files = process.argv.slice(2);
  const option = files.find((f) => f.startsWith("-"));
  if (files.length === 0 || option !== undefined || files.some((f) => f.trim() === "")) {
    console.error(`check-all-suite: ${option !== undefined ? `unknown option "${option}"` : files.length === 0 ? "name at least one test file" : "a test file's name is empty"}\nusage: node packages/core/check-all-suite.ts <test file>...`);
    process.exitCode = 2;
  } else process.exitCode = await runSuite(files);
}
