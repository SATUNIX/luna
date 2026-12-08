import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Stub: the named place where an outbound Model Context Protocol adapter would live
// (docs/system/icd/mcp.md lists what Luna already speaks MCP with). It routes nothing.
export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    ctx.ui?.notify?.("mcp-router: loaded (stub)", "info");
  });
}
