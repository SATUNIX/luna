# <interface name>

Copy this file to start an interface control document (ICD). An ICD states, for one interface,
exactly what crosses it, who is on each side, and what happens when a side is missing or wrong.
It describes what the code does, not what it should do. Delete this paragraph and the angle
brackets when you copy it.

## Purpose

Two or three sentences: what the interface lets one party do for another, and why it is an
interface and not an import.

## Parties

Who provides and who consumes. For a bus, say that the live list comes from
`node packages/core/luna.ts deps <module>` and the module manifests, then name the parties as they
are today. For any other interface, name the files or processes on each side.

## What crosses the interface

The data shape, as a TypeScript type or a JSON example in a fenced block. Data, not behaviour: a
function's signature is data here, what it does is not.

## Cardinality and absence

How many providers are allowed, and what each consumer does when no provider is loaded. For a bus
the consumer's suffix (`?refuse`, `?hide`, `?open`, or none for required) is the answer; name what
the code does under it.

## Versioning

How a breaking change is made, and what refuses a mismatch.

## Failure behaviour

What happens on a value of the wrong shape, a provider that throws, and a second provider.

## Checks

The test files and verify checks that pin the statements above, by real path. A statement that no
check pins says so.

## Not covered

What this interface does not promise.
