import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// fetch-projectbluefin-releases.mjs exports nothing; main() (the cache check,
// the org and per-repo GraphQL pagination, the two JSON files it writes and
// the "never fail the build, keep a valid dataset" fallbacks) runs here as a
// black box. The script and its libraries are copied into a throwaway tree
// that mirrors the repo layout (scripts/ next to static/data/), so a run never
// touches the real static/data, and globalThis.fetch is replaced by a preload
// module that answers GraphQL from a per-test table keyed on the query's
// variables.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");
const FILES = [
  "fetch-projectbluefin-releases.mjs",
  "fetch-factory-stats.js",
  "lib/gh.js",
  "lib/request-queue.js",
  "lib/seed-cache.js",
  "lib/projectbluefin-releases.mjs",
];
const GRAPHQL_URL = "https://api.github.com/graphql";

// Routes are keyed "org:<after>" for the organization repositories query and
// "repo:<name>:<after>" for one repository's releases ("-" = first page). A
// route is { data }, { errors }, { status } or { error } (fetch rejects).
const PRELOAD = `
import fs from "node:fs";
const routes = JSON.parse(process.env.STUB_ROUTES || "{}");
globalThis.fetch = async (url, init = {}) => {
  const body = JSON.parse(init.body || "{}");
  const v = body.variables || {};
  const key = v.repo
    ? "repo:" + v.repo + ":" + (v.after ?? "-")
    : "org:" + (v.after ?? "-");
  fs.appendFileSync(
    process.env.STUB_LOG,
    JSON.stringify({ url: String(url), method: init.method, key, headers: init.headers }) + "\\n",
  );
  const route = routes[key] ?? { status: 404 };
  if (route.error) throw new Error(route.error);
  const payload = route.errors ? { errors: route.errors } : { data: route.data ?? null };
  return new Response(JSON.stringify(payload), { status: route.status ?? 200 });
};
`;

const trees = [];
test.after(() => {
  for (const root of trees) fs.rmSync(root, { recursive: true, force: true });
});

function makeTree() {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "fetch-projectbluefin-releases-"),
  );
  trees.push(root);
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  for (const f of FILES) {
    fs.copyFileSync(path.join(HERE, f), path.join(root, "scripts", f));
  }
  // The release library imports sanitize-html; resolve it from the repo.
  fs.symlinkSync(
    path.join(REPO_ROOT, "node_modules"),
    path.join(root, "node_modules"),
    "dir",
  );
  const preload = path.join(root, "stub-fetch.mjs");
  fs.writeFileSync(preload, PRELOAD);
  const dataDir = path.join(root, "static", "data");
  const full = path.join(dataDir, "projectbluefin-releases.json");
  const recent = path.join(dataDir, "projectbluefin-releases-recent.json");
  const log = path.join(root, "requests.log");
  fs.writeFileSync(log, "");
  return {
    full,
    recent,
    seed(file, value) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(value));
    },
    run({ routes = {}, env = {}, token = "test-token" } = {}) {
      const childEnv = { ...process.env };
      delete childEnv.GITHUB_TOKEN;
      delete childEnv.GH_TOKEN;
      delete childEnv.PROJECTBLUEFIN_RELEASES_CACHE_HOURS;
      if (token) childEnv.GITHUB_TOKEN = token;
      Object.assign(childEnv, env);
      childEnv.STUB_ROUTES = JSON.stringify(routes);
      childEnv.STUB_LOG = log;
      const res = spawnSync(
        process.execPath,
        [
          "--import",
          preload,
          path.join(root, "scripts", "fetch-projectbluefin-releases.mjs"),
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

function repoNode(name, { releases = 1, isPrivate = false } = {}) {
  return {
    name,
    url: `https://github.com/projectbluefin/${name}`,
    description: `${name} description`,
    isArchived: false,
    isPrivate,
    releases: { totalCount: releases },
  };
}

function release(tagName, publishedAt, extra = {}) {
  return {
    name: tagName,
    tagName,
    url: `https://example.test/${tagName}`,
    publishedAt,
    isDraft: false,
    isPrerelease: false,
    descriptionHTML: `<p>${tagName}</p>`,
    author: null,
    mentions: { nodes: [] },
    ...extra,
  };
}

function page(nodes, endCursor = null) {
  return {
    pageInfo: { hasNextPage: endCursor !== null, endCursor },
    nodes,
  };
}

function orgRoute(nodes, endCursor = null) {
  return { data: { organization: { repositories: page(nodes, endCursor) } } };
}

function releasesRoute(nodes, endCursor = null) {
  return { data: { repository: { releases: page(nodes, endCursor) } } };
}

function validDataset(generatedAt = "2020-01-01T00:00:00Z") {
  return {
    generatedAt,
    org: "projectbluefin",
    unavailable: false,
    totalReleases: 1,
    repos: [{ name: "chairlift", count: 1, isArchived: false }],
    releases: [
      {
        id: "chairlift:v1",
        repo: "chairlift",
        tagName: "v1",
        publishedAt: "2019-12-01T00:00:00Z",
      },
    ],
  };
}

test("main pages through org repos and their releases and writes both datasets", () => {
  const tree = makeTree();
  const res = tree.run({
    routes: {
      "org:-": orgRoute(
        [
          repoNode("chairlift"),
          repoNode("secret", { isPrivate: true }),
          repoNode("empty", { releases: 0 }),
        ],
        "ORG2",
      ),
      "org:ORG2": orgRoute([repoNode("server")]),
      "repo:chairlift:-": releasesRoute(
        [
          release("v3", "2026-12-02T00:00:00Z"),
          release("v3-draft", "2026-12-02T00:00:00Z", { isDraft: true }),
        ],
        "REL2",
      ),
      "repo:chairlift:REL2": releasesRoute([
        release("v2", "2026-11-01T00:00:00Z"),
        release("v2-rc", "2026-10-30T00:00:00Z", { isPrerelease: true }),
      ]),
      "repo:server:-": releasesRoute([
        release("v26.12.4984", "2026-12-24T05:41:08Z", { isPrerelease: true }),
        release("v26.12.4951", "2026-12-23T23:34:44Z"),
        release("s1", "2026-11-15T00:00:00Z"),
      ]),
    },
  });
  assert.equal(res.status, 0, res.stderr);

  // Private and release-less repositories are never queried for releases.
  assert.deepEqual(
    res.requests.map((r) => r.key),
    [
      "org:-",
      "org:ORG2",
      "repo:chairlift:-",
      "repo:chairlift:REL2",
      "repo:server:-",
    ],
  );
  for (const r of res.requests) {
    assert.equal(r.url, GRAPHQL_URL);
    assert.equal(r.method, "POST");
    assert.equal(r.headers.authorization, "Bearer test-token");
    assert.equal(r.headers["content-type"], "application/json");
  }

  const full = tree.read(tree.full);
  assert.equal(full.unavailable, false);
  assert.equal(full.org, "projectbluefin");
  assert.equal(full.totalReleases, 3);
  // Drafts, prereleases, and pre-cutover server builds are dropped; the rest are newest first.
  assert.deepEqual(
    full.releases.map((r) => r.id),
    ["server:v26.12.4951", "chairlift:v3", "chairlift:v2"],
  );
  assert.deepEqual(
    full.repos.map((r) => [r.name, r.count]),
    [
      ["chairlift", 2],
      ["server", 1],
    ],
  );
  assert.deepEqual(tree.read(tree.recent), full);
  assert.match(res.stdout, /wrote 3 releases across 2 repositories/);
});

test("main caps the bundled recent dataset at 20 releases but keeps the totals", () => {
  const tree = makeTree();
  const releases = Array.from({ length: 23 }, (_, i) =>
    release(`v${i}`, new Date(Date.UTC(2026, 0, 1 + i)).toISOString()),
  );
  const res = tree.run({
    routes: {
      "org:-": orgRoute([repoNode("chairlift", { releases: 23 })]),
      "repo:chairlift:-": releasesRoute(releases),
    },
  });
  assert.equal(res.status, 0, res.stderr);
  const full = tree.read(tree.full);
  const recent = tree.read(tree.recent);
  assert.equal(full.releases.length, 23);
  assert.equal(recent.releases.length, 20);
  assert.equal(recent.totalReleases, 23);
  assert.deepEqual(recent.repos, full.repos);
  assert.deepEqual(recent.releases, full.releases.slice(0, 20));
});

test("main skips the network while the full dataset is fresh", () => {
  const tree = makeTree();
  const fresh = validDataset(new Date().toISOString());
  tree.seed(tree.full, fresh);
  tree.seed(tree.recent, { marker: "kept" });
  const res = tree.run();
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests.length, 0);
  assert.match(res.stdout, /cache fresh/);
  assert.deepEqual(tree.read(tree.full), fresh);
  assert.deepEqual(tree.read(tree.recent), { marker: "kept" });
});

test("a fresh cache with no recent file derives the recent file from it", () => {
  const tree = makeTree();
  const fresh = validDataset(new Date().toISOString());
  tree.seed(tree.full, fresh);
  const res = tree.run();
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests.length, 0);
  assert.deepEqual(tree.read(tree.recent), fresh);
});

test("PROJECTBLUEFIN_RELEASES_CACHE_HOURS=0 refetches even a fresh dataset", () => {
  const tree = makeTree();
  tree.seed(tree.full, validDataset(new Date().toISOString()));
  const res = tree.run({
    env: { PROJECTBLUEFIN_RELEASES_CACHE_HOURS: "0" },
    routes: {
      "org:-": orgRoute([repoNode("server")]),
      "repo:server:-": releasesRoute([release("s9", "2026-12-29T00:00:00Z")]),
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.requests.length > 0);
  assert.deepEqual(
    tree.read(tree.full).releases.map((r) => r.id),
    ["server:s9"],
  );
});

test("without a token and no dataset, both files say unavailable and the build continues", () => {
  const tree = makeTree();
  const res = tree.run({ token: null });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests.length, 0);
  assert.match(res.stderr, /GITHUB_TOKEN or GH_TOKEN is not set/);
  for (const file of [tree.full, tree.recent]) {
    const payload = tree.read(file);
    assert.equal(payload.unavailable, true);
    assert.match(payload.stateReason, /GITHUB_TOKEN or GH_TOKEN is not set/);
    assert.deepEqual(payload.releases, []);
  }
});

test("GH_TOKEN is accepted when GITHUB_TOKEN is unset", () => {
  const tree = makeTree();
  const res = tree.run({
    token: null,
    env: { GH_TOKEN: "gh-token" },
    routes: { "org:-": orgRoute([]) },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests[0].headers.authorization, "Bearer gh-token");
});

test("without a token, a valid stale dataset is kept untouched", () => {
  const tree = makeTree();
  const stale = validDataset();
  tree.seed(tree.full, stale);
  const res = tree.run({ token: null });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.requests.length, 0);
  assert.deepEqual(tree.read(tree.full), stale);
  assert.equal(fs.existsSync(tree.recent), false);
});

test("an HTTP failure keeps a valid stale dataset and exits 0", () => {
  const tree = makeTree();
  const stale = validDataset();
  tree.seed(tree.full, stale);
  tree.seed(tree.recent, stale);
  const res = tree.run({ routes: { "org:-": { status: 502 } } });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /GitHub GraphQL returned HTTP 502/);
  assert.deepEqual(tree.read(tree.full), stale);
  assert.deepEqual(tree.read(tree.recent), stale);
});

test("a failure part-way through the repos keeps the stale dataset rather than a partial one", () => {
  const tree = makeTree();
  const stale = validDataset();
  tree.seed(tree.full, stale);
  const res = tree.run({
    routes: {
      "org:-": orgRoute([repoNode("chairlift"), repoNode("server")]),
      "repo:chairlift:-": releasesRoute([
        release("v9", "2026-12-01T00:00:00Z"),
      ]),
      "repo:server:-": { error: "socket hang up" },
    },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /socket hang up/);
  assert.deepEqual(tree.read(tree.full), stale);
});

test("GraphQL errors with no usable dataset write an unavailable payload naming the error", () => {
  const tree = makeTree();
  // An earlier unavailable payload is not a dataset worth keeping.
  tree.seed(tree.full, { ...validDataset(), unavailable: true });
  const res = tree.run({
    routes: {
      "org:-": {
        errors: [{ message: "API rate limit exceeded" }, { message: "again" }],
      },
    },
  });
  assert.equal(res.status, 0, res.stderr);
  for (const file of [tree.full, tree.recent]) {
    const payload = tree.read(file);
    assert.equal(payload.unavailable, true);
    assert.match(
      payload.stateReason,
      /GitHub GraphQL error: API rate limit exceeded; again/,
    );
  }
});

test("an unparseable or empty existing dataset is replaced on failure", () => {
  const empty = JSON.stringify({ ...validDataset(), releases: [] });
  for (const seeded of ["{not json", empty]) {
    const tree = makeTree();
    fs.mkdirSync(path.dirname(tree.full), { recursive: true });
    fs.writeFileSync(tree.full, seeded);
    const res = tree.run({ routes: { "org:-": { status: 500 } } });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(tree.read(tree.full).unavailable, true);
  }
});
