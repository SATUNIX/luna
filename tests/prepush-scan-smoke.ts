// Pre-push leak scan (packages/core/prepush-scan.ts, packages/core/lib/leak-scan.ts).
// Every blocked value below is built by concatenation, so this file passes the scan it tests.
// Each case pushes to a bare repository in a temporary directory through the installed hook,
// with a temporary HOME, PI_CODING_AGENT_DIR and git configuration.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { addedLines, PRIVATE_PATH_PREFIXES } from "../packages/core/prepush-scan.ts";
import { blockedMatches, blockedNameMatches, DENYLIST_ENV, isExcepted } from "../packages/core/lib/leak-scan.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "pi-prepush-"));
const env: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: path.join(temp, "home"),
  PI_CODING_AGENT_DIR: path.join(temp, "home", "agent"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: path.join(temp, "gitconfig"),
  LANG: "C",
};
fs.mkdirSync(env.PI_CODING_AGENT_DIR ?? "", { recursive: true });
fs.writeFileSync(env.GIT_CONFIG_GLOBAL ?? "", "[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n");

const sha = (x: string): string => crypto.createHash("sha256").update(x).digest("hex");
const HOME_PATH = "/ho" + "me/alice/notes";
const PRIVATE_IP = "10." + "20.30.40";
const LAB_IP = "192." + "168.1.9";
const HOST = "build" + ".internal";
const TOKEN = "gh" + "p_" + "a".repeat(36);
const AWS = "AK" + "IA" + "B".repeat(16);
const PEM = "-----BEGIN " + "PRIVATE KEY-----";
// The classes added for the gaps the 2026-10 review found: CGNAT, unique-local IPv6, macOS
// and Windows home paths, .home.arpa and .ts.net names, and the DSA, encrypted and PGP key headers.
const CGNAT = "100." + "100.7.8";
const ULA = "fd" + "12:3456::1";
const MAC_HOME = "/Us" + "ers/alice/src";
const WIN_HOME = "C:" + "\\Us" + "ers\\alice\\src";
// Windows paths are case-insensitive, and the drive-letter form has no URL ambiguity.
const WIN_HOME_LOWER = "c:" + "\\us" + "ers\\alice\\src";
const WIN_HOME_UPPER = "C:" + "\\US" + "ERS\\ALICE";
const SSH2 = "---- BEGIN " + "SSH2 ENCRYPTED PRIVATE KEY ----";
const ARPA = "nas" + ".home" + ".arpa";
const TAILNET = "laptop.tail1234" + ".ts" + ".net";
const DSA = "-----BEGIN " + "DSA PRIVATE KEY-----";
const ENC = "-----BEGIN " + "ENCRYPTED PRIVATE KEY-----";
const PGP = "-----BEGIN " + "PGP PRIVATE KEY BLOCK-----";
// A private security-review finding ID: the report is private, so public files describe the risk instead.
const REVIEW_ID = "S" + "R-" + "24";
// Private roadmap and review item IDs (R, P, M or D, a hyphen and one or two digits): the roadmap
// is private too, so public files describe the item instead.
const ROADMAP_IDS = ["R-" + "7", "P-" + "15", "M-" + "04", "D-" + "3", "(" + "R-" + "9" + "):", "AG-03/" + "M-" + "05"];
const NEW_CLASSES = [CGNAT, ULA, MAC_HOME, WIN_HOME, WIN_HOME_LOWER, WIN_HOME_UPPER, ARPA, TAILNET, DSA, ENC, PGP, SSH2, REVIEW_ID, ...ROADMAP_IDS];

let passed = 0;
function ok(name: string): void { passed++; console.log(`  ok  ${name}`); }

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
function commit(repo: string, file: string, content: string, message = `add ${file}`, extraEnv: NodeJS.ProcessEnv = {}): void {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), content);
  git(repo, "add", file);
  execFileSync("git", ["commit", "-q", "-m", message], { cwd: repo, env: { ...env, ...extraEnv }, stdio: "ignore" });
}
function push(repo: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync("git", ["push", "-q", "origin", ...args], { cwd: repo, env, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
function scan(repo: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [path.join(repo, "packages/core/prepush-scan.ts"), ...args], { cwd: repo, env, encoding: "utf8" });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
function scanStdin(repo: string, input: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync(process.execPath, [path.join(repo, "packages/core/prepush-scan.ts"), ...args], { cwd: repo, env, encoding: "utf8", input });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

try {
  // 1. The rules: each blocked class matches; documentation addresses and public hosts do not.
  for (const value of [HOME_PATH, PRIVATE_IP, LAB_IP, "172." + "20.0.1", HOST, "nas" + ".lan", TOKEN, "github" + "_pat_" + "c".repeat(30), AWS, PEM, ...NEW_CLASSES]) {
    assert.equal(blockedMatches(`x ${value} y`).length, 1, `a blocked class matches (${NEW_CLASSES.indexOf(value)})`);
  }
  for (const value of ["example.com", "192.0.2.1", "172.32.0.1", "/usr/home", "ghp_short", "100.63.0.1", "100.128.0.1", "https://api.github.com/users/octocat", "https://example.com/Users/", "fe80::1", "-----BEGIN PUBLIC KEY-----", "---- BEGIN SSH2 PUBLIC KEY ----", "sr-only", "USR-1", "SR-x", "ISSR-12",
    // Look-alikes of a roadmap ID: lower case, three or more digits, a longer token, a word suffix.
    "mkdir -p 1", "r-7", "d-3", "P-256", "SHA-256", "Node-22", "R-123", "AR-1", "XM-04", "R-1a", "UTF-8", "D-Bus", "M-x", "ISO-8859-1"]) {
    assert.deepEqual(blockedMatches(value), [], `${value} is not blocked`);
  }
  ok("blocked classes match (including CGNAT, ULA, macOS and Windows homes in any case, SSH2 key headers, .home.arpa, .ts.net, DSA/encrypted/PGP keys, private review IDs, private roadmap IDs); documentation addresses, public hosts and URL routes do not");

  // 1b. The operator's private denylist: literal terms from a file outside the repository, matched
  // case-insensitively; an unreadable denylist throws rather than scanning without it.
  const denylist = path.join(temp, "denylist.txt");
  fs.writeFileSync(denylist, "# private machine names\nexamplebox\n\n");
  const saved = process.env[DENYLIST_ENV];
  try {
    process.env[DENYLIST_ENV] = denylist;
    assert.deepEqual(blockedMatches("ssh ExampleBox now"), ["ExampleBox"], "a denylist term matches, any case");
    assert.deepEqual(blockedMatches("an example box"), [], "only the literal term matches");
    // In a name the term is looked for both as written and with an underscore read as one space.
    process.env[DENYLIST_ENV] = path.join(temp, "name-denylist.txt"); // a denylist is read once per path
    fs.writeFileSync(process.env[DENYLIST_ENV], "zeta_unit\nacme corp\n");
    assert.deepEqual(blockedNameMatches("docs/a_zeta_unit_b.md"), ["zeta_unit"], "a term that holds an underscore matches in a name");
    assert.deepEqual(blockedNameMatches("docs/an_acme_corp.md"), ["acme corp"], "a term that holds a space matches a name written with underscores");
    process.env[DENYLIST_ENV] = path.join(temp, "missing-denylist.txt");
    assert.throws(() => blockedMatches("x"), /ENOENT/, "a named but unreadable denylist fails closed");
  } finally {
    if (saved === undefined) Reflect.deleteProperty(process.env, DENYLIST_ENV); else process.env[DENYLIST_ENV] = saved;
  }
  ok("the operator denylist blocks literal terms from a private file and fails closed when unreadable");

  // 2. Hunk parsing consumes exactly the hunk's lines, so content that looks like a header is content.
  const patch = ["diff --git a/f b/f", "--- a/f", "+++ b/f", "@@ -1,2 +1,2 @@", "-old", "-gone", "+++ b/decoy", "+@@ -9 +9 @@", "\\ No newline at end of file", "@@ -0,0 +10 @@", "+last\r", ""].join("\n");
  assert.deepEqual(addedLines(patch), [{ file: "f", lineNo: 1, text: "++ b/decoy" }, { file: "f", lineNo: 2, text: "@@ -9 +9 @@" }, { file: "f", lineNo: 10, text: "last" }]);
  for (const short of ["@@ -1 +1,2 @@\n-old\n+new\n context\n+unread\n", "@@ -0,0 +1,2 @@\n+new\n", "@@ -1,2 +0,0 @@\n-old\n"]) {
    assert.throws(() => addedLines(`--- a/f\n+++ b/f\n${short}`), /not in the form this scan reads/, "a hunk with fewer lines than it announces is refused, not passed over");
  }
  ok("added lines are read by hunk count; header-like content stays content; CR is stripped; a hunk that ends early is refused");

  // A bare "public" remote and a clone that carries the scanner (untracked) and its exceptions.
  const remote = path.join(temp, "remote.git");
  fs.mkdirSync(remote);
  git(remote, "init", "-q", "--bare");
  const repo = path.join(temp, "clone");
  git(temp, "clone", "-q", remote, repo);
  for (const f of ["packages/core/prepush-scan.ts", "packages/core/lib/leak-scan.ts", "packages/core/lib/guard.ts"]) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(repo, f));
  }
  fs.writeFileSync(path.join(repo, ".git/info/exclude"), "packages/core/*.ts\npackages/core/lib/\n");
  const excepted = `fixture address ${PRIVATE_IP}`;
  const exceptions = { schemaVersion: 1, scanExceptions: [{ path: "docs/fixture.md", matchSha256: sha(PRIVATE_IP), lineSha256: sha(excepted), reason: "test" }] };
  commit(repo, "packages/core/leak-scan-exceptions.json", JSON.stringify(exceptions, null, 2) + "\n");

  // 3. install writes an executable hook, is idempotent, and never replaces a different hook.
  const installed = scan(repo, "install");
  assert.equal(installed.status, 0, installed.out);
  const hook = path.join(repo, ".git/hooks/pre-push");
  assert.ok((fs.statSync(hook).mode & 0o111) !== 0, "hook is executable");
  assert.equal(scan(repo, "install").status, 0, "reinstalling the same hook is fine");
  const other = path.join(temp, "other");
  git(temp, "clone", "-q", remote, other);
  fs.mkdirSync(path.join(other, "packages/core/lib"), { recursive: true });
  for (const f of ["packages/core/prepush-scan.ts", "packages/core/lib/leak-scan.ts", "packages/core/lib/guard.ts"]) fs.copyFileSync(path.join(ROOT, f), path.join(other, f));
  fs.writeFileSync(path.join(other, ".git/hooks/pre-push"), "#!/bin/sh\nexit 0\n");
  const refused = scan(other, "install");
  assert.notEqual(refused.status, 0);
  assert.match(refused.out, /already exists/);
  assert.equal(fs.readFileSync(path.join(other, ".git/hooks/pre-push"), "utf8"), "#!/bin/sh\nexit 0\n", "the other hook is left untouched");
  fs.chmodSync(hook, 0o644);
  assert.equal(scan(repo, "install").status, 0, "reinstalling over a non-executable copy of the hook");
  assert.equal(fs.statSync(hook).mode & 0o777, 0o755, "reinstall restores the hook's mode");
  const otherHook = path.join(other, ".git/hooks/pre-push");
  fs.rmSync(otherHook);
  fs.symlinkSync(path.join(temp, "missing-target"), otherHook);
  const dangling = scan(other, "install");
  assert.notEqual(dangling.status, 0, "a dangling symlink at the hook path is refused");
  assert.match(dangling.out, /already exists/);
  assert.ok(!fs.existsSync(path.join(temp, "missing-target")), "nothing is written through the symlink");
  ok("install writes an executable hook, reinstalls idempotently and refuses to replace another hook or write through a dangling symlink");

  // 4. A clean first push passes (the exceptions alone: an exceptions-only change is allowed and
  // called out); a later push checks only the new commits.
  let r = push(repo, "main");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /1 commit\(s\) checked/);
  assert.match(r.out, /no trusted base/, "an empty remote has no trusted base, so no exceptions apply");
  commit(repo, "README.md", "public\n");
  commit(repo, "docs/a.md", "fine\n");
  r = push(repo, "main");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /2 commit\(s\) checked/);
  commit(repo, "docs/a2.md", "fine\n");
  r = push(repo, "main");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /1 commit\(s\) checked/);
  ok("a clean push passes; commits already on the remote are not rescanned");

  // 5. Each blocked class in an added line refuses the push, and the value is never printed.
  for (const [i, value] of [HOME_PATH, LAB_IP, HOST, TOKEN, AWS, PEM, ...NEW_CLASSES].entries()) {
    git(repo, "switch", "-q", "-c", `leak-${i}`, "main");
    commit(repo, "docs/leak.md", `line one\nsee ${value} here\n`);
    r = push(repo, `leak-${i}`);
    assert.equal(r.status, 1, `push refused for class ${i}: ${r.out}`);
    assert.match(r.out, /docs\/leak\.md:2: blocked identifier \(value redacted\)/);
    assert.ok(!r.out.includes(value), "the value is not printed");
    assert.equal(git(remote, "branch", "--list", `leak-${i}`).trim(), "", "nothing reached the remote");
  }
  ok("each blocked class refuses the push, names file:line and never prints the value");

  // 6. A value added then removed inside the same push is still refused: history is public too.
  git(repo, "switch", "-q", "-c", "fixup", "main");
  commit(repo, "docs/b.md", `${HOME_PATH}\n`);
  commit(repo, "docs/b.md", "clean\n", "remove it");
  r = push(repo, "fixup");
  assert.equal(r.status, 1, r.out);
  ok("a leak removed by a later commit in the same push is still refused");

  // 7. Commit messages and author identities are scanned.
  git(repo, "switch", "-q", "-c", "msg", "main");
  commit(repo, "docs/c.md", "x\n", `deploy to ${HOST}`);
  r = push(repo, "msg");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /message line 1/);
  git(repo, "switch", "-q", "-c", "author", "main");
  commit(repo, "docs/d.md", "x\n", "plain", { GIT_AUTHOR_EMAIL: "bot@builder" + ".lan" });
  r = push(repo, "author");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /author or committer/);
  ok("commit messages and author identities are scanned");

  // 8. Private sidecar paths are refused even when their content is clean.
  for (const prefix of PRIVATE_PATH_PREFIXES) {
    const branch = `priv-${prefix.replace(/\W/g, "")}`;
    git(repo, "switch", "-q", "-c", branch, "main");
    commit(repo, `${prefix}notes.md`, "clean\n");
    r = push(repo, branch);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /adds or changes a private path/);
  }
  ok("files under internal/, reviews/ and examples/engagement/ are refused");

  // 9. An audited exception admits its exact line only; any edit to the line is refused again.
  git(repo, "switch", "-q", "-c", "exc", "main");
  commit(repo, "docs/fixture.md", `${excepted}\n`);
  r = push(repo, "exc");
  assert.equal(r.status, 0, r.out);
  commit(repo, "docs/fixture.md", `${excepted} changed\n`);
  r = push(repo, "exc");
  assert.equal(r.status, 1, r.out);
  commit(repo, "docs/other.md", `${excepted}\n`);
  assert.equal(scan(repo, "range", "HEAD~1..HEAD").status, 1, "the exception is bound to its file");
  ok("an exception admits its exact line in its file only");

  // 10. A change to the exceptions file is called out for review; deleting a branch is not scanned.
  git(repo, "switch", "-q", "-c", "exc-change", "main");
  commit(repo, "packages/core/leak-scan-exceptions.json", JSON.stringify({ ...exceptions, scanExceptions: [] }) + "\n");
  r = push(repo, "exc-change");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /needs owner review/);
  r = push(repo, "--delete", "exc-change");
  assert.equal(r.status, 0, r.out);
  ok("an exceptions change is called out for owner review; a branch deletion passes");

  // 10b. The pushed commits cannot approve their own exceptions. An exception added in the
  // same push as the line it admits is refused, and so is one added on the branch first: only the
  // remote's default branch (the trusted base) supplies exceptions.
  const selfLine = `self-approved ${LAB_IP}`;
  const selfAdded = { ...exceptions, scanExceptions: [...exceptions.scanExceptions, { path: "docs/self.md", matchSha256: sha(LAB_IP), lineSha256: sha(selfLine), reason: "self-added" }] };
  git(repo, "switch", "-q", "-c", "self-exc", "main");
  commit(repo, "packages/core/leak-scan-exceptions.json", JSON.stringify(selfAdded, null, 2) + "\n");
  commit(repo, "docs/self.md", `${selfLine}\n`);
  r = push(repo, "self-exc");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /docs\/self\.md:1: blocked identifier/, "the new exception does not admit its own line");
  assert.match(r.out, /changed together with other files/, "mixing an exceptions change with content is refused");
  assert.ok(!r.out.includes(LAB_IP), "the value is not printed");
  git(repo, "switch", "-q", "-c", "self-exc-staged", "main");
  commit(repo, "packages/core/leak-scan-exceptions.json", JSON.stringify(selfAdded, null, 2) + "\n");
  r = push(repo, "self-exc-staged");
  assert.equal(r.status, 0, `an exceptions-only push is allowed: ${r.out}`);
  commit(repo, "docs/self.md", `${selfLine}\n`);
  r = push(repo, "self-exc-staged");
  assert.equal(r.status, 1, `an exception on the branch, not on main, admits nothing: ${r.out}`);
  // The pull-request job's form: the range scan applies the hook's rules. A match admitted
  // only by the head's new exception fails, and so does the mixed exceptions-and-content change;
  // --pending-from only names which findings the new exception would admit.
  const prScan = scan(repo, "range", "--base", "main", "main..self-exc");
  assert.equal(prScan.status, 1, prScan.out);
  assert.match(prScan.out, /changed together with other files/, "the pull-request scan applies the mixed-change rule");
  const pendingScan = scan(repo, "range", "--base", "main", "--pending-from", "self-exc", "main..self-exc");
  assert.equal(pendingScan.status, 1, `a self-approved exception still fails with --pending-from: ${pendingScan.out}`);
  assert.match(pendingScan.out, /docs\/self\.md:1: blocked identifier \(value redacted\) \(admitted only by an exception these commits add/);
  assert.match(pendingScan.out, /changed together with other files/, "--pending-from does not lift the mixed-change rule");
  // The legitimate order: the exceptions-only change passes on its own; once it is on the base,
  // the content it admits passes too.
  assert.equal(scan(repo, "range", "--base", "main", "main..self-exc-staged~1").status, 0, "an exceptions-only range passes");
  assert.equal(scan(repo, "range", "--base", "self-exc-staged~1", "self-exc-staged~1..self-exc-staged").status, 0, "content admitted by an exception already on the base passes");
  ok("pushed commits cannot approve their own exceptions, in the hook or the pull-request scan; exceptions land first, then content");

  // 11. Misuse and git errors refuse instead of passing.
  assert.equal(scan(repo).status, 2);
  assert.equal(scan(repo, "range", "no-such-ref").status, 2);
  assert.equal(scan(repo, "range", "--base").status, 2, "a flag without its revision");
  assert.equal(scan(repo, "range", "--base", "no-such-ref", "main..HEAD").status, 2, "an unknown base");
  ok("usage errors and unknown revisions exit 2 (push refused)");

  // Commits below are built with git plumbing from a scratch index, so a path the local file
  // system could not hold (another encoding, a control character, a gitlink) is tested everywhere.
  const blobOf = (content: string): string => execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: repo, env, input: content, encoding: "utf8" }).trim();
  const clean = blobOf("clean\n");
  interface Entry { path: string | Buffer; oid?: string; mode?: string }
  /** Point `branch` at a new commit on `parents` whose tree is the first parent's plus `entries`. */
  function plumb(branch: string, entries: Entry[], parents: string[] = ["main"], message = "plumbing"): string {
    const scratch = { ...env, GIT_INDEX_FILE: path.join(temp, "scratch-index") };
    execFileSync("git", ["read-tree", parents[0] ?? "main"], { cwd: repo, env: scratch });
    const input = Buffer.concat(entries.flatMap((e) => [Buffer.from(`${e.mode ?? "100644"} ${e.oid ?? clean}\t`), Buffer.from(e.path), Buffer.from("\0")]));
    execFileSync("git", ["update-index", "-z", "--index-info"], { cwd: repo, env: scratch, input });
    const tree = execFileSync("git", ["write-tree"], { cwd: repo, env: scratch, encoding: "utf8" }).trim();
    const oid = git(repo, "commit-tree", tree, ...parents.flatMap((p) => ["-p", p]), "-m", message).trim();
    git(repo, "update-ref", `refs/heads/${branch}`, oid);
    return oid;
  }
  /** Push `spec` through the hook and expect a refusal that matches `finding` and prints none of `values`. */
  function refuses(name: string, spec: string, finding: RegExp, values: string[]): void {
    const res = push(repo, spec);
    assert.equal(res.status, 1, `${name}: the push is refused: ${res.out}`);
    assert.match(res.out, finding, name);
    assert.match(res.out, /finding\(s\) in \d+ commit\(s\); push refused/, `${name}: refused by a finding, not by an error`);
    for (const value of values) assert.ok(!res.out.includes(value), `${name}: the value is not printed`);
  }
  function passes(name: string, ...spec: string[]): void {
    const res = push(repo, ...spec);
    assert.equal(res.status, 0, `${name}: ${res.out}`);
  }
  const AT_PATH = /commit [0-9a-f]{12} changed path 1 of 1: blocked identifier \(value redacted\)/;
  git(repo, "switch", "-q", "main");

  // 12. A path is published with its content: every changed path is scanned, and one that holds
  // the identifier is named by its position, never printed.
  for (const [i, value] of [HOST, LAB_IP, CGNAT, TAILNET, TOKEN, AWS, REVIEW_ID, "M-" + "04", WIN_HOME].entries()) {
    plumb(`path-file-${i}`, [{ path: `docs/notes ${value} x.md` }]);
    refuses(`a file name of class ${i}`, `path-file-${i}`, AT_PATH, [value]);
  }
  plumb("path-dir", [{ path: `docs/${HOST}/readme.md` }]);
  refuses("a directory name", "path-dir", AT_PATH, [HOST]);
  plumb("path-home", [{ path: `docs${HOME_PATH}.md` }]);
  refuses("a home path across directories", "path-home", AT_PATH, [HOME_PATH, "alice"]);
  plumb("path-home-root", [{ path: HOME_PATH.slice(1) }]);
  refuses("a home directory at the repository root", "path-home-root", AT_PATH, [HOME_PATH.slice(1), "alice"]);
  git(repo, "switch", "-q", "-c", "path-rename", "main");
  git(repo, "mv", "docs/a.md", `docs/${HOST}.md`);
  git(repo, "commit", "-q", "-m", "rename");
  assert.match(git(repo, "show", "--format=", "--name-status", "-M", "HEAD"), /^R100\t/, "git sees a pure rename");
  refuses("a rename target", "path-rename", AT_PATH, [HOST]);
  git(repo, "mv", `docs/${HOST}.md`, "docs/a.md");
  git(repo, "commit", "-q", "-m", "rename back");
  refuses("a rename target renamed back in the same push", "path-rename", AT_PATH, [HOST]);
  plumb("path-link", [{ path: "docs/link", mode: "120000", oid: blobOf(HOME_PATH) }]);
  refuses("a symbolic link's target", "path-link", /docs\/link:1: blocked identifier/, [HOME_PATH]);
  plumb("path-empty", [{ path: `${HOST}.txt`, oid: blobOf("") }]);
  refuses("the name of an empty file", "path-empty", AT_PATH, [HOST]);
  // `ignore = all` in .gitmodules hides a gitlink from git's own diff unless it is asked for.
  const gitmodules = blobOf(`[submodule "s"]\n\tpath = vendor/${HOST}\n\turl = https://example.com/s\n\tignore = all\n`);
  fs.writeFileSync(path.join(repo, ".gitmodules"), `[submodule "s"]\n\tpath = vendor/${HOST}\n\turl = https://example.com/s\n\tignore = all\n`);
  git(repo, "switch", "-q", "main");
  plumb("path-gitlink", [{ path: `vendor/${HOST}`, mode: "160000", oid: git(repo, "rev-parse", "main").trim() }]);
  refuses("a submodule path hidden by ignore = all", "path-gitlink", AT_PATH, [HOST]);
  fs.rmSync(path.join(repo, ".gitmodules"));
  plumb("path-gitmodules", [{ path: ".gitmodules", oid: gitmodules }]);
  refuses("a path in .gitmodules", "path-gitmodules", /\.gitmodules:2: blocked identifier/, [HOST]);
  // The path was published before (past the hook), so this push changes the file and does not add it.
  git(repo, "push", "-q", "--no-verify", "origin", `${plumb("path-changed", [{ path: `docs/${HOST}.md` }])}:refs/heads/path-changed`);
  plumb("path-changed", [{ path: `docs/${HOST}.md`, oid: blobOf("still clean\n") }], ["path-changed"]);
  assert.match(git(repo, "show", "--format=", "--name-status", "path-changed"), /^M\t/, "test premise");
  refuses("a changed file whose path was there before", "path-changed", /changed path 1 of 1: blocked identifier[^]* in 1 commit\(s\)/, [HOST]);
  ok("a blocked identifier in a file name, a directory name, a rename target, a link target or a submodule path refuses the push, for a changed file as for a new one");

  // 12a. An underscore separates words in a name, so an identifier may stand right beside one.
  const NAMED = [HOST, LAB_IP, CGNAT, TAILNET, TOKEN, AWS, REVIEW_ID, "M-" + "04", "github" + "_pat_" + "c".repeat(30)];
  const beside = NAMED.flatMap((value) => [`docs/scan_${value}.md`, `docs/${value}_scan.md`, `docs/a_${value}_b/x.md`]);
  plumb("path-underscore", beside.map((file) => ({ path: file })));
  r = push(repo, "path-underscore");
  assert.equal(r.status, 1, r.out);
  for (const i of beside.keys()) assert.match(r.out, new RegExp(`changed path ${i + 1} of ${beside.length}: blocked identifier`));
  for (const value of NAMED) assert.ok(!r.out.includes(value), "the value is not printed");
  plumb("path-underscore-line", [{ path: `docs/scan_${LAB_IP}.md`, oid: blobOf(`${HOST}\n`) }]);
  refuses("a leaking line in such a path", "path-underscore-line", /changed path 1 of 1:1: blocked identifier/, [LAB_IP, HOST]);
  plumb("path-underscore-home", [{ path: `docs${HOME_PATH.replace("alice", "al_ice")}.md` }]);
  refuses("an identifier that itself holds an underscore, once", "path-underscore-home", /changed path 1 of 1: blocked[^]* 1 finding\(s\)/, ["al_ice"]);
  plumb("path-underscore-clean", ["docs/a_local_b.md", "docs/internal_tools/x_lan.md", "docs/v_10_20_30.md", "docs/P_15.md", "docs/__init__.md", `docs/x${TOKEN}.md`, `docs/${TOKEN.slice(0, 12)}_x.md`].map((file) => ({ path: file })));
  passes("ordinary names with underscores", "path-underscore-clean:refs/heads/under_scores");
  for (const [i, value] of NAMED.entries()) {
    refuses(`a branch name with class ${i} after an underscore`, `main:refs/heads/fix_${value}`, /pushed ref 1 of 1 \(its name\)/, [value]);
    refuses(`and before one`, `main:refs/heads/${value}_fix`, /pushed ref 1 of 1 \(its name\)/, [value]);
  }
  git(repo, "tag", "-a", `v_${LAB_IP}_1`, "-m", "clean", "main");
  refuses("a tag name", `v_${LAB_IP}_1`, /pushed ref 1 of 1 \(its name\)[^]*tag [0-9a-f]{12} tag name: blocked identifier/, [LAB_IP]);
  refuses("the name inside a tag object pushed under another name", `refs/tags/v_${LAB_IP}_1:refs/tags/v-renamed`, /tag [0-9a-f]{12} tag name: blocked identifier/, [LAB_IP]);
  ok("a blocked identifier beside an underscore in a path, a branch name or a tag name refuses the push; ordinary names with underscores pass");

  // 12b. Paths git would quote are scanned as their bytes, and never reach the terminal raw.
  plumb("path-latin1", [{ path: Buffer.from(`docs/caf\xe9 ${HOST}`, "latin1") }]);
  refuses("a path that is not UTF-8", "path-latin1", AT_PATH, [HOST]);
  plumb("path-control", [{ path: `docs/\t"q"\n${HOST}\x1b[31m` }]);
  refuses("a path with control characters", "path-control", AT_PATH, [HOST, "\x1b"]);
  plumb("path-control-private", [{ path: "internal/a\nb\x1b[31m.md" }]);
  refuses("a private path with control characters", "path-control-private", /changed path 1 of 1: adds or changes a private path/, ["\x1b", "a\nb"]);
  // The other findings that name a path must not print one that is itself the leak.
  plumb("path-private", [{ path: `internal/${HOST}.md` }]);
  refuses("a private path that holds an identifier", "path-private", /changed path 1 of 1: adds or changes a private path/, [HOST]);
  plumb("path-and-line", [{ path: "docs/aaa.md" }, { path: `docs/${HOST}.md`, oid: blobOf(`one\n${LAB_IP}\n`) }, { path: "docs/zz z.md", oid: blobOf(`${LAB_IP}\n`) }]);
  refuses("a leaking line in a leaking path", "path-and-line", /changed path 2 of 3:2: blocked identifier/, [HOST, LAB_IP]);
  assert.match(push(repo, "path-and-line").out, /docs\/zz z\.md:1: blocked identifier/, "an ordinary path is still named");
  plumb("path-quoted-line", [{ path: `docs/"q" ${HOST}.md`, oid: blobOf(`${LAB_IP}\n`) }]);
  refuses("a leaking line in a leaking path that git quotes", "path-quoted-line", /a changed path that git quotes:1: blocked identifier/, [HOST, LAB_IP]);
  // The position is the one the printed command shows.
  const listed = git(repo, "show", "--format=", "--name-only", "--no-renames", "--ignore-submodules=none", "--diff-filter=d", "-m", "--first-parent", "path-and-line").trim().split("\n");
  assert.equal(listed[1], `docs/${HOST}.md`, "the reported position is the path's line in that listing");
  assert.match(push(repo, "path-and-line").out, /git show --format= --name-only --no-renames --ignore-submodules=none --diff-filter=d -m --first-parent <commit>/);
  plumb("path-clean", [{ path: Buffer.from("docs/caf\xe9 \"q\".md", "latin1") }, { path: "docs/lan/local/internal.md" }]);
  passes("odd but clean paths", "path-clean");
  ok("paths git quotes are scanned as bytes; no finding prints a path that is itself the leak or a control character");

  // 12c. What a merge adds is scanned against its first parent, so a path only the merge introduces is seen.
  plumb("side", [{ path: "docs/side.md" }]);
  plumb("merge-leak", [{ path: "docs/side.md" }, { path: `docs/${HOST}.md` }], ["main", "side"], "merge");
  refuses("a path a merge commit introduces", "merge-leak", /changed path 1 of 2: blocked identifier/, [HOST]);
  // A merge of a signed tag carries that tag's message in a commit header that `git log` does not show.
  const body = git(repo, "cat-file", "commit", plumb("header-base", [{ path: "docs/h.md" }]));
  const withHeader = body.replace("\n\n", `\nmergetag object ${"0".repeat(40)}\n type commit\n tag v0\n tagger T <t@example.com> 0 +0000\n \n built on ${HOST}\n\n`);
  const rawCommit = (branch: string, text: string): void => { git(repo, "update-ref", `refs/heads/${branch}`, execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: repo, env, input: text, encoding: "utf8" }).trim()); };
  rawCommit("header-leak", withHeader);
  refuses("a tag message inside a merge commit's header", "header-leak", /commit [0-9a-f]{12} header line \d+: blocked identifier/, [HOST]);
  rawCommit("header-tag-name", withHeader.replace(" tag v0", ` tag v0_${LAB_IP}`).replace(HOST, "a host"));
  refuses("the name of a merged tag", "header-tag-name", /commit [0-9a-f]{12} header line \d+: blocked identifier/, [LAB_IP]);
  // A commit may name the encoding of its text. The bytes it stores and what git makes of them are both read.
  const encoded = (encoding: string, message: string, author = "T <t@example.com>"): string =>
    body.replace(/^author .*$/m, `author ${author} 0 +0000`).replace(/\n\n[^]*$/, `\nencoding ${encoding}\n\n${message}\n`);
  for (const [i, encoding] of ["UTF-16", "IBM037"].entries()) {
    rawCommit(`encoding-message-${i}`, encoded(encoding, `subject\n\nbuilt on ${HOST}`));
    refuses(`a message under ${encoding}`, `encoding-message-${i}`, /commit [0-9a-f]{12} message line 3: blocked identifier/, [HOST]);
    rawCommit(`encoding-author-${i}`, encoded(encoding, "subject", `T <t@${HOST}>`));
    refuses(`an identity under ${encoding}`, `encoding-author-${i}`, /commit [0-9a-f]{12} author or committer: blocked identifier/, [HOST]);
  }
  // ISO-2022-JP: an escape sequence that selects ASCII again stands inside the value, and decoding drops it.
  rawCommit("encoding-escape", encoded("ISO-2022-JP", `built on ${HOST.slice(0, 9)}\x1b(B${HOST.slice(9)}`));
  if (git(repo, "show", "-s", "--format=%B", "encoding-escape").includes(HOST)) {
    git(repo, "config", "i18n.logOutputEncoding", "UTF-16");
    refuses("a message that holds the value only once decoded", "encoding-escape", /message line 1: blocked identifier/, [HOST]);
    git(repo, "config", "--unset", "i18n.logOutputEncoding");
    rawCommit("encoding-escape-author", encoded("ISO-2022-JP", "subject", `T <t@${HOST.slice(0, 9)}\x1b(B${HOST.slice(9)}>`));
    refuses("an author that holds the value only once decoded", "encoding-escape-author", /author or committer: blocked identifier/, [HOST]);
  } else console.log("  SKIP: a message that holds the value only once decoded (this git does not decode ISO-2022-JP)");
  rawCommit("one-finding", encoded("UTF-8", `built on ${HOST}`));
  assert.match(push(repo, "one-finding").out, /1 finding\(s\)/, "a line read both ways is reported once");
  // A local replacement object changes what git shows, not what it sends.
  const real = plumb("replaced", [{ path: `docs/${HOST}.md` }]);
  git(repo, "replace", real, plumb("replacement", [{ path: "docs/clean.md" }]));
  refuses("a commit hidden by a replacement object", "replaced", AT_PATH, [HOST]);
  git(repo, "replace", "-d", real);
  ok("a path a merge adds, a tag's name and message in a commit header, text under another encoding and a commit behind a replacement object are scanned");

  // 13. A path exception pins the path and the match by hash. A content exception admits no path,
  // and a path exception admits no content.
  const PATH_EXCEPTION = "/changed-path";
  const fixturePath = `docs/fixture-${PRIVATE_IP}.md`;
  const pathException = { path: PATH_EXCEPTION, matchSha256: sha(PRIVATE_IP), lineSha256: sha(fixturePath), reason: "test" };
  const contentException = (file: string, line: string): Record<string, string> => ({ path: file, matchSha256: sha(PRIVATE_IP), lineSha256: sha(line), reason: "test" });
  const exceptionsBlob = (list: Array<Record<string, string>>): string => blobOf(`${JSON.stringify({ schemaVersion: 1, scanExceptions: list }, null, 2)}\n`);
  const EXC = "packages/core/leak-scan-exceptions.json";
  plumb("exc-content-base", [{ path: EXC, oid: exceptionsBlob([contentException(fixturePath, fixturePath), contentException(fixturePath, "clean")]) }]);
  plumb("exc-path-base", [{ path: EXC, oid: exceptionsBlob([pathException]) }]);
  assert.equal(scan(repo, "range", "--base", "main", "main..exc-path-base").status, 0, "a path exception holds hashes only, so it passes the scan itself");
  plumb("fixture-on-path-base", [{ path: fixturePath }], ["exc-path-base"]);
  r = scan(repo, "range", "--base", "exc-path-base", "exc-path-base..fixture-on-path-base");
  assert.equal(r.status, 0, `an excepted path plus match passes: ${r.out}`);
  plumb("other-on-path-base", [{ path: `docs/other-${PRIVATE_IP}.md` }], ["exc-path-base"]);
  assert.equal(scan(repo, "range", "--base", "exc-path-base", "exc-path-base..other-on-path-base").status, 1, "the exception is bound to the whole path");
  const namedPath = `docs/scan_${PRIVATE_IP}.md`;
  plumb("exc-named-base", [{ path: EXC, oid: exceptionsBlob([{ ...pathException, lineSha256: sha(namedPath) }]) }]);
  plumb("named-on-base", [{ path: namedPath }], ["exc-named-base"]);
  assert.equal(scan(repo, "range", "--base", "exc-named-base", "exc-named-base..named-on-base").status, 0, "it pins the identifier without the underscore beside it");
  const twoMatches = `docs/${PRIVATE_IP}/${HOST}.md`;
  plumb("exc-two-base", [{ path: EXC, oid: exceptionsBlob([{ ...pathException, lineSha256: sha(twoMatches) }]) }]);
  plumb("two-on-base", [{ path: twoMatches }], ["exc-two-base"]);
  assert.equal(scan(repo, "range", "--base", "exc-two-base", "exc-two-base..two-on-base").status, 1, "the exception is bound to its match; another match in the same path is refused");
  plumb("line-on-path-base", [{ path: "docs/l.md", oid: blobOf(`${fixturePath}\n`) }, { path: fixturePath, oid: blobOf(`${fixturePath}\n`) }], ["exc-path-base"]);
  r = scan(repo, "range", "--base", "exc-path-base", "exc-path-base..line-on-path-base");
  assert.equal(r.status, 1, "a path exception admits no line");
  assert.match(r.out, /2 finding\(s\)/, r.out);
  plumb("fixture-on-content-base", [{ path: fixturePath }], ["exc-content-base"]);
  r = scan(repo, "range", "--base", "exc-content-base", "exc-content-base..fixture-on-content-base");
  assert.equal(r.status, 1, "a content exception for the same file admits no path");
  assert.match(r.out, AT_PATH);
  // From the trusted base only, as for lines: in the hook, with --pending-from, and mixed with content.
  refuses("a path exception on the pushed branch", "fixture-on-path-base", /changed path 1 of 1: blocked identifier/, [PRIVATE_IP]);
  r = scan(repo, "range", "--base", "main", "--pending-from", "exc-path-base", "main..fixture-on-path-base");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /changed path 1 of 1: blocked identifier \(value redacted\) \(admitted only by an exception these commits add/);
  // A path that is not valid UTF-8 has no exact text to pin, so no exception admits it.
  plumb("exc-latin1-base", [{ path: EXC, oid: exceptionsBlob([{ path: PATH_EXCEPTION, matchSha256: sha(HOST), lineSha256: sha(`docs/\uFFFD ${HOST}`) }]) }]);
  plumb("latin1-on-base", [{ path: Buffer.from(`docs/\xe9 ${HOST}`, "latin1") }], ["exc-latin1-base"]);
  assert.equal(scan(repo, "range", "--base", "exc-latin1-base", "exc-latin1-base..latin1-on-base").status, 1, "no exception admits a path that is not UTF-8");
  assert.equal(isExcepted([pathException], PATH_EXCEPTION, PRIVATE_IP, fixturePath), false, "no file can stand in for the path marker");
  ok("a path exception admits one match in one path, from the trusted base only; content and path exceptions never admit each other");

  // 14. The name a ref gets on the remote is published too. The local name is not.
  for (const [i, value] of [HOST, LAB_IP, "P-" + "15"].entries()) {
    git(repo, "branch", `fix/${value}-x`, "main");
    refuses(`a branch name of class ${i}`, `fix/${value}-x`, /commit [0-9a-f]{12} pushed ref 1 of 1 \(its name\): blocked identifier/, [value]);
    assert.equal(git(remote, "branch", "--list", `fix/${value}-x`).trim(), "", "nothing reached the remote");
    refuses(`a clean local branch pushed under a name of class ${i}`, `main:refs/heads/fix/${value}-y`, /pushed ref 1 of 1 \(its name\)/, [value]);
    passes("a local name that is not published", `fix/${value}-x:refs/heads/clean-name-${i}`);
  }
  r = push(repo, "main:refs/heads/fine-1", `main:refs/heads/${HOST}`, "main:refs/heads/fine-2");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /pushed ref \d of 3 \(its name\)/, "the finding counts the refs of the push");
  assert.ok(!r.out.includes(HOST));
  // Deleting such a branch publishes nothing, and is how it is taken down.
  git(remote, "update-ref", `refs/heads/${HOST}`, "refs/heads/main");
  passes("deleting a branch with a blocked name", "--delete", HOST);
  assert.equal(git(remote, "branch", "--list", HOST).trim(), "");
  // Git allows any character but a plain space or a control character in a ref name, other spaces included.
  for (const odd of ["\u00a0", "\u3000", "\u2028", "\ufeff"]) {
    passes("a branch name with an unusual space", `main:refs/heads/topic${odd}x`);
    git(repo, "branch", `local${odd}x`, "main");
    passes("a local branch name with one", `local${odd}x:refs/heads/topic-${odd.codePointAt(0) ?? 0}`);
    refuses("a blocked name behind one", `main:refs/heads/topic${odd}${HOST}`, /pushed ref 1 of 1 \(its name\)/, [HOST]);
    git(remote, "update-ref", `refs/heads/topic${odd}${HOST}`, "refs/heads/main");
    passes("deleting both", "--delete", `topic${odd}x`, `topic${odd}${HOST}`);
  }
  // Not even an exceptions file that cannot be read refuses a deletion; anything else is refused by it.
  git(repo, "update-ref", "refs/remotes/broken/main", plumb("broken-exceptions", [{ path: "packages/core/leak-scan-exceptions.json", oid: blobOf("{") }]));
  const [mainOid, zero] = [git(repo, "rev-parse", "main").trim(), "0".repeat(40)];
  r = scanStdin(repo, `(delete) ${zero} refs/heads/gone ${mainOid}\n`, "hook", "broken", "url");
  assert.equal(r.status, 0, `a deletion is never refused: ${r.out}`);
  assert.equal(scanStdin(repo, `refs/heads/main ${mainOid} refs/heads/new ${zero}\n`, "hook", "broken", "url").status, 2);
  // A source written as an expression may hold spaces; the object ids are still read from the end.
  passes("an expression as the source", "HEAD^{/add docs}:refs/heads/expression");
  r = scan(repo, "hook", "origin", "url");
  assert.equal(r.status, 0, "no refs on stdin is an empty push");
  r = scanStdin(repo, `refs/heads/x zz refs/heads/${HOST} 0\n`, "hook", "origin", "url");
  assert.equal(r.status, 2, "a malformed line refuses");
  assert.ok(!r.out.includes(HOST), "and is not printed");
  ok("the remote name of every pushed ref is scanned, whatever characters it holds; a local name, a deletion and a source expression are not refused");

  // 15. An annotated tag is an object of its own: name, tagger and message, for every tag in a chain,
  // even when the commit it names is already on the remote.
  git(repo, "tag", "-a", "t-clean", "-m", "release notes", "main");
  passes("a clean annotated tag", "t-clean");
  git(repo, "tag", "t-light", "main");
  passes("a clean lightweight tag", "t-light");
  git(repo, "tag", "-a", "t-msg", "-m", `subject\n\nbuilt on ${HOST}`, "main");
  assert.match(push(repo, "t-msg").out, /in 0 commit\(s\)/, "the tagged commit is already published");
  refuses("an annotated tag message", "t-msg", /tag [0-9a-f]{12} message line 3: blocked identifier/, [HOST]);
  git(repo, "tag", "-a", "t-outer", "-m", "clean", "t-msg");
  refuses("a tag of a tag", "t-outer", /tag [0-9a-f]{12} message line 3: blocked identifier/, [HOST]);
  execFileSync("git", ["tag", "-a", "t-tagger", "-m", "clean", "main"], { cwd: repo, env: { ...env, GIT_COMMITTER_EMAIL: "bot@builder" + ".lan" }, stdio: "ignore" });
  refuses("a tagger identity", "t-tagger", /tag [0-9a-f]{12} tagger: blocked identifier/, ["builder" + ".lan"]);
  git(repo, "tag", "-a", `t-${HOST}`, "-m", "clean", "main");
  refuses("a tag name", `t-${HOST}`, /tag [0-9a-f]{12} pushed ref 1 of 1 \(its name\)/, [HOST]);
  refuses("the name inside a tag object pushed under another name", `refs/tags/t-${HOST}:refs/tags/t-renamed`, /tag [0-9a-f]{12} tag name: blocked identifier/, [HOST]);
  git(repo, "tag", `light-${HOST}`, "main");
  refuses("a lightweight tag name", `light-${HOST}`, /pushed ref 1 of 1 \(its name\)/, [HOST]);
  plumb("tagged-only", [{ path: `docs/${HOST}.md` }]);
  git(repo, "tag", "-a", "t-path", "-m", "clean", "tagged-only");
  refuses("a path in a commit only a tag publishes", "t-path", AT_PATH, [HOST]);
  // A tag can publish a file or a directory with no commit around it, which no diff would show.
  git(repo, "tag", "t-blob", blobOf(`${HOST}\n`));
  refuses("a tag of a blob", "t-blob", /blob [0-9a-f]{12} pushed ref 1 of 1: names a blob, not a commit/, [HOST]);
  git(repo, "tag", "-a", "t-tree", "-m", "clean", "tagged-only^{tree}");
  refuses("an annotated tag of a tree", "t-tree", /tree [0-9a-f]{12} pushed ref 1 of 1: names a tree, not a commit/, [HOST]);
  ok("an annotated tag's name, tagger and message are scanned through every nested tag; a tag of a blob or a tree is refused");

  // 16. The pull-request job's range form applies the same path rules.
  r = scan(repo, "range", "--base", "main", "main..path-dir");
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, AT_PATH);
  ok("the range scan refuses the same paths as the hook");

  // 17. The caller's git settings do not decide what the scan sees. Each one goes through a real push whose
  // second commit changes one line in the middle of a file and carries the value in its message as well.
  const long = (middle: string): string => `${["a", "b", "c", "d", middle, "f", "g", "h", "i"].join("\n")}\n`;
  plumb("caller-base", [{ path: "docs/long.md", oid: blobOf(long("e")) }]);
  plumb("caller", [{ path: "docs/long.md", oid: blobOf(long(HOST)) }], ["caller-base"], `built on ${LAB_IP}`);
  plumb("caller-clean", [{ path: "docs/long.md", oid: blobOf(long("E")) }], ["caller-base"]);
  const script = (name: string, text: string): string => { const file = path.join(temp, name); fs.writeFileSync(file, `#!/bin/sh\n${text}\n`, { mode: 0o755 }); return file; };
  const silent = script("silent-diff", "exit 0");
  const HOSTILE: Array<[string, string]> = [
    ["diff.external", silent], ["diff.evil.command", silent], ["diff.evil.textconv", silent], ["diff.evil.binary", "true"], ["core.bigFileThreshold", "1"], ["core.attributesFile", path.join(temp, "attributes")],
    ["diff.context", "3"], ["diff.interHunkContext", "9"], ["diff.noprefix", "true"], ["diff.mnemonicPrefix", "true"], ["diff.srcPrefix", "x/"], ["diff.dstPrefix", "y/"], ["diff.wordRegex", "."], ["diff.colorMoved", "zebra"],
    ["diff.wsErrorHighlight", "all"], ["diff.submodule", "log"], ["diff.ignoreSubmodules", "all"], ["diff.renames", "copies"], ["diff.relative", "true"], ["color.ui", "always"], ["color.diff", "always"],
    ["core.quotePath", "true"], ["i18n.logOutputEncoding", "UTF-16"], ["i18n.commitEncoding", "UTF-16"], ["log.showSignature", "true"], ["log.date", "raw"], ["format.pretty", "%H"], ["diff.orderFile", path.join(temp, "attributes")],
  ];
  fs.writeFileSync(path.join(temp, "attributes"), "* diff=evil -text\n");
  const configFile = path.join(temp, "hostile-gitconfig");
  fs.copyFileSync(env.GIT_CONFIG_GLOBAL ?? "", configFile);
  for (const [key, value] of HOSTILE) git(temp, "config", "--file", configFile, key, value);
  const counted = (settings: Array<[string, string]>): NodeJS.ProcessEnv => ({ GIT_CONFIG_COUNT: String(settings.length), ...Object.fromEntries(settings.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])) });
  const callers: Array<[string, NodeJS.ProcessEnv, string[]]> = [
    ["GIT_DIFF_OPTS", { GIT_DIFF_OPTS: "-u3" }, []],
    ["GIT_EXTERNAL_DIFF", { GIT_EXTERNAL_DIFF: silent }, []],
    ["GIT_CONFIG_COUNT", counted(HOSTILE), []],
    ["GIT_CONFIG_GLOBAL", { GIT_CONFIG_GLOBAL: configFile }, []],
    ["git -c", {}, HOSTILE.flatMap(([key, value]) => ["-c", `${key}=${value}`])],
    ["the rest", { GIT_PAGER: silent, GIT_LITERAL_PATHSPECS: "1", GIT_ATTR_NOSYSTEM: "1", GIT_ICASE_PATHSPECS: "0", GIT_REPLACE_REF_BASE: "refs/heads/", GIT_NOTES_REF: "refs/heads/main", GIT_TRACE: "2" }, []],
  ];
  const pushAs = (extra: NodeJS.ProcessEnv, options: string[], ref: string): { status: number | null; out: string } => {
    const res = spawnSync("git", [...options, "push", "-q", "origin", ref], { cwd: repo, env: { ...env, ...extra }, encoding: "utf8" });
    return { status: res.status, out: `${res.stdout}${res.stderr}` };
  };
  for (const [name, extra, options] of callers) {
    r = pushAs(extra, options, "caller");
    assert.equal(r.status, 1, `${name}: ${r.out}`);
    assert.match(r.out, /commit [0-9a-f]{12} docs\/long\.md:5: blocked identifier/, `${name}: the changed line is read`);
    assert.match(r.out, /commit [0-9a-f]{12} message line 1: blocked identifier/, `${name}: the message is read`);
    assert.match(r.out, /2 finding\(s\)/, name);
    r = pushAs(extra, options, `caller-clean:refs/heads/caller-clean-${name.toLowerCase().replaceAll(/\W+/g, "-")}`);
    assert.equal(r.status, 0, `${name}: a clean push still passes: ${r.out}`);
  }
  // What tells git which repository it is in is kept: git sets it for the hook when it is told where the repository is.
  const elsewhere = [`--git-dir=${path.join(repo, ".git")}`, `--work-tree=${repo}`];
  plumb("caller-elsewhere", [{ path: "docs/elsewhere.md" }], ["caller-base"]);
  for (const [ref, status] of [["caller", 1], ["caller-elsewhere", 0]] as const) {
    const res = spawnSync("git", [...elsewhere, "push", "-q", "origin", ref], { cwd: temp, env, encoding: "utf8" });
    assert.equal(res.status, status, res.stderr);
    assert.match(res.stderr, /1 commit\(s\)/, "the hook scans that repository's commits");
  }
  // So is `safe.directory`, the setting that lets git open a repository another user owns. No other one is.
  const calls = path.join(temp, "git-calls");
  const which = process.platform === "win32" ? "" : execFileSync("sh", ["-c", "command -v git"], { env, encoding: "utf8" }).trim();
  if (which) {
    fs.mkdirSync(path.join(temp, "shim"));
    script("shim/git", `printf '%s|' "$@" >> '${calls}'; echo >> '${calls}'; exec '${which}' "$@"`);
    const res = spawnSync(process.execPath, [path.join(repo, "packages/core/prepush-scan.ts"), "range", "--base", "main", "main..caller-clean"], { cwd: repo, encoding: "utf8", env: { ...env, PATH: `${path.join(temp, "shim")}${path.delimiter}${env.PATH ?? ""}`, ...counted([["safe.directory", "/srv/one"], ["diff.context", "3"], ["safe.directory", "/srv/two"]]) } });
    assert.equal(res.status, 0, res.stderr);
    const lines = fs.readFileSync(calls, "utf8").trim().split("\n").filter((line) => !line.startsWith("config|"));
    assert.ok(lines.length > 5);
    for (const line of lines) assert.ok(line.includes("-c|safe.directory=/srv/one|-c|safe.directory=/srv/two|") && !line.includes("diff.context"), line);
  }
  ok("the caller's git variables and settings hide no line and no message; those that locate or trust the repository are kept");
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
console.log(`prepush-scan smoke: ${passed} checks passed`);
