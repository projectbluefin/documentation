// Guards the single GitHub API token and header contract
// (projectbluefin/documentation#1232). Token lookup and the pinned
// x-github-api-version header live in scripts/lib/gh.js (ESM) and
// scripts/lib/request-queue.js (CJS). A fetcher that restates either one can
// drift from the others without any test noticing, so this fails on the
// first new copy instead.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SCRIPTS_DIR = __dirname;

function fetchSources() {
  return fs
    .readdirSync(SCRIPTS_DIR)
    .filter((name) => /\.(c|m)?js$/.test(name))
    .filter((name) => !/\.test\.(c|m)?js$/.test(name))
    .map((name) => ({
      name,
      text: fs.readFileSync(path.join(SCRIPTS_DIR, name), "utf8"),
    }));
}

test("no fetch script defines its own githubToken()", () => {
  const offenders = fetchSources()
    .filter(({ text }) => /function\s+githubToken\s*\(/.test(text))
    .map(({ name }) => name);
  assert.deepEqual(
    offenders,
    [],
    "import githubToken from lib/request-queue.js (CJS) or lib/gh.js (ESM)",
  );
});

test("no fetch script pins x-github-api-version by hand", () => {
  const offenders = fetchSources()
    .filter(({ text }) => /["']x-github-api-version["']\s*:/i.test(text))
    .map(({ name }) => name);
  assert.deepEqual(
    offenders,
    [],
    "build headers with githubHeaders() from lib/request-queue.js or lib/gh.js",
  );
});
