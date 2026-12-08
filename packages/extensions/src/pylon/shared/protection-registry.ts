// GENERATED from packages/core/shared/protection-registry.ts by packages/core/gen-shared.ts. Do not edit this copy:
// change the source and run `npm run gen:shared` (`npm run verify` fails when a copy differs).
/**
 * The protections registry: the names of the protections whose hooks are installed in this
 * process, under the `protections` bus key, so a launcher can check that a session loaded what it
 * must have loaded (delegation-guard does, before it starts a child).
 *
 * It is a consistency check between modules of one process. It is not a boundary against code
 * running in that process: such code has the whole host. Two things are still worth closing,
 * because they turn a mistake or a careless module into a wrong answer:
 *
 *  - A value that only looks like a registry is never adopted. Only a real `Set` is (checked with
 *    the intrinsic, not by the methods the value shows), so an object whose `has` always answers
 *    yes is replaced, not trusted.
 *  - `sealProtections()` swaps the registry for a frozen view held in a property that can be
 *    neither reassigned nor deleted. The mount adaptor seals it before it runs any mounted code, so
 *    that code cannot add a name, remove one, or put its own registry in its place.
 *
 * Not covered: code that runs before the first protection loads can still pre-fill a real `Set`.
 * Luna loads its protections first in every profile, and mounted code runs after the seal.
 */
import { busKey } from "./bus.ts";

function isRealSet(value: unknown): value is Set<unknown> {
  try {
    Set.prototype.has.call(value, "");
    return true;
  } catch {
    return false;
  }
}

/** Record that the protection `name` has installed its hooks. Never throws: a registry failure must not break the protection. */
export function registerProtection(name: string): void {
  try {
    const key = busKey("protections", "provide");
    let registry: unknown = Reflect.get(globalThis, key);
    if (!isRealSet(registry)) {
      // Absent, or an impostor. After sealing the property is read-only and this throws: nothing registers late.
      registry = new (class ProtectionRegistry extends Set<string> {})();
      Object.defineProperty(globalThis, key, { value: registry, writable: true, configurable: true, enumerable: false });
    }
    if (!isRealSet(registry)) return;
    Set.prototype.add.call(registry, name);
    const names = registry;
    if (typeof Reflect.get(names, "list") !== "function") {
      Object.defineProperty(names, "list", { value: () => [...names].map(String).sort(), enumerable: false, configurable: true });
    }
  } catch {
    /* see above */
  }
}

/**
 * Replace the registry with a frozen view of the names registered so far, in a property that cannot
 * be reassigned, redefined or deleted. Idempotent. Call it before running code the kit did not ship.
 */
export function sealProtections(): void {
  const key = busKey("protections", "consume");
  const current: unknown = Reflect.get(globalThis, key);
  if (typeof current === "object" && current !== null && Reflect.get(current, "sealed") === true && Object.isFrozen(current)) return;
  const names: string[] = [];
  if (isRealSet(current)) Set.prototype.forEach.call(current, (value: unknown) => { if (typeof value === "string") names.push(value); });
  names.sort();
  // Indexed loops over a private array: the answers do not pass through a method mounted code could replace.
  const has = (name: unknown): boolean => {
    for (let i = 0; i < names.length; i++) if (names[i] === name) return true;
    return false;
  };
  const list = (): string[] => {
    const out: string[] = [];
    for (let i = 0; i < names.length; i++) out[i] = names[i] ?? "";
    return out;
  };
  const refuse = (): never => {
    throw new Error("the protections registry is sealed: no protection registers after mounted code may have run");
  };
  const view = Object.freeze({ sealed: true, size: names.length, has, list, add: refuse, delete: refuse, clear: refuse, [Symbol.iterator]: () => list()[Symbol.iterator]() });
  Object.defineProperty(globalThis, key, { value: view, writable: false, configurable: false, enumerable: false });
}
