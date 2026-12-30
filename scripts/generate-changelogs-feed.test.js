const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { pathToFileURL } = require("node:url");

const RELEASES_LIB_URL = pathToFileURL(
  path.join(__dirname, "lib", "projectbluefin-releases.mjs"),
).href;
const FEED_LIB_URL = pathToFileURL(
  path.join(__dirname, "generate-changelogs-feed.mjs"),
).href;

test("formatReleaseTitle produces human-readable titles without duplicating repo names", async () => {
  const { formatReleaseTitle, formatRepoDisplayName } = await import(
    RELEASES_LIB_URL
  );

  assert.equal(formatRepoDisplayName("dakota"), "Bluefin (Dakota)");
  assert.equal(formatRepoDisplayName("chairlift"), "Chairlift");
  assert.equal(formatRepoDisplayName("bluefin-report"), "Bluefin Report");

  assert.equal(
    formatReleaseTitle("chairlift", "v26.12.1", "v26.12.1"),
    "Chairlift v26.12.1",
  );
  assert.equal(
    formatReleaseTitle("server", "Bluefin Server 26.12.3331", "v26.12.3331"),
    "Bluefin Server 26.12.3331",
  );
  assert.equal(
    formatReleaseTitle("dakota", "stable-20261201: Stable", "stable-20261201"),
    "Bluefin (Dakota) — stable-20261201: Stable",
  );
  assert.equal(
    formatReleaseTitle("documentation", "Documentation PDF 26.11.5", "26.11.5"),
    "Bluefin Documentation PDF 26.11.5",
  );
  assert.equal(
    formatReleaseTitle("bootc-installer", "bootc-installer v3.0.16", "v3.0.16"),
    "Bootc Installer v3.0.16",
  );
});

test("collectFeedItems, buildRssFeed, and buildAtomFeed include both weekly reports and releases", async () => {
  const { collectFeedItems, buildRssFeed, buildAtomFeed } = await import(
    FEED_LIB_URL
  );

  const items = collectFeedItems({
    weeklyEntries: [
      {
        slug: "weekly-report-2026-49",
        title: "This Week in Bluefin: Week 49",
        publishedAt: "2026-11-29T00:00:00Z",
        description: "What merged across Project Bluefin.",
      },
    ],
    releasesDataset: {
      unavailable: false,
      releases: [
        {
          id: "chairlift:v26.12.1",
          repo: "chairlift",
          name: "v26.12.1",
          tagName: "v26.12.1",
          url: "https://github.com/projectbluefin/chairlift/releases/tag/v26.12.1",
          publishedAt: "2026-12-02T15:06:01Z",
          bodyHtml: "<p>Setup assistant updates &amp; fixes.</p>",
          author: { login: "github-actions[bot]" },
          contributors: [{ login: "j1mc", url: "https://github.com/j1mc" }],
        },
      ],
    },
  });

  assert.equal(items.length, 2);
  assert.equal(items[0].title, "Chairlift v26.12.1");
  assert.equal(items[1].title, "This Week in Bluefin: Week 49");

  const rss = buildRssFeed(items, new Date("2026-12-02T16:00:00Z"));
  assert.match(rss, /<rss version="2\.0"/);
  assert.match(
    rss,
    /<atom:link href="https:\/\/docs\.projectbluefin\.io\/feeds\/changelogs\.xml" rel="self"/,
  );
  assert.match(rss, /<title>Chairlift v26\.12\.1<\/title>/);
  assert.match(rss, /<title>This Week in Bluefin: Week 49<\/title>/);
  assert.match(rss, /@j1mc/);

  const atom = buildAtomFeed(items, new Date("2026-12-02T16:00:00Z"));
  assert.match(atom, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
  assert.match(
    atom,
    /<link href="https:\/\/docs\.projectbluefin\.io\/feeds\/changelogs-atom\.xml" rel="self"/,
  );
  assert.match(atom, /<title>Chairlift v26\.12\.1<\/title>/);
  assert.match(atom, /<title>This Week in Bluefin: Week 49<\/title>/);
});

test("release feeds fall back to the recent dataset when the archive is unavailable", async (t) => {
  const { readReleasesDataset, collectFeedItems, buildRssFeed, buildAtomFeed } =
    await import(FEED_LIB_URL);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "changelog-feed-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const archive = path.join(dir, "archive.json");
  const recent = path.join(dir, "recent.json");
  const release = {
    id: "chairlift:v1",
    repo: "chairlift",
    name: "v1",
    tagName: "v1",
    url: "https://github.com/projectbluefin/chairlift/releases/tag/v1",
    publishedAt: "2026-12-02T15:06:01Z",
  };
  const recentDataset = { unavailable: false, releases: [release] };
  fs.writeFileSync(recent, JSON.stringify(recentDataset));

  for (const archiveContents of ['{"unavailable":true}', "invalid", "null"]) {
    fs.writeFileSync(archive, archiveContents);
    const items = collectFeedItems({
      releasesDataset: readReleasesDataset([archive, recent]),
    });
    assert.match(buildRssFeed(items), /<title>Chairlift v1<\/title>/);
    assert.match(buildAtomFeed(items), /<title>Chairlift v1<\/title>/);
  }
  fs.unlinkSync(archive);
  assert.deepEqual(readReleasesDataset([archive, recent]), recentDataset);

  const archiveDataset = { unavailable: false, releases: [] };
  fs.writeFileSync(archive, JSON.stringify(archiveDataset));
  assert.deepEqual(readReleasesDataset([archive, recent]), archiveDataset);
  fs.writeFileSync(archive, '{"unavailable":true}');
  fs.writeFileSync(recent, '{"unavailable":true}');
  assert.equal(readReleasesDataset([archive, recent]), null);
});

test("collectFeedItems, buildRssFeed, and buildAtomFeed exclude server prereleases, drafts, and pre-cutover builds", async () => {
  const { collectFeedItems, buildRssFeed, buildAtomFeed } = await import(
    FEED_LIB_URL
  );

  const items = collectFeedItems({
    releasesDataset: {
      unavailable: false,
      releases: [
        {
          id: "server:v26.12.4984",
          repo: "server",
          name: "Bluefin Server 26.12.4984",
          tagName: "v26.12.4984",
          url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4984",
          publishedAt: "2026-12-24T05:41:08Z",
          isPrerelease: true,
          bodyHtml: "<p>Testing prerelease.</p>",
          author: { login: "github-actions[bot]" },
          contributors: [],
        },
        {
          id: "server:v26.12.4951",
          repo: "server",
          name: "Bluefin Server 26.12.4951",
          tagName: "v26.12.4951",
          url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4951",
          publishedAt: "2026-12-23T23:34:44Z",
          isPrerelease: false,
          bodyHtml: "<p>Promoted stable release.</p>",
          author: { login: "github-actions[bot]" },
          contributors: [],
        },
        {
          id: "server:v26.12.4935",
          repo: "server",
          name: "Bluefin Server 26.12.4935",
          tagName: "v26.12.4935",
          url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4935",
          publishedAt: "2026-12-23T23:11:21Z",
          isPrerelease: false,
          bodyHtml: "<p>Pre-cutover continuous build.</p>",
          author: { login: "github-actions[bot]" },
          contributors: [],
        },
        {
          id: "server:v26.12.4999",
          repo: "server",
          name: "Bluefin Server 26.12.4999",
          tagName: "v26.12.4999",
          url: "https://github.com/projectbluefin/server/releases/tag/v26.12.4999",
          publishedAt: "2026-12-24T06:00:00Z",
          isDraft: true,
          isPrerelease: false,
          bodyHtml: "<p>Draft release.</p>",
          author: { login: "github-actions[bot]" },
          contributors: [],
        },
      ],
    },
  });

  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Bluefin Server 26.12.4951");

  const rss = buildRssFeed(items, new Date("2026-12-24T07:00:00Z"));
  assert.match(rss, /<title>Bluefin Server 26\.12\.4951<\/title>/);
  assert.doesNotMatch(rss, /26\.12\.4984/);
  assert.doesNotMatch(rss, /26\.12\.4935/);
  assert.doesNotMatch(rss, /26\.12\.4999/);

  const atom = buildAtomFeed(items, new Date("2026-12-24T07:00:00Z"));
  assert.match(atom, /<title>Bluefin Server 26\.12\.4951<\/title>/);
  assert.doesNotMatch(atom, /26\.12\.4984/);
  assert.doesNotMatch(atom, /26\.12\.4935/);
  assert.doesNotMatch(atom, /26\.12\.4999/);
});
