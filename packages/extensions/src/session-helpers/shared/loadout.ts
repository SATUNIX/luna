// GENERATED from packages/core/shared/loadout.ts by packages/core/gen-shared.ts. Do not edit this copy:
// change the source and run `npm run gen:shared` (`npm run verify` fails when a copy differs).
/**
 * A loadout: which modules a profile loads, where that list comes from, and how the operator's
 * overrides and the live settings differ from it.
 *
 * A shipped profile may extend one other shipped profile (docs/adr/0008-profile-inheritance.md).
 * Only the module list is inherited. The authored file states what it removes from the parent's
 * list and where it places modules in it; `resolveInclude` turns that into the flat list the
 * installed profile file holds. Load order decides which module's handler runs first, so the
 * authored form states positions instead of appending.
 *
 * Pure functions over plain data: the generator, the `luna loadout` command and `/loadout` all
 * call these, each with data it read its own way.
 */

/** One placement: `ids`, in this order, directly after `after`. An id already in the list moves. */
export interface Placement {
  after: string;
  ids: readonly string[];
}

/** The `include` of an authored profile that extends another. */
export interface IncludeSpec {
  remove?: readonly string[];
  place?: readonly Placement[];
}

/** The flat module list of a profile that extends `parent`, and why it cannot be resolved. */
export function resolveInclude(parent: readonly string[], spec: IncludeSpec): { include: string[]; problems: string[] } {
  const problems: string[] = [];
  const removed = spec.remove ?? [];
  for (const id of removed) if (!parent.includes(id)) problems.push(`removes "${id}", which the parent does not load`);
  let include = parent.filter((id) => !removed.includes(id));
  const placed = new Set<string>();
  for (const { after, ids } of spec.place ?? []) {
    for (const id of ids) {
      if (placed.has(id)) problems.push(`places "${id}" twice`);
      if (removed.includes(id)) problems.push(`removes and places "${id}"`);
      placed.add(id);
    }
    if (ids.includes(after)) {
      problems.push(`places "${after}" after itself`);
      continue;
    }
    include = include.filter((id) => !ids.includes(id));
    const at = include.indexOf(after);
    if (at === -1) {
      problems.push(`places ${ids.join(", ")} after "${after}", which is not in the list at that point`);
      continue;
    }
    include.splice(at + 1, 0, ...ids);
  }
  const firewall = include.indexOf("tool-firewall");
  const governance = include.indexOf("engagement-governance");
  if (governance !== -1 && firewall > governance) problems.push("loads tool-firewall after engagement-governance; the firewall must decide first");
  return { include, problems };
}

/** The ids of `child` that are not part of its longest run in `parent`'s order: the ones that moved. */
function moved(parent: readonly string[], child: readonly string[]): string[] {
  const a = parent.filter((id) => child.includes(id));
  const b = child.filter((id) => parent.includes(id));
  // Longest common subsequence, by table; both lists are a few dozen ids.
  const width = b.length + 1;
  const table = new Array<number>((a.length + 1) * width).fill(0);
  const cell = (i: number, j: number): number => table[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i * width + j] = a[i] === b[j] ? cell(i + 1, j + 1) + 1 : Math.max(cell(i + 1, j), cell(i, j + 1));
  }
  const kept = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const id = a[i];
    if (id !== undefined && id === b[j]) {
      kept.add(id);
      i++;
      j++;
    } else if (cell(i + 1, j) >= cell(i, j + 1)) i++;
    else j++;
  }
  return b.filter((id) => !kept.has(id));
}

/** What a profile changes in its parent's module list. */
export function inheritance(parent: readonly string[], child: readonly string[]): { added: string[]; removed: string[]; moved: string[] } {
  return { added: child.filter((id) => !parent.includes(id)), removed: parent.filter((id) => !child.includes(id)), moved: moved(parent, child) };
}

/** Everything `/loadout` shows. */
export interface LoadoutView {
  /** The profile's name, or a label such as "custom (closest: balanced)". */
  profile: string;
  /** The profile's own flat module list; undefined when the profile is unknown. */
  include?: readonly string[];
  parent?: { name: string; include: readonly string[] };
  securityLevel?: string;
  firewall?: string;
  /** Locked protections the profile leaves out by design (its `omits` keys). */
  omits?: readonly string[];
  /**
   * Ids the profile names that are separate packages, not modules of the kit. pi loads them from
   * their own settings entry, so they are left out of the comparison with what is loaded.
   */
  external?: readonly string[];
  /** The operator's overrides.json, applied on top of every profile. */
  overrides: { add: readonly string[]; remove: readonly string[] };
  /** The modules the settings load now; null when that cannot be read. */
  loaded: readonly string[] | null;
  /** Where `loaded` was read from, for the last line. */
  loadedFrom: string;
}

const listed = (ids: readonly string[]): string => (ids.length === 0 ? "none" : `${ids.join(", ")} (${ids.length})`);

/** The loadout as one screen of text. */
export function loadoutLines(view: LoadoutView): string[] {
  const lines = [`Loadout: ${view.profile}${view.parent ? `, which extends ${view.parent.name}` : ""}`];
  if (view.securityLevel !== undefined || view.firewall !== undefined) lines.push(`Security level: ${view.securityLevel ?? "not stated"}. Firewall: ${view.firewall ?? "not stated"}.`);
  if (view.include) {
    if (view.parent) {
      const change = inheritance(view.parent.include, view.include);
      lines.push(`From ${view.parent.name}: ${view.include.length - change.added.length} of its ${view.parent.include.length} modules`);
      lines.push(`  adds: ${listed(change.added)}`);
      lines.push(`  removes: ${listed(change.removed)}`);
      if (change.moved.length > 0) lines.push(`  loads in a different place: ${listed(change.moved)}`);
    } else {
      lines.push(`Modules in the profile: ${view.include.length}`);
    }
    if (view.omits && view.omits.length > 0) lines.push(`Protections it leaves out by design: ${view.omits.join(", ")} (the profile file says why)`);
  }
  lines.push("Your overrides (applied to every profile):");
  lines.push(`  add: ${listed(view.overrides.add)}`);
  lines.push(`  remove: ${listed(view.overrides.remove)}`);
  if (view.loaded === null) {
    lines.push(`Loaded now: unknown (${view.loadedFrom})`);
    return lines;
  }
  const external = view.external ?? [];
  const loaded = view.loaded.filter((id) => !external.includes(id));
  lines.push(`Loaded now: ${loaded.length} modules (${view.loadedFrom})`);
  if (view.include) {
    const expected = view.include.filter((id) => !view.overrides.remove.includes(id));
    for (const id of view.overrides.add) if (!expected.includes(id)) expected.push(id);
    const extra = loaded.filter((id) => !expected.includes(id));
    const missing = expected.filter((id) => !loaded.includes(id) && !external.includes(id));
    if (external.length > 0) lines.push(`  not counted, because pi loads them as separate packages: ${external.join(", ")}`);
    if (extra.length === 0 && missing.length === 0) lines.push("  matches the profile with your overrides");
    if (extra.length > 0) lines.push(`  loaded but not in the profile or your overrides: ${listed(extra)}`);
    if (missing.length > 0) lines.push(`  expected but not loaded: ${listed(missing)}`);
  }
  return lines;
}
