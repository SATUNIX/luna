/**
 * The skill categories: the one list. A skill's `category` (SKILL.md frontmatter) decides which
 * profiles install it (`skills.excludeCategories` in a profile) and where the catalogue files it.
 * `npm run verify` rejects a skill whose category is not here, and the catalogue is generated in
 * this order. Module manifests use a different, smaller vocabulary (`category` in
 * extension.schema.json): modules and skills are classified separately, once each.
 */
export const SKILL_CATEGORIES: readonly (readonly [category: string, heading: string])[] = [
  ["coding-workflow", "Coding & general workflow"],
  ["efficiency", "Efficiency & anti-loop"],
  ["context-and-small-models", "Context & small models"],
  ["memory", "Memory"],
  ["orchestration-recovery", "Orchestration & recovery"],
  ["mcp-governance", "MCP & governance operations"],
  ["engagement", "Engagement assessment"],
  ["evidence-reporting", "Evidence & reporting"],
  ["documentation", "Documentation"],
  ["maintainer", "Kit maintainers"],
  ["uncategorised", "Uncategorised"],
];
