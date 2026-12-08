# Bus: unattended

## Purpose

The unattended bus tells other modules whether the tool firewall has entered unattended mode, which
the firewall decides from a supervisor's contract and not from a setting a session could change.
Consumers show it; they do not enter or leave the mode. The row is key `pi-kit.unattended`, carrier
`global`, cardinality `exclusive`, `allowOpen` false.

## Parties

The live list comes from `node packages/core/luna.ts deps unattended` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider | `tool-firewall` | |
| Consumer | `control-center`, `custom-footer` | `?hide` |

## What crosses the interface

A frozen object from `packages/extensions/src/tool-firewall/unattended.ts` (`UnattendedPublic`),
republished whenever the firewall's state changes, including when it latches the mode off.

```ts
{ active: boolean; boundary: string | null; autoApprove: boolean; label: string }
```

`autoApprove` is true only while `active` is true. The label for a requested-but-refused mode is
"UNATTENDED requested but NOT active (fail closed: normal rules apply)".

## Cardinality and absence

One provider. Absent means the firewall is not loaded, so nothing enforces the mode.

| Consumer | When the bus is absent |
|---|---|
| `control-center`, `custom-footer` | When `PI_KIT_UNATTENDED=1` is set they show "requested, not enforced" (a misconfiguration, never protection); otherwise they show nothing. |

## Versioning

Exact equality of the integer in `bus:unattended@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

A consumer treats the value as active only when `active === true`. A value that is not an object is
read as absent. The provider fails closed: an unreadable or invalid contract leaves the mode off
and publishes `active: false`. A second provider is refused by `loadoutProblems`.

## Checks

- `tests/firewall-unattended-smoke.ts`: the mode and what it publishes.
- `tests/status-bar-smoke.ts`: the footer reads the registry, and the env-alone case is a
  misconfiguration.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

The bus is a report. The boundary itself (the container, the contract file) is described in
`docs/autonomy.md`; this value proves nothing about it to a reader in the same process.
