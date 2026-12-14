import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// fetch-homebrew-tap-downloads.js main() (the cache check, both fetchers and
// the "keep the last good data" fallback) runs here as a black box. The script
// and its imports are copied into a throwaway tree that mirrors the repo
// layout (scripts/ next to static/data/), so a run never touches the real
// static/data, and globalThis.fetch is replaced by a preload module that
// answers from per-test routes.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = "fetch-homebrew-tap-downloads.js";
const FILES = [
  SCRIPT,
  "fetch-factory-stats.js",
  "lib/gh.js",
  "lib/seed-cache.js",
];
const SEED_AT = "2026-01-01T00:00:00.000Z";

// ROUTES is a list of { match, status, body } or { match, error }. The first
// route whose `match` is a substring of the URL answers; an unmatched URL
// rejects like a network outage. A string body is sent as-is (raw cask
// source), anything else as JSON.
const PRELOAD = `
import fs from "node:fs";
const routes = JSON.parse(process.env.ROUTES || "[]");
globalThis.fetch = async (url) => {
  const u = String(url);
  fs.appendFileSync(process.env.STUB_LOG, u + "\\n");
  const route = routes.find((r) => u.includes(r.match));
  if (!route) throw new Error("simulated network outage");
  if (route.error) throw new Error(route.error);
  const body =
    typeof route.body === "string" ? route.body : JSON.stringify(route.body ?? null);
  return new Response(body, { status: route.status ?? 200 });
};
`;

const trees = [];
test.after(() => {
  for (const root of trees) fs.rmSync(root, { recursive: true, force: true });
});

function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-homebrew-tap-"));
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
  const out = path.join(dataDir, "homebrew-tap-downloads.json");
  const log = path.join(root, "requests.log");
  fs.writeFileSync(log, "");
  return {
    seed(value) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(out, JSON.stringify(value));
    },
    run({ routes = [], args = ["--force"] } = {}) {
      const env = { ...process.env };
      delete env.GITHUB_TOKEN;
      delete env.GH_TOKEN;
      delete env.HOMEBREW_TAP_CACHE_HOURS;
      env.ROUTES = JSON.stringify(routes);
      env.STUB_LOG = log;
      const res = spawnSync(
        process.execPath,
        ["--import", preload, path.join(root, "scripts", SCRIPT), ...args],
        { env, encoding: "utf8", timeout: 30000 },
      );
      const requests = fs.readFileSync(log, "utf8").split("\n").filter(Boolean);
      fs.writeFileSync(log, "");
      return { ...res, requests };
    },
    read() {
      return JSON.parse(fs.readFileSync(out, "utf8"));
    },
  };
}

// ── fixtures ──────────────────────────────────────────────────────────────

const CASK_RB = `
cask "chairlift" do
  version "1.2.0"
  url "https://github.com/projectbluefin/chairlift/releases/download/v#{version}/chairlift_#{version}_linux_#{arch}.tar.gz"
end
`;

function brewRoute(window, count) {
  return {
    match: `analytics/cask-install/${window}.json`,
    body: {
      start_date: "2026-11-01",
      end_date: "2026-12-01",
      items: [{ number: 7, cask: "projectbluefin/tap/chairlift", count }],
    },
  };
}

const GITHUB_ROUTES = [
  { match: "contents/Casks/chairlift.rb", body: CASK_RB },
  {
    match: "contents/Casks",
    body: [{ type: "file", name: "chairlift.rb" }],
  },
  {
    match: "repos/projectbluefin/chairlift/releases",
    body: [
      {
        tag_name: "v1.2.0",
        published_at: "2026-12-01T00:00:00Z",
        assets: [
          { name: "chairlift_1.2.0_linux_amd64.tar.gz", download_count: 40 },
          { name: "chairlift_1.2.0_linux_arm64.tar.gz", download_count: 2 },
        ],
      },
    ],
  },
];

const ALL_BREW = [
  brewRoute("30d", "10"),
  brewRoute("90d", "20"),
  brewRoute("365d", "30"),
];

function seedWindow(total) {
  return {
    startDate: "2025-01-01",
    endDate: "2025-12-31",
    totalInstalls: total,
    items: [
      {
        id: "chairlift",
        fullName: "projectbluefin/tap/chairlift",
        name: "chairlift",
        kind: "cask",
        rank: 9,
        count: total,
        percent: null,
      },
    ],
    unavailable: false,
    stateReason: null,
  };
}

function seedPayload(extra = {}) {
  return {
    schemaVersion: 1,
    tap: "projectbluefin/tap",
    generatedAt: SEED_AT,
    unavailable: false,
    stateReason: null,
    homebrew: {
      source: "seed",
      unavailable: false,
      stateReason: null,
      windows: {
        "30d": seedWindow(100),
        "90d": seedWindow(200),
        "365d": seedWindow(300),
      },
    },
    releases: {
      source: "seed",
      unavailable: false,
      stateReason: null,
      totalDownloads: 36593,
      byArch: { amd64: 30000, arm64: 6593, noarch: 0 },
      packages: [{ cask: "chairlift", totalDownloads: 36593 }],
    },
    ...extra,
  };
}

const KEPT = `kept previous data from ${SEED_AT}`;

// ── runs ──────────────────────────────────────────────────────────────────

test("fresh data replaces the seed when both sources answer", () => {
  const t = makeTree();
  t.seed(seedPayload());
  const res = t.run({ routes: [...ALL_BREW, ...GITHUB_ROUTES] });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read();
  assert.equal(out.unavailable, false);
  assert.notEqual(out.generatedAt, SEED_AT);
  assert.equal(out.homebrew.windows["30d"].totalInstalls, 10);
  assert.equal(out.homebrew.windows["365d"].totalInstalls, 30);
  assert.equal(out.homebrew.windows["90d"].stateReason, null);
  assert.equal(out.releases.totalDownloads, 42);
  assert.deepEqual(out.releases.byArch, { amd64: 40, arm64: 2, noarch: 0 });
  assert.equal(out.releases.stateReason, null);
});

test("an outage of both sources keeps the seed and its timestamp", () => {
  const t = makeTree();
  t.seed(seedPayload());
  const res = t.run();
  assert.equal(res.status, 0, res.stderr);
  const out = t.read();
  assert.equal(out.unavailable, false);
  assert.equal(out.generatedAt, SEED_AT);
  assert.equal(out.homebrew.unavailable, false);
  for (const [w, total] of [
    ["30d", 100],
    ["90d", 200],
    ["365d", 300],
  ]) {
    const win = out.homebrew.windows[w];
    assert.equal(win.unavailable, false, w);
    assert.equal(win.totalInstalls, total, w);
    assert.equal(win.items.length, 1, w);
    assert.match(win.stateReason, new RegExp(`^${KEPT}: .*${w}.*outage`), w);
  }
  assert.equal(out.releases.unavailable, false);
  assert.equal(out.releases.totalDownloads, 36593);
  assert.deepEqual(out.releases.packages, seedPayload().releases.packages);
  assert.match(
    out.releases.stateReason,
    new RegExp(`^${KEPT}: GitHub release`),
  );
});

test("one failing Homebrew window keeps only that window from the seed", () => {
  const t = makeTree();
  t.seed(seedPayload());
  const res = t.run({
    routes: [
      brewRoute("30d", "10"),
      { match: "analytics/cask-install/90d.json", status: 503, body: "busy" },
      brewRoute("365d", "30"),
      ...GITHUB_ROUTES,
    ],
  });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read();
  const { windows } = out.homebrew;
  assert.equal(windows["30d"].totalInstalls, 10);
  assert.equal(windows["30d"].stateReason, null);
  assert.equal(windows["365d"].totalInstalls, 30);
  assert.equal(windows["90d"].unavailable, false);
  assert.equal(windows["90d"].totalInstalls, 200);
  assert.match(windows["90d"].stateReason, new RegExp(`^${KEPT}: .*HTTP 503`));
  assert.equal(out.releases.totalDownloads, 42);
  assert.notEqual(out.generatedAt, SEED_AT);
});

test("a GitHub outage keeps the seed's release downloads", () => {
  const t = makeTree();
  t.seed(seedPayload());
  const res = t.run({ routes: ALL_BREW });
  assert.equal(res.status, 0, res.stderr);
  const out = t.read();
  assert.equal(out.homebrew.windows["30d"].totalInstalls, 10);
  assert.equal(out.releases.unavailable, false);
  assert.equal(out.releases.totalDownloads, 36593);
  assert.deepEqual(out.releases.byArch, seedPayload().releases.byArch);
  assert.match(
    out.releases.stateReason,
    new RegExp(`^${KEPT}: GitHub release`),
  );
});

test("an outage with no seed writes the unavailable payload and exits 0", () => {
  const t = makeTree();
  const res = t.run();
  assert.equal(res.status, 0, res.stderr);
  const out = t.read();
  assert.equal(out.unavailable, true);
  assert.match(out.stateReason, /Homebrew analytics windows unavailable/);
  assert.equal(out.releases.totalDownloads, null);
  for (const w of ["30d", "90d", "365d"]) {
    assert.equal(out.homebrew.windows[w].unavailable, true, w);
    assert.equal(out.homebrew.windows[w].totalInstalls, null, w);
  }
});

test("an unavailable seed is not passed off as kept data", () => {
  const t = makeTree();
  const seed = seedPayload();
  seed.releases = {
    ...seed.releases,
    unavailable: true,
    stateReason: "GitHub release downloads unavailable: earlier outage",
    totalDownloads: null,
    packages: [],
  };
  seed.homebrew.windows["90d"] = {
    ...seed.homebrew.windows["90d"],
    unavailable: true,
    totalInstalls: null,
    items: [],
  };
  t.seed(seed);
  const res = t.run();
  assert.equal(res.status, 0, res.stderr);
  const out = t.read();
  assert.equal(out.releases.unavailable, true);
  assert.doesNotMatch(out.releases.stateReason, /kept previous data/);
  assert.equal(out.homebrew.windows["90d"].unavailable, true);
  assert.equal(out.homebrew.windows["30d"].totalInstalls, 100);
});

test("a recent seed is skipped only when nothing in it is degraded", () => {
  const t = makeTree();
  const now = new Date().toISOString();
  t.seed(seedPayload({ generatedAt: now }));
  const clean = t.run({ args: [] });
  assert.equal(clean.status, 0, clean.stderr);
  assert.deepEqual(clean.requests, []);
  assert.match(clean.stdout, /cache fresh/);

  const degraded = seedPayload({ generatedAt: now });
  degraded.releases.stateReason = `${KEPT}: GitHub release downloads unavailable: x`;
  t.seed(degraded);
  const res = t.run({ args: [] });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.requests.length > 0, "a degraded seed must be refetched");
});
