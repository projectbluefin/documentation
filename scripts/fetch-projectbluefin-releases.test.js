const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const LIB_URL = pathToFileURL(
  path.join(__dirname, "lib", "projectbluefin-releases.mjs"),
).href;

test("sanitizeReleaseHtml preserves formatting and links while stripping unsafe/hovercard attributes", async () => {
  const { sanitizeReleaseHtml } = await import(LIB_URL);

  const raw = `
    <h2><a class="anchor" href="#whats-changed"><svg aria-hidden="true"></svg></a>What's Changed</h2>
    <ul>
      <li>fix: link by <a class="user-mention" data-hovercard-type="user" data-octo-click="hovercard" href="https://github.com/j1mc">@j1mc</a> in <a data-url="https://github.com/projectbluefin/chairlift/pull/1" href="https://github.com/projectbluefin/chairlift/pull/1">#1</a></li>
    </ul>
    <details><summary>Packages</summary><table><thead><tr><th>Name</th></tr></thead><tbody><tr><td><code>bootc</code></td></tr></tbody></table></details>
    <img src="https://example.com/shot.png" alt="shot" width="100%" />
    <script>alert(1)</script>
    <iframe src="https://evil.example"></iframe>
  `;

  const clean = sanitizeReleaseHtml(raw);
  assert.match(clean, /<h2>What's Changed<\/h2>/);
  assert.match(clean, /href="https:\/\/github\.com\/j1mc"/);
  assert.match(clean, /target="_blank"/);
  assert.match(clean, /rel="noopener noreferrer"/);
  assert.match(clean, /<details><summary>Packages<\/summary><table>/);
  assert.match(clean, /<img src="https:\/\/example\.com\/shot\.png"/);
  assert.doesNotMatch(clean, /data-hovercard/);
  assert.doesNotMatch(clean, /data-octo/);
  assert.doesNotMatch(clean, /<script>/);
  assert.doesNotMatch(clean, /alert\(1\)/);
  assert.doesNotMatch(clean, /<iframe/);
  assert.doesNotMatch(clean, /<svg/);
});

test("normalizeRelease skips drafts and preserves contributors with PFPs", async () => {
  const { normalizeRelease } = await import(LIB_URL);

  const repo = {
    name: "chairlift",
    url: "https://github.com/projectbluefin/chairlift",
    description: "Setup assistant",
    isArchived: false,
  };

  assert.equal(
    normalizeRelease(repo, {
      tagName: "v0.0.1",
      isDraft: true,
      publishedAt: "2026-12-01T00:00:00Z",
    }),
    null,
  );
  assert.equal(
    normalizeRelease(repo, {
      tagName: "v0.0.2",
      isDraft: false,
      publishedAt: null,
    }),
    null,
  );
  assert.equal(
    normalizeRelease(repo, {
      tagName: "v0.0.3-rc1",
      isDraft: false,
      isPrerelease: true,
      publishedAt: "2026-12-01T00:00:00Z",
    }),
    null,
  );

  const item = normalizeRelease(repo, {
    name: "",
    tagName: "v26.12.1",
    url: "https://github.com/projectbluefin/chairlift/releases/tag/v26.12.1",
    publishedAt: "2026-12-02T15:06:01Z",
    isDraft: false,
    isPrerelease: false,
    descriptionHTML: "<p>Notes</p>",
    author: {
      login: "github-actions[bot]",
      avatarUrl: "https://avatars.githubusercontent.com/in/15368?v=4",
      url: "https://github.com/apps/github-actions",
    },
    mentions: {
      nodes: [
        {
          login: "j1mc",
          name: "Jim Campbell",
          avatarUrl: "https://avatars.githubusercontent.com/u/718362?v=4",
          url: "https://github.com/j1mc",
        },
        {
          login: "j1mc",
          name: "Jim Campbell",
          avatarUrl: "https://avatars.githubusercontent.com/u/718362?v=4",
          url: "https://github.com/j1mc",
        },
      ],
    },
  });

  assert.equal(item.name, "v26.12.1");
  assert.equal(item.id, "chairlift:v26.12.1");
  assert.equal(item.contributors.length, 1);
  assert.equal(item.contributors[0].login, "j1mc");
  assert.match(
    item.contributors[0].avatarUrl,
    /avatars\.githubusercontent\.com/,
  );
});

test("buildReleasesDataset sorts newest first and unavailableDataset reports stateReason", async () => {
  const {
    buildRecentReleasesDataset,
    buildReleasesDataset,
    unavailableDataset,
  } = await import(LIB_URL);

  const dataset = buildReleasesDataset(
    [
      {
        id: "a:1",
        repo: "a",
        tagName: "1",
        publishedAt: "2026-11-01T00:00:00Z",
        isArchived: false,
      },
      {
        id: "b:2",
        repo: "b",
        tagName: "2",
        publishedAt: "2026-12-01T00:00:00Z",
        isArchived: true,
      },
    ],
    { generatedAt: "2026-12-02T00:00:00Z" },
  );

  assert.equal(dataset.unavailable, false);
  assert.equal(dataset.totalReleases, 2);
  assert.deepEqual(
    dataset.releases.map((r) => r.id),
    ["b:2", "a:1"],
  );
  assert.equal(dataset.repos.length, 2);

  const recent = buildRecentReleasesDataset(dataset, 1);
  assert.equal(recent.totalReleases, 2);
  assert.equal(recent.releases.length, 1);
  assert.equal(recent.releases[0].id, "b:2");

  const unavailable = unavailableDataset(
    "missing token",
    "2026-12-02T00:00:00Z",
  );
  assert.equal(unavailable.unavailable, true);
  assert.equal(unavailable.stateReason, "missing token");
  assert.equal(unavailable.totalReleases, 0);
});

test("buildReleasesDataset records latestPublishedAt and isActiveChangelogRepo filters archived and stale repos", async () => {
  const { buildReleasesDataset, isActiveChangelogRepo } = await import(LIB_URL);

  const nowIso = "2026-12-18T21:00:00Z";
  const nowMs = Date.parse(nowIso);

  const dataset = buildReleasesDataset(
    [
      {
        id: "common:26.12.1",
        repo: "common",
        tagName: "26.12.1",
        publishedAt: "2026-12-18T19:36:42Z",
        isArchived: false,
      },
      {
        id: "common:26.11.0",
        repo: "common",
        tagName: "26.11.0",
        publishedAt: "2026-11-01T00:00:00Z",
        isArchived: false,
      },
      {
        id: "media-writer:1.0",
        repo: "media-writer",
        tagName: "1.0",
        publishedAt: "2026-12-04T22:12:12Z",
        isArchived: true,
      },
      {
        id: "website:1.0",
        repo: "website",
        tagName: "1.0",
        publishedAt: "2023-08-30T02:57:21Z",
        isArchived: false,
      },
      {
        id: "contribute:1.0",
        repo: "contribute",
        tagName: "1.0",
        publishedAt: "2026-09-13T23:34:49Z",
        isArchived: false,
      },
    ],
    { generatedAt: nowIso },
  );

  const byName = new Map(dataset.repos.map((r) => [r.name, r]));
  assert.equal(byName.get("common").latestPublishedAt, "2026-12-18T19:36:42Z");
  assert.equal(isActiveChangelogRepo(byName.get("common"), { nowMs }), true);
  assert.equal(
    isActiveChangelogRepo(byName.get("media-writer"), { nowMs }),
    false,
  );
  assert.equal(isActiveChangelogRepo(byName.get("website"), { nowMs }), true);
  assert.equal(
    isActiveChangelogRepo(byName.get("contribute"), { nowMs }),
    false,
  );
  // Older cached summaries without latestPublishedAt remain visible unless archived
  assert.equal(
    isActiveChangelogRepo(
      { name: "common", count: 12, isArchived: false },
      { nowMs },
    ),
    true,
  );
  assert.equal(
    isActiveChangelogRepo(
      { name: "bluefin", count: 28, isArchived: true },
      { nowMs },
    ),
    false,
  );
});
