# autonomy-run

`/autonomy` starts and manages autonomous runs from inside pi. It is a thin operator interface over
the `packages/autonomy` CLI (`pi-autonomy`): it runs that CLI as a child process and speaks its
`--json` protocol, so everything it can do, you can also do from a shell.

```
/autonomy templates                              what kinds of run exist
/autonomy init implement --spec "..." --check unit="npm test"    write run.json
/autonomy plan run.json                          validate it; show the boundary and its digest
/autonomy start run.json                         show the boundary, confirm, then start in the background
/autonomy status [run]                           one run, or all of them
/autonomy pause|cancel <run>                     stop the worker; the work is kept
/autonomy resume <run> [answer | --approve | --deny]
/autonomy steer <run> <message>
/autonomy promote <run>                          approval-gated promotion of the result
/autonomy export <run> [dir]                     results, evidence, usage, decisions, the work
/autonomy inbox [run] [--file <path>] [--answer <card> --value <text>]   owner cards, or waiting runs
/autonomy reconfigure <run> --effort E4 ...      the only way effort or budgets change for a run
/autonomy watch [on|off]                         the live run widget: check it now, or turn it off
```

While a run is active or blocked, a widget above the editor lists the runs (cycle, phase, spend
against budget, last-event age) and, for each blocked run with a question, what it waits on and the
question to answer (`blocked: <run> (waiting on provider: <question>)`, at most three, the rest
counted). It is refreshed every 2 seconds while a run can change on its own and every 30 seconds while
blocked runs remain and none is moving (so an answer given outside this session clears the line). It
hides when no run is active and none is blocked (docs/autonomy.md, "From inside pi";
`tests/autonomy-command-smoke.ts`).

For a run with generations (Memento mode), `/autonomy status <run>` also shows generation n/N, the
last rotation reason and the latest notebook (redacted), and sets the footer status line to
`memento <run>: gen n/N, <status>; last rotation: ...`. `/autonomy status` with no run sets a
one-line fleet footer instead: `autonomy: 3 runs — 1 running, 1 blocked, 1 succeeded; blocked:
<run> (<question>)`, or clears it when there are no runs. The question is worker-written, so it
is collapsed to one visible line and truncated; the footer is also cleared when a run's status
is unusable. The line changes only when you run that command (docs/autonomy.md, "Generations";
`tests/autonomy-command-smoke.ts`).

## Why it is a command and not a tool

A run spends money and acts without approval prompts inside its container boundary. Only a person
may decide that, so the extension registers **no tool**: the model cannot start, authorise, steer,
promote or reconfigure a run. Every decision that matters is confirmed on screen:

- `start` shows the resolved boundary (what the worker may write, reach and spend, whether it runs
  unattended, what may leave the run) with its digest, and asks. Confirming records an authorisation
  bound to that digest in the contract file, then starts the run. Changing anything security-relevant
  changes the digest and invalidates the authorisation.
- Without a screen (`pi -p`, RPC without UI), `start` refuses unless the contract already carries an
  authorisation for exactly this boundary, made earlier at a terminal with
  `pi-autonomy plan --config run.json --authorise`.
- `cancel`, `promote`, `reconfigure` and `resume --approve` ask first. `promote` and `reconfigure`
  show the CLI's own description of what would change.

## Requirements

A container engine (Podman or Docker) for the runs, the image built with
`packages/autonomy/build-image.sh`, and a model provider key for the relay. The command itself needs
none of them for `templates`, `init` and `plan`. Details: `docs/autonomy.md`.

`PI_AUTONOMY_CLI` overrides the CLI path (tests); `PI_AUTONOMY_HOME` is the CLI's state directory
(default `~/.local/state/pi-autonomy`).

A git install of Luna includes `packages/autonomy`; the npm package deliberately does not ship the
runner (`packages/core/pack-check.ts` forbids it), so under npm delivery `/autonomy` says the CLI is
not installed.

Ships in the `long-horizon` profile only.

<!-- generated:interface -->
## Interface

Generated from `extension.json` by `npm run catalog`; edit the manifest, not this table. The buses are
described in `docs/system/icd/`.

| | |
|---|---|
| Status | beta |
| Category | workflow |
| Tools | none |
| Commands | `/autonomy` |
| Hooks | `session_start`, `session_shutdown` |
| Provides | none |
| Consumes | none |
| Protection | none |
| Environment | `PI_KIT_NODE`, `PI_AUTONOMY_CLI`, `PI_AUTONOMY_HOME`, `PI_AUTONOMY_GATE_SLOTS` |
| Tests | `tests/autonomy-command-smoke.ts` |
<!-- /generated:interface -->
