import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// fetch-iso-downloads.js main() (the cache check, the history-cache merge, the
// Worker request and the "never fail the build, keep the history" fallbacks)
// runs here as a black box. The script and its helper are copied into a
// throwaway tree that mirrors the repo layout (scripts/ next to static/data/),
// so a run never touches the real static/data, and globalThis.fetch is
// replaced by a preload module that answers from a per-test stub.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = ["fetch-iso-downloads.js", "lib/seed-cache.js"];
const DEFAULT_URL = "https://projectbluefin.dev/iso-downloads.json";

// STUB is { status, body } (body is sent as JSON unless it is a string) or
// { error } (fetch rejects with that message).
const PRELOAD = `
import fs from "node:fs";
const stub = JSON.parse(process.env.STUB || "{}");
globalThis.fetch = async (url, init = {}) => {
  fs.appendFileSync(
    process.env.STUB_LOG,
    JSON.stringify({ url: String(url), headers: init.headers }) + "\\n",
  );
  if (stub.error) throw new Error(stub.error);
  const body =
    typeof stub.body === "string" ? stub.body : JSON.stringify(stub.body ?? null);
  return new Response(body, { status: stub.status ?? 200 });
};
`;

const trees = [];
test.after(() => {
  for (const root of trees) fs.rmSync(root, { recursive: true, force: true });
});

function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-iso-downloads-"));
  trees.push(root);
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  for (const f of FILES) {
    fs.copyFileSync(path.join(HERE, f), path.join(root, "scripts", f));
  }
  // Without this the copied .js files would not be read as ES modules.
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ type: "module" }),
  );
  const preload = path.join(root, "stub-fetch.mjs");
  fs.writeFileSync(preload, PRELOAD);
  const dataDir = path.join(root, "static", "data");
  const out = path.join(dataDir, "iso-downloads.json");
  const history = path.join(dataDir, "iso-downloads-history.json");
  const log = path.join(root, "requests.log");
  fs.writeFileSync(log, "");
  return {
    out,
    history,
    seed(file, value) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(value));
    },
    run({ stub = {}, args = ["--force"], env = {} } = {}) {
      const childEnv = { ...process.env };
      delete childEnv.ISO_DOWNLOADS_URL;
      delete childEnv.ISO_DOWNLOADS_CACHE_HOURS;
      Object.assign(childEnv, env);
      childEnv.STUB = JSON.stringify(stub);
      childEnv.STUB_LOG = log;
      const res = spawnSync(
        process.execPath,
        [
          "--import",
          preload,
          path.join(root, "scripts", "fetch-iso-downloads.js"),
          ...args,
        ],
        { env: childEnv, encoding: "utf8", timeout: 30000 },
      );
      const requests = fs
        .readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l));
      fs.writeFileSync(log, "");
      return { ...res, requests };
    },
    read(file) {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    },
  };
}

function seedPayload(days, extra = {}) {
  return {
    schemaVersion: 2,
    bucket: "testing",
    generatedAt: "2026-01-01T00:00:00.000Z",
    unavailable: false,
    stateReason: null,
    summary: { totalDownloads: null, last7dTotal: null },
    days,
    ...extra,
  };
}

test("success merges fresh days over stored history and writes a summary", () => {
  const t = makeTree();
  t.seed(
    t.out,
    seedPayload([
      { date: "2026-01-01", total: 5 },
      { date: "2026-01-02", total: 1 },
    ]),
  );
  const res = t.run({
    stub: {
      body: {
        days: [
          { date: "2026-01-02", total: 7 },
          { date: "2026-01-03", total: 3 },
          { date: "bad-date", total: 99 },
        ],
      },
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests.length, 1);
  assert.equal(res.requests[0].url, DEFAULT_URL);
  assert.equal(res.requests[0].headers.Accept, "application/json");
  const out = t.read(t.out);
  assert.equal(out.unavailable, false);
  assert.equal(out.stateReason, null);
  assert.equal(out.schemaVersion, 2);
  assert.equal(out.bucket, "testing");
  assert.notEqual(out.generatedAt, "2026-01-01T00:00:00.000Z");
  assert.ok(Number.isFinite(Date.parse(out.generatedAt)));
  assert.deepEqual(out.days, [
    { date: "2026-01-01", total: 5 },
    { date: "2026-01-02", total: 7 },
    { date: "2026-01-03", total: 3 },
  ]);
  assert.deepEqual(out.summary, { totalDownloads: 15, last7dTotal: 15 });
  assert.match(res.stdout, /3 days, 2 refreshed/);
});

test("ISO_DOWNLOADS_URL overrides the endpoint", () => {
  const t = makeTree();
  const res = t.run({
    stub: { body: { days: [] } },
    env: { ISO_DOWNLOADS_URL: "  https://example.test/iso.json  " },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests[0].url, "https://example.test/iso.json");
});

test("restored CI history cache is merged into the output", () => {
  const t = makeTree();
  t.seed(t.out, seedPayload([{ date: "2026-01-03", total: 2 }]));
  t.seed(
    t.history,
    seedPayload([
      { date: "2026-01-01", total: 4 },
      { date: "2026-01-02", total: 6 },
    ]),
  );
  const res = t.run({
    stub: { body: { days: [{ date: "2026-01-04", total: 1 }] } },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(
    t.read(t.out).days.map((d) => d.date),
    ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"],
  );
  assert.equal(t.read(t.out).summary.totalDownloads, 13);
});

test("HTTP error with no stored data writes an empty unavailable payload and exits 0", () => {
  const t = makeTree();
  const res = t.run({ stub: { status: 503, body: "not json" } });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read(t.out);
  assert.equal(out.unavailable, true);
  assert.equal(out.stateReason, "ISO downloads endpoint HTTP 503");
  assert.deepEqual(out.days, []);
  assert.deepEqual(out.summary, { totalDownloads: null, last7dTotal: null });
  assert.ok(Number.isFinite(Date.parse(out.generatedAt)));
});

test("HTTP error with a JSON body is not merged as fresh data", () => {
  const t = makeTree();
  t.seed(t.out, seedPayload([{ date: "2026-01-01", total: 4 }]));
  const res = t.run({
    stub: { status: 500, body: { days: [{ date: "2026-01-02", total: 50 }] } },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read(t.out);
  assert.equal(out.unavailable, true);
  assert.equal(out.stateReason, "ISO downloads endpoint HTTP 500");
  assert.deepEqual(out.days, [{ date: "2026-01-01", total: 4 }]);
});

test("Worker reporting unavailable keeps stored days and their timestamp", () => {
  const t = makeTree();
  const days = [
    { date: "2026-01-01", total: 2 },
    { date: "2026-01-02", total: null },
  ];
  t.seed(t.out, seedPayload(days));
  const res = t.run({
    stub: { body: { unavailable: true, stateReason: "D1 binding missing" } },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read(t.out);
  assert.equal(out.unavailable, true);
  assert.equal(out.stateReason, "D1 binding missing");
  assert.equal(out.generatedAt, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(out.days, days);
  assert.deepEqual(out.summary, { totalDownloads: 2, last7dTotal: 2 });
});

test("a rejected fetch degrades with the error message and exits 0", () => {
  const t = makeTree();
  t.seed(t.out, seedPayload([{ date: "2026-01-01", total: 9 }]));
  const res = t.run({ stub: { error: "connect ECONNREFUSED" } });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read(t.out);
  assert.equal(out.unavailable, true);
  assert.equal(out.stateReason, "connect ECONNREFUSED");
  assert.deepEqual(out.days, [{ date: "2026-01-01", total: 9 }]);
  assert.match(res.stderr, /fetch-iso-downloads: connect ECONNREFUSED/);
});

test("a fresh seed skips the request unless --force is given", () => {
  const t = makeTree();
  const fresh = seedPayload([{ date: "2026-01-01", total: 1 }], {
    generatedAt: new Date().toISOString(),
  });
  t.seed(t.out, fresh);
  const skipped = t.run({ args: [], stub: { body: { days: [] } } });
  assert.equal(skipped.status, 0, skipped.stderr);
  assert.equal(skipped.requests.length, 0);
  assert.match(skipped.stdout, /cache fresh/);
  assert.deepEqual(t.read(t.out), fresh);

  const forced = t.run({ stub: { body: { days: [] } } });
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(forced.requests.length, 1);
});

test("an unavailable or stale seed is refetched without --force", () => {
  const t = makeTree();
  t.seed(
    t.out,
    seedPayload([], {
      generatedAt: new Date().toISOString(),
      unavailable: true,
    }),
  );
  assert.equal(
    t.run({ args: [], stub: { body: { days: [] } } }).requests.length,
    1,
  );

  t.seed(t.out, seedPayload([{ date: "2026-01-01", total: 1 }]));
  assert.equal(
    t.run({ args: [], stub: { body: { days: [] } } }).requests.length,
    1,
  );

  t.seed(
    t.out,
    seedPayload([{ date: "2026-01-01", total: 1 }], {
      generatedAt: new Date().toISOString(),
    }),
  );
  const ttlOff = t.run({
    args: [],
    env: { ISO_DOWNLOADS_CACHE_HOURS: "0" },
    stub: { body: { days: [] } },
  });
  assert.equal(ttlOff.requests.length, 1);
});

test("excludes the current in-progress UTC day from both Worker and cached history", () => {
  const t = makeTree();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000)
    .toISOString()
    .slice(0, 10);
  t.seed(
    t.history,
    seedPayload([
      { date: yesterday, total: 100 },
      { date: today, total: 5 },
    ]),
  );
  const res = t.run({
    stub: {
      body: {
        days: [
          { date: yesterday, total: 120 },
          { date: today, total: 9 },
        ],
      },
    },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read(t.out);
  assert.deepEqual(out.days, [{ date: yesterday, total: 120 }]);
  assert.deepEqual(out.summary, { totalDownloads: 120, last7dTotal: 120 });
});
