const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const files = [
  "fetch-projectbluefin-releases.mjs",
  "fetch-factory-stats.js",
  "lib/gh.js",
  "lib/request-queue.js",
  "lib/seed-cache.js",
  "lib/projectbluefin-releases.mjs",
];

function runFailure(t, recent, withToken) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "release-fallback-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "scripts", "lib"), { recursive: true });
  for (const file of files) {
    fs.copyFileSync(
      path.join(__dirname, file),
      path.join(root, "scripts", file),
    );
  }
  fs.symlinkSync(
    path.join(__dirname, "..", "node_modules"),
    path.join(root, "node_modules"),
    "dir",
  );
  const data = path.join(root, "static", "data");
  fs.mkdirSync(data, { recursive: true });
  const recentPath = path.join(data, "projectbluefin-releases-recent.json");
  if (recent !== null) fs.writeFileSync(recentPath, recent);
  const stub = path.join(root, "offline.mjs");
  fs.writeFileSync(
    stub,
    'globalThis.fetch = async () => { throw new Error("offline"); };',
  );
  const env = { ...process.env };
  delete env.GITHUB_TOKEN;
  delete env.GH_TOKEN;
  delete env.PROJECTBLUEFIN_RELEASES_CACHE_HOURS;
  if (withToken) env.GH_TOKEN = "test-token";
  const result = spawnSync(
    process.execPath,
    ["--import", stub, path.join(root, "scripts", files[0])],
    { env, encoding: "utf8", timeout: 10000 },
  );
  assert.equal(result.status, 0, result.stderr);
  return {
    recent: fs.readFileSync(recentPath, "utf8"),
    full: JSON.parse(
      fs.readFileSync(path.join(data, "projectbluefin-releases.json"), "utf8"),
    ),
    stderr: result.stderr,
  };
}

for (const withToken of [false, true]) {
  const failure = withToken ? "network failure" : "missing token";
  test(`${failure} preserves a valid recent-only seed`, (t) => {
    const seed = '{ "unavailable": false, "releases": [{ "id": "saved" }] }\n';
    const result = runFailure(t, seed, withToken);
    assert.equal(result.recent, seed);
    assert.equal(result.full.unavailable, true);
    assert.match(result.stderr, withToken ? /offline/ : /not set/);
  });
  test(`${failure} replaces missing or invalid recent data with an unavailable payload`, (t) => {
    for (const seed of [
      null,
      "invalid json",
      '{"unavailable":false,"releases":[]}',
      '{"unavailable":true,"releases":[{}]}',
    ]) {
      const result = runFailure(t, seed, withToken);
      assert.equal(JSON.parse(result.recent).unavailable, true);
      assert.equal(result.full.unavailable, true);
    }
  });
}
