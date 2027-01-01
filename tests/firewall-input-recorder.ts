/**
 * Records every input a firewall corpus suite hands to the classifier. Loaded ahead of a suite by
 * tests/firewall-tier-ratchet-smoke.ts (`node --import <this file> tests/<corpus>-smoke.ts`), so the
 * ratchet reads the corpora themselves: a row added to a table, a loop or a generated property is
 * seen without anyone copying it, and the suites need no change.
 *
 * The eval harness transpiles classify.ts into its cache and imports it from there. The load hook
 * answers that import with a module that re-exports the real one and wraps its two entry points;
 * each call is appended to FIREWALL_INPUT_RECORD as one JSON line and then passed on unchanged.
 */
import { registerHooks } from "node:module";

const record = process.env.FIREWALL_INPUT_RECORD;
if (!record) throw new Error("FIREWALL_INPUT_RECORD must name the file to record to");

const CLASSIFIER = /tool-firewall_classify\.mjs(?:\?.*)?$/;
const REAL = "firewall-input-recorder=real";

registerHooks({
  load(url, context, nextLoad) {
    if (!CLASSIFIER.test(url) || url.includes(REAL)) return nextLoad(url, context);
    const real = JSON.stringify(`${url}${url.includes("?") ? "&" : "?"}${REAL}`);
    // A local export takes precedence over the same name from `export *`.
    const source = `
      import { appendFileSync } from "node:fs";
      import * as real from ${real};
      export * from ${real};
      const write = (env, input) => appendFileSync(${JSON.stringify(record)}, JSON.stringify({ home: env.home, workspace: env.workspace, input }) + "\\n");
      export function classifyCommand(command, env, ...rest) {
        write(env, command);
        return real.classifyCommand(command, env, ...rest);
      }
      export function classifyToolCall(tool, input, env, rule, unknown) {
        write(env, { tool, input: input ?? null, rule: rule ?? null, unknown });
        return real.classifyToolCall(tool, input, env, rule, unknown);
      }
    `;
    return { format: "module", shortCircuit: true, source };
  },
});
