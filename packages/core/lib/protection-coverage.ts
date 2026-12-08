/**
 * Coverage of the locked protections by shipped profiles.
 *
 * A locked module (manifest `protection` includes `locked`) is one whose absence widens what the
 * agent may do. A shipped profile must load every one of them, or say in its own file why it goes
 * without: `"omits": { "<module>": "<reason>" }`. An omission is a reviewed change to the profile
 * that makes it, never a silent gap in an `include` list: `packages/core/profile-check.ts` runs
 * this rule for every shipped profile, and `tests/profile-protections-smoke.ts` pins it (a profile
 * that drops a protection with no recorded reason fails).
 */
import fs from "node:fs";
import path from "node:path";
import { isRecord, parseJson } from "./guard.ts";
import { PROFILES_DIR } from "./paths.ts";
import { MANDATORY_PROTECTION_EXTENSIONS } from "./profiles.ts";

/** Why a profile is allowed to go without one locked protection: profile -> module -> reason. */
export type ProtectionExemptions = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The `omits` a shipped profile's own file records (module -> reason); empty when it records none. */
export function profileOmits(profile: string, profilesDir: string = PROFILES_DIR): Record<string, string> {
  const file = path.join(profilesDir, `${profile}.json`);
  if (!fs.existsSync(file)) return {};
  const def = parseJson(fs.readFileSync(file, "utf8"));
  const omits = isRecord(def) && isRecord(def.omits) ? def.omits : {};
  const out: Record<string, string> = {};
  for (const [name, reason] of Object.entries(omits)) out[name] = typeof reason === "string" ? reason : "";
  return out;
}

/**
 * Problems with one profile's coverage of the mandatory protections: a protection that is neither
 * included nor exempted, an exemption with no reason, an exemption for a protection the profile
 * already loads (stale), or an exemption naming something that is not a mandatory protection.
 */
export function protectionCoverageProblems(
  profile: string,
  includes: readonly string[],
  exemptions: ProtectionExemptions = { [profile]: profileOmits(profile) },
  mandatory: readonly string[] = MANDATORY_PROTECTION_EXTENSIONS,
): string[] {
  const problems: string[] = [];
  const own = Object.hasOwn(exemptions, profile) ? exemptions[profile] : undefined;
  const exempt = own ?? {};
  for (const name of mandatory) {
    const reason = Object.hasOwn(exempt, name) ? exempt[name] : undefined;
    if (includes.includes(name)) {
      if (reason !== undefined) problems.push(`'${name}' is included but still carries an exemption; remove the stale exemption`);
      continue;
    }
    if (reason === undefined) problems.push(`mandatory protection '${name}' is missing and has no recorded exemption ("omits" in the profile's own file)`);
    else if (reason.trim().length === 0) problems.push(`the exemption for '${name}' has no reason`);
  }
  for (const name of Object.keys(exempt)) {
    if (!mandatory.includes(name)) problems.push(`exemption for '${name}', which is not a mandatory protection`);
  }
  return problems;
}

/**
 * The coverage problems of a user profile (shared/user-profile.ts) built on `base` ("blank" has no
 * exemptions): a protection the base goes without keeps its recorded exemption, and one the operator
 * added back is not a stale exemption. tests/user-profiles-smoke.ts pins it.
 */
export function userProfileCoverageProblems(base: string, includes: readonly string[]): string[] {
  return protectionCoverageProblems(base, includes, { [base]: profileOmits(base) }).filter((p) => !p.endsWith("remove the stale exemption"));
}
