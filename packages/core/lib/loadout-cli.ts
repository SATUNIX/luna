/**
 * `luna loadout`: the modules a profile loads, where the list comes from, and your overrides.
 *
 *   luna loadout              the installed profile (the marker in ./.pi, else the agent directory)
 *   luna loadout <profile>    a shipped profile, with your overrides, without installing it
 *
 * The same screen as `/loadout` inside pi (packages/core/shared/loadout.ts renders both). Inside
 * pi the "loaded now" line comes from the live settings; here it comes from the install marker,
 * which records what the last install or profile switch applied. It changes nothing.
 */
import fs from "node:fs";
import path from "node:path";
import { isRecord, parseJson } from "./guard.ts";
import { FIRST_PARTY_DIR, PROFILES_DIR, THIRD_PARTY_DIR } from "./paths.ts";
import { listProfiles, loadProfileDef, readOverrides } from "./profiles.ts";
import { globalAgentDir, readKitMarker } from "./settings.ts";
import { loadoutLines, type LoadoutView } from "../shared/loadout.ts";

const USAGE = "usage: luna loadout [<profile>]";

/** The view of one shipped profile; `loaded` and `loadedFrom` are the caller's. */
export function shippedLoadout(name: string, loaded: readonly string[] | null, loadedFrom: string, dir: string = PROFILES_DIR): LoadoutView {
  const def = loadProfileDef(name, dir);
  const raw: unknown = parseJson(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
  const omits = isRecord(raw) && isRecord(raw.omits) ? Object.keys(raw.omits) : [];
  const overrides = readOverrides().extensions;
  return {
    profile: name,
    include: def.include ?? [],
    ...(def.extends === undefined ? {} : { parent: { name: def.extends, include: loadProfileDef(def.extends, dir).include ?? [] } }),
    ...(def.securityLevel === undefined ? {} : { securityLevel: def.securityLevel }),
    ...(def.firewall === undefined ? {} : { firewall: `${def.firewall.mode} approvals, ${def.firewall.policy} policy` }),
    omits,
    external: (def.include ?? []).filter((id) => ![FIRST_PARTY_DIR, THIRD_PARTY_DIR].some((avenue) => fs.existsSync(path.join(avenue, id, "index.ts")))),
    overrides,
    loaded,
    loadedFrom,
  };
}

/** Run `luna loadout`; returns the exit code (0 shown, 2 usage or unknown profile). */
export function runLoadoutCli(argv: readonly string[], cwd: string = process.cwd()): number {
  if (argv.length > 1 || argv[0]?.startsWith("-")) {
    console.error(USAGE);
    return 2;
  }
  const shipped = listProfiles();
  const [asked] = argv;
  if (asked !== undefined) {
    if (!shipped.includes(asked)) {
      console.error(`luna loadout: "${asked}" is not a shipped profile (${shipped.join(", ")})`);
      return 2;
    }
    console.log(loadoutLines(shippedLoadout(asked, null, "not installed by this command; run /loadout inside pi for the live list")).join("\n"));
    return 0;
  }
  const projectMarker = path.join(cwd, ".pi", ".pi-kit.json");
  const markerFile = fs.existsSync(projectMarker) ? projectMarker : path.join(globalAgentDir(), ".pi-kit.json");
  const marker = readKitMarker(markerFile);
  const profile = typeof marker?.profile === "string" ? marker.profile : undefined;
  if (marker === null || profile === undefined) {
    console.error(`luna loadout: no install marker at ${markerFile}; name a profile (${shipped.join(", ")}) or install Luna first`);
    return 2;
  }
  const applied: unknown = marker.extensions;
  const loaded = Array.isArray(applied) ? applied.filter((id): id is string => typeof id === "string") : null;
  const from = `as last installed, from ${markerFile}`;
  if (!shipped.includes(profile)) {
    console.log(loadoutLines({ profile: `${profile} (not a shipped profile)`, overrides: readOverrides().extensions, loaded, loadedFrom: from }).join("\n"));
    return 0;
  }
  console.log(loadoutLines(shippedLoadout(profile, loaded, from)).join("\n"));
  return 0;
}
