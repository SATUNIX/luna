#!/usr/bin/env node
/**
 * Generate the copies of the shared security helpers in packages/core/shared/.
 *
 * Extensions are self-contained (CONTRIBUTING.md, "Per-extension contract": no sibling or
 * packages/core imports), and the role-runner image ships without packages/core,
 * so each consumer holds a generated copy of the helper it uses: a fixed header naming the source,
 * then the source byte for byte. One source means one behaviour: a fix lands everywhere at once.
 * Which module carries which helper is stated by the module: the `shared` list of its
 * `extension.json`. This file keeps no list of its own.
 *
 *   node packages/core/gen-shared.ts           # (re)write every copy
 *   node packages/core/gen-shared.ts --check   # exit 1 when a copy is missing or differs
 *
 * `npm run verify` runs the check (section "shared helper copies"), and
 * tests/redaction-corpus-smoke.ts, tests/workspace-symlink-smoke.ts, tests/workflow-resume-smoke.ts,
 * tests/verify-failclosed-smoke.ts, tests/autonomy-notebook-smoke.ts and tests/control-center-smoke.ts
 * exercise the copies.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModules, type Module } from "./lib/manifests.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export const SHARED_DIR = "packages/core/shared";

/**
 * Copies held outside the extension tree. An extension states the helpers it carries in its own
 * manifest (`shared`); only a consumer with no manifest is listed here.
 */
const OTHER_COPIES: Readonly<Record<string, readonly string[]>> = {
  "redact.ts": ["packages/role-runner/src/shared/redact.ts"],
};

/**
 * Source file in SHARED_DIR -> the repository paths of its generated copies, derived from every
 * module manifest's `shared` list (packages/core/lib/manifests.ts) plus OTHER_COPIES.
 */
export function sharedCopies(modules: readonly Module[] = loadModules()): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const module of modules) {
    for (const source of module.shared) (out[source] ??= []).push(`${module.rel}/shared/${source}`);
  }
  for (const [source, copies] of Object.entries(OTHER_COPIES)) (out[source] ??= []).push(...copies);
  for (const copies of Object.values(out)) copies.sort();
  return out;
}

/** The copy table as the manifests state it now. */
export const SHARED_COPIES: Readonly<Record<string, readonly string[]>> = sharedCopies();

/**
 * Generated copies on disk that no manifest claims: a `shared/*.ts` file with the generated header
 * whose module does not list it. Such a copy would never be refreshed, so it is a failure.
 */
export function unclaimedCopies(modules: readonly Module[] = loadModules()): string[] {
  const out: string[] = [];
  for (const module of modules) {
    const dir = path.join(module.dir, "shared");
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).sort()) {
      if (!file.endsWith(".ts") || module.shared.includes(file)) continue;
      if (fs.readFileSync(path.join(dir, file), "utf8").startsWith("// GENERATED from")) out.push(`${module.rel}/shared/${file}`);
    }
  }
  return out;
}

/** The exact text a copy of `source` must hold. */
export function expectedCopy(source: string, sourceText: string): string {
  return `// GENERATED from ${SHARED_DIR}/${source} by packages/core/gen-shared.ts. Do not edit this copy:\n// change the source and run \`npm run gen:shared\` (\`npm run verify\` fails when a copy differs).\n${sourceText}`;
}

/**
 * True when the consumer a copy belongs to is in this tree: the directory holding its `shared/`
 * folder exists. The public export leaves private packages out (internal/public-release/
 * manifest.json), and a copy for a package that is not there is not required.
 */
function consumerPresent(root: string, copy: string): boolean {
  return fs.existsSync(path.dirname(path.dirname(path.join(root, copy))));
}

/** Problems with the copies under `root`: one line per missing or differing copy. */
export function checkSharedCopies(root: string = ROOT): string[] {
  const problems: string[] = [];
  if (root === ROOT) for (const copy of unclaimedCopies()) problems.push(`${copy} is a generated copy its module's manifest does not list under "shared"`);
  for (const [source, copies] of Object.entries(SHARED_COPIES)) {
    const sourcePath = path.join(root, SHARED_DIR, source);
    if (!fs.existsSync(sourcePath)) {
      problems.push(`${SHARED_DIR}/${source} is missing`);
      continue;
    }
    const want = expectedCopy(source, fs.readFileSync(sourcePath, "utf8"));
    for (const copy of copies) {
      if (!consumerPresent(root, copy)) continue;
      const file = path.join(root, copy);
      const have = readIfPresent(file);
      if (have === null) problems.push(`${copy} is missing (run npm run gen:shared)`);
      else if (have !== want) problems.push(`${copy} differs from ${SHARED_DIR}/${source} (run npm run gen:shared)`);
    }
  }
  return problems;
}

/** The file's text, or null when it does not exist (one read, no separate existence check). */
function readIfPresent(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

function writeSharedCopies(root: string = ROOT): number {
  let written = 0;
  for (const [source, copies] of Object.entries(SHARED_COPIES)) {
    const want = expectedCopy(source, fs.readFileSync(path.join(root, SHARED_DIR, source), "utf8"));
    for (const copy of copies) {
      if (!consumerPresent(root, copy)) continue;
      const file = path.join(root, copy);
      if (readIfPresent(file) === want) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, want);
      written++;
    }
  }
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const problems = checkSharedCopies();
    for (const p of problems) console.error(`gen-shared: ${p}`);
    if (problems.length) process.exit(1);
    console.log("gen-shared: every copy matches its source");
  } else {
    const n = writeSharedCopies();
    console.log(`gen-shared: ${n} ${n === 1 ? "copy" : "copies"} written`);
  }
}
