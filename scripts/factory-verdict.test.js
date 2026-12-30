const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");

const dashboardPath = path.join(
  __dirname,
  "..",
  "src",
  "components",
  "HiveFactoryDashboard.tsx",
);
const configPath = path.join(__dirname, "..", "docusaurus.config.ts");

function loadDashboardModule() {
  const { outputText } = ts.transpileModule(
    fs.readFileSync(dashboardPath, "utf8"),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
      },
    },
  );
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (id) => {
      if (id.endsWith(".css")) return {};
      if (id.includes("FactoryDataContext")) {
        return {
          useDataset: () => ({
            data: null,
            loading: false,
            reason: null,
          }),
        };
      }
      if (id === "@docusaurus/Link") {
        return { __esModule: true, default: ({ children }) => children };
      }
      if (id === "@theme/Heading") {
        return { __esModule: true, default: ({ children }) => children };
      }
      if (id === "@theme/Layout") {
        return { __esModule: true, default: ({ children }) => children };
      }
      if (id.includes("Sparkline") || id.includes("ActivityCalendar")) {
        return { __esModule: true, default: () => React.createElement("svg") };
      }
      if (id.includes("factory/EChart")) {
        return {
          __esModule: true,
          default: () => React.createElement("figure"),
        };
      }
      if (id.includes("factory/seasonTabs")) {
        const tabsPath = path.join(
          __dirname,
          "..",
          "src",
          "components",
          "factory",
          "seasonTabs.ts",
        );
        const transpiled = ts.transpileModule(
          fs.readFileSync(tabsPath, "utf8"),
          {
            compilerOptions: {
              target: ts.ScriptTarget.ES2020,
              module: ts.ModuleKind.CommonJS,
            },
          },
        );
        const tabsMod = { exports: {} };
        new Function("module", "exports", transpiled.outputText)(
          tabsMod,
          tabsMod.exports,
        );
        return tabsMod.exports;
      }
      if (id.includes("chartTheme"))
        return {
          FX_SEVERITY: {},
          gapSafe: (data) =>
            data.map((value) => (Number.isNaN(value) ? null : (value ?? null))),
        };
      if (id.startsWith("@docusaurus/")) {
        return { __esModule: true, default: () => null };
      }
      return require(id);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

test("docusaurus CSP connect-src allows projectbluefin.github.io and not queue.projectbluefin.io", () => {
  const config = fs.readFileSync(configPath, "utf8");
  assert.ok(
    config.includes("https://projectbluefin.github.io"),
    "CSP should allow projectbluefin.github.io",
  );
  assert.ok(
    !config.includes("https://queue.projectbluefin.io"),
    "CSP should not contain queue.projectbluefin.io",
  );
});

const { computeVerdict } = loadDashboardModule();

const healthyRegistry = {
  snapshot: null,
  registry: { online: true },
  queueData: null,
  agents: [],
  activeAgents: 0,
  depth: 0,
};

test("a healthy registry cannot establish that urgent issues are absent", () => {
  const verdict = computeVerdict({ ...healthyRegistry, p0: null });
  assert.equal(verdict.level, "unknown");
  assert.equal(verdict.headline, "Urgent issues unknown");
});

test("a known failure takes priority while the urgent count stays unknown", () => {
  const verdict = computeVerdict({
    ...healthyRegistry,
    registry: { online: false },
    p0: null,
  });
  assert.equal(verdict.level, "alert");
  assert.match(verdict.detail, /Urgent issues unknown/);
});

test("a signed-in queue distinguishes zero urgent issues from a blocker", () => {
  for (const p0 of [0, 1]) {
    const verdict = computeVerdict({
      ...healthyRegistry,
      queueData: { issues: { p0: Array(p0) } },
      p0,
    });
    assert.equal(verdict.level, p0 === 0 ? "ok" : "alert");
  }
});
