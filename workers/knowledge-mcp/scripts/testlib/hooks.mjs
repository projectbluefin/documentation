// Module resolve hooks that let the tool-handler suite load `src/index.js`
// without the network/Workers runtime.
//
// The Worker imports `agents/mcp/server`, the MCP server package and `zod`.
// `scripts/worker-index.test.mjs` exercises publish gates and tool handlers
// directly, so it maps those specifiers to local stubs instead of booting the
// real protocol stack. `scripts/mcp-protocol.test.mjs` deliberately does not
// use these hooks: it runs the real handler so an SDK wiring regression cannot
// hide behind a stub.
const STUBS = new Map([
  ["agents/mcp/server", "./stub-agents.mjs"],
  ["@modelcontextprotocol/server", "./stub-mcp-sdk.mjs"],
  ["zod", "./stub-zod.mjs"],
]);

export function resolve(specifier, context, nextResolve) {
  const stub = STUBS.get(specifier);
  if (stub) {
    return { url: new URL(stub, import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
