# ADR 0002: Whether a mounted tool may run without a prompt

Status: accepted.

## Context

The firewall decides `allow`, `ask` or `deny` for each tool call from one policy file whose default
for an unknown tool is `ask`. Spike 3 found no runtime call for giving a tool a risk, and found
that the smallest safe change is an overlay consulted only when the policy has no entry for the
name. An `allow` in this firewall does not skip analysis: the call's content is still classified
and a critical finding still escalates.

Asking on every call of a small mounted utility trains operators to approve without reading.
Allowing by default lets mounted code act without a human in the loop.

## Options considered

| Option | Judge score | Summary |
|---|---|---|
| Allow after approval | 6.5 | Right outcome; the proposed second approval ledger duplicated a store the firewall already has. |
| Always prompt | 5 | Simple and safe, and makes mounting unusable for frequent tools. |

## Decision

A hybrid.

1. **Overlay is stricter-only.** A mounted tool's declared `risk` enters a module-private overlay
   whose type admits `ask` and `deny` only. It applies only where the policy has no entry for the
   name, and is re-checked on each call against the policy's default for unknown tools, so it can
   never be looser than that default. Under the built-in fallback policy the overlay is ignored.
2. **One operator-only escape.** An approval for a single tool, pinned to the module's `sha256`,
   stored in the firewall's existing approvals file as a new approval kind. It reuses that store's
   expiry, listing and revocation. A hit makes the tool behave as a policy `allow`: the classifier
   still runs.
3. **Where it is not offered.** Not in a child session, not under the `strict` or `guarded`
   security levels, not in an unattended run. The agent cannot select it and the learning rule
   cannot create it.
4. **Fail closed.** A hash mismatch, a missing or unreadable entry, or a read error means `ask`.

## Amendments made while implementing

- **Part 1 is built as a clamp, not an overlay table.** The firewall asks the `mounts` bus whether
  a name is mounted. A mounted tool has no policy entry, so it takes the policy's default for
  unknown tools, and where that default is `allow` it is raised to `ask`. The declared risk is
  shown at review and decides nothing (`tests/mount-redteam-smoke.ts`, "risk").
- **Part 2, the operator-only escape, is not built.** Every call of a mounted tool asks. This is
  the conservative fallback: no real mounted module yet shows that the prompts are a burden, and
  the escape adds an approval kind to the firewall's store. It is recorded in `docs/future-work.md`.
  Parts 3 and 4 have nothing to govern until it exists.

## Consequences

- A frequently used mounted tool can run without a prompt after the operator approved those exact
  bytes for that tool.
- The claim is "the operator approved these bytes", not "the code is contained". Approved code can
  still write the approvals file directly (ADR 0001).
- Child sessions never get the allow tier; that is moot while mounted tools do not propagate.
- No second approval ledger exists. The mount ledger records what is mounted; the firewall's store
  records what may run unprompted.

## How to reverse

Remove the approval kind from the firewall's approvals module. Existing entries of that kind are
then unrecognised and every mounted tool returns to `ask`, which is the safe direction.

## Debate record

The judge recommended the hybrid and the final call follows it. The red team's objection that a
per-call prompt shows arguments, not behaviour, applies equally to both options and is recorded as
an accepted risk: neither a prompt nor an approval shows what the code does.
