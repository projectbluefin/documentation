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

test("cleanReleaseBody helpers strip redundant headings, fold verification, drop GoReleaser footer, and shift headings", () => {
  const { cleanReleaseBodyHtml, isBotAuthor, titleIncludesTag } = loadTsxModule(
    path.join(__dirname, "../src/utils/cleanReleaseBody.ts"),
  );

  assert.equal(isBotAuthor("github-actions[bot]"), true);
  assert.equal(isBotAuthor("Renovate"), true);
  assert.equal(isBotAuthor("castrojo"), false);

  assert.equal(titleIncludesTag("Bluefin Common 26.12.1", "26.12.1"), true);
  assert.equal(
    titleIncludesTag("Bluefin Server 26.12.3331", "v26.12.3331"),
    true,
  );
  assert.equal(
    titleIncludesTag("Bluefin ISOs 26.11.7 (stable)", "26.11.7-stable"),
    false,
  );

  const raw = [
    "<h2>Weekly Snapshot: 26.12.1</h2><hr />",
    "<h2>Changelog</h2>",
    "<h2>Verifying this release</h2>",
    "<p>Run cosign verify-blob.</p>",
    "<h2>Bug Fixes</h2>",
    "<h3>Core</h3>",
    "<ul><li>Fixed crash</li></ul>",
    '<hr /><p><em>Released with <a href="https://goreleaser.com">GoReleaser</a>!</em></p>',
  ].join("\n");

  const cleaned = cleanReleaseBodyHtml(raw, {
    repo: "common",
    name: "Bluefin Common 26.12.1",
    tagName: "26.12.1",
  });

  assert.doesNotMatch(cleaned, /Weekly Snapshot: 26\.12\.1/);
  assert.doesNotMatch(cleaned, />Changelog</);
  assert.doesNotMatch(cleaned, /Released with/);
  assert.match(
    cleaned,
    /<details class="release-verify-details"><summary>Verifying this release \(cosign &amp; checksums\)<\/summary>/,
  );
  assert.match(cleaned, /<h4>Bug Fixes<\/h4>/);
  assert.match(cleaned, /<h5>Core<\/h5>/);
  assert.doesNotMatch(cleaned, /<h[123]\b/i);
});

test("GitHubReleaseCard hides bot authors, deduplicates tag chips, removes redundant footer, and keeps heading hierarchy", () => {
  const dataset = {
    generatedAt: "2026-12-24T06:00:00Z",
    org: "projectbluefin",
    unavailable: false,
    totalReleases: 2,
    repos: [
      {
        name: "common",
        count: 1,
        isArchived: false,
        latestPublishedAt: "2026-12-18T12:00:00Z",
      },
      {
        name: "iso",
        count: 1,
        isArchived: false,
        latestPublishedAt: "2026-12-17T12:00:00Z",
      },
    ],
    releases: [
      makeRelease({
        id: "common:26.12.1",
        repo: "common",
        name: "Bluefin Common 26.12.1",
        tagName: "26.12.1",
        publishedAt: "2026-12-18T12:00:00Z",
        bodyHtml:
          "<h2>Weekly Snapshot: 26.12.1</h2><hr /><h2>Bug Fixes</h2><ul><li>Fix</li></ul>",
        author: {
          login: "github-actions[bot]",
          avatarUrl: "https://avatars.githubusercontent.com/in/15368?v=4",
          url: "https://github.com/apps/github-actions",
        },
      }),
      makeRelease({
        id: "iso:26.11.7-stable",
        repo: "iso",
        name: "Bluefin ISOs 26.11.7 (stable)",
        tagName: "26.11.7-stable",
        publishedAt: "2026-12-17T12:00:00Z",
        bodyHtml: "<p>ISO notes.</p>",
        author: {
          login: "castrojo",
          avatarUrl: "https://avatars.githubusercontent.com/u/1264109?v=4",
          url: "https://github.com/castrojo",
        },
      }),
    ],
  };

  const html = renderChangelogsFeed(dataset);
  assert.doesNotMatch(html, /@github-actions\[bot\]/);
  assert.match(html, /@castrojo/);
  assert.doesNotMatch(html, /<code[^>]*>26\.12\.1<\/code>/);
  assert.match(html, /<code[^>]*>26\.11\.7-stable<\/code>/);
  assert.doesNotMatch(html, /Weekly Snapshot: 26\.12\.1/);
  assert.match(html, /<h4>Bug Fixes<\/h4>/);
  assert.doesNotMatch(html, /<footer\b/);
  assert.match(html, /aria-live="polite"/);
  assert.equal(renderChangelogsFeed(dataset), html);
});

test("cleanReleaseBodyHtml never skips a heading level under the h3 card title", () => {
  const { cleanReleaseBodyHtml } = loadTsxModule(
    path.join(__dirname, "../src/utils/cleanReleaseBody.ts"),
  );
  const release = { repo: "iso", name: "ISOs 1", tagName: "1" };
  const levels = (html) =>
    [...cleanReleaseBodyHtml(html, release).matchAll(/<h([1-6])\b/gi)].map(
      (m) => Number(m[1]),
    );

  assert.deepEqual(
    levels("<h3>Core</h3><p>a</p><h3>Docs</h3><p>b</p>"),
    [4, 4],
  );
  assert.deepEqual(levels("<h2>Fixes</h2><h4>Core</h4><p>a</p>"), [4, 5]);
  assert.deepEqual(
    levels("<h2>A</h2><h3>B</h3><h4>C</h4><h2>D</h2>"),
    [4, 5, 6, 4],
  );
  assert.match(
    cleanReleaseBodyHtml('<h3 id="x">Core</h3><p>a</p>', release),
    /<h4 id="x">Core<\/h4>/,
  );
});

test("resolveSourceParam ignores a source that is not in the list", () => {
  const { resolveSourceParam } = loadTsxModule(
    path.join(__dirname, "../src/utils/changelogSource.ts"),
  );
  const known = ["common", "iso"];
  assert.equal(resolveSourceParam("common", known), "common");
  assert.equal(resolveSourceParam("nope", known), "all");
  assert.equal(resolveSourceParam(null, known), "all");
});
