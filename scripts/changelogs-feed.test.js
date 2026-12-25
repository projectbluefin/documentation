const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadTsxModule } = require("./lib/load-tsx");

const CHANGELOGS_FEED_PATH = path.join(
  __dirname,
  "../src/components/ChangelogsFeed.tsx",
);

const cssStub = new Proxy(
  {},
  {
    get: (_target, key) =>
      key === "__esModule" ? true : typeof key === "string" ? key : undefined,
  },
);

function renderChangelogsFeed(releasesData) {
  const mod = loadTsxModule(CHANGELOGS_FEED_PATH, (id) => {
    if (id.endsWith(".css")) return { __esModule: true, default: cssStub };
    if (id === "@docusaurus/useBaseUrl") return (p) => p;
    if (id === "@docusaurus/useDocusaurusContext") {
      return () => ({ siteConfig: { url: "https://docs.projectbluefin.io" } });
    }
    if (id === "@theme/Heading") {
      return ({ as = "h2", children, ...rest }) =>
        React.createElement(as, rest, children);
    }
    if (id === "@site/static/data/projectbluefin-releases-recent.json") {
      return releasesData;
    }
    if (id === "../generated/weeklyReports") {
      return { WEEKLY_REPORTS: [] };
    }
    if (id === "../utils/dakotaRelease") {
      return { PINNED_OS_EVENTS: [] };
    }
    return undefined;
  });
  const ChangelogsFeed = mod.default || mod;
  return renderToStaticMarkup(React.createElement(ChangelogsFeed));
}

function makeRelease(overrides) {
  return {
    id: "server:v26.12.4951",
    repo: "server",
    repoUrl: "https://github.com/projectbluefin/server",
    repoDescription: "Bluefin Server",
    isArchived: false,
    name: "Bluefin Server 26.12.4951",
    tagName: "v26.12.4951",
    url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4951",
    publishedAt: "2026-12-23T23:34:44Z",
    isPrerelease: false,
    bodyHtml: "<p>Release notes.</p>",
    author: {
      login: "github-actions[bot]",
      avatarUrl: "https://avatars.githubusercontent.com/in/15368?v=4",
      url: "https://github.com/apps/github-actions",
    },
    contributors: [],
    ...overrides,
  };
}

test("ChangelogsFeed renders stable Bluefin Server releases and hides prereleases and pre-cutover builds", () => {
  const dataset = {
    generatedAt: "2026-12-24T06:00:00Z",
    org: "projectbluefin",
    unavailable: false,
    totalReleases: 3,
    repos: [
      {
        name: "server",
        count: 2,
        isArchived: false,
        latestPublishedAt: "2026-12-23T23:34:44Z",
      },
    ],
    releases: [
      makeRelease({
        id: "server:v26.12.4984",
        name: "Bluefin Server 26.12.4984",
        tagName: "v26.12.4984",
        url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4984",
        publishedAt: "2026-12-24T05:41:08Z",
        isPrerelease: true,
        bodyHtml: "<p>Testing prerelease notes.</p>",
      }),
      makeRelease(),
      makeRelease({
        id: "server:v26.12.4935",
        name: "Bluefin Server 26.12.4935",
        tagName: "v26.12.4935",
        url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4935",
        publishedAt: "2026-12-23T23:11:21Z",
        isPrerelease: false,
        bodyHtml: "<p>Pre-cutover continuous build.</p>",
      }),
    ],
  };

  const html = renderChangelogsFeed(dataset);
  assert.match(html, /Bluefin Server 26\.12\.4951/);
  assert.match(html, /<option value="server">Bluefin Server \(1\)<\/option>/);
  assert.doesNotMatch(html, /26\.12\.4984/);
  assert.doesNotMatch(html, /26\.12\.4935/);
  assert.doesNotMatch(html, /Pre-release/);
  // Deterministic SSR output
  assert.equal(renderChangelogsFeed(dataset), html);
});

test("ChangelogsFeed excludes a repo whose only recent release is a prerelease from Source options", () => {
  const dataset = {
    generatedAt: "2026-12-24T06:00:00Z",
    org: "projectbluefin",
    unavailable: false,
    totalReleases: 2,
    repos: [
      {
        name: "server",
        count: 1,
        isArchived: false,
        latestPublishedAt: "2026-12-23T23:34:44Z",
      },
      {
        name: "stale-prerelease-repo",
        count: 1,
        isArchived: false,
      },
    ],
    releases: [
      makeRelease(),
      makeRelease({
        id: "stale-prerelease-repo:v2.0.0-rc1",
        repo: "stale-prerelease-repo",
        name: "v2.0.0-rc1",
        tagName: "v2.0.0-rc1",
        url: "https://github.com/projectbluefin/stale-prerelease-repo/releases/tag/v2.0.0-rc1",
        publishedAt: "2026-12-24T05:00:00Z",
        isPrerelease: true,
      }),
      makeRelease({
        id: "stale-prerelease-repo:v1.0.0",
        repo: "stale-prerelease-repo",
        name: "v1.0.0",
        tagName: "v1.0.0",
        url: "https://github.com/projectbluefin/stale-prerelease-repo/releases/tag/v1.0.0",
        publishedAt: "2026-08-01T00:00:00Z",
        isPrerelease: false,
      }),
    ],
  };

  const html = renderChangelogsFeed(dataset);
  assert.match(html, /<option value="server">Bluefin Server \(1\)<\/option>/);
  assert.doesNotMatch(html, /<option value="stale-prerelease-repo">/);
});

test("ChangelogsFeed renders a visible unavailable notice with stateReason", () => {
  const html = renderChangelogsFeed({
    generatedAt: "2026-12-24T06:00:00Z",
    org: "projectbluefin",
    unavailable: true,
    stateReason: "GitHub API unavailable for test.",
    totalReleases: 0,
    repos: [],
    releases: [],
  });

  assert.match(html, /role="status"/);
  assert.match(html, /GitHub release announcements are unavailable\./);
  assert.match(html, /GitHub API unavailable for test\./);
});
