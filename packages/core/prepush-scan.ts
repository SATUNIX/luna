/**
 * Pre-push leak scan for a clone of the public repository.
 *
 * Every pushed branch of the public repository is public at once, so this hook checks the
 * commits a push would publish before git sends them. For each commit not already on the remote
 * it scans every added line of the commit's diff, the path of every file the commit adds or
 * changes (a rename target included), the commit message, the author and committer
 * identities and any other commit header with the export's blocked-identifier rules
 * (`lib/leak-scan.ts`, exceptions in
 * `packages/core/leak-scan-exceptions.json`; in a path, a ref name or a tag name an underscore
 * separates words), and refuses any commit that adds or changes a file
 * under a private path (`PRIVATE_PATH_PREFIXES`). For each ref the push creates or moves it also
 * scans the ref's name on the remote and, for an annotated tag, the tag object (its name, tagger
 * and message, through every nested tag), even when the commit it names is already published. A
 * ref that names a file or a directory instead of a commit is refused: no diff would show what it
 * publishes. A local ref name is not published, and deleting a ref publishes nothing.
 * Findings name the commit, file and line, never
 * the value: a path that is itself the leak is named by its position among the commit's changed
 * paths, and a ref by its position in the push.
 * Exit status: 0 clean, 1 findings, 2 usage or git errors (the push is refused).
 *
 * `scanCommits` is the one list of what is scanned. The hook, the range mode, the
 * pull-request job and the autonomy host's publication (`packages/autonomy/lib/gitmirror.ts`) all
 * call it; the range mode is given commits only, so it sees no ref name and no tag object.
 *
 * What git prints for the scan does not depend on who calls it: of the caller's `GIT_*` variables
 * only those that locate the repository, its configuration files and its transport are passed on, every
 * diff option the scan relies on is given explicitly, and commit messages and identities are read from
 * the commit object as well as from git's rendering of it.
 *
 * Allowlists come from the trusted base, never from the commits being checked: the exceptions are
 * read from the remote's default branch as this clone last fetched it (`<remote>/HEAD`, else
 * `<remote>/main`), or from `--base <rev>`; with neither there are none. A pushed range that
 * changes the exceptions file together with any other file is refused, so a commit cannot add an
 * identifier and the exception that admits it in one push. An exceptions-only change passes (it
 * holds hashes and reasons, and is itself scanned) and is called out for owner review; the content
 * it admits can be pushed once it is on the default branch.
 *
 *   node packages/core/prepush-scan.ts install            # write .git/hooks/pre-push
 *   node packages/core/prepush-scan.ts hook <remote> <url> # what the hook runs (refs on stdin)
 *   node packages/core/prepush-scan.ts range [--base <rev>] [--pending-from <rev>] <rev-list args...>
 *       # scan by hand, e.g. origin/main..HEAD, with the same rules as the hook (the pull-request
 *       # job runs this). --pending-from <rev> only names, among the findings, the matches that the
 *       # exceptions committed at <rev> would admit once they reach the default branch; they still
 *       # fail, and so does an exceptions change mixed with other files.
 *
 * Pinned by `tests/prepush-scan-smoke.ts`. It is a local guard against mistakes, not a boundary:
 * `git push --no-verify` skips it, so the `leak-scan` pull-request job in `security.yml`, the
 * public CI secret scan and code-owner review of the exceptions file stay the gate.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blockedMatches, blockedNameMatches, isExcepted, isPathExcepted, parseScanExceptions, SCAN_EXCEPTIONS_FILE, type ScanException } from "./lib/leak-scan.ts";

/** Paths that belong to the private sidecar and must never appear in the public repository. */
export const PRIVATE_PATH_PREFIXES: readonly string[] = ["internal/", "reviews/", "examples/engagement/"];

/** One finding. `commit` is the short id of the commit, or of the object of the type `object` names. */
export interface Finding { commit: string; where: string; problem: string; object?: "tag" | "blob" | "tree" }

/** A ref a push creates or moves: its name on the remote, the object it will name and how a finding calls it. */
export interface PushedRef { name: string; oid: string; label: string }

/** What one scan found: the findings, plus what the exceptions-file rule needs. */
export interface ScanResult { commits: number; findings: Finding[]; pending: Finding[]; exceptionsChanged: boolean; otherChanged: boolean }

const ZERO = /^0+$/;

/**
 * The caller's `GIT_*` variables a scan passes on. The first two lines are how git tells a hook which
 * repository it runs for; the third names configuration files, which may hold `safe.directory`; the rest
 * is how a partial clone fetches an object it lacks. Any other one could change what git prints.
 */
const PASSED_ON: ReadonlySet<string> = new Set([
  "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM", "GIT_EXEC_PATH",
  "GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM",
  "GIT_SSH", "GIT_SSH_COMMAND", "GIT_SSH_VARIANT", "GIT_ASKPASS", "GIT_TERMINAL_PROMPT", "GIT_PROXY_COMMAND", "GIT_ALLOW_PROTOCOL", "GIT_PROTOCOL",
]);
const TRANSPORT = /^GIT_(?:SSL|HTTP)_/;

/** The caller's environment without the `GIT_*` variables that could change what git prints. */
function gitEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name) || PASSED_ON.has(name) || TRANSPORT.test(name)));
}

let trusted: { from: string; args: string[] } = { from: "", args: [] };
/**
 * `git -c safe.directory=<dir> push`, or the same setting in `GIT_CONFIG_COUNT`, is what lets git open
 * a repository another user owns. It is the one setting taken from there, as options of our own.
 */
function safeDirectories(): string[] {
  const from = Object.entries(process.env).filter(([name]) => /^GIT_CONFIG_(?:PARAMETERS|COUNT|KEY_|VALUE_)/.test(name)).map((pair) => pair.join("=")).join("\0");
  if (trusted.from !== from) {
    let out = "";
    try { out = execFileSync("git", ["config", "-z", "--show-scope", "--get-all", "safe.directory"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { /* none is set */ }
    const fields = out.split("\0");
    trusted = { from, args: fields.flatMap((scope, i) => (i % 2 === 0 && scope === "command" ? ["-c", `safe.directory=${fields[i + 1] ?? ""}`] : [])) };
  }
  return trusted.args;
}

function git(repo: string, args: string[], env: NodeJS.ProcessEnv = gitEnv()): string {
  // A push sends the real objects, so a local replacement (`git replace`) must not stand in for one.
  return execFileSync("git", ["--no-replace-objects", ...safeDirectories(), "-c", "core.quotePath=false", ...args], { cwd: repo, encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "pipe"], env });
}

function hasCommit(repo: string, oid: string): boolean {
  try { git(repo, ["cat-file", "-e", `${oid}^{commit}`]); return true; } catch { return false; }
}

/**
 * One pre-push stdin line: `<local ref> <local id> <remote ref> <remote id>`. Read from the end,
 * because the local ref is whatever was typed (`HEAD^{/some words}`) and may hold spaces. The remote
 * ref holds no plain space, the one character git separates the fields with, but may hold any other.
 */
function parsePushLine(line: string): { localOid: string; remoteRef: string; remoteOid: string } {
  const [, localOid, remoteRef, remoteOid] = /^[^]+ ([0-9a-f]+) ([^ ]+) ([0-9a-f]+)$/.exec(line) ?? [];
  if (!localOid || !remoteRef || !remoteOid) throw new Error("unexpected pre-push input line (not shown: it may hold a ref name)");
  return { localOid, remoteRef, remoteOid };
}

/** The rev-list arguments for one pre-push stdin line, or null for a branch deletion. */
export function rangeFor(repo: string, remote: string, line: string): string[] | null {
  const { localOid, remoteOid } = parsePushLine(line);
  if (ZERO.test(localOid)) return null;
  if (!ZERO.test(remoteOid) && hasCommit(repo, remoteOid)) return [`${remoteOid}..${localOid}`];
  // A new branch, or a remote tip this clone has not fetched: everything not on a known remote ref.
  return [localOid, "--not", `--remotes=${remote}`];
}

/** Repository-relative path from a `+++ b/<path>` header, or null for `/dev/null`. */
function newPath(header: string): string | null {
  let p = header.slice(4);
  if (p === "/dev/null") return null;
  if (p.startsWith("\"") && p.endsWith("\"")) p = p.slice(1, -1); // escapes stay: no exception can match, so it fails closed
  return p.startsWith("b/") ? p.slice(2) : p;
}

/** Added lines of a unified diff produced with -U0, by file. */
export function addedLines(patch: string): Array<{ file: string; lineNo: number; text: string }> {
  const out: Array<{ file: string; lineNo: number; text: string }> = [];
  const lines = patch.split("\n");
  let file: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith("+++ ")) { file = newPath(line); continue; }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk) continue;
    let removed = hunk[1] === undefined ? 1 : Number(hunk[1]);
    let added = hunk[3] === undefined ? 1 : Number(hunk[3]);
    let lineNo = Number(hunk[2]);
    // Consume exactly the hunk's lines, so an added line that itself starts with "+++ " or "@@"
    // is read as content, not as a header.
    while ((removed > 0 || added > 0) && i + 1 < lines.length) {
      const body = lines[++i] ?? "";
      if (body.startsWith("\\")) continue; // "\ No newline at end of file"
      if (body.startsWith("-")) { removed--; continue; }
      if (body.startsWith("+")) { added--; if (file !== null) out.push({ file, lineNo, text: body.slice(1).replace(/\r$/, "") }); lineNo++; continue; }
      break;
    }
    // Lines that were announced and not read are lines not scanned: refuse instead of passing them over.
    if (removed > 0 || added > 0) throw new Error("a diff is not in the form this scan reads");
  }
  return out;
}

const BLOCKED_PROBLEM = "blocked identifier (value redacted)";
const short = (oid: string): string => oid.slice(0, 12);

/** The blocked identifiers in a repository path, read from the root so that a top-level `home/<user>` counts. */
const pathMatches = (file: string): string[] => blockedNameMatches(`/${file}`);

/** True when a path can be printed: it holds no blocked identifier and no control or format character. */
function printable(file: string): boolean {
  return pathMatches(file).length === 0 && !/\p{C}/u.test(file);
}

/** How a finding names the changed path at `index`: the path itself, or its position when it cannot be printed. */
function pathLabel(changed: readonly string[], index: number): string {
  const file = changed[index];
  return file !== undefined && printable(file) ? file : `changed path ${index + 1} of ${changed.length}`;
}

/** The same for a path as a diff header spells it: git ends one that has a space with a tab, and quotes some. */
function headerLabel(changed: readonly string[], file: string): string {
  const index = changed.indexOf(file.replace(/\t$/, ""));
  if (index >= 0) return pathLabel(changed, index);
  return changed.every((p) => pathMatches(p).length === 0) && printable(file) ? file : "a changed path that git quotes";
}

/** The blocked identifiers in a line of an object's header, which may be the one that names a tag. */
const headerMatches = (text: string): string[] => (/^ ?tag /.test(text) ? blockedNameMatches(text) : blockedMatches(text));

/**
 * Every line of a commit's metadata, named by what it is. `raw` is the commit object, whose headers
 * include a signature and the tag a merge of a signed tag embeds. `shown` is git's rendering of its
 * identities and message in UTF-8, which differs when the commit names another encoding: both are read.
 */
function commitLines(raw: string, shown: string): Array<{ where: string; texts: string[] }> {
  const end = raw.indexOf("\n\n");
  const [author = "", committer = "", ...rendered] = shown.split("\n");
  const message = end < 0 ? [] : raw.slice(end + 2).split("\n");
  return [
    ...raw.slice(0, end < 0 ? raw.length : end).split("\n").flatMap((text, i) => {
      if (/^(?:author|committer) /.test(text)) return [{ where: "author or committer", texts: [text, text.startsWith("author ") ? author : committer] }];
      return /^(?:tree|parent) [0-9a-f]+$/.test(text) ? [] : [{ where: `header line ${i + 1}`, texts: [text] }];
    }),
    ...Array.from({ length: Math.max(message.length, rendered.length) }, (_, i) => ({ where: `message line ${i + 1}`, texts: [message[i] ?? "", rendered[i] ?? ""] })),
  ];
}

/** Every line of a raw tag object, named by what it is. */
function tagLines(raw: string): Array<{ where: string; text: string }> {
  const lines = raw.split("\n");
  const blank = lines.indexOf("");
  return lines.map((text, i) => {
    if (blank >= 0 && i > blank) return { where: `message line ${i - blank}`, text };
    return { where: text.startsWith("tagger ") ? "tagger" : text.startsWith("tag ") ? "tag name" : `header line ${i + 1}`, text };
  });
}

/** What a pushed ref publishes besides commits: its name, and every tag object between it and its target. */
function scanRef(repo: string, ref: PushedRef): Finding[] {
  const findings: Finding[] = [];
  const typeOf = (oid: string): string => git(repo, ["cat-file", "-t", oid]).trim();
  let oid = ref.oid, type = typeOf(oid);
  const at = (): Pick<Finding, "commit" | "object"> => ({ commit: short(oid), ...(type === "tag" || type === "blob" || type === "tree" ? { object: type } : {}) });
  if (blockedNameMatches(ref.name).length) findings.push({ ...at(), where: `${ref.label} (its name)`, problem: BLOCKED_PROBLEM });
  while (type === "tag") {
    const raw = git(repo, ["cat-file", "tag", oid]);
    for (const { where, text } of tagLines(raw)) if (headerMatches(text).length) findings.push({ ...at(), where, problem: BLOCKED_PROBLEM });
    const target = /^object ([0-9a-f]+)\n/.exec(raw)?.[1];
    if (target === undefined) throw new Error(`tag ${short(oid)} names no object`);
    oid = target;
    type = typeOf(oid);
  }
  if (type !== "commit") findings.push({ ...at(), where: ref.label, problem: `names a ${type}, not a commit: this scan reads commits and tags only` });
  return findings;
}

/**
 * Scan the commits that `revArgs` (rev-list arguments) selects and the refs in `refs` against
 * `exceptions` (from the trusted base). A match admitted only by `pending` (exceptions a pull request adds) goes to
 * `pending` instead of `findings`. Commit and tag metadata and ref names take no exception.
 */
export function scanCommits(repo: string, revArgs: string[], exceptions: readonly ScanException[], pending: readonly ScanException[] = [], refs: readonly PushedRef[] = []): ScanResult {
  const shas = git(repo, ["rev-list", "--reverse", ...revArgs, "--"]).split("\n").filter(Boolean);
  const findings: Finding[] = refs.flatMap((ref) => scanRef(repo, ref));
  const pendingFindings: Finding[] = [];
  let exceptionsChanged = false, otherChanged = false;
  for (const sha of shas) {
    const commit = short(sha);
    const judge = (matches: readonly string[], where: () => string, admitted: (list: readonly ScanException[], match: string) => boolean): void => {
      for (const match of matches) {
        if (admitted(exceptions, match)) continue;
        (admitted(pending, match) ? pendingFindings : findings).push({ commit, where: where(), problem: BLOCKED_PROBLEM });
      }
    };
    const shown = git(repo, ["show", "-s", "--encoding=UTF-8", "--no-show-signature", "--no-color", "--no-notes", "--format=%an <%ae>%n%cn <%ce>%n%B", sha]);
    for (const { where, texts } of commitLines(git(repo, ["cat-file", "commit", sha]), shown)) {
      if (texts.some((text) => headerMatches(text).length)) findings.push({ commit, where, problem: BLOCKED_PROBLEM });
    }
    const parents = git(repo, ["rev-list", "--parents", "-n", "1", sha]).trim().split(" ").slice(1);
    const base = parents[0] === undefined ? ["--root", sha] : [parents[0], sha];
    // --no-renames lists a rename's target as an added path; --ignore-submodules=none lists a
    // submodule that .gitmodules marks `ignore = all`, which git's diff otherwise leaves out.
    const changed = git(repo, ["diff-tree", "-r", "-z", "--no-commit-id", "--name-only", "--no-renames", "--ignore-submodules=none", "--diff-filter=d", ...base]).split("\0").filter(Boolean);
    changed.forEach((file, i) => {
      if (PRIVATE_PATH_PREFIXES.some((prefix) => file.startsWith(prefix))) findings.push({ commit, where: pathLabel(changed, i), problem: "adds or changes a private path" });
      judge(pathMatches(file), () => pathLabel(changed, i), (list, match) => isPathExcepted(list, file, match));
      if (file === SCAN_EXCEPTIONS_FILE) exceptionsChanged = true;
      else otherChanged = true;
    });
    const patch = git(repo, ["diff-tree", "-r", "-p", "--text", "-U0", "--inter-hunk-context=0", "--src-prefix=a/", "--dst-prefix=b/", "--submodule=short", "--no-renames", "--ignore-submodules=none", "--no-textconv", "--no-ext-diff", "--no-color", ...base]);
    for (const { file, lineNo, text } of addedLines(patch)) {
      judge(blockedMatches(text), () => `${headerLabel(changed, file)}:${lineNo}`, (list, match) => isExcepted(list, file, match, text));
    }
  }
  return { commits: shas.length, findings, pending: pendingFindings, exceptionsChanged, otherChanged };
}

/** The exceptions file as committed at `rev`, or none when `rev` has no such file. */
export function exceptionsAt(repo: string, rev: string): ScanException[] {
  let text: string;
  try { text = git(repo, ["show", `${rev}:${SCAN_EXCEPTIONS_FILE}`]); } catch { return []; }
  return parseScanExceptions(text);
}

/** The trusted base for a remote: its default branch as last fetched (`<remote>/HEAD`, else `<remote>/main`), or null. */
export function trustedBase(repo: string, remote: string): string | null {
  for (const ref of [`refs/remotes/${remote}/HEAD`, `refs/remotes/${remote}/main`]) {
    try { return git(repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim(); } catch { /* try the next */ }
  }
  return null;
}

function repoRoot(cwd: string): string {
  return git(cwd, ["rev-parse", "--show-toplevel"]).trim();
}

/**
 * Print a result and return the exit status. Every caller applies the same rules: a match
 * no trusted-base exception admits fails, including one admitted only by an exception the scanned
 * commits add (`pending`, named as such), and an exceptions change mixed with other files fails.
 */
export function report(result: ScanResult, base: string | null): number {
  const findings = [...result.findings, ...result.pending.map((f) => ({ ...f, problem: `${f.problem} (admitted only by an exception these commits add: land it on the default branch first, in its own owner-reviewed change)` }))];
  if (result.exceptionsChanged && result.otherChanged) {
    findings.push({ commit: "range", where: SCAN_EXCEPTIONS_FILE, problem: "changed together with other files; land new exceptions in their own owner-reviewed change first (exceptions are read from the trusted base, not the pushed commits). A release pull request stacked on its release/<tag>-exceptions pull request passes once that one is merged with a merge commit and this branch is updated from the default branch" });
  }
  console.error(`pre-push scan: exceptions read from ${base === null ? "nowhere (no trusted base: none apply)" : `trusted base ${base.slice(0, 12)}`}`);
  if (result.exceptionsChanged) console.error(`pre-push scan: the pushed commits change ${SCAN_EXCEPTIONS_FILE}; every added exception needs owner review`);
  for (const f of findings) console.error(`pre-push scan: ${f.object ?? "commit"} ${f.commit} ${f.where}: ${f.problem}`);
  if (findings.length) {
    if (findings.some((f) => f.where.startsWith("changed path "))) console.error(`pre-push scan: "changed path N" is line N of: git show --format= --name-only --no-renames --ignore-submodules=none --diff-filter=d -m --first-parent <commit>`);
    console.error(`pre-push scan: ${findings.length} finding(s) in ${result.commits} commit(s); push refused. Fix the commits (rewrite before pushing), or land a reviewed exception in ${SCAN_EXCEPTIONS_FILE} on the default branch first.`);
    return 1;
  }
  console.error(`pre-push scan: ${result.commits} commit(s) checked, no blocked identifiers or private paths`);
  return 0;
}

const HOOK = "#!/bin/sh\n# Installed by packages/core/prepush-scan.ts install.\nexec node \"$(git rev-parse --show-toplevel)/packages/core/prepush-scan.ts\" hook \"$@\"\n";

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/**
 * Write the pre-push hook; refuses to replace a different existing hook. Returns the hook path.
 * The hook is created with an exclusive open, so a file that appears at the hook path at any
 * point before the write is never overwritten. An existing hook is read and re-moded through one
 * descriptor; anything there that cannot be read as this hook (including a dangling symlink) is
 * refused.
 */
export function installHook(cwd: string): string {
  const root = repoRoot(cwd);
  // Where the caller's git runs hooks from (core.hooksPath), so in the caller's own environment.
  const hook = path.resolve(root, git(root, ["rev-parse", "--git-path", "hooks/pre-push"], process.env).trim());
  const refuse = (): Error => new Error(`${hook} already exists and is not this hook; merge it by hand`);
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  let fd: number;
  try {
    fd = fs.openSync(hook, "wx", 0o755);
  } catch (error) {
    if (!hasCode(error, "EEXIST")) throw error;
    try {
      fd = fs.openSync(hook, "r");
    } catch (inner) {
      if (hasCode(inner, "ENOENT")) throw refuse();
      throw inner;
    }
    try {
      if (fs.readFileSync(fd, "utf8") !== HOOK) throw refuse();
      fs.fchmodSync(fd, 0o755);
    } finally {
      fs.closeSync(fd);
    }
    return hook;
  }
  try {
    fs.writeFileSync(fd, HOOK);
    fs.fchmodSync(fd, 0o755);
  } finally {
    fs.closeSync(fd);
  }
  return hook;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const cwd = process.cwd();
  if (command === "install") { console.log(`installed ${installHook(cwd)}`); return 0; }
  if (command === "hook") {
    const remote = rest[0] ?? "origin";
    const root = repoRoot(cwd);
    const lines = fs.readFileSync(0, "utf8").split("\n").filter((l) => l !== "");
    const base = trustedBase(root, remote);
    // Read only for a ref that is created or moved: nothing about the exceptions file can refuse a deletion.
    let exceptions: ScanException[] | null = null;
    const total: ScanResult = { commits: 0, findings: [], pending: [], exceptionsChanged: false, otherChanged: false };
    for (const [i, line] of lines.entries()) {
      const revs = rangeFor(root, remote, line);
      if (revs === null) continue;
      const { localOid, remoteRef } = parsePushLine(line);
      exceptions ??= base === null ? [] : exceptionsAt(root, base);
      const res = scanCommits(root, revs, exceptions, [], [{ name: remoteRef, oid: localOid, label: `pushed ref ${i + 1} of ${lines.length}` }]);
      total.commits += res.commits; total.findings.push(...res.findings);
      total.exceptionsChanged ||= res.exceptionsChanged; total.otherChanged ||= res.otherChanged;
    }
    return report(total, base);
  }
  if (command === "range") {
    const root = repoRoot(cwd);
    let baseArg: string | null = null, pendingFrom: string | null = null;
    const args = [...rest];
    while (args[0] === "--base" || args[0] === "--pending-from") {
      const [flag, value] = [args.shift(), args.shift()];
      if (value === undefined) { console.error(`pre-push scan: ${String(flag)} needs a revision`); return 2; }
      if (flag === "--base") baseArg = value; else pendingFrom = value;
    }
    if (args.length) {
      const base = baseArg === null ? trustedBase(root, "origin") : git(root, ["rev-parse", "--verify", `${baseArg}^{commit}`]).trim();
      const exceptions = base === null ? [] : exceptionsAt(root, base);
      const pending = pendingFrom === null ? [] : exceptionsAt(root, pendingFrom);
      return report(scanCommits(root, args, exceptions, pending), base);
    }
  }
  console.error("usage: prepush-scan.ts install | hook <remote> <url> | range [--base <rev>] [--pending-from <rev>] <rev-list args...>");
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
    console.error(`pre-push scan: ${error instanceof Error ? error.message : String(error)}; push refused`);
    process.exitCode = 2;
  }
}
