import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// fetch-dora.js runs here as a black box: the cache check, the missing-token
// and failed-request payloads and the JSON it writes live in main() and the
// entry-point guard, which no import reaches. The script and its imports are
// copied into a throwaway tree that mirrors the repo layout, so a run never
// touches the real output, and globalThis.fetch is replaced by a preload module,
// so no run ever reaches the network.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = [
  "fetch-dora.js",
  "fetch-factory-stats.js",
  "lib/gh.js",
  "lib/request-queue.js",
  "lib/seed-cache.js",
];

// Dakota lists one publishing workflow, build.yml. Every other workflow the
// script asks for answers 404, as a deleted workflow without runs does. A path
// in `fail` answers with the given HTTP status instead.
const PRELOAD = `
import fs from "node:fs";
const { releases = {}, runs = [], fail = {} } = JSON.parse(process.env.STUB_API);
globalThis.fetch = async (input) => {
  const { pathname } = new URL(input);
  fs.appendFileSync(process.env.STUB_LOG, pathname + "\\n");
  const reply = (body, status = 200) =>
    new Response(JSON.stringify(body), { status });
  if (fail[pathname]) return reply({}, fail[pathname]);
  const [, repo, rest] = pathname.match(/^\\/repos\\/([^/]+\\/[^/]+)\\/(.+)$/);
  const dakota = repo === "projectbluefin/dakota";
  if (rest === "releases") return reply(releases[repo] ?? []);
  if (rest === "actions/workflows") {
    return reply({
      workflows: dakota ? [{ path: ".github/workflows/build.yml" }] : [],
    });
  }
  if (dakota && rest === "actions/workflows/build.yml/runs") {
    return reply({ total_count: runs.length, workflow_runs: runs });
  }
  return reply({}, 404);
};
`;

const BUILD_RUNS =
  "/repos/projectbluefin/dakota/actions/workflows/build.yml/runs";
const RETIRED_RUNS =
  "/repos/projectbluefin/dakota/actions/workflows/publish-local.yml/runs";

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

function publishRun(conclusion) {
  return {
    path: ".github/workflows/build.yml",
    event: "push",
    status: "completed",
    conclusion,
    created_at: daysAgo(3),
    run_started_at: daysAgo(3),
    updated_at: daysAgo(3),
  };
}

const trees = [];
test.after(() => {
  for (const root of trees) fs.rmSync(root, { recursive: true, force: true });
});

function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-dora-"));
  trees.push(root);
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  for (const f of FILES) {
    fs.copyFileSync(path.join(HERE, f), path.join(root, "scripts", f));
  }
  const preload = path.join(root, "stub-fetch.mjs");
  fs.writeFileSync(preload, PRELOAD);
  const out = path.join(root, "static", "data", "dora.json");
  const log = path.join(root, "requests.log");
  return {
    run({ api = {}, args = [], token = "token" } = {}) {
      const env = { ...process.env, STUB_API: JSON.stringify(api) };
      delete env.GITHUB_TOKEN;
      delete env.GH_TOKEN;
      delete env.DORA_CACHE_HOURS;
      if (token) env.GITHUB_TOKEN = token;
      env.STUB_LOG = log;
      fs.writeFileSync(log, "");
      const script = path.join(root, "scripts", "fetch-dora.js");
      const res = spawnSync(
        process.execPath,
        ["--import", preload, script, ...args],
        { env, encoding: "utf8", timeout: 30000 },
      );
      const requests = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
      return { ...res, requests };
    },
    payload: () => JSON.parse(fs.readFileSync(out, "utf8")),
  };
}

function assertUnavailable(payload, reason) {
  assert.equal(payload.unavailable, true);
  assert.match(payload.stateReason, reason);
  assert.deepEqual(payload.monthly, []);
  assert.equal(payload.current.deploymentsPerWeek, null);
  assert.equal(payload.current.changeFailureRate, null);
}

test("writes the releases and publishing runs of the last year", () => {
  const tree = makeTree();
  const res = tree.run({
    api: {
      releases: {
        "projectbluefin/bluefin": [
          { published_at: daysAgo(10) },
          { published_at: daysAgo(400) },
        ],
        "projectbluefin/dakota": [{ published_at: daysAgo(20) }],
      },
      runs: [publishRun("success"), publishRun("failure")],
    },
  });

  assert.equal(res.status, 0, res.stderr);
  const payload = tree.payload();
  const total = (key) => payload.monthly.reduce((sum, m) => sum + m[key], 0);
  assert.equal(payload.unavailable, false);
  assert.equal(payload.stateReason, null);
  assert.equal(total("releases"), 2);
  assert.equal(total("passed"), 1);
  assert.equal(total("failed"), 1);
});

test("without a token, says so and sends no request", () => {
  const tree = makeTree();
  const res = tree.run({ token: null });

  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.requests, []);
  assertUnavailable(tree.payload(), /No GITHUB_TOKEN or GH_TOKEN/);
});

// A history missing one workflow looks complete on the page, so any request
// that fails has to make the whole result unavailable.
for (const [what, url, status] of [
  ["a deleted workflow cannot be read", RETIRED_RUNS, 502],
  ["a current workflow is not found", BUILD_RUNS, 404],
]) {
  test(`publishes no partial history when ${what}`, () => {
    const tree = makeTree();
    const res = tree.run({
      api: { runs: [publishRun("success")], fail: { [url]: status } },
    });

    assert.equal(res.status, 0, res.stderr);
    assertUnavailable(tree.payload(), new RegExp(`-> ${status}`));
  });
}

test("a fresh result is kept unless --force is given", () => {
  const tree = makeTree();
  tree.run({ api: { runs: [publishRun("success")] } });
  const first = tree.payload();

  assert.deepEqual(tree.run().requests, []);
  assert.deepEqual(tree.payload(), first);
  assert.notEqual(tree.run({ args: ["--force"] }).requests.length, 0);
});
