const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadTsxModule } = require("./lib/load-tsx");

const root = path.join(__dirname, "..", "src", "components");

const HomebrewTapDownloadsCharts = loadTsxModule(
  path.join(root, "analytics", "HomebrewTapDownloadsCharts.tsx"),
  (id) => {
    if (id.endsWith(".css")) return {};
    if (id === "@site/static/data/homebrew-tap-downloads.json") {
      return { unavailable: true };
    }
    return undefined;
  },
).default;

function sampleFixture() {
  return {
    schemaVersion: 1,
    tap: "projectbluefin/tap",
    generatedAt: "2026-12-11T21:00:00.000Z",
    unavailable: false,
    stateReason: null,
    homebrew: {
      source:
        "https://formulae.brew.sh/api/analytics/{cask-install,install}/{window}.json",
      unavailable: false,
      stateReason: null,
      windows: {
        "30d": {
          startDate: "2026-11-11",
          endDate: "2026-12-11",
          totalInstalls: 15925,
          items: [
            {
              id: "chairlift",
              fullName: "projectbluefin/tap/chairlift",
              name: "chairlift",
              kind: "cask",
              rank: 65,
              count: 12119,
              percent: 0.27,
            },
            {
              id: "bluefin-report",
              fullName: "projectbluefin/tap/bluefin-report",
              name: "bluefin-report",
              kind: "cask",
              rank: 171,
              count: 3701,
              percent: 0.08,
            },
          ],
          unavailable: false,
          stateReason: null,
        },
        "90d": {
          startDate: "2026-09-12",
          endDate: "2026-12-11",
          totalInstalls: 16993,
          items: [
            {
              id: "chairlift",
              fullName: "projectbluefin/tap/chairlift",
              name: "chairlift",
              kind: "cask",
              rank: 104,
              count: 13114,
              percent: 0.15,
            },
          ],
          unavailable: false,
          stateReason: null,
        },
        "365d": {
          startDate: "2025-12-11",
          endDate: "2026-12-11",
          totalInstalls: 16993,
          items: [
            {
              id: "chairlift",
              fullName: "projectbluefin/tap/chairlift",
              name: "chairlift",
              kind: "cask",
              rank: 293,
              count: 13114,
              percent: 0.05,
            },
          ],
          unavailable: false,
          stateReason: null,
        },
      },
    },
    releases: {
      source:
        "https://api.github.com/repos/projectbluefin/homebrew-tap/contents/Casks",
      unavailable: false,
      stateReason: null,
      totalDownloads: 36587,
      byArch: { amd64: 32882, arm64: 3253, noarch: 452 },
      packages: [
        {
          cask: "chairlift",
          repo: "projectbluefin/chairlift",
          latestVersion: "26.12.6",
          releaseCount: 31,
          totalDownloads: 31374,
          byArch: { amd64: 28289, arm64: 3085, noarch: 0 },
          latestRelease: {
            tag: "v26.12.6",
            publishedAt: "2026-12-09T18:53:52Z",
            downloads: 2485,
          },
          recentReleases: [
            {
              tag: "v26.12.4",
              date: "2026-12-06",
              downloads: 2501,
              byArch: { amd64: 2435, arm64: 66, noarch: 0 },
            },
            {
              tag: "v26.12.6",
              date: "2026-12-09",
              downloads: 2485,
              byArch: { amd64: 2415, arm64: 70, noarch: 0 },
            },
          ],
        },
      ],
    },
  };
}

test("HomebrewTapDownloadsCharts renders package cards with sparklines", () => {
  const html = renderToStaticMarkup(
    React.createElement(HomebrewTapDownloadsCharts, { data: sampleFixture() }),
  );
  assert.doesNotMatch(html, /Option 1/);
  assert.doesNotMatch(html, /Option 2/);
  assert.match(html, /2,485/);
  assert.match(html, /#65/);
  assert.match(html, /12,119/);
  assert.match(html, /chairlift/);
  assert.match(html, /<svg/);
});

test("HomebrewTapDownloadsCharts renders Unavailable on malformed or unavailable data", () => {
  const htmlMalformed = renderToStaticMarkup(
    React.createElement(HomebrewTapDownloadsCharts, { data: null }),
  );
  assert.match(htmlMalformed, /Homebrew Tap Downloads/);

  const unavail = sampleFixture();
  unavail.unavailable = true;
  unavail.stateReason = "Upstream outage";
  const htmlUnavail = renderToStaticMarkup(
    React.createElement(HomebrewTapDownloadsCharts, { data: unavail }),
  );
  assert.match(htmlUnavail, /Upstream outage/);
});

test("HomebrewTapDownloadsCharts handles partial unavailability cleanly", () => {
  const partial = sampleFixture();
  partial.releases = {
    source:
      "https://api.github.com/repos/projectbluefin/homebrew-tap/contents/Casks",
    unavailable: true,
    stateReason: "GitHub rate limit",
    totalDownloads: null,
    byArch: { amd64: null, arm64: null, noarch: null },
    packages: [],
  };
  const html = renderToStaticMarkup(
    React.createElement(HomebrewTapDownloadsCharts, { data: partial }),
  );
  assert.match(html, /12,119/);
  assert.match(html, /GitHub rate limit/);
});

test("HomebrewTapDownloadsCharts dates kept parts instead of labelling them with the new refresh time", () => {
  const fresh = renderToStaticMarkup(
    React.createElement(HomebrewTapDownloadsCharts, { data: sampleFixture() }),
  );
  assert.doesNotMatch(fresh, /earlier data/);

  const mixed = sampleFixture();
  mixed.homebrew.windows["90d"].keptFrom = "2026-12-10T09:00:00.000Z";
  mixed.homebrew.windows["90d"].stateReason =
    "kept previous data from 2026-12-10T09:00:00.000Z: HTTP 503";
  mixed.releases.keptFrom = "2026-12-09T21:00:00.000Z";
  mixed.releases.stateReason =
    "kept previous data from 2026-12-09T21:00:00.000Z: GitHub rate limit";
  const html = renderToStaticMarkup(
    React.createElement(HomebrewTapDownloadsCharts, { data: mixed }),
  );
  assert.match(html, /Snapshot refreshed:.*2026-12-11 21:00:00 UTC/);
  assert.match(
    html,
    /Homebrew 90d from <time dateTime="2026-12-10T09:00:00.000Z">2026-12-10 09:00:00 UTC<\/time>/,
  );
  assert.match(
    html,
    /GitHub release downloads from <time dateTime="2026-12-09T21:00:00.000Z">2026-12-09 21:00:00 UTC<\/time>/,
  );
  assert.doesNotMatch(html, /Homebrew 30d from/);
  assert.match(html, /2,485/);
});
