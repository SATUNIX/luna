# Bus: input-owner

## Purpose

The input-owner bus says which full-screen overlay currently holds the keyboard, so a prompt raised
by an agent waits for the overlay to close instead of stealing focus from it. The row is key
`pi-kit.input-owner`, carrier `global`, cardinality `multi`, `allowOpen` true. The summary in the
row says an absent bus reads as: input is free.

## Parties

The live list comes from `node packages/core/luna.ts deps input-owner` and the manifests. Today:

| Role | Module | Suffix |
|---|---|---|
| Provider (holds input while an overlay is open) | `control-center`, `human-console`, `subagent` | |
| Consumer (waits with `showWhenFree` before prompting) | `conductor`, `effort`, `engagement-governance`, `tool-firewall` | `?open` |

Every module carries its own generated copy of `packages/core/shared/input-owner.ts`; the copies
share one registry through the key.

## What crosses the interface

```ts
interface InputOwner {
  holdInput(label: string): () => void;                              // idempotent release
  inputHeld(): string | undefined;                                   // label of the most recent hold
  whenInputFree(signal?: AbortSignal): Promise<"free" | "aborted">;
}
```

The exported helpers wrap it: `withInputHold(label, body)`, `releaseInputHolds()` (called on
`session_shutdown`), `whenInputFree(signal, timeoutMs)` returning `"free" | "aborted" | "timeout"`,
and `showWhenFree(show, options)`, which gives a card the time left of one shared deadline
(default `PI_KIT_HUMAN_CONSOLE_TIMEOUT_MS`, 900000 ms).

## Cardinality and absence

`multi`: any number of providers hold input; input is free only when every hold is released. There
is no absent case in the code: the first copy to call `holdInput`, `inputHeld` or `whenInputFree`
creates the registry, and a registry with no holds answers "free". `?open` on the consumers is
therefore the declared reading of the same fact: with no provider loaded they proceed at once.

## Versioning

Exact equality of the integer in `bus:input-owner@1`. A breaking change adds a row at the next
integer.

## Failure behaviour

The shape is checked on every call (`isOwner`): a stale or foreign value on the key is replaced by
a fresh registry, so a mismatched copy degrades to "input is free" and does not break the caller.
A wait that outlasts its timeout returns `"timeout"`, and the card then fails closed (the firewall,
console and engagement prompts refuse). A hold left by an overlay that reload removed would
persist, which is why holders call `releaseInputHolds` on `session_shutdown`.

## Checks

- `tests/firewall-overlay-queue-smoke.ts`: a card waits for an overlay.
- `tests/conductor-recursion-smoke.ts`, `tests/governance-smoke.ts`: waiters in use.
- `tests/bus-contract-smoke.ts` and `packages/core/verify.ts`: declarations and loadouts.

## Not covered

The registry reports overlays that cooperate by calling `holdInput`. An overlay that does not is
not seen. Nothing here stops a prompt that ignores `showWhenFree`.
