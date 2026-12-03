const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const yaml = require("js-yaml");

const workflow = yaml.load(
  readFileSync(join(__dirname, "../.github/workflows/pdf.yml"), "utf8"),
);

test("the PDF workflow never runs npm with repository write access", () => {
  const writeJobs = Object.entries(workflow.jobs).filter(([, job]) => {
    const permissions = job.permissions ?? workflow.permissions;
    return permissions === "write-all" || permissions?.contents === "write";
  });

  assert.equal(writeJobs.length, 1, "Expected one job with contents: write");

  for (const [name, job] of writeJobs) {
    for (const step of job.steps) {
      assert.doesNotMatch(
        step.run ?? "",
        /\bnpm\b/,
        `${name}: ${step.name ?? step.id ?? "unnamed step"} runs npm with contents: write`,
      );
    }
  }
});
