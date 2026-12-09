const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

test("parseFeedItem extracts markdown package, diff, and commit data", async () => {
  const { parseFeedItem } = await import("./lib/card-feed-parser.mjs");

  const item = {
    title: "stable-20260401 (F43.20260401, #123)",
    pubDate: "2026-04-01T00:00:00Z",
    link: "https://example.com/release",
    content: [
      "### Major packages",
      "| Name | Version |",
      "| --- | --- |",
      "| Kernel | `6.14.0` ➡️ `6.15.0` |",
      "| Mesa | 25.0 |",
      "",
      "### Major DX packages",
      "| Name | Version |",
      "| --- | --- |",
      "| Devpod | 0.5 ➡️ 0.6 |",
      "",
      "### All Images",
      "| Type | Image |",
      "| --- | --- |",
      "| ✨ | ghcr.io/example/new |",
      "| 🔄 | ghcr.io/example/changed |",
      "| ❌ | ghcr.io/example/removed |",
      "",
      "### Commits",
      "| Hash | Message |",
      "| --- | --- |",
      "| abc123 | Update kernel |",
      "| def456 | Update mesa |",
    ].join("\n"),
  };

  assert.deepEqual(parseFeedItem(item, "stable"), {
    stream: "stable",
    tag: "stable-20260401",
    fedoraVersion: "43",
    majorPackages: [
      { name: "Kernel", version: "6.15.0", prevVersion: "6.14.0" },
      { name: "Mesa", version: "25.0", prevVersion: null },
    ],
    dxPackages: [{ name: "Devpod", version: "0.6", prevVersion: "0.5" }],
    diffStats: { added: 1, changed: 1, removed: 1 },
    commitCount: 2,
    dateMs: Date.parse("2026-04-01T00:00:00Z"),
    link: "https://example.com/release",
  });
});

test("parseFeedItem returns null when markdown tables are missing major packages", async () => {
  const { parseFeedItem } = await import("./lib/card-feed-parser.mjs");

  assert.equal(
    parseFeedItem(
      {
        title: "stable-20260401",
        pubDate: "2026-04-01T00:00:00Z",
        link: "#",
        content: "plain text",
      },
      "stable",
    ),
    null,
  );
});

test("enrichFromSbom prefers SBOM versions for tracked packages and keeps others", async () => {
  const { enrichFromSbom } = await import("./lib/card-feed-parser.mjs");

  const release = {
    tag: "stable-20260401",
    majorPackages: [
      { name: "Kernel", version: "6.14.0", prevVersion: "6.13.0" },
      { name: "Mesa", version: "25.0.0", prevVersion: "24.9.0" },
      { name: "Nvidia", version: "575.1", prevVersion: "570.0" },
    ],
  };
  const sbomCache = {
    streams: {
      "bluefin-stable": {
        releases: {
          "stable-20260401": {
            packageVersions: {
              kernel: "6.15.1",
              mesa: "25.1.0",
            },
          },
        },
      },
    },
  };

  assert.deepEqual(enrichFromSbom(release, "stable", sbomCache).majorPackages, [
    { name: "Kernel", version: "6.15.1", prevVersion: "6.13.0" },
    { name: "Mesa", version: "25.1.0", prevVersion: "24.9.0" },
    { name: "Nvidia", version: "575.1", prevVersion: "570.0" },
  ]);
});

test("buildDakotaRelease picks the newest SBOM entry and overlays Nvidia", async () => {
  const { buildDakotaRelease } = await import("./lib/card-feed-parser.mjs");

  const sbomCache = {
    streams: {
      "dakota-stable": {
        releases: {
          "stable-20260601": { packageVersions: { kernel: "6.0.0" } },
          "stable-20260613": {
            packageVersions: { kernel: "7.0.7", gnome: "50.2", fedora: "F44" },
          },
          // Newer, but no package versions — must not win.
          "stable-20260808": { packageVersions: {} },
        },
      },
      "dakota-nvidia-stable": {
        releases: {
          "stable-20260613": { packageVersions: { nvidia: "610.43.02" } },
        },
      },
    },
  };

  const release = buildDakotaRelease(sbomCache);
  assert.equal(release.tag, "stable-20260613");
  assert.equal(release.fedoraVersion, "44");
  assert.equal(release.dateMs, Date.parse("2026-06-13T00:00:00Z"));
  assert.deepEqual(release.majorPackages, [
    { name: "Kernel", version: "7.0.7", prevVersion: null },
    { name: "Gnome", version: "50.2", prevVersion: null },
    { name: "Nvidia", version: "610.43.02", prevVersion: null },
  ]);
});

test("buildDakotaRelease returns null when the SBOM cache has no Dakota data", async () => {
  const { buildDakotaRelease } = await import("./lib/card-feed-parser.mjs");

  assert.equal(buildDakotaRelease(null), null);
  assert.equal(buildDakotaRelease({ streams: {} }), null);
  assert.equal(
    buildDakotaRelease({
      streams: {
        "dakota-latest": {
          releases: { "latest-20260808": { packageVersions: {} } },
        },
      },
    }),
    null,
  );
});

test("stripHtml decodes entities and strips tags", async () => {
  const { stripHtml } = await import("./lib/card-feed-parser.mjs");

  assert.equal(
    stripHtml(
      "<strong>Kernel</strong> &amp; &lt;Mesa&gt; &quot;Podman&quot; &#39;test&#39;&nbsp;&#65;&#x42;",
    ),
    "Kernel & <Mesa> \"Podman\" 'test' AB",
  );
});

test("parseFeedItem extracts HTML package, diff, and commit data from real feed fixture", async () => {
  const { parseFeedItem } = await import("./lib/card-feed-parser.mjs");

  const fixture = JSON.parse(
    readFileSync(
      join(__dirname, "fixtures", "bluefin-releases.fixture.json"),
      "utf8",
    ),
  );

  assert.deepEqual(parseFeedItem(fixture.items[0], "stable"), {
    stream: "stable",
    tag: "stable-20250907",
    fedoraVersion: "42",
    majorPackages: [
      { name: "Kernel", version: "6.15.9-201", prevVersion: "6.14.11-300" },
      { name: "Gnome", version: "48.4-1.switcheroo", prevVersion: null },
      { name: "Mesa", version: "25.1.7-1", prevVersion: null },
      { name: "Podman", version: "5.6.0-1", prevVersion: null },
      {
        name: "Nvidia",
        version: "580.82.07-2",
        prevVersion: "580.76.05-2",
      },
    ],
    dxPackages: [
      { name: "Incus", version: "6.15-1", prevVersion: null },
      { name: "Docker", version: "28.4.0-1", prevVersion: "28.3.3-1" },
    ],
    diffStats: { added: 18, changed: 30, removed: 3 },
    commitCount: 5,
    dateMs: Date.parse("2025-09-07T22:04:47Z"),
    link: "https://github.com/ublue-os/bluefin/releases/tag/stable-20250907",
  });
});

test("parseFeedItem returns null when HTML tables are missing major packages", async () => {
  const { parseFeedItem } = await import("./lib/card-feed-parser.mjs");

  assert.equal(
    parseFeedItem(
      {
        title: "stable-20260401",
        pubDate: "2026-04-01T00:00:00Z",
        link: "#",
        content: "<h3>Other</h3><table><tr><td>foo</td></tr></table>",
      },
      "stable",
    ),
    null,
  );
});

// ── Bluefin LTS ──────────────────────────────────────────────────────────────
// Fixture: real ublue-os/bluefin-lts feed items (lts.20261203, lts.20260630)
// as scripts/fetch-feeds.js writes them, each package table trimmed to its
// first two rows plus the header-chip RPMs.

function ltsFixture() {
  return JSON.parse(
    readFileSync(
      join(__dirname, "fixtures", "bluefin-lts-releases.fixture.json"),
      "utf8",
    ),
  );
}

// packageVersions recorded for ghcr.io/ublue-os/bluefin:lts-20261203 by
// scripts/fetch-github-sbom.js (bluefin-lts stream).
const LTS_20261203_SBOM = {
  kernel: "6.12.0-273.el10",
  gnome: "50.0",
  mesa: "26.1.1",
  podman: "6.1.0",
  systemd: "257",
  bootc: "1.17.5",
  fedora: null,
  pipewire: "1.6.9",
  flatpak: "1.18.4",
  nvidia: null,
};

test("parseLtsPackageSections splits LTS notes per image and change kind", async () => {
  const { parseLtsPackageSections } =
    await import("./lib/card-feed-parser.mjs");

  const [dec, jun] = ltsFixture().items;
  const decImages = parseLtsPackageSections(dec.content);
  assert.deepEqual([...decImages.keys()], ["bluefin-dx", "bluefin"]);
  const bluefin = decImages.get("bluefin");
  assert.deepEqual(bluefin.added, [
    { name: "pcp-selinux-import", version: "7.2.2-2.el10" },
  ]);
  assert.deepEqual(bluefin.removed, []);
  assert.deepEqual(bluefin.changed[0], {
    name: "bootc",
    prevVersion: "1.17.1-1.el10",
    version: "1.17.5-1.el10",
  });
  assert.equal(bluefin.changed.length, 4);

  const junBase = parseLtsPackageSections(jun.content).get("bluefin");
  assert.deepEqual(junBase.removed, [
    { name: "samba-common-libs", version: "4.23.5-107.el10" },
  ]);
  assert.equal(junBase.added.length, 2);
  assert.equal(junBase.changed.length, 4);
});

test("parseLtsPackageSections also parses Atom HTML release bodies", async () => {
  const { parseLtsFeedItem } = await import("./lib/card-feed-parser.mjs");

  const atomItem = {
    title: "lts.20261208: LTS.20261208 Release",
    link: "https://github.com/ublue-os/bluefin-lts/releases/tag/lts.20261208",
    pubDate: "2026-12-08T06:37:15Z",
    content: [
      "<h1>🦕 lts.20261208: LTS.20261208 Release</h1>",
      "<h2>📦 bluefin Packages</h2>",
      "<h3>🔄 Changed</h3>",
      "<table><thead><tr><th>Package</th><th>Version</th></tr></thead><tbody>",
      "<tr><td>bpftool</td><td>7.7.0-3.el10 ➡️ 7.8.0-1.el10</td></tr>",
      "<tr><td>mesa-filesystem</td><td>26.1.1-2.el10 ➡️ 26.3.1-1.el10</td></tr>",
      "</tbody></table>",
      "<h2>📦 bluefin-dx Packages</h2>",
      "<h3>🔄 Changed</h3>",
      "<table><tbody><tr><td>code</td><td>1.147 ➡️ 1.149</td></tr></tbody></table>",
    ].join("\n"),
  };

  assert.deepEqual(parseLtsFeedItem(atomItem), {
    stream: "lts",
    tag: "lts.20261208",
    fedoraVersion: null,
    majorPackages: [
      {
        name: "Mesa",
        version: "26.3.1-1.el10",
        prevVersion: "26.1.1-2.el10",
      },
    ],
    dxPackages: [],
    diffStats: { added: 0, changed: 2, removed: 0 },
    commitCount: 0,
    dateMs: Date.parse("2026-12-08T06:37:15Z"),
    link: "https://github.com/ublue-os/bluefin-lts/releases/tag/lts.20261208",
  });
});

test("parseLtsFeedItem counts the base image diff and marks changed chips", async () => {
  const { parseLtsFeedItem } = await import("./lib/card-feed-parser.mjs");

  const [dec, jun] = ltsFixture().items;
  assert.deepEqual(parseLtsFeedItem(dec), {
    stream: "lts",
    tag: "lts.20261203",
    fedoraVersion: null,
    majorPackages: [
      { name: "bootc", version: "1.17.5-1.el10", prevVersion: "1.17.1-1.el10" },
      {
        name: "flatpak",
        version: "1.18.4-1.el10",
        prevVersion: "1.18.0-2.el10",
      },
      { name: "systemd", version: "257-41.el10", prevVersion: "257-35.el10" },
    ],
    dxPackages: [],
    diffStats: { added: 1, changed: 4, removed: 0 },
    commitCount: 0,
    dateMs: Date.parse("2026-12-03T03:29:55Z"),
    link: "https://github.com/ublue-os/bluefin-lts/releases/tag/lts.20261203",
  });
  assert.deepEqual(parseLtsFeedItem(jun).diffStats, {
    added: 2,
    changed: 4,
    removed: 1,
  });
});

test("parseLtsFeedItem handles a quiet base image release and rejects non-LTS tags or missing base sections", async () => {
  const { parseLtsFeedItem } = await import("./lib/card-feed-parser.mjs");

  const [dec] = ltsFixture().items;
  // Shape of lts.20261125: base image had 0 package changes while bluefin-dx changed.
  const quietBase = parseLtsFeedItem({
    ...dec,
    title: "lts.20261125",
    content: [
      "# 🦕 lts.20261125: LTS.20261125 Release",
      "## 📦 bluefin Packages",
      "## 📦 bluefin-dx Packages",
      "### 🔄 Changed",
      "| Package | Version |",
      "| --- | --- |",
      "| docker-ce | 29.10.0-1.el10 ➡️ 29.10.1-1.el10 |",
    ].join("\n"),
  });
  assert.deepEqual(quietBase.diffStats, { added: 0, changed: 0, removed: 0 });
  assert.deepEqual(quietBase.majorPackages, []);

  assert.equal(parseLtsFeedItem({ ...dec, title: "stable-20261203" }), null);
  assert.equal(
    parseLtsFeedItem({
      ...dec,
      content: dec.content.replace("## 📦 bluefin Packages", "## Notes"),
    }),
    null,
  );
});

test("buildLtsRelease takes every chip version from the release's own SBOM", async () => {
  const { buildLtsRelease } = await import("./lib/card-feed-parser.mjs");

  const sbomCache = {
    streams: {
      "bluefin-lts": {
        releases: {
          "lts-20261203": { packageVersions: LTS_20261203_SBOM },
        },
      },
    },
  };
  const release = buildLtsRelease(ltsFixture().items, sbomCache);
  assert.equal(release.tag, "lts.20261203");
  assert.deepEqual(release.diffStats, { added: 1, changed: 4, removed: 0 });
  // Kernel, GNOME and Mesa did not change in lts.20261203, so the notes do not
  // list them; the SBOM still does, without a change marker.
  assert.deepEqual(release.majorPackages, [
    { name: "Kernel", version: "6.12.0-273.el10", prevVersion: null },
    { name: "Gnome", version: "50.0", prevVersion: null },
    { name: "Mesa", version: "26.1.1", prevVersion: null },
    { name: "Podman", version: "6.1.0", prevVersion: null },
    { name: "bootc", version: "1.17.5", prevVersion: "1.17.1-1.el10" },
    { name: "systemd", version: "257", prevVersion: "257-35.el10" },
    { name: "pipewire", version: "1.6.9", prevVersion: null },
    { name: "flatpak", version: "1.18.4", prevVersion: "1.18.0-2.el10" },
  ]);
});

test("buildLtsRelease skips releases whose SBOM entry is missing or empty", async () => {
  const { buildLtsRelease } = await import("./lib/card-feed-parser.mjs");

  const items = ltsFixture().items;
  const olderOnly = {
    streams: {
      "bluefin-lts": {
        releases: {
          // Newest release scanned but not yet populated — must not win.
          "lts-20261203": { packageVersions: {} },
          "lts-20260630": { packageVersions: { kernel: "6.12.0-248.el10" } },
        },
      },
    },
  };
  const release = buildLtsRelease(items, olderOnly);
  assert.equal(release.tag, "lts.20260630");
  assert.deepEqual(release.diffStats, { added: 2, changed: 4, removed: 1 });

  assert.equal(buildLtsRelease(items, null), null);
  assert.equal(buildLtsRelease(items, { streams: {} }), null);
  assert.equal(
    buildLtsRelease(items, {
      streams: {
        "bluefin-lts": {
          releases: { "lts-20261203": { packageVersions: {} } },
        },
      },
    }),
    null,
  );
  assert.equal(buildLtsRelease([], olderOnly), null);
});
