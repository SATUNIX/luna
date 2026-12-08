# Operator manual

Procedures for the person running Luna. Each step is a command that exists. Explanations are in
the [System description](SYSTEM_DESCRIPTION.md) and the pages linked from Part 5.

`luna` is a command only when the npm package is installed. From a checkout of the kit, run
`node packages/core/luna.ts` in its place. `<agent dir>` is `~/.pi/agent` unless
`PI_CODING_AGENT_DIR` is set.

> **WARNING** marks a risk to the host or data. **CAUTION** marks a risk to the session or the
> configuration. **NOTE** marks information.

## Part 1: The system in brief

1. Luna is one pi package. A profile chooses which of its modules pi loads.
2. Five profiles ship: `balanced` (default), `lite`, `long-horizon`, `engagement`, `self-improving`.
3. The tool firewall decides every tool call: allow, ask or deny. It audits each decision.
4. Your hand edits to the module list live in `<agent dir>/pi-kit/overrides.json` and survive a
   profile switch.
5. A profile switch is all-or-nothing: a failure restores the files it touched.
6. Modules cooperate through declared interfaces (buses). A loadout missing a required provider is
   refused.
7. A mounted module is code the kit did not ship, approved by you byte for byte. It is not
   sandboxed.
8. The agent proposes mounts. Only a person approves them.

Detail: [System description](SYSTEM_DESCRIPTION.md).

## Part 2: Limitations

> **WARNING** A mounted module runs with full host privileges: files, network, processes,
> credentials. You are trusting its author. Nothing contains it.

> **WARNING** The firewall is a guard rail, not a sandbox. In-process code, including every
> module, runs with pi's privileges. For containment run Luna inside an operating-system boundary
> ([Autonomous runs](../autonomy.md)).

1. Mounts add tools only. They add no commands, handlers, skills or prompts.
2. A mounted tool asks you on every call. There is no way to let one run without asking.
3. Approval needs a person. `luna mount` needs a terminal; `/mount approve` needs a session with a
   screen. Otherwise the result is "Nothing was approved."
4. A headless run (`luna exec`) cannot answer an approval card: a call that would ask is denied
   ([Headless](../headless.md)).
5. `/mount remove` and `luna unmount` stop a mount's tools. They do not undo what its code already
   did.
6. A removed mount keeps its tool names registered, refusing to run, until pi restarts.
7. `pylon` (mounts) is experimental. Only the `self-improving` profile loads it.
8. `tool-firewall`, `protected-paths` and `secret-guard` cannot be removed by an override.
   `engagement`, `lite` and `self-improving` omit `secret-guard`; each profile file records why.
9. `luna deps --check <profile>` checks the shipped profile only. It does not apply your
   overrides.
10. Supported: Node 24 or newer (`engines`); pi 1.4.0 or newer (`peerDependencies`). The suite is
    tested at pi 1.4.0. Linux is the tested platform; Windows is install-checked; macOS is untested
    ([Support](../support.md), [Beta status](../beta.md)).

## Part 3: Normal procedures

### 3.1 Install and choose a profile

1. `npm install -g @earendil-works/pi-coding-agent`
2. `pi install git:github.com/SATUNIX/luna@<release tag>`
3. `pi`. First interactive start applies `balanced` and asks for `/reload`.
4. `/reload`.
5. To choose another profile at install time, from a checkout of the kit:
   `node packages/core/install.ts --profile <name> --yes`. Expect `[install] Done.`

> **NOTE** `PI_KIT_AUTO_PROFILE=<name>` picks the first-run profile. `0` leaves the package
> unfiltered ([Installation](../INSTALL.md)).

### 3.2 See what is loaded

1. In pi: `/loadout`. It shows the profile, what it adds, removes and moves against its parent,
   your overrides, and how the live settings differ.
2. In a shell: `luna loadout`. Expect `Loadout: <profile>`.
3. For another profile without switching: `/loadout <name>` or `luna loadout <name>`.
4. For the effective configuration: `/profile status`.

> **NOTE** In a shell, "Loaded now" comes from the install marker. Only a running pi knows its
> live settings.

### 3.3 Switch profile

1. `/profile status`. Note the current profile.
2. `/profile <name>`. Expect `profile: switched to "<name>".`
3. If it fails, go to 4.5.

> **CAUTION** Switching rewrites pi's settings. Your overrides apply on top of the new profile.

### 3.4 Add or remove a module with overrides

1. Open `<agent dir>/pi-kit/overrides.json`.
2. Set `{ "extensions": { "add": ["<id>"], "remove": ["<id>"] } }`. Leave unused lists empty.
3. `/profile <current profile>` to apply it.
4. `/loadout`. The overrides appear under "Your overrides".

Alternative to steps 1 to 3: `/menu`, Profile, Profiles & packages, Extensions page; toggle the
module, then `/profile <current profile>`.

> **CAUTION** An override cannot remove `tool-firewall`, `secret-guard` or `protected-paths`. A
> removal of another module that breaks a bus is applied with a warning, not refused (4.4).

### 3.5 Check a loadout's buses

1. `luna deps --check <profile>`.
2. Expect `<profile>: every required bus has a provider, and no exclusive bus has two`. Exit
   status 1 and a message naming the fix otherwise.
3. For one module: `luna deps <module>`. For every bus: `luna deps`.

### 3.6 Mount a module

Detail: [Mounted modules](../mounts.md).

1. Confirm `pylon` is in the loadout: `/loadout` (it is in `self-improving`; otherwise add it, 3.4).
2. `luna mount <path>`. The file is shown whole, with the warning and its declared tools.
3. Read the code.
4. Type the module's name to approve. Anything else refuses. Expect `Approved <id> <version>
   (sha256 ...)`.
5. Start a session, or restart pi. Expect `pylon: loaded "<id>" <version> (N tool(s)).`
6. List: `luna mounts`, or `/mount list` in pi. Expect `approved` against the id.
7. Unmount: `luna unmount <id>`, or `/mount remove <id>`. Expect `Removed "<id>".`
8. Promote into a checkout of the kit: `luna promote <id>`. It writes
   `packages/extensions/src/<id>/` and never overwrites.

> **WARNING** Step 4 is the trust decision. It cannot be undone for code that has run.

> **CAUTION** After you edit a mounted file, it loads nothing until you run step 2 again. The
> second review shows only the changed lines.

### 3.7 Review a module the agent proposed

1. `/mount list`. A proposal reads `proposed by the agent, waiting for your review`.
2. `/mount approve <name>`. The code is shown and a confirm dialog opens.
3. Read the whole file.
4. Confirm only if you accept the code. Expect `pylon: loaded "<name>" ...`.
5. To refuse: answer no. Expect `mount: not approved. Nothing was changed.`
6. To discard a proposal, delete the file under `<agent dir>/pi-kit/mount-staging/`.

> **WARNING** The agent cannot approve its own proposal. If an approval card for `luna mount`
> or a write to the ledger appears from the agent, deny it.

### 3.8 Update the kit

1. `/update status`. It lists installed and available versions for pi, Luna and linked packages.
2. `/update`. Choose what to update. Every update asks for confirmation.
3. After a pi update, restart pi. Other updates reload in place.
4. To return to the state before the last update: `/update undo`.

Detail: [Updates](../updates.md).

## Part 4: Emergency procedures

### 4.1 A mount reports its file changed, or "is not loaded"

Indications:

- `luna mounts` or `/mount list` shows `not loaded: <path> has changed since you approved it;
  review and approve the new version`.
- Or `not loaded: its file <path> is gone; mount it again from where it now is, or unmount it`.
- At session start: `pylon: "<id>" is not loaded: ...`.
- Or `another version of it was loaded in this pi process; restart pi to load the approved one`.
- Or `the tool name <name> is already taken; nothing of this mount was registered`.

Immediate actions:

1. Do not approve the file until you have read it.
2. `luna mount <path>`. Read the changed lines.
3. If you did not make the change, go to 4.3.
4. If the file is gone and not wanted: `luna unmount <id>`.
5. If the message says another version was loaded, restart pi.

Subsequent actions:

1. Find who changed the file.
2. Check the declared tools in the review. A name taken by pi or by another module needs a
   different tool name in the file, then step 2.

### 4.2 The mount ledger is refused

Indications:

- `<agent dir>/pi-kit/mounts.json is not JSON; no mount is loaded`.
- `... holds a record that is not a mount; no mount is loaded`.
- `... is not a version 1 mount ledger; no mount is loaded`.
- `... the record "<id>" does not match its own bytes; no mount is loaded`.
- At session start: `pylon: <one of the above>`.

Immediate actions:

1. Accept that no mount loads. This is the safe state.
2. Do not edit the ledger.
3. Move it aside: `mv <agent dir>/pi-kit/mounts.json <agent dir>/pi-kit/mounts.json.refused`.

> **CAUTION** `luna unmount` and `/mount remove` cannot repair a refused ledger. They fail with
> the ledger's message (`luna unmount` ends with an error trace). Moving the file is the only way back to a working state, and it discards every
> approval.

Subsequent actions:

1. Treat a hash mismatch as tampering. Go to 4.3 before you re-approve anything.
2. Re-approve each mount you still want, one by one (3.6). Read each file again.

### 4.3 You suspect a mounted module is malicious

Indications: a mounted tool does something its description does not say; the audit log shows calls
you did not expect; a file you did not change differs from its approval.

Immediate actions:

1. Deny any approval card for the mounted tool.
2. `luna unmount <id>` in another terminal, or `/mount remove <id>`. Its tools refuse from the
   next call. Expect `Removed "<id>".`
3. Press Escape in pi to cancel the turn.
4. Close pi.

> **WARNING** Step 2 stops the tools. Code that already ran had full host privileges. Assume the
> credentials, files and network that pi could reach were exposed.

Subsequent actions:

1. Copy the evidence before you change anything: the firewall audit log (`.pi/tool-firewall-audit.jsonl`
   by default) and the tool capture ([Incident response](../incident-response.md)).
2. Rotate every credential reachable from the pi process, first ([Incident response](../incident-response.md)).
3. Check `<agent dir>/pi-kit/mounts.json` and `<agent dir>/pi-kit/mount-staging/` for records you did
   not approve. A mount can write any file you can.
4. Check shell start-up files, git hooks and scheduled jobs for changes.
5. Delete the mounted source file.

### 4.4 Install or profile switch refused: a bus has no provider, or has two

Indications:

- From the installer, for a profile (including one of your own) that breaks it by itself:
  `[install] FAIL: profile <name>: <modules> require bus "<bus>", which nothing in the loadout
  provides; add <provider> to the loadout, or remove <modules>`.
- Or `bus "<bus>" takes one provider but <a> and <b> are both loaded; remove all but one of them
  from the loadout`.
- Followed by `[install] Rolled back <n> configuration file(s); nothing was changed.`
- In pi, `/profile` reports `profile: switch to "<name>" FAILED at install: installer exited 1`.
- Your overrides or `--only` cause it: `[install] WARN: ...` with the same text. The install goes
  ahead.

Immediate actions:

1. Read the message. It names the modules and the fix.
2. `/profile status`. Confirm the previous profile is in force.
3. For a refusal: edit your profile or overrides as the message says, then repeat 3.3.
4. For a warning: either add the named provider back (3.4) or accept that the named modules
   will fail.

Subsequent actions:

1. `luna deps <module>` for each named module.
2. `luna deps --check <profile>` for the unmodified profile.

### 4.5 A profile switch fails part-way

Indications, from `/profile <name>`:

- `profile: switch to "<name>" FAILED at <stage>: <detail>. Nothing was changed: <n> configuration
  file(s) were restored byte-for-byte and the previous profile stays in force.`
- Stages are `install`, `verify` and `reload`.
- Or `... but these package operations had already run and were NOT rolled back: ...`.
- Or `... the rollback was INCOMPLETE - ... The original bytes were saved in <directory>. Restore
  those files by hand before continuing.`

Immediate actions:

1. Read the stage and detail.
2. For `Nothing was changed`: no further action. Run `/profile status` to confirm.
3. For `NOT rolled back`: run `pi list`. It shows what is registered.
4. For `INCOMPLETE`: do not switch again. Copy each file from the named directory back to its place
   under `<agent dir>` by hand. Then `/profile status`.
5. If a reload failed, run `/reload`.

Subsequent actions:

1. Repeat the switch once the cause is fixed.
2. If the cause is a bus problem, go to 4.4.

### 4.6 The firewall denies every call: its policy failed to load

Indications:

- On standard error: `tool-firewall: invalid policy; fail-closed (deny all): ...`.
- In pi: `tool-firewall: WARNING — <n> invalid policy item(s); fail-closed (deny all) active: ...`.
- Each refusal says `the firewall policy is invalid; every call is denied until it is repaired
  (see /firewall status)`.

Immediate actions:

1. Do not look for a way around it. Denial is the intended state.
2. `/firewall status`. The policy label reads `fail-closed (deny all)`.
3. If `PI_KIT_FIREWALL_POLICY` is set, check the file it names, or unset it and restart pi.
4. Otherwise restore the kit's policy file: in a checkout,
   `git checkout packages/extensions/src/tool-firewall/default-policy.json`; in a pi-managed copy,
   update or reinstall the kit (3.8).
5. `/firewall reload`. Expect `tool-firewall: reloaded policy (<path>)`.

Subsequent actions:

1. Find who changed the policy file. The agent cannot write it.
2. In a checkout, `npm run verify` shows whether the shipped policy and its mirror match the
   manifests (4.7).

### 4.7 `npm run verify` reports generated artefacts are stale

Indications:

- `FAIL: <file> differs from what the manifests generate: it is generated, never hand-edited (run
  npm run catalog)`.
- Or `FAIL: docs/<page> is stale — run 'npm run catalog'`.
- Or `FAIL: <copy> differs from packages/core/shared/<file> (run npm run gen:shared)`.
- Or `THIRD_PARTY_NOTICES.md is stale — run 'node packages/core/gen-notices.ts'`.
- Last line: `[verify] FAILED with <n> error(s)`.

Immediate actions:

1. Do not edit the named file.
2. `npm run catalog`.
3. `node packages/core/gen-notices.ts` if the notices were named.
4. `npm run verify`. Expect `[verify] All checks passed.`

Subsequent actions:

1. `git diff` on the generated files. If the diff is not what your change implies, find why before
   you commit.
2. Commit the generated files with the manifest change that caused them.

### 4.8 The agent is doing something you want stopped at once

Indications: the agent is mid-turn on an action you did not intend.

Immediate actions:

1. Press Escape. pi cancels and aborts the turn (`app.interrupt`; pi's keybindings are
   configurable).
2. Deny any open approval card.
3. If workflows or background child sessions are running: `/workflows stop all`.
4. If it does not stop: press Ctrl+C twice (the first clears the editor, the second exits pi), or
   close the terminal.

Subsequent actions:

1. `/firewall list`, then `/firewall revoke all` to withdraw every remembered approval. Takes
   effect on the next call.
2. Review the firewall audit log and the trace ledger ([Incident response](../incident-response.md)).
3. If a mount was involved, go to 4.3.

> **CAUTION** Escape ends the turn. It does not undo what completed tool calls did. Where
> `git-checkpoint` is loaded it records snapshots you can return to ([Profiles](../profiles.md)).

### 4.9 A deprecated command or tool name warning appears

Indications:

- `engagement-governance: /engagement:<name> is deprecated; use /engagement-<name>`.
- In a tool result: `Note: <old name> is deprecated; call <new name> instead.` For example
  `memory_store` becomes `local_memory_store`.

Immediate actions:

1. Nothing stops working. The old name runs the same code.
2. Use the new name from now on.

Subsequent actions:

1. Change scripts, prompts and notes that use the old name.
2. Treat the alias as temporary: the old name is documented as one that will be removed.

## Part 5: Reference

| Command | Where | Purpose |
|---|---|---|
| `luna [pi args]` | shell | Start pi, applying your overrides |
| `luna --bare` | shell | Start pi with no Luna modules, skills, prompts or themes |
| `luna exec <prompt>` | shell | One headless run ([Headless](../headless.md)) |
| `luna loadout [profile]` | shell | What a profile loads and what it inherits |
| `luna deps [module]` | shell | A module's buses, or every bus |
| `luna deps --check <profile>` | shell | Whether a shipped profile's buses are complete |
| `luna mount <path>` | shell | Review a file and approve its bytes |
| `luna mounts` | shell | Approved mounts and proposals |
| `luna unmount <id>` | shell | Remove a mount |
| `luna promote <id>` | shell | Write an approved mount as a module in a kit checkout |
| `node packages/core/install.ts --profile <name> --yes` | checkout | Install and apply a profile |
| `/loadout [profile]` | pi | The loadout screen |
| `/profile [status\|list\|<name>]` | pi | Show or switch profile |
| `/menu` | pi | Control centre, including the Extensions page |
| `/mount [list]` | pi | Mounts and proposals, with load failures |
| `/mount approve <id or path>` | pi | Review and approve a mount |
| `/mount remove <id>` | pi | Remove a mount |
| `/update [status\|undo]` | pi | Check or apply updates, or undo the last one |
| `/firewall [status\|list\|revoke ...\|reload]` | pi | Inspect the policy and remembered approvals |
| `/workflows stop <run-id\|all>` | pi | Stop workflow runs |
| `npm run verify` | checkout | The static gate |
| `npm run catalog` | checkout | Regenerate generated artefacts |
| `npm run check:all` | checkout | Every check CI runs |

Detail pages: [Mounted modules](../mounts.md), [Profiles](../profiles.md),
[Installation](../INSTALL.md), [Updates](../updates.md), [Security model](../security.md),
[Incident response](../incident-response.md), [Troubleshooting](../troubleshooting.md),
[Headless](../headless.md), [Workflows](../workflows.md), [Support](../support.md),
[Interface control documents](icd/index.md).
