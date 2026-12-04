const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const yaml = require("js-yaml");

const workflow = yaml.load(
  readFileSync(join(__dirname, "../.github/workflows/pdf.yml"), "utf8"),
);

function assertSafeWriteJob(workflow) {
  const writeJobs = Object.entries(workflow.jobs).filter(([, job]) => {
    const permissions = job.permissions ?? workflow.permissions;
    return permissions === "write-all" || permissions?.contents === "write";
  });

  assert.equal(writeJobs.length, 1, "Expected one job with contents: write");

  for (const [name, job] of writeJobs) {
    for (const step of job.steps) {
      assert.doesNotMatch(
        step.run ?? "",
        /\b(npm|npx|yarn|pnpm|corepack)\b/,
        `${name}: ${step.name ?? step.id ?? "unnamed step"} runs a package command with contents: write`,
      );
      assert.doesNotMatch(
        step.uses ?? "",
        /^actions\/(checkout@|setup-node@|cache[@/])/,
        `${name}: ${step.name ?? step.id ?? "unnamed step"} uses checkout, setup-node, or cache with contents: write`,
      );
    }
  }
}

test("the PDF workflow keeps package commands, checkout, and caches out of the write job", () => {
  assertSafeWriteJob(workflow);
});

for (const step of [
  ...["npm", "npx", "yarn", "pnpm", "corepack"].map((command) => ({
    run: `${command} foo`,
  })),
  ...[
    "actions/checkout@sha",
    "actions/setup-node@sha",
    "actions/cache@sha",
    "actions/cache/restore@sha",
    "actions/cache/save@sha",
  ].map((uses) => ({ uses })),
]) {
  test(`the PDF write job rejects ${step.run ?? step.uses}`, () => {
    const modified = structuredClone(workflow);
    modified.jobs.release.steps.push(step);
    assert.throws(() => assertSafeWriteJob(modified), assert.AssertionError);
  });
}
