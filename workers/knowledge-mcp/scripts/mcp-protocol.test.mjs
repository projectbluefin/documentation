// Wire-level regression coverage for the public MCP Worker.
//
// OMP (and any modern MCP client) opens a connection with the draft
// `server/discover` request, not the legacy `initialize` handshake. The Worker
// served discovery through an Agents compat handler backed by an SDK v1
// server, which answered `-32603 Internal server error`; OMP treats that as
// fatal, never falls back to `initialize`, and reports the server as
// disconnected with zero tools. Neither `initialize` nor `tools/list` tests
// could see it, and the stub-based tool suite cannot exercise the real handler.
//
// This file imports the actual `agents/mcp/server` handler and the actual
// `@modelcontextprotocol/server` implementation, so it fails if the two drift
// apart again. It is intentionally separate from the stubbed tool-handler suite
// and needs `npm ci`.
import test from "node:test";
import assert from "node:assert/strict";

const { default: worker } = await import("../src/index.js");

const HOST = "mcp.projectbluefin.io";
const env = { KB: { get: async () => null } };
const ctx = { waitUntil() {} };

/** SSE response when the handler streams, plain JSON when it does not. */
function payload(text) {
  const data = text.split("\n").find((line) => line.startsWith("data: "));
  return JSON.parse(data ? data.slice(6) : text);
}

async function rpc(body, headers = {}) {
  const res = await worker.fetch(
    new Request(`https://${HOST}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        host: HOST,
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    env,
    ctx,
  );
  return { status: res.status, body: payload(await res.text()) };
}

// The modern protocol requires a per-request envelope. OMP 19.4.x sends this
// exact shape for discovery; keep it verbatim so a regression reproduces.
const envelope = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": { roots: {} },
  "io.modelcontextprotocol/clientInfo": {
    name: "omp-coding-agent",
    version: "1.0.0",
  },
};

const TOOLS = [
  "search_knowledge",
  "get_repo_conventions",
  "get_factory_status",
  "get_work_queue",
].sort();

const toolNames = (body) =>
  (body.result?.tools ?? []).map((tool) => tool.name).sort();

test("OMP's modern server/discover probe succeeds", async () => {
  const { status, body } = await rpc(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "server/discover",
      params: { _meta: envelope },
    },
    { "mcp-protocol-version": "2026-07-28", "mcp-method": "server/discover" },
  );

  assert.equal(status, 200);
  assert.equal(body.error, undefined, JSON.stringify(body.error));
  assert.ok(body.result.supportedVersions.includes("2026-07-28"));
});

test("modern tools/list returns every tool", async () => {
  const { status, body } = await rpc(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: { _meta: envelope },
    },
    { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" },
  );

  assert.equal(status, 200);
  assert.deepEqual(toolNames(body), TOOLS);
});

test("legacy initialize and tools/list still work", async () => {
  const init = await rpc({
    jsonrpc: "2.0",
    id: 3,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "probe", version: "1" },
    },
  });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, "2025-11-25");

  const list = await rpc({
    jsonrpc: "2.0",
    id: 4,
    method: "tools/list",
    params: {},
  });
  assert.equal(list.status, 200);
  assert.deepEqual(toolNames(list.body), TOOLS);
});
