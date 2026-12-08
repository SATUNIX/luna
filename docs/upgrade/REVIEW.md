# Independent review of the modularity upgrade

Two reviewers who had taken no part in the work read the branch against `main`: one for
architecture (the ten design principles and the hard constraints), one for security (the mount
trust model and the protection lists). Each finding was then given to a separate checker whose
brief was to refute it against the code. This page records what survived, what was done about it
and what was left.

No finding was rated above medium after checking. Eighteen findings were raised: eight were
confirmed, nine were confirmed in part and one was refuted.

## Security

### Found sound

- No field, name or sentence implies that a mount is contained. The full-privilege warning is on
  every surface that shows a mount.
- Ledger integrity: the stored text is re-hashed and its declaration re-parsed on every read, one
  bad record refuses the whole ledger, and the stored text is what loads. The agent's file tools
  and shell redirections cannot write the ledger.
- The bytes reviewed are the bytes recorded: the file is read once between review and approval.
- Tool names: `<id>__<tool>` splits one way only, clashes are checked before anything registers,
  and a mount registers nothing when pi cannot list its tools.
- Child sessions: `pylon` returns before registering anything in a child, every launcher marks its
  children, and `pylon` is in no protection list.
- The firewall never reads the risk a mount declares.
- The generated protection lists equal the lists on `main`; the only change to protected modules
  in shipped profiles is `pylon` added to `self-improving`.
- Every bus key the accessor replaced resolves to the same string as before.

### Findings

| Finding | Verdict | Severity | Outcome |
|---|---|---|---|
| The review text, the documents and ADR 0001 said a mount "can import `node:` builtins only". It can import an absolute `file:` URL and use `createRequire`, so the hash did not cover all the code that could run. | confirmed | medium | Fixed in part, and the claim withdrawn. Review and `mount_propose` now refuse any import, re-export, `import()` or `require()` that names something other than a `node:` builtin, and review names the lines that can load or build code at run time. Code that computes its specifier still gets through; `docs/mounts.md` says so under "What is not covered". Pinned by the red-team check "review". |
| Review printed the source raw, so terminal escapes, carriage returns, line separators and bidirectional controls could hide code from the reader. | confirmed | medium | Fixed. A file or path holding such a character is refused at review and at proposal. Red team: "review". |
| The agent can approve its own mount by running a program: importing the kit's mount code with an injected answer, wrapping `luna mount` in a pseudo-terminal, or spelling the command indirectly. | confirmed in part | medium | Not fixed; the claim is corrected. This is one case of an existing limit: a program the agent is allowed to run can write any file the account can. Removing the test seam would change nothing, because the function that records an approval has to be exported for `/mount approve`. `docs/mounts.md` and ADR 0001 now state what holds (the agent's own tools and the literal commands) and what does not, and the red-team check is retitled to match. |
| The approval card for a mounted tool offered "Allow for this session", against "every call asks". | confirmed | low | Fixed. The card for a mounted tool offers one call only. Red team: "risk". |
| The mounts registry can be replaced by in-process code, which would make the firewall treat a mounted tool as an ordinary unknown tool. | confirmed in part | low | Accepted. Only code already running in the process can do this, and such code can equally replace the methods the registry calls. ADR 0001 says a mount can do it and why that is not defended. |
| A record's origin "operator" was presented as authorship, and the documents said a mount "gets no session" although its tools receive pi's call context. | confirmed in part | low | Fixed. The labels and documents now say where the file was, not who wrote it, and describe what a tool receives. |
| The protections seal is cosmetic. | refuted | none | No change. |

The reviewer also noted that comparing two very long versions of a mount could exhaust memory. The
comparison now falls back to showing every new line past a fixed size (red team: "review").

### Not reviewed

- `npm run verify` was not run by this reviewer.
- The `luna loadout` and `luna deps` commands and the command aliases were skimmed, not tested
  for injection or traversal.
- Whether a user profile can be built that drops a locked module by `extends` and `remove`.
- How pi's own screen renders control characters in `/mount approve`. The display finding was
  shown for `luna mount`; the fix refuses the file before either surface shows it.
- Whether a real auto-mode judge would allow the indirect spellings of `luna mount`.

## Architecture

### Found sound

- The one-way flow holds for the firewall policy, its mirror, the protection lists and the flat
  profiles, and `verify` reports drift in each.
- The accepted golden-profile differences each match a real change with an accurate reason, and
  installed extension paths are unchanged.
- Backward compatibility: module ids and layout are unchanged, and renamed commands and tools keep
  aliases that warn once.
- Graceful degradation was read in the code of nine consumers and matches what they declare, with
  the one exception below.
- A conformance exemption can excuse only a declared name that is not registered, and an unused
  exemption fails the run.
- The run-time detector really runs under the conformance suite.
- The counts and rules the system description states were checked against the tree.

### Findings

| Finding | Verdict | Severity | Outcome |
|---|---|---|---|
| The system description said nothing a generator writes is read back as a source. Generation has two ordered stages and three kinds of part-generated file. | confirmed | low | Fixed in `docs/system/SYSTEM_DESCRIPTION.md`. |
| ADR 0001 said the undeclared-access detector reports a mount that reaches a registry. It reads shipped module source only. | confirmed | low | Fixed in ADR 0001. |
| No check tells `?hide` from `?refuse` from `?open`, and ADR 0003 said the conformance suite covered absence. `delegation-guard` declares `?refuse` for the effort bus while a mandatory launch proceeds unbudgeted. | confirmed | low | ADR 0003 corrected. The `delegation-guard` exception was already stated in the effort bus document. A central check of absence behaviour is deferred ([Future work](../future-work.md)). |
| The risk vocabulary was written twice, in the mount code and the manifest schema, with no check. | confirmed | low | Fixed: `tests/mount-smoke.ts` fails if they differ. |
| The `controls` bus has one party. | confirmed | low | Deferred. It is an extension point that existed before the upgrade; removing it is a behaviour change to `control-center` and is listed in future work. |
| The conformance suite compares registrations for the parent run only, loads no profile as a child, dispatches only `session_start`, and the source detector skips file-carrier buses. | confirmed in part | low | Deferred; no shipped module is affected. Listed in future work. |
| Four hand-kept lists name delegation tools. | confirmed in part | low | Deferred. The checker found the lists are deliberately different subsets and one is pinned by a test; deriving them from the manifest `risk` needs a kind (mandatory or discretionary) the manifest does not carry. Listed in future work. |
| Shipped profiles and user profiles use different inheritance grammars. | confirmed in part | low | Deferred. ADR 0008 chose to leave the user format alone for compatibility. |
| Bus payload types are restated by each consumer with a cast. | confirmed in part | low | Deferred; already recorded in ADR 0003 as a consequence. |
| ADR 0001 did not record why MCP or a pi package was not used as the mount format. | confirmed in part | low | Fixed in ADR 0001. |
| The work log held a machine path, the upgrade pages are process records inside `docs/`, and the one-off manifest migrations have no test. | confirmed in part | low | The path is removed. The upgrade pages are the deliverables the brief asked for and stay out of the site navigation. The migrations rewrite manifests in the repository tree, not operator configuration; the reviewer found no operator-facing format change that needed one, and the golden profile test pins that installed paths are unchanged. |

### Not reviewed

- The operator manual's procedures beyond its command table, and `docs/mounts.md` in detail (the
  security reviewer read it).
- The metric claims and the correctness of the A/B kit.
- The installer's transaction and rollback paths.
- The interface documents other than those for the effort, delegation and controls buses and MCP.
