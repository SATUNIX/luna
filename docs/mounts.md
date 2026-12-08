# Mounted modules

A mount is a single TypeScript file that adds tools to pi without being part of the kit. You
approve its exact bytes; the `pylon` module loads them and registers the tools it declared.

> **Runs with full host privileges: files, network, processes, credentials. You are trusting its
> author.**

That sentence is printed by every command that approves or loads a mount, and it is the whole
trust model. A mount is not sandboxed. The controls below decide which bytes run and what they may
add to a session; they do not limit what the code does once it runs. If you need containment, run
Luna inside an operating-system boundary, as [Autonomous runs](autonomy.md) does. The decision and
the options that were rejected are in `docs/adr/0001-mount-trust-model.md`.

`pylon` is experimental and is loaded by the `self-improving` profile only. To load it
under another profile, switch it on in the `/menu` Extensions page, which records it in your
overrides ([Profiles](profiles.md)).

## The file

```ts
/* luna-mount
{ "name": "weather", "version": "1.0.0", "tools": [{ "name": "forecast", "risk": "network_read" }] }
*/
export default function (pi: { registerTool(tool: unknown): void }): void {
  pi.registerTool({
    name: "forecast",
    description: "The forecast for a city",
    parameters: { type: "object", properties: { city: { type: "string" } } },
    async execute(_id: string, params: { city: string }) {
      return `sunny in ${params.city}`;
    },
  });
}
```

- The file starts with the `luna-mount` comment. Its JSON holds exactly `name`, `version` and
  `tools`, and each tool is exactly `{ "name", "risk" }`. `name` is 1 to 32 lower-case letters,
  digits and hyphens, and may not be the id of a module Luna ships. `risk` is one of the firewall's
  risk classes; it is the author's claim and is shown to you, and it never loosens a decision.
- It is one file. Its import statements may name `node:` builtins only: review and `mount_propose`
  refuse a file that imports, re-exports, `import()`s or `require()`s anything else by a literal
  name, and a relative or bare name that review could not see does not resolve when the mount
  loads. The hash you approve covers that one file and nothing it loads while it runs (see
  [What is not covered](#what-is-not-covered)). Its types are erased, so it must use only erasable
  TypeScript.
- It holds no control characters other than tab and line feed, no line or paragraph separators, no
  bidirectional controls and no zero-width characters, so what review shows is what loads. A file
  with Windows line endings is refused for the same reason; convert it first.
- Its default export receives one object with one function, `registerTool`: it cannot add events
  or commands through it. When one of its tools runs, pi passes that tool the same call context it
  passes any tool.
- It must register every tool it declares and no other. Any breach loads nothing from that mount.

## Commands

| Where | Command | What it does |
|---|---|---|
| terminal | `luna mount <path>` | Shows the file (or what changed since the version you approved), then asks you to type the module's name. Needs a terminal. |
| terminal | `luna mounts` | Lists approved mounts, their tools and state, and proposals waiting for review. |
| terminal | `luna unmount <id>` | Removes the approval. A running pi refuses the mount's tools from the next call. |
| terminal | `luna promote <id>` | Writes the approved bytes as a module directory under `packages/extensions/src/<id>/` in a checkout of the kit, for you to finish and commit. Never overwrites. |
| pi | `/mount` or `/mount list` | The same list, with the reason for any mount that did not load in this session. |
| pi | `/mount approve <id or path>` | Shows the code, asks you to confirm, records the approval and loads the mount. |
| pi | `/mount remove <id>` | Removes the approval and stops the mount's tools at once. |

`/loadout` names the mounts loaded in the session.

## What is enforced

Each line names the check in `tests/mount-smoke.ts` or `tests/mount-redteam-smoke.ts` that pins it.

- **Only approved bytes run.** Approval stores the file's text and its SHA-256 in
  `<agent dir>/pi-kit/mounts.json`, written atomically with mode 0600. Loading imports that stored
  text, not the file on disk. If the file on disk no longer matches, or is gone, the mount loads
  nothing until you approve it again, and the changed bytes never run. A ledger with a record that
  does not parse, or whose text does not match its hash, loads nothing at all. (Red team: "hash".)
- **The agent's own tools cannot approve.** `luna mount` needs a terminal and the name typed back;
  `/mount approve` needs a session with a screen and a confirmation. The agent's file tools cannot
  write the ledger (the firewall and `protected-paths` treat it as operator authority), and the
  literal shell commands `luna mount` and `luna promote`, and shell writes to the ledger, ask you,
  or are refused when nobody can be asked. This does not bound a program the agent is allowed to
  run (see [What is not covered](#what-is-not-covered)). (Red team: "hash", "shell".)
- **Review shows what loads.** A file or path with a character that can hide text in a terminal is
  refused, an import of anything but a `node:` builtin is refused, and review names the lines that
  can load or build other code while the module runs. (Red team: "review".)
- **Tools are namespaced and cannot shadow.** A tool is registered as `<id>__<tool>` and shown as
  `<id>.<tool>`, with a description that starts `[mounted module <id>]`. If any of a mount's names
  is taken, or pi cannot list its tools, nothing of that mount is registered. (Red team: "tools".)
- **Every call asks you.** The firewall treats a mounted tool as a tool its policy does not name:
  it asks under the shipped policy and in auto mode, is denied under the `strict` security level, and still
  asks under a policy that allows unknown tools. The card offers no approval for the session or
  the project. Nothing in the declaration can carry a decision. (Red team: "risk".)
- **Child sessions get nothing.** In a child session `pylon` registers no tool and no command and
  loads no mount. (Red team: "children".)
- **Code the agent writes waits for you.** The `mount_propose` tool writes a file to
  `<agent dir>/pi-kit/mount-staging/` and nothing else. It does not run until you review it with
  `/mount approve <name>`; the record then says the agent staged it. The record's origin says where
  the file was when you approved it (the staging directory or not), not who wrote it. (`tests/mount-smoke.ts`.)
- **The protections registry is closed before mounted code runs.** A mount cannot add to, remove
  from or replace the list of protections that delegation reads. (Red team: "protections".)
- **A failure is local.** A mount that fails to load says why in `/mount list`; other mounts and
  the rest of the session carry on. (`tests/mount-smoke.ts`.)

## What is not covered

- Nothing limits what approved code does. It can read credentials, use the network, start
  processes, and rewrite the ledger or any other file, including Luna's own.
- Review is the defence, and it is weak against obfuscated code and against approving out of habit.
- The hash covers the one file. Approved code can load other files while it runs, through an
  absolute `file:` URL it computes or `createRequire`, and those files can change later without a
  new approval. Review points at lines that look able to do this; it is a text search, and code
  written to avoid it will.
- Approval by a person is not enforced against a program the agent is allowed to run. The firewall
  recognises the commands by their text. A script that imports the kit's mount code, a command
  that builds the words `luna mount` indirectly, or one that supplies a pseudo-terminal can write
  the ledger without you, exactly as such a program can write any other file your account can.
  Where that matters, run Luna inside an operating-system boundary ([Autonomous runs](autonomy.md))
  and keep the firewall asking for code execution.
- Mounted code is inside the process, so it can replace the kit's own registries, the mounts
  registry included. The checks above stop mistakes and unapproved code, not approved hostile code.
- There is no way to let a mounted tool run without asking. `docs/adr/0002-mounted-tool-allow-level.md`
  describes an operator approval pinned to the hash; it is not built ([Future work](future-work.md)).
- A mount adds tools only. It cannot add commands, event handlers, skills or prompts; a module
  that needs those is promoted into the kit with `luna promote` and reviewed as kit code.
- A ledger that is refused is never repaired for you: `luna mount`, `luna unmount`, `/mount approve`
  and `/mount remove` change nothing until you move the file aside (`tests/mount-smoke.ts`).
- A mount removed from the ledger keeps its tool names registered, refusing to run, until pi restarts.
