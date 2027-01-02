const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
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

test("pages.yml prepares server docs once in data and skips re-fetch in build shards", () => {
  const dataSteps = workflow.jobs.data.steps;
  const checkout = findStep(dataSteps, "Checkout projectbluefin/server docs");
  assert.equal(checkout.with.repository, "projectbluefin/server");
  assert.equal(checkout.with["sparse-checkout"], "docs");
  assert.equal(checkout.with["persist-credentials"], false);

  const prepare = findStep(dataSteps, "Prepare Bluefin Server docs");
  assert.equal(prepare.env.SERVER_DOCS_DIR, ".server-docs-src/docs");

  const upload = findStep(dataSteps, "Upload server docs");
  assert.equal(upload.with.name, "server-docs");
  assert.equal(upload.with.path, "docs/server");

  const buildSteps = workflow.jobs.build.steps;
  const download = buildSteps.find((s) => s.name === "Download server docs");
  assert.ok(download, "Expected Download server docs step in jobs.build");
  assert.equal(download.with.name, "server-docs");
  assert.equal(download.with.path, "docs/server");

  const buildStep = buildSteps.find(
    (s) => s.name === "Build website (${{ matrix.part }})",
  );
  assert.equal(buildStep.env.SKIP_FETCH_SERVER_DOCS, "1");
});

test("every cosign-installer step pins cosign-release", () => {
  const workflowsDir = join(__dirname, "../.github/workflows");
  const installSteps = readdirSync(workflowsDir)
    .filter((name) => /\.ya?ml$/.test(name))
    .flatMap((name) => {
      const { jobs } = yaml.load(
        readFileSync(join(workflowsDir, name), "utf8"),
      );
      return Object.values(jobs)
        .flatMap((job) => job.steps ?? [])
        .filter((step) => step.uses?.startsWith("sigstore/cosign-installer@"))
        .map((step) => ({ name, step }));
    });

  assert.ok(installSteps.length > 0, "Expected cosign-installer steps");
  for (const { name, step } of installSteps) {
    assert.match(
      step.with?.["cosign-release"] ?? "",
      /^v\d+\.\d+\.\d+$/,
      `${name} must set cosign-release`,
    );
  }
});
