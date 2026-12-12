const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadTsxModule } = require("./lib/load-tsx");

const COMPONENT_PATH = path.join(
  __dirname,
  "..",
  "src",
  "components",
  "ChangelogsFeed.tsx",
);

const FIXTURE_DATASET = {
  generatedAt: "2026-12-12T05:00:00Z",
  org: "projectbluefin",
  unavailable: false,
  totalReleases: 2,
  repos: [
    { name: "finpilot", count: 1, isArchived: false },
    { name: "chairlift", count: 1, isArchived: false },
  ],
  releases: [
    {
      id: "finpilot:stable-20261212",
      repo: "finpilot",
      repoUrl: "https://github.com/projectbluefin/finpilot",
      repoDescription: null,
      isArchived: false,
      name: "stable-20261212: Stable",
      tagName: "stable-20261212",
      url: "https://github.com/projectbluefin/finpilot/releases/tag/stable-20261212",
      publishedAt: "2026-12-12T04:00:00Z",
      isPrerelease: false,
      bodyHtml: "<p>Daily finpilot promotion.</p>",
      author: null,
      contributors: [],
    },
    {
      id: "chairlift:v26.12.1",
      repo: "chairlift",
      repoUrl: "https://github.com/projectbluefin/chairlift",
      repoDescription: null,
      isArchived: false,
      name: "v26.12.1",
      tagName: "v26.12.1",
      url: "https://github.com/projectbluefin/chairlift/releases/tag/v26.12.1",
      publishedAt: "2026-12-02T15:06:01Z",
      isPrerelease: false,
      bodyHtml: "<p>Setup assistant updates.</p>",
      author: null,
      contributors: [],
    },
  ],
};

function loadChangelogsFeed() {
  return loadTsxModule(COMPONENT_PATH, (id) => {
    if (id.endsWith(".css")) return {};
    if (id === "@docusaurus/useBaseUrl") return (p) => p;
    if (id === "@theme/Heading") {
      return ({ as: Tag = "h2", children, ...rest }) =>
        React.createElement(Tag, rest, children);
    }
    if (id.endsWith("projectbluefin-releases-recent.json")) {
      return FIXTURE_DATASET;
    }
    if (id.endsWith("weeklyReports")) {
      return { WEEKLY_REPORTS: [] };
    }
    if (id.endsWith("dakotaRelease")) {
      return { PINNED_OS_EVENTS: [] };
    }
    if (id.endsWith("OsReleaseCard")) {
      return () => null;
    }
    if (id.endsWith("WeeklyReportCard")) {
      return () => null;
    }
    if (id.endsWith("GitHubReleaseCard")) {
      return ({ release }) =>
        React.createElement(
          "article",
          { "data-release-id": release.id },
          release.id,
        );
    }
    return undefined;
  }).default;
}

test("ChangelogsFeed hides finpilot from All updates by default while keeping it in Source selector", () => {
  const ChangelogsFeed = loadChangelogsFeed();
  const html = renderToStaticMarkup(React.createElement(ChangelogsFeed));

  assert.match(html, /data-release-id="chairlift:v26\.12\.1"/);
  assert.doesNotMatch(html, /data-release-id="finpilot:stable-20261212"/);
  assert.match(html, /<option value="finpilot">Finpilot \(1\)<\/option>/);
  assert.match(html, /All updates \(1\)<\/option>/);
  assert.match(html, /1 of 1 updates/);
});
