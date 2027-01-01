// The host's git side of the run. The host owns one bare repository, mirror.git, and never runs
// git inside a repository the agent can write to: a planted hook or config key there
// (core.hooksPath, core.fsmonitor, a credential helper) would execute on the host with the
// operator's credentials. The agent's refs reach the host only as a bundle written by a
// network-less container (lib/runtime.ts), which is plain data to `git fetch`.
//
// mirror.git holds:
//   refs/heads/<integration>   experimental/main: merged cycles, published, fast-forward only
//   refs/heads/<branch>        the current cycle's work accepted from the agent (fast-forward
//                              only within a cycle; reset to the integration head when a cycle
//                              starts). Never published.
//   refs/tags/exp/<run>/...    cycle and abandoned tags, created here, never by the agent
//   refs/base/<baseRef>        the base the run was cut from
//   refs/integration/remote    the integration branch as last fetched from gitRemote, or the head
//                              a successful publish just pushed there
//   refs/agent/head            the agent's branch as last fetched (may have diverged)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureDirSafe, writeFileSafe } from "../../core/shared/safe-fs.ts";
import { exceptionsAt, scanCommits, type ScanResult } from "../../core/prepush-scan.ts";
import { isPublishableTag, publishRefspecs, type PublishConfig } from "./mirror.ts";

export interface GitRunOptions {
  /** Return null instead of throwing when git fails. */
  readonly allowFail?: boolean | undefined;
  /** Text for git's stdin. */
  readonly input?: string | undefined;
}

/** A git runner bound to one repository: stdout trimmed, or null on failure with allowFail. */
export interface HostGit {
  (args: readonly string[], opts?: GitRunOptions & { readonly allowFail?: false | undefined }): string;
  (args: readonly string[], opts: GitRunOptions): string | null;
  readonly gitDir: string;
}

/** The part of the runtime configuration (lib/runcfg.ts) the host git functions read. */
export interface MirrorConfig extends PublishConfig {
  readonly run: string;
  /** The cycle's working branch (pi/<run>). */
  readonly branch: string;
  readonly baseRef: string;
  /** A local repository path or a URL the base is fetched from; null when the run starts empty. */
  readonly baseSource?: string | null | undefined;
  /** The v0 configuration's single remote. */
  readonly gitRemote?: string | null | undefined;
  /** Where the integration branch is synchronised and published; null means nowhere. */
  readonly integrationRemote?: string | null | undefined;
  readonly integrationUpstream?: string | null | undefined;
  readonly gitIdentity: { readonly name: string; readonly email: string };
}

/** The most output a host git call reads (spawnSync's maxBuffer); a larger output is a failure. */
const GIT_MAX_BUFFER = 64 * 1024 * 1024;
const GIT_TIMEOUT_MS = 300_000;

function spawnGit(gitDir: string, args: readonly string[], { timeoutMs = GIT_TIMEOUT_MS, maxBuffer = GIT_MAX_BUFFER, input }: { timeoutMs?: number; maxBuffer?: number; input?: string | undefined } = {}) {
  return spawnSync("git", ["-c", "core.hooksPath=/dev/null", `--git-dir=${gitDir}`, ...args], {
    encoding: "utf8", timeout: timeoutMs, input, maxBuffer,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

/** A bounded read: git's whole stdout, or why it could not be had (output over maxBytes, or any other failure). */
export type BoundedGitRead =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly overflow: boolean; readonly detail: string };

/**
 * Run git and read at most maxBytes of output. Never returns a partial output: an output over the
 * cap is `overflow`, and a timeout, a signal or a non-zero exit is a failure with its detail. For
 * callers that must fail closed when a read is incomplete (the merge review's diff).
 */
export function gitBounded(g: HostGit, args: readonly string[], maxBytes: number, { timeoutMs = GIT_TIMEOUT_MS }: { timeoutMs?: number } = {}): BoundedGitRead {
  const r = spawnGit(g.gitDir, args, { timeoutMs, maxBuffer: maxBytes });
  const code = r.error && "code" in r.error ? r.error.code : undefined;
  if (code === "ENOBUFS") return { ok: false, overflow: true, detail: `output over ${maxBytes} bytes` };
  if (r.error) return { ok: false, overflow: false, detail: r.error.message };
  if (r.status !== 0) return { ok: false, overflow: false, detail: r.signal ? `killed by ${r.signal}` : (r.stderr.trim().split("\n").slice(-3).join(" | ") || `exit ${String(r.status)}`) };
  return { ok: true, stdout: r.stdout.trim() };
}

/** A git runner bound to one repository. Hooks are disabled for every call. */
export function hostGit(gitDir: string, { timeoutMs = GIT_TIMEOUT_MS }: { timeoutMs?: number } = {}): HostGit {
  function run(args: readonly string[], opts?: GitRunOptions & { readonly allowFail?: false | undefined }): string;
  function run(args: readonly string[], opts: GitRunOptions): string | null;
  function run(args: readonly string[], { allowFail = false, input }: GitRunOptions = {}): string | null {
    const r = spawnGit(gitDir, args, { timeoutMs, input });
    if (r.error || r.status !== 0) {
      if (allowFail) return null;
      throw new Error(`git ${args[0] ?? ""} failed: ${r.error?.message ?? r.stderr.trim().split("\n").slice(-3).join(" | ")}`);
    }
    return r.stdout.trim();
  }
  return Object.assign(run, { gitDir });
}

export function initMirror(gitDir: string): HostGit {
  fs.mkdirSync(gitDir, { recursive: true });
  const r = spawnSync("git", ["init", "--quiet", "--bare", gitDir], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git init failed: ${r.stderr}`);
  const g = hostGit(gitDir);
  for (const [k, v] of [["fetch.fsckObjects", "true"], ["transfer.fsckObjects", "true"], ["gc.auto", "0"]] as const) g(["config", k, v]);
  return g;
}

/**
 * Where the integration branch is synchronised and published: cfg.integrationRemote when the
 * config has one (null means nowhere: the branch stays in the run's own mirror), else the v0
 * cfg.gitRemote. There is no default remote.
 */
export const integrationRemote = (cfg: Pick<MirrorConfig, "integrationRemote" | "gitRemote">): string | null => (cfg.integrationRemote !== undefined ? cfg.integrationRemote : cfg.gitRemote ?? null);

/**
 * Fetch the base (a branch, a tag or HEAD) from where the work starts: cfg.baseSource (a local
 * repository path or a URL), else the v0 cfg.gitRemote. Returns its sha. Only committed history
 * is fetched, never a working tree.
 */
export function fetchBase(g: HostGit, cfg: Pick<MirrorConfig, "baseSource" | "gitRemote" | "baseRef">): string {
  const source = cfg.baseSource ?? cfg.gitRemote;
  if (!source) throw new Error("no base repository to fetch from");
  const dest = `refs/base/${cfg.baseRef}`;
  const candidates = cfg.baseRef === "HEAD" ? ["HEAD"] : [`refs/heads/${cfg.baseRef}`, `refs/tags/${cfg.baseRef}`];
  let lastError: unknown = null;
  for (const src of candidates) {
    try { g(["fetch", "--quiet", "--no-tags", source, `+${src}:${dest}`]); return g(["rev-parse", dest]); } catch (e) { lastError = e; }
  }
  throw new Error(`cannot fetch ${cfg.baseRef} from ${source}: ${lastError instanceof Error ? lastError.message : "unknown"}`);
}

/** A run id is used once: its run tags must not exist on the remote yet. */
export function remoteHasRunTags(g: HostGit, cfg: MirrorConfig): boolean {
  const remote = integrationRemote(cfg);
  if (!remote) return false;
  return Boolean(g(["ls-remote", "--tags", remote, `refs/tags/${cfg.tagPrefix}*`]));
}

const isAncestor = (g: HostGit, a: string, b: string): boolean => g(["merge-base", "--is-ancestor", a, b], { allowFail: true }) !== null;
const identity = (cfg: Pick<MirrorConfig, "gitIdentity">): string[] => ["-c", `user.name=${cfg.gitIdentity.name}`, "-c", `user.email=${cfg.gitIdentity.email}`];

/**
 * Bring the local integration branch in line with gitRemote's. Adopts the remote head when it
 * is ahead (the operator pushed fixes, or another machine ran cycles); keeps the local head when
 * it is ahead (not yet published). Returns { state: absent|same|adopted|ahead|diverged, head }.
 */
export type SyncResult =
  | { state: "absent" | "same" | "ahead"; head: string | null }
  | { state: "adopted"; head: string }
  | { state: "diverged"; head: string; remote: string };

export function syncIntegration(g: HostGit, cfg: MirrorConfig): SyncResult {
  const ref = `refs/heads/${cfg.integrationBranch}`;
  const local = g(["rev-parse", "--verify", "--quiet", ref], { allowFail: true }) || null;
  const remoteUrl = integrationRemote(cfg);
  if (!remoteUrl) return { state: local ? "same" : "absent", head: local }; // nothing to synchronise with
  if (!g(["ls-remote", "--heads", remoteUrl, ref])) return { state: local ? "ahead" : "absent", head: local };
  g(["fetch", "--quiet", "--no-tags", remoteUrl, `+${ref}:refs/integration/remote`]);
  const remote = g(["rev-parse", "refs/integration/remote"]);
  if (!local || (local !== remote && isAncestor(g, local, remote))) {
    g(["update-ref", ref, remote, local ?? ""]);
    return { state: "adopted", head: remote };
  }
  if (local === remote) return { state: "same", head: local };
  if (isAncestor(g, remote, local)) return { state: "ahead", head: local };
  return { state: "diverged", head: local, remote };
}

/**
 * The outcome of reconciling a diverged integration branch: the local cycle commits rebased onto
 * the fetched destination, or a conflict after the rebase was aborted (the integration ref is
 * unchanged). `mapping` pairs first-parent old commits with their rewritten equivalents so
 * recorded cycle heads and start shas can follow the rebase.
 */
export type ReconcileResult =
  | { readonly state: "reconciled"; readonly head: string; readonly from: string; readonly remote: string; readonly commits: number; readonly mapping: Array<{ readonly from: string; readonly to: string }> }
  | { readonly state: "conflict"; readonly head: string; readonly remote: string };

/**
 * Reconcile a diverged integration branch without a new network call: the sync already fetched
 * the destination into refs/integration/remote. The local cycle commits are rebased onto the
 * destination in a temporary host worktree (the run identity, no hooks, no signing); a successful
 * rebase moves the integration ref. Tags are never moved: they keep naming the commits that were
 * originally published, and publication stays fast-forward only. A conflict aborts the rebase and
 * leaves the integration ref alone.
 */
export function reconcileIntegration(g: HostGit, cfg: MirrorConfig, divergence: { readonly head: string; readonly remote: string }): ReconcileResult {
  const ref = `refs/heads/${cfg.integrationBranch}`;
  const oldHead = divergence.head;
  const remote = divergence.remote;
  const mergeBase = g(["merge-base", oldHead, remote], { allowFail: true });
  if (!mergeBase) return { state: "conflict", head: oldHead, remote };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "autonomy-reconcile-"));
  const wt = path.join(tmp, "wt");
  try {
    g(["worktree", "add", "--quiet", "--detach", wt, oldHead]);
    const wg = (args: readonly string[], allowFail = false): string | null => {
      const r = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...identity(cfg), "-C", wt, ...args], { encoding: "utf8" });
      if (r.error || r.status !== 0) {
        if (allowFail) return null;
        throw new Error(`git ${args[0] ?? ""} (reconcile) failed: ${r.error?.message ?? r.stderr.trim().split("\n").slice(-3).join(" | ")}`);
      }
      return r.stdout.trim();
    };
    if (wg(["rebase", "--rebase-merges", "--onto", remote, mergeBase, oldHead], true) === null) {
      wg(["rebase", "--abort"], true);
      return { state: "conflict", head: oldHead, remote };
    }
    const newHead = wg(["rev-parse", "HEAD"]);
    if (!newHead) return { state: "conflict", head: oldHead, remote };
    g(["update-ref", ref, newHead, oldHead]);
    const oldCommits = g(["rev-list", "--reverse", `${mergeBase}..${oldHead}`]).split("\n").filter(Boolean);
    const oldChain = g(["rev-list", "--first-parent", "--reverse", `${mergeBase}..${oldHead}`]).split("\n").filter(Boolean);
    const newChain = g(["rev-list", "--first-parent", "--reverse", `${remote}..${newHead}`]).split("\n").filter(Boolean);
    // Recorded cycle heads and start shas sit on the first-parent chain; the full rev-list order
    // interleaves worker commits and would pair them with the wrong rewritten commit. Only equal
    // chains are paired position by position; the current head is always paired with the rebased
    // head so the run can continue even when an earlier pairing is ambiguous.
    const mapping: Array<{ from: string; to: string }> = oldChain.length === newChain.length
      ? oldChain.flatMap((from, i) => { const to = newChain[i]; return to === undefined ? [] : [{ from, to }]; })
      : [];
    if (!mapping.some(({ from }) => from === oldHead)) mapping.push({ from: oldHead, to: newHead });
    return { state: "reconciled", head: newHead, from: oldHead, remote, commits: oldCommits.length, mapping };
  } finally {
    g(["worktree", "remove", "--force", wt], { allowFail: true });
    g(["worktree", "prune"], { allowFail: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Fill a seed template's {{NAME}} placeholders; unknown names stay as written. */
export const fill = (text: string, vars: Readonly<Record<string, string | number>>): string => text.replace(/\{\{([A-Z_]+)\}\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));

/**
 * Add the seed files under autonomy/ in one commit on `parent` (default: the base), and move the
 * integration branch to it. Built in a temporary worktree of mirror.git (host-owned). Returns
 * the seed commit sha.
 */
export interface SeedOptions {
  readonly seedDir: string;
  /** {{NAME}} placeholders in the seed files. */
  readonly vars: Readonly<Record<string, string | number>>;
  readonly tmpDir: string;
  readonly parent?: string | null | undefined;
  /** Additional repository-relative seed files (one file per operator proposal on streams). */
  readonly files?: Readonly<Record<string, string>>;
}

export function seedBranch(g: HostGit, cfg: MirrorConfig, { seedDir, vars, tmpDir, parent, files = {} }: SeedOptions): string {
  const base = g(["rev-parse", `refs/base/${cfg.baseRef}`]);
  const from = parent ?? base;
  const wt = path.join(tmpDir, `seed-${process.pid}`);
  g(["worktree", "add", "--quiet", "--detach", wt, from]);
  try {
    const wg = (args: readonly string[]): string => {
      const r = spawnSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...identity(cfg), "-C", wt, ...args], { encoding: "utf8" });
      if (r.status !== 0) throw new Error(`git ${args[0] ?? ""} (seed) failed: ${r.stderr}`);
      return r.stdout.trim();
    };
    const dest = path.join(wt, "autonomy");
    ensureDirSafe(path.join(dest, "cycles"), { root: wt });
    const seeds: Record<string, string> = { ...files };
    for (const name of fs.readdirSync(seedDir)) {
      if (cfg.integrationUpstream && name === "BACKLOG.md") continue;
      seeds[`autonomy/${name}`] = fill(fs.readFileSync(path.join(seedDir, name), "utf8"), vars);
    }
    seeds["autonomy/cycles/.gitkeep"] = "";
    for (const [file, content] of Object.entries(seeds)) {
      // A stream never rewrites shared policy or another run's records. In particular an
      // existing charter survives even when it arrived on the base of a brand-new branch.
      if (cfg.integrationUpstream && fileAt(g, from, file) !== null) continue;
      writeFileSafe(path.join(wt, file), content, { root: wt, mode: 0o644 });
    }
    wg(["add", "autonomy"]);
    if (!wg(["diff", "--cached", "--name-only"])) {
      g(["update-ref", `refs/heads/${cfg.integrationBranch}`, from, parent ?? ""]);
      return from;
    }
    wg(["commit", "--quiet", "-m", `chore(autonomy): seed ${cfg.integrationBranch}\n\nCharter and backlog for autonomous improvement runs, first used by run\n${cfg.run} and cut from ${cfg.baseRef} at ${base.slice(0, 12)}. See docs/autonomy.md.`]);
    const sha = wg(["rev-parse", "HEAD"]);
    g(["update-ref", `refs/heads/${cfg.integrationBranch}`, sha, parent ?? ""]);
    return sha;
  } finally {
    g(["worktree", "remove", "--force", wt], { allowFail: true });
    g(["worktree", "prune"], { allowFail: true });
  }
}

/**
 * Merge the base (main) into the integration branch when main has moved on, so cycles see the
 * operator's merged fixes. No worktree: `git merge-tree` computes the result, and a conflict
 * leaves the branch as it is. Returns { merged, sha?, conflict? }.
 */
export function mergeBaseIntoIntegration(g: HostGit, cfg: MirrorConfig): { merged: false; conflict?: true } | { merged: true; sha: string } {
  const ref = `refs/heads/${cfg.integrationBranch}`;
  const head = g(["rev-parse", ref]);
  const base = g(["rev-parse", `refs/base/${cfg.baseRef}`]);
  if (isAncestor(g, base, head)) return { merged: false };
  const tree = mergeTree(g, head, base);
  if (tree === null) return { merged: false, conflict: true };
  const msg = `chore(autonomy): merge ${cfg.baseRef} into ${cfg.integrationBranch}\n\nBrings ${cfg.baseRef} at ${base.slice(0, 12)} into the integration branch before run ${cfg.run}.`;
  const sha = g([...identity(cfg), "commit-tree", tree.split("\n")[0] ?? "", "-p", head, "-p", base, "-m", msg]);
  g(["update-ref", ref, sha, head]);
  return { merged: true, sha };
}

export type UpstreamSync =
  | { outcome: "merged" | "fast_forward"; upstream: string; head: string; sha: string }
  | { outcome: "conflict" | "up_to_date"; upstream: string; head: string }
  | { outcome: "fetch_failed"; upstream: string };

/** Host-only fetch and merge at EVERY cycle start. A failed fetch never reuses a stale ref. */
export function syncUpstream(g: HostGit, cfg: MirrorConfig): UpstreamSync | undefined {
  const upstream = cfg.integrationUpstream;
  if (!upstream) return undefined;
  const target = "refs/upstream/trunk";
  g(["update-ref", "-d", target]);
  const remote = integrationRemote(cfg);
  if (!remote || g(["fetch", "--quiet", "--no-tags", remote, `+refs/heads/${upstream}:${target}`], { allowFail: true }) === null) return { outcome: "fetch_failed", upstream };
  const head = g(["rev-parse", target]);
  const ref = `refs/heads/${cfg.integrationBranch}`;
  const integration = g(["rev-parse", ref]);
  if (isAncestor(g, head, integration)) return { outcome: "up_to_date", upstream, head };
  // The stream holds nothing the upstream lacks (typically: the integrator just landed it with a
  // --no-ff merge). Move to the upstream head instead of writing an empty merge, which the
  // integrator would see as new work, integrate and test again, and which would move the trunk
  // and restart the loop on every stream.
  if (isAncestor(g, integration, head)) {
    g(["update-ref", ref, head, integration]);
    return { outcome: "fast_forward", upstream, head, sha: head };
  }
  const tree = mergeTree(g, integration, head);
  if (tree === null) return { outcome: "conflict", upstream, head };
  const sha = g([...identity(cfg), "commit-tree", tree.split("\n")[0] ?? "", "-p", integration, "-p", head, "-m", `chore(autonomy): merge ${upstream} into ${cfg.integrationBranch}\n\nHost upstream sync before a cycle of run ${cfg.run}.`]);
  g(["update-ref", ref, sha, integration]);
  return { outcome: "merged", upstream, head, sha };
}

/** Bare mirrors have no index/worktree attributes. Read .gitattributes from our integration
 * commit explicitly; never install repository-supplied custom driver commands. */
function mergeTree(g: HostGit, ours: string, theirs: string): string | null {
  return g(["-c", `attr.tree=${ours}`, "merge-tree", "--write-tree", "--no-messages", ours, theirs], { allowFail: true });
}

/** A cycle starts from the integration head: the (local) working branch is moved there. */
export function startCycleBranch(g: HostGit, cfg: Pick<MirrorConfig, "integrationBranch" | "branch">): string {
  const head = g(["rev-parse", `refs/heads/${cfg.integrationBranch}`]);
  g(["update-ref", `refs/heads/${cfg.branch}`, head]);
  return head;
}

/** Fast-forward the integration branch to a cycle head. Refuses anything that is not a fast-forward. */
export function integrate(g: HostGit, cfg: Pick<MirrorConfig, "integrationBranch">, sha: string): { merged: false; reason: string } | { merged: true; from: string } {
  const ref = `refs/heads/${cfg.integrationBranch}`;
  const head = g(["rev-parse", ref]);
  if (head === sha) return { merged: false, reason: "nothing new" };
  if (!isAncestor(g, head, sha)) return { merged: false, reason: `not a fast-forward of ${cfg.integrationBranch}` };
  g(["update-ref", ref, sha, head]);
  return { merged: true, from: head };
}

/**
 * Take the agent's branch from a bundle. The accepted branch only moves forward: a rewritten
 * or unrelated agent branch is fetched for the record (refs/agent/head) but not accepted.
 */
export interface IngestResult {
  head: string;
  moved: boolean;
  diverged: boolean;
  agent?: string;
  /** Changed paths outside permissions.writeAreas (HostRepo.ingest). */
  violation?: string[];
}

export function ingestBundle(g: HostGit, cfg: Pick<MirrorConfig, "branch">, bundlePath: string): IngestResult {
  g(["fetch", "--quiet", "--no-tags", bundlePath, `+refs/heads/${cfg.branch}:refs/agent/head`]);
  const agent = g(["rev-parse", "refs/agent/head"]);
  const accepted = g(["rev-parse", `refs/heads/${cfg.branch}`]);
  if (agent === accepted) return { head: accepted, moved: false, diverged: false };
  if (!isAncestor(g, accepted, agent)) {
    return { head: accepted, moved: false, diverged: true, agent };
  }
  g(["update-ref", `refs/heads/${cfg.branch}`, agent, accepted]);
  return { head: agent, moved: true, diverged: false };
}

/**
 * A bundle of the working branch, for the post-cycle gate and for setting the agent side; extra
 * refs (an unmerged cycle's tag) travel with it so the agent can salvage that work.
 */
export function bundleBranch(g: HostGit, cfg: Pick<MirrorConfig, "branch">, out: string, extraRefs: readonly string[] = []): string {
  g(["bundle", "create", "--quiet", out, `refs/heads/${cfg.branch}`, ...extraRefs]);
  return out;
}

/** The publishable refs as `<sha> <refname>` lines: the integration branch and the run's publishable tags. */
export function refsState(g: HostGit, cfg: Pick<MirrorConfig, "integrationBranch" | "tagPrefix">): string {
  const tagPrefix = `refs/tags/${cfg.tagPrefix}`;
  return g(["for-each-ref", "--format=%(objectname) %(refname)", `refs/heads/${cfg.integrationBranch}`, tagPrefix])
    .split("\n").filter((line) => { const ref = line.trim().split(/\s+/)[1] ?? ""; return !ref.startsWith(tagPrefix) || isPublishableTag(ref.slice(tagPrefix.length)); }).join("\n");
}

/** Push the integration branch and run tags to the operator's remote, fast-forward only. */
export function publish(g: HostGit, cfg: MirrorConfig, lastPushed: string | null | undefined): { pushed: boolean; state: string } {
  const state = refsState(g, cfg);
  const remoteUrl = integrationRemote(cfg);
  if (!remoteUrl || state === lastPushed) return { pushed: false, state };
  const specs = publishRefspecs(state, cfg);
  if (specs.length) scanPush(g, remoteUrl, specs, `refs/base/${cfg.baseRef}`);
  if (specs.length) g(["push", "--quiet", "--porcelain", remoteUrl, ...specs]);
  // The integration branch we just pushed is now on the remote at that head; record it so the
  // read-only unpublished view (lib/unpublished.ts) does not report it as ahead until the next
  // fetch. Only when the integration branch exists and was part of what was pushed.
  const published = g(["rev-parse", "--verify", "--quiet", `refs/heads/${cfg.integrationBranch}`], { allowFail: true });
  if (specs.some((spec) => spec.startsWith(`refs/heads/${cfg.integrationBranch}:`)) && published) g(["update-ref", "refs/integration/remote", published]);
  return { pushed: true, state };
}

/**
 * Why publication refuses a scan result, naming commits and locations only (never a matched
 * value), first reason first; empty when it does not. The one rule for scanPush and scanCycle.
 */
function leakRefusals(result: ScanResult): string[] {
  const reasons = result.findings.map((f) => `${f.object ? `${f.object} ` : ""}${f.commit} ${f.where}: ${f.problem}`);
  if (result.exceptionsChanged && result.otherChanged) reasons.push("scan exceptions changed together with other files");
  return reasons;
}

/** Why the close-out scan refuses a head; `failed` when the scan could not complete (nothing was judged). */
export interface CycleScanRefusal { readonly reason: string; readonly failed: boolean }

/**
 * Scan a cycle's own commits (`sha`, excluding the integration head and the run's base) as
 * publication would: the same scanner and the same supervisor-held exceptions (from
 * refs/base/<baseRef>, never from the worker's commits). Returns the refusal, or null when
 * publication would accept them. Fails closed: a scan that cannot complete is a refusal with
 * `failed` set, so the caller holds the work instead of judging it.
 */
export function scanCycle(g: HostGit, cfg: Pick<MirrorConfig, "integrationBranch" | "baseRef">, sha: string): CycleScanRefusal | null {
  try {
    const base = `refs/base/${cfg.baseRef}`;
    const known = (ref: string): boolean => g(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { allowFail: true }) !== null;
    const exclude = [`refs/heads/${cfg.integrationBranch}`, base].filter(known);
    const refused = leakRefusals(scanCommits(g.gitDir, [sha, ...(exclude.length ? ["--not", ...exclude] : [])], exclude.includes(base) ? exceptionsAt(g.gitDir, base) : []));
    if (!refused.length) return null;
    const shown = refused.slice(0, 5);
    if (refused.length > shown.length) shown.push(`${refused.length - shown.length} more`);
    return { reason: `the pre-push leak scan would refuse to publish it: ${shown.join("; ")}`, failed: false };
  } catch {
    // Git or file errors can carry untrusted content: name nothing from them.
    return { reason: "the pre-push leak scan could not complete on the cycle's commits", failed: true };
  }
}

/** A publication blocker, containing locations only, never the matched values. */
export class PublishBlocked extends Error {}

/** Scan every commit any pushed ref would expose, including unmerged cycle/abandoned tags, with
 * the name on the remote, and any annotated tag object, of each ref the push creates or moves.
 * The source base is supervisor-held; worker edits cannot grant scan exceptions.
 * Fresh destination refs define the range, excluding history already on main/master.
 * With no known destination history, scan the entire history.
 */
export function scanPush(g: HostGit, url: string, specs: readonly string[], trustedBase?: string): void {
  try {
    const refs = specs.map((spec) => spec.split(":")).map(([source, remote]) => {
      if (!source || !remote) throw new Error("invalid publish refspec");
      return { source, remote };
    });
    const advertised = g(["ls-remote", "--refs", url, ...refs.map((r) => r.remote), "refs/heads/main", "refs/heads/master"]);
    const remoteRefs = new Map(advertised.split("\n").filter(Boolean).map((line) => {
      const [sha, ref] = line.split(/\s+/);
      if (!sha || !ref) throw new Error("invalid remote advertisement");
      return [ref, sha];
    }));
    const localHeads: string[] = [];
    const remoteHeads: string[] = [];
    for (const ref of refs) localHeads.push(g(["rev-parse", "--verify", `${ref.source}^{commit}`]));
    // A ref the destination already has at this very object publishes nothing, though every run tag is offered each time.
    const pushed = refs.map((ref, i) => ({ name: ref.remote, oid: g(["rev-parse", "--verify", ref.source]), label: `pushed ref ${i + 1} of ${refs.length}` }))
      .filter((ref) => remoteRefs.get(ref.name) !== ref.oid);
    const destinations = [...remoteRefs];
    if (destinations.length) g(["fetch", "--quiet", "--no-tags", url, ...destinations.map(([ref], i) => `+${ref}:refs/publish-scan/${i}`)]);
    for (const [i, [, before]] of destinations.entries()) {
      const tracking = `refs/publish-scan/${i}`;
      if (g(["rev-parse", tracking]) !== before) throw new Error("destination moved during scan; retry later");
      remoteHeads.push(g(["rev-parse", `${tracking}^{commit}`]));
    }
    const [refused] = leakRefusals(scanCommits(g.gitDir, [...localHeads, ...(remoteHeads.length ? ["--not", ...remoteHeads] : [])], trustedBase ? exceptionsAt(g.gitDir, trustedBase) : [], [], pushed));
    if (refused !== undefined) throw new PublishBlocked(`publication blocked by pre-push leak scan: ${refused}`);
  } catch (error) {
    if (error instanceof PublishBlocked) throw error;
    // Git/model/file errors can contain untrusted content: do not echo it into a blocker.
    throw new PublishBlocked("publication blocked: pre-push leak scan could not complete; inspect the host mirror and destination");
  }
}

/** Create a run tag at sha; an existing tag is left alone (tags are never moved). */
export function tag(g: HostGit, cfg: Pick<MirrorConfig, "tagPrefix">, name: string, sha: string): boolean {
  const ref = `refs/tags/${cfg.tagPrefix}${name}`;
  if (g(["rev-parse", "--verify", "--quiet", ref], { allowFail: true })) return false;
  g(["update-ref", ref, sha, ""]);
  return true;
}

/**
 * The manager's RESET_TO_LAST_GOOD: keep the abandoned head as a tag and move the working
 * branch back to the integration head. Local only; the working branch is never published.
 */
export function resetBranch(g: HostGit, cfg: Pick<MirrorConfig, "branch" | "integrationBranch" | "tagPrefix">, { abandonedTag }: { abandonedTag: string }): { from: string; to: string } {
  const current = g(["rev-parse", `refs/heads/${cfg.branch}`]);
  tag(g, cfg, abandonedTag, current);
  const target = startCycleBranch(g, cfg);
  return { from: current, to: target };
}

export function fileAt(g: HostGit, ref: string, file: string): string | null {
  return g(["show", `${ref}:${file}`], { allowFail: true });
}

/** Commits in `to` and not in `from` (nor in any of `also`, such as a merged upstream head). */
export function logSince(g: HostGit, from: string, to: string, also: readonly string[] = []): string {
  return g(["log", "--stat", "--format=%h %s", `${from}..${to}`, ...also.map((r) => `^${r}`)], { allowFail: true }) ?? "";
}
