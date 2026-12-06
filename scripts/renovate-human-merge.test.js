const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const repoRoot = path.join(__dirname, "..");

function loadRenovateConfig() {
  return JSON.parse(readFileSync(path.join(repoRoot, "renovate.json"), "utf8"));
}

function extractPushPaths(workflowYaml) {
  const match = workflowYaml.match(/^ {4}paths:\n((?: {6}- .+\n?)+)/m);
  assert.ok(match, "expected deploy workflow to declare push.paths");
  return match[1]
    .trimEnd()
    .split("\n")
    .map((line) => line.replace(/^ {6}- /, "").replace(/^["']|["']$/g, ""));
}

test("every worker deploy trigger path is listed in Renovate's human-merge-paths rule", () => {
  const config = loadRenovateConfig();
  const rules = config.packageRules;
  const humanMergeIndex = rules.findIndex(
    (rule) => rule.additionalBranchPrefix === "human-merge-paths-",
  );
  assert.notEqual(
    humanMergeIndex,
    -1,
    "expected a human-merge-paths- packageRule in renovate.json",
  );

  const humanMergeRule = rules[humanMergeIndex];
  assert.equal(humanMergeRule.automerge, false);

  for (const laterRule of rules.slice(humanMergeIndex + 1)) {
    assert.notEqual(
      laterRule.automerge,
      true,
      "no rule after human-merge-paths- may re-enable automerge",
    );
  }

  const workflowsDir = path.join(repoRoot, ".github", "workflows");
  const deployWorkflows = readdirSync(workflowsDir)
    .filter((name) => name.startsWith("deploy-") && name.endsWith(".yml"))
    .sort();
  assert.ok(deployWorkflows.length >= 2, "expected worker deploy workflows");

  for (const filename of deployWorkflows) {
    const yamlText = readFileSync(path.join(workflowsDir, filename), "utf8");
    for (const triggerPath of extractPushPaths(yamlText)) {
      assert.ok(
        humanMergeRule.matchFileNames.includes(triggerPath),
        `${triggerPath} (from ${filename}) must be in renovate.json human-merge-paths matchFileNames`,
      );
    }
  }
});

test("worker source and wrangler configs are labeled needs-owner-merge while workflows keep pin-only merge", () => {
  const config = loadRenovateConfig();
  const rules = config.packageRules;

  const workerOwnerMergeRule = rules.find(
    (rule) =>
      Array.isArray(rule.matchFileNames) &&
      Array.isArray(rule.addLabels) &&
      rule.addLabels.includes("needs-owner-merge"),
  );
  assert.ok(
    workerOwnerMergeRule,
    "expected a path-scoped needs-owner-merge rule for worker files",
  );
  assert.equal(workerOwnerMergeRule.automerge, false);

  for (const workerPath of [
    "workers/countme-proxy/**",
    "wrangler.countme.toml",
    "workers/knowledge-mcp/**",
    "wrangler.mcp.toml",
  ]) {
    assert.ok(
      workerOwnerMergeRule.matchFileNames.includes(workerPath),
      `${workerPath} must be labeled needs-owner-merge`,
    );
  }

  for (const filePattern of workerOwnerMergeRule.matchFileNames) {
    assert.ok(
      !filePattern.startsWith(".github/workflows/"),
      `publishing workflow ${filePattern} must not carry needs-owner-merge (would block pin-only exception)`,
    );
  }

  const lastRule = rules[rules.length - 1];
  assert.deepEqual(lastRule.matchUpdateTypes, ["major"]);
  assert.equal(lastRule.automerge, false);
  assert.ok(lastRule.addLabels.includes("needs-owner-merge"));
});
