const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const yaml = require("js-yaml");

const workflow = yaml.load(
  readFileSync(join(__dirname, "../.github/workflows/pages.yml"), "utf8"),
);

test("data job runs pull-request code without actions: write", () => {
  const data = workflow.jobs.data;
  assert.notEqual(data.permissions?.actions, "write");
  assert.ok(
    !data.steps.some((s) => s.name === "Prune old node_modules caches"),
    "prune step must not live in the data job",
  );
  assert.ok(data.outputs["node-modules-key"]);
  assert.ok(data.outputs["node-modules-cache-hit"]);
});

test("prune job is main-only, needs data, and holds actions: write", () => {
  const job = workflow.jobs["prune-node-modules-cache"];
  assert.ok(job, "Expected prune-node-modules-cache job");
  const needs = [].concat(job.needs);
  assert.ok(needs.includes("data"));
  assert.match(job.if, /github\.ref == 'refs\/heads\/main'/);
  assert.match(job.if, /node-modules-cache-hit != 'true'/);
  assert.equal(job.permissions.actions, "write");
  assert.equal(job["runs-on"], workflow.jobs.data["runs-on"]);
  const step = job.steps.find((s) => s.name === "Prune old node_modules caches");
  assert.ok(step);
  assert.match(step.env.KEEP_KEY, /needs\.data\.outputs\.node-modules-key/);
  assert.equal(step.env.PREFIX, "node-modules-${{ runner.os }}-");
});

test("prune job starts with the same Harden Runner step as the data job", () => {
  const job = workflow.jobs["prune-node-modules-cache"];
  const harden = workflow.jobs.data.steps[0];
  assert.equal(harden.name, "Harden Runner");
  assert.deepEqual(job.steps[0], harden);
});
