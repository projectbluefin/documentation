const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const yaml = require("js-yaml");

const workflow = yaml.load(
  readFileSync(join(__dirname, "../.github/workflows/pages.yml"), "utf8"),
);

function findStep(steps, name) {
  const step = steps.find((entry) => entry.name === name);
  assert.ok(step, `Expected step "${name}" in jobs.data.steps`);
  return step;
}

test("pages.yml triggers on dakota-release and server-release and exposes manual refresh_sbom input", () => {
  const dispatchTypes = workflow.on?.repository_dispatch?.types ?? [];
  assert.ok(
    dispatchTypes.includes("dakota-release"),
    "Expected repository_dispatch.types to include dakota-release",
  );
  assert.ok(
    dispatchTypes.includes("server-release"),
    "Expected repository_dispatch.types to include server-release",
  );

  assert.deepEqual(workflow.on?.workflow_dispatch?.inputs?.refresh_sbom, {
    description: "Refresh SBOM attestations before building",
    type: "boolean",
    default: false,
  });
});

test("pages.yml refreshes SBOMs on cache miss, repository_dispatch, or refresh_sbom input", () => {
  const steps = workflow.jobs.data.steps;

  for (const name of [
    "Install cosign",
    "Install oras",
    "Fetch SBOM attestations",
  ]) {
    const step = findStep(steps, name);
    assert.match(
      step.if ?? "",
      /steps\.sbom-cache\.outputs\.cache-matched-key == ''/,
    );
    assert.match(step.if ?? "", /github\.event_name == 'repository_dispatch'/);
    assert.match(step.if ?? "", /inputs\.refresh_sbom == true/);
  }

  const fetchSbomIndex = steps.findIndex(
    (s) => s.name === "Fetch SBOM attestations",
  );
  const fetchDataIndex = steps.findIndex((s) => s.name === "Fetch data");
  assert.ok(
    fetchSbomIndex >= 0 && fetchDataIndex > fetchSbomIndex,
    "Fetch SBOM attestations must run before Fetch data",
  );
});

test("pages.yml validates and saves refreshed SBOM cache only outside PRs and merge_group", () => {
  const steps = workflow.jobs.data.steps;
  const validateStep = findStep(steps, "Validate refreshed SBOM cache");
  assert.equal(validateStep.id, "sbom-valid");
  assert.match(validateStep.if ?? "", /github\.event_name != 'pull_request'/);
  assert.match(validateStep.if ?? "", /github\.event_name != 'merge_group'/);

  const saveStep = findStep(steps, "Save SBOM attestation cache");
  assert.equal(saveStep.if, "steps.sbom-valid.outputs.valid == 'true'");
  assert.match(saveStep.uses ?? "", /^actions\/cache\/save@/);
  assert.equal(saveStep.with?.key, "github-data-sbom-v2-${{ github.run_id }}");
  assert.match(
    saveStep.with?.path ?? "",
    /static\/data\/sbom-attestations\.json/,
  );
  assert.match(
    saveStep.with?.path ?? "",
    /static\/data\/sbom-attestations-frontend\.json/,
  );
});
