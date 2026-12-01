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

// Declarations and function/arrow expressions bound to the name.
const TOKEN_DEFINITION =
  /function\s+githubToken\s*\(|\b(?:const|let|var)\s+githubToken\s*=/;
// Any mention counts: object key, bracket assignment, or Headers.set().
const API_VERSION_HEADER = /x-github-api-version/i;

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
    .filter(({ text }) => TOKEN_DEFINITION.test(text))
    .map(({ name }) => name);
  assert.deepEqual(
    offenders,
    [],
    "import githubToken from lib/request-queue.js (CJS) or lib/gh.js (ESM)",
  );
});

test("no fetch script pins x-github-api-version by hand", () => {
  const offenders = fetchSources()
    .filter(({ text }) => API_VERSION_HEADER.test(text))
    .map(({ name }) => name);
  assert.deepEqual(
    offenders,
    [],
    "build headers with githubHeaders() from lib/request-queue.js or lib/gh.js",
  );
});
