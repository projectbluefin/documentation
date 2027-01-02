const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const yaml = require("js-yaml");

const {
  buildOsApp,
  buildOsInfo,
  buildOutput,
  computePackageDiff,
  sanitizeRemoteApp,
  isDegraded,
} = require("./fetch-firehose.js");
const {
  parseFlatpakPreinstall,
  parseFlatpakBrewfile,
  parseHomebrewBrewfile,
  extractRepoFromUrl,
  extractSourceRepo,
  parseRubyFormula,
  isLinuxCompatibleFormula,
  convertFlathubReleases,
  buildMozillaReleases,
  deduplicateReleases,
  releaseMatchesVersion,
  normalizeReleaseDates,
  computeCatalogStats,
  selectLastGoodSnapshot,
  reconcileCatalogSections,
  enrichWithGitHubReleases,
  enrichWithGitLabReleases,
  enrichWithMozillaReleases,
} = require("./lib/firehose-catalog.js");

test("buildOutput keeps the date the remote feed was built", () => {
  const now = new Date("2026-12-27T18:00:00Z");
  const output = buildOutput(
    { generatedAt: "2026-07-14T00:44:17Z", stats: { appsTotal: 1 } },
    [{ id: "app" }],
    now,
  );

  assert.equal(output.generatedAt, "2026-12-27T18:00:00.000Z");
  assert.equal(output.sourceGeneratedAt, "2026-07-14T00:44:17Z");
  assert.deepEqual(output.stats, { appsTotal: 1 });
  assert.deepEqual(output.apps, [{ id: "app" }]);
  assert.equal(buildOutput({}, [], now).sourceGeneratedAt, null);
});

test("computePackageDiff sorts added changed and removed packages", () => {
  const diff = computePackageDiff(
    { zed: "2", alpha: "1", bravo: "2" },
    { bravo: "1", gamma: "9" },
  );

  assert.deepEqual(diff.added, [
    { name: "alpha", newVersion: "1", oldVersion: null },
    { name: "zed", newVersion: "2", oldVersion: null },
  ]);
  assert.deepEqual(diff.changed, [
    { name: "bravo", newVersion: "2", oldVersion: "1" },
  ]);
  assert.deepEqual(diff.removed, [
    { name: "gamma", newVersion: null, oldVersion: "9" },
  ]);
});

test("buildOsInfo keeps core OS versions and major packages", () => {
  const info = buildOsInfo("bluefin-stable", {
    fedora: "42",
    kernel: "6.14.0",
    gnome: "48.1",
    mesa: "25.0",
    podman: "5.4",
    systemd: "257",
    nvidia: "595.71.05",
  });

  assert.deepEqual(info, {
    stream: "bluefin-stable",
    fedoraVersion: "42",
    kernelVersion: "6.14.0",
    gnomeVersion: "48.1",
    mesaVersion: "25.0",
    majorPackages: {
      Podman: "5.4",
      systemd: "257",
      NVIDIA: "595.71.05",
    },
  });
});

test("buildOsApp resolves companion NVIDIA versions for the stable stream", () => {
  const sbomCache = {
    streams: {
      "bluefin-stable": {
        org: "ublue-os",
        package: "bluefin",
        releases: {
          "stable-20260402": {
            packageVersions: {
              kernel: "6.14.1",
              gnome: "48.1",
              nvidia: null,
            },
          },
        },
      },
      "bluefin-nvidia-open-stable": {
        org: "ublue-os",
        package: "bluefin-nvidia-open",
        releases: {
          "stable-20260402": {
            packageVersions: {
              nvidia: "595.71.05",
            },
          },
        },
      },
    },
  };

  const stableSpec = {
    streamId: "bluefin-stable",
    appId: "bluefin-os-stable",
    name: "Bluefin OS (Stable)",
    summary: "Stable track",
    ghReleasesUrl: "https://github.com/projectbluefin/bluefin/releases",
  };
  const stableApp = buildOsApp(stableSpec, sbomCache);
  assert.equal(stableApp.osInfo.majorPackages.NVIDIA, "595.71.05");
  assert.equal(stableApp.releases[0].packageVersions.nvidia, "595.71.05");
});

test("buildOsApp picks the newest populated release and computes package diffs", () => {
  const spec = {
    streamId: "bluefin-stable",
    appId: "bluefin-os-stable",
    name: "Bluefin OS (Stable)",
    summary: "Stable track",
    ghReleasesUrl: "https://github.com/projectbluefin/bluefin/releases",
  };
  const sbomCache = {
    streams: {
      "bluefin-stable": {
        releases: {
          "stable-20260402": {
            packageVersions: {
              kernel: "6.14.1",
              gnome: "48.1",
              allPackages: { alpha: "2", beta: "1" },
            },
          },
          "stable-20260401": {
            packageVersions: {
              kernel: "6.14.0",
              gnome: "48.0",
              allPackages: { alpha: "1", gamma: "3" },
            },
          },
        },
      },
    },
  };

  const app = buildOsApp(spec, sbomCache);

  assert.equal(app.currentReleaseVersion, "2026-04-02");
  assert.equal(app.osInfo.kernelVersion, "6.14.1");
  assert.deepEqual(app.releases[0].packageDiff.changed, [
    { name: "alpha", newVersion: "2", oldVersion: "1" },
  ]);
  assert.deepEqual(app.releases[0].packageDiff.removed, [
    { name: "gamma", newVersion: null, oldVersion: "3" },
  ]);
});

test("sanitizeRemoteApp strips scripts, event handlers, and unsafe URLs from HTML", () => {
  const app = sanitizeRemoteApp({
    id: "xss",
    name: "XSS",
    summary: "s",
    description:
      '<p onclick="alert(1)">ok</p><script>alert(1)</script><a href="javascript:alert(1)">bad</a><img src="https://example.com/i.png" onerror="alert(1)">',
    releases: [
      {
        version: "v1",
        title: "t",
        date: "2026-01-01",
        description: '<b>bold</b><iframe src="https://evil.example"></iframe>',
        url: "https://example.com",
        type: "remote",
      },
    ],
  });

  assert.equal(
    app.description,
    '<p>ok</p><a>bad</a><img src="https://example.com/i.png" />',
  );
  assert.equal(app.releases[0].description, "<b>bold</b>");
});

test("sanitizeRemoteApp trims strings coerces booleans and limits release entries", () => {
  const app = sanitizeRemoteApp({
    id: "demo",
    name: "Demo",
    summary: "Short summary",
    description: "x".repeat(6000),
    icon: "https://example.com/icon.png",
    isVerified: "yes",
    appSet: "community",
    packageType: "flatpak",
    releases: Array.from({ length: 60 }, (_, index) => ({
      version: `v${index}`,
      title: `Release ${index}`,
      date: "2026-01-01",
      description: "details",
      url: "https://example.com/release",
      type: "remote",
    })),
  });

  assert.equal(app.isVerified, false);
  assert.equal(app.description.length, 5000);
  assert.equal(app.releases.length, 50);
  assert.equal(app.releases[0].version, "v0");
});

test("parseFlatpakPreinstall reads app ID and IsRuntime flag", () => {
  assert.deepEqual(
    parseFlatpakPreinstall(
      "# comment\n[Flatpak Preinstall io.github.kolunmi.Bazaar]\nBranch=stable\nIsRuntime=false\n",
    ),
    { appId: "io.github.kolunmi.Bazaar", isRuntime: false },
  );
  assert.deepEqual(
    parseFlatpakPreinstall(
      "[Flatpak Preinstall org.gtk.Gtk3theme.adw-gtk3]\nIsRuntime=true\n",
    ),
    { appId: "org.gtk.Gtk3theme.adw-gtk3", isRuntime: true },
  );
  assert.equal(parseFlatpakPreinstall("# empty"), null);
});

test("parseFlatpakBrewfile and parseHomebrewBrewfile ignore comments and deduplicate", () => {
  assert.deepEqual(
    parseFlatpakBrewfile(
      '# flatpak "ignored"\nflatpak "org.gnome.Calculator"\nflatpak "org.gnome.Calculator"\nflatpak "org.mozilla.firefox"\n',
    ),
    ["org.gnome.Calculator", "org.mozilla.firefox"],
  );
  assert.deepEqual(
    parseHomebrewBrewfile(
      'tap "ublue-os/tap"\n# brew "ignored"\nbrew "bat"\ncask "claude-code"\nvscode "ext"\nbrew "bat"\n',
    ),
    [
      { kind: "formula", name: "bat" },
      { kind: "cask", name: "claude-code" },
    ],
  );
});

test("extractRepoFromUrl and extractSourceRepo prefer overrides and vcs_browser", () => {
  assert.deepEqual(
    extractRepoFromUrl("https://github.com/sharkdp/bat/archive/v0.26.0.tar.gz"),
    {
      type: "github",
      url: "https://github.com/sharkdp/bat",
      owner: "sharkdp",
      repo: "bat",
    },
  );
  assert.deepEqual(
    extractRepoFromUrl("https://gitlab.gnome.org/World/bazaar/-/work_items"),
    {
      type: "gitlab",
      url: "https://gitlab.gnome.org/World/bazaar",
      owner: "World",
      repo: "bazaar",
    },
  );
  assert.deepEqual(
    extractSourceRepo("org.gnome.Papers", {
      urls: { homepage: "https://apps.gnome.org/Papers" },
    }),
    {
      type: "gitlab",
      url: "https://gitlab.gnome.org/GNOME/papers",
      owner: "GNOME",
      repo: "papers",
    },
  );
  assert.deepEqual(
    extractSourceRepo(
      "org.example.NewApp",
      {
        urls: {
          homepage: "https://example.org",
          vcs_browser: "https://github.com/example/newapp.git",
        },
      },
      {},
    ),
    {
      type: "github",
      url: "https://github.com/example/newapp",
      owner: "example",
      repo: "newapp",
    },
  );
});

test("parseRubyFormula extracts metadata and skips tap repositories", () => {
  const rb = `
cask "chairlift" do
  desc "Bluefin system helper"
  homepage "https://github.com/projectbluefin/chairlift"
  version "1.2.3"
  url "https://github.com/projectbluefin/homebrew-tap/raw/main/foo"
  url "https://github.com/projectbluefin/chairlift/releases/download/v1.2.3/chairlift.tar.gz"
end
`;
  assert.deepEqual(parseRubyFormula(rb), {
    description: "Bluefin system helper",
    homepage: "https://github.com/projectbluefin/chairlift",
    version: "1.2.3",
    sourceRepo: {
      type: "github",
      url: "https://github.com/projectbluefin/chairlift",
      owner: "projectbluefin",
      repo: "chairlift",
    },
  });
});

test("isLinuxCompatibleFormula rejects macOS-only bottles", () => {
  assert.equal(
    isLinuxCompatibleFormula({
      bottle: { stable: { files: { arm64_sequoia: {} } } },
    }),
    false,
  );
  assert.equal(
    isLinuxCompatibleFormula({
      bottle: { stable: { files: { x86_64_linux: {} } } },
    }),
    true,
  );
  assert.equal(isLinuxCompatibleFormula({}), true);
});

test("convertFlathubReleases preserves timestamps and leaves missing dates null", () => {
  const converted = convertFlathubReleases([
    {
      version: "1.2.0",
      timestamp: "1797897600",
      url: "https://example.test/1.2",
    },
    { version: "1.1.0", date: "2026-10-01" },
    { version: "1.0.0" },
  ]);
  assert.equal(converted.length, 3);
  assert.equal(converted[0].date, "2026-12-22T00:00:00.000Z");
  assert.equal(converted[0].url, "https://example.test/1.2");
  assert.equal(converted[1].date, "2026-10-01T00:00:00.000Z");
  assert.equal(converted[2].date, null);
});

test("buildMozillaReleases builds dated release list with latest first", () => {
  const rels = buildMozillaReleases(
    { LATEST_FIREFOX_VERSION: "162.0.2" },
    { "162.0": "2026-12-08", "161.0": "2026-11-24" },
    {
      "162.0.2": "2026-12-21",
      "162.0.1": "2026-12-15",
      "115.47.0": "2026-12-08",
    },
    "firefox",
  );
  assert.equal(rels[0].version, "162.0.2");
  assert.equal(rels[0].date, "2026-12-21T00:00:00.000Z");
  assert.equal(
    rels[0].url,
    "https://www.mozilla.org/en-US/firefox/162.0.2/releasenotes/",
  );
  assert.ok(!rels.some((r) => r.version === "115.47.0"), "old ESR excluded");
});

test("deduplicateReleases and normalizeReleaseDates keep repo releases and propagate newest date", () => {
  const apps = normalizeReleaseDates(
    deduplicateReleases([
      {
        id: "app.one",
        releases: [
          { version: "1.0", date: "2026-08-01T00:00:00Z", type: "appstream" },
          {
            version: "1.1",
            date: "2026-09-01T00:00:00Z",
            type: "github-release",
          },
          {
            version: "1.2",
            date: "2026-10-01T00:00:00Z",
            type: "github-release",
          },
        ],
      },
    ]),
  );
  assert.equal(apps[0].releases.length, 2);
  assert.equal(apps[0].currentReleaseVersion, "1.2");
  assert.equal(apps[0].currentReleaseDate, "2026-10-01T00:00:00Z");
});

test("normalizeReleaseDates keeps Homebrew packaged version and only borrows matching release date", () => {
  assert.equal(releaseMatchesVersion("v0.26.0", "0.26.0"), true);
  assert.equal(releaseMatchesVersion("rust-v0.180.0", "0.180.0"), true);
  assert.equal(releaseMatchesVersion("asusctl-6.5.0-4", "6.5.0,4"), true);
  assert.equal(releaseMatchesVersion("asusctl-6.5.0-3", "6.5.0,4"), false);
  assert.equal(releaseMatchesVersion("v1.0.4", "1.0.4,2"), true);
  assert.equal(
    releaseMatchesVersion("rust-v0.181.0-alpha.34", "0.180.0"),
    false,
  );
  assert.equal(releaseMatchesVersion("asusctl-6.5.0-4", "30.2-18"), false);
  assert.equal(releaseMatchesVersion("dev0.26.0", "0.26.0"), false);

  const normalized = normalizeReleaseDates([
    {
      id: "homebrew-codex",
      packageType: "homebrew",
      currentReleaseVersion: "0.180.0",
      currentReleaseDate: null,
      releases: [
        {
          version: "rust-v0.181.0-alpha.34",
          date: "2027-01-01T00:00:00Z",
          type: "github-release",
        },
        {
          version: "rust-v0.180.0",
          date: "2026-12-20T00:00:00Z",
          type: "github-release",
        },
      ],
    },
    {
      id: "homebrew-emacs-app-linux",
      packageType: "homebrew",
      currentReleaseVersion: "30.2-18",
      currentReleaseDate: null,
      releases: [
        {
          version: "asusctl-6.5.0-4",
          date: "2026-12-30T00:00:00Z",
          type: "github-release",
        },
      ],
    },
    {
      id: "homebrew-ublue-os-tap-asusctl-linux",
      packageType: "homebrew",
      currentReleaseVersion: "6.5.0,4",
      currentReleaseDate: null,
      releases: [
        {
          version: "asusctl-6.5.0-4",
          date: "2026-10-06T18:52:09.000Z",
          type: "github-release",
        },
        {
          version: "asusctl-6.3.8-3",
          date: "2026-06-03T23:26:38.000Z",
          type: "github-release",
        },
      ],
    },
  ]);

  assert.equal(normalized[0].currentReleaseVersion, "0.180.0");
  assert.equal(normalized[0].currentReleaseDate, "2026-12-20T00:00:00Z");
  assert.equal(normalized[1].currentReleaseVersion, "30.2-18");
  assert.equal(normalized[1].currentReleaseDate, null);
  assert.equal(normalized[2].currentReleaseVersion, "6.5.0,4");
  assert.equal(normalized[2].currentReleaseDate, "2026-10-06T18:52:09.000Z");
});

test("failed GitLab lookup keeps the newer dated Flathub version and saved release history", () => {
  const prior = {
    id: "org.example.App",
    packageType: "flatpak",
    currentReleaseVersion: "1.0",
    currentReleaseDate: "2026-12-01",
    releases: [{ version: "1.0", date: "2026-12-01", type: "gitlab-release" }],
  };
  const fresh = {
    ...prior,
    currentReleaseVersion: "2.0",
    currentReleaseDate: "2027-01-05",
    releases: [{ version: "2.0", date: "2027-01-05", type: "appstream" }],
    releaseRefreshFailed: true,
    releaseRefreshReason: "GitLab release lookup failed",
  };
  const reconcile = (app) =>
    reconcileCatalogSections({
      flatpakResult: { apps: [app] },
      homebrewResult: {
        apps: [{ id: "homebrew-bat", packageType: "homebrew" }],
      },
      lastGood: { apps: [prior], collectedAt: "2026-12-02" },
      nowIso: "2027-01-06",
    }).apps[0];

  const updated = reconcile(fresh);
  assert.equal(updated.currentReleaseVersion, "2.0");
  assert.equal(updated.currentReleaseDate, "2027-01-05");
  assert.deepEqual(updated.releases, prior.releases);
  assert.equal(updated.releaseRefreshFailed, undefined);
  assert.deepEqual(
    reconcile({ ...fresh, currentReleaseDate: "2026-11-30" }),
    prior,
  );
  assert.deepEqual(reconcile({ ...fresh, currentReleaseVersion: null }), prior);
});

test("reconcileCatalogSections never stamps retained data with a fresh collection date", () => {
  const lastGood = selectLastGoodSnapshot([
    {
      sourceGeneratedAt: "2026-07-14T00:44:17Z",
      unavailable: false,
      apps: [{ id: "old", packageType: "flatpak" }],
    },
    {
      sourceGeneratedAt: "2026-12-28T06:00:00Z",
      unavailable: false,
      apps: [
        { id: "fp", packageType: "flatpak" },
        { id: "hb", packageType: "homebrew" },
      ],
    },
  ]);
  assert.equal(lastGood.collectedAt, "2026-12-28T06:00:00Z");

  const bothFailed = reconcileCatalogSections({
    flatpakResult: { apps: [], error: "Flathub 503" },
    homebrewResult: { apps: [], error: "Homebrew 503" },
    lastGood,
    nowIso: "2027-01-01T06:00:00Z",
  });
  assert.equal(bothFailed.unavailable, false);
  assert.equal(bothFailed.sourceGeneratedAt, "2026-12-28T06:00:00Z");
  assert.equal(bothFailed.keptFrom, "2026-12-28T06:00:00Z");
  assert.equal(bothFailed.apps.length, 2);

  const stats = computeCatalogStats([
    { id: "a", sourceRepo: { type: "github" }, releases: [{ version: "1" }] },
    { id: "b", sourceRepo: { type: "gitlab" }, releases: [] },
  ]);
  assert.deepEqual(stats, {
    appsTotal: 2,
    appsWithGitHubRepo: 1,
    appsWithGitLabRepo: 1,
    appsWithChangelogs: 1,
    totalReleases: 1,
  });
});

test("isDegraded flags missing sourceGeneratedAt, stateReason, and empty catalogs", () => {
  assert.equal(
    isDegraded({
      sourceGeneratedAt: "2027-01-01T00:00:00Z",
      unavailable: false,
      stateReason: null,
      apps: [{ id: "fp", packageType: "flatpak" }],
    }),
    false,
  );
  assert.equal(
    isDegraded({
      generatedAt: "2027-01-01T00:00:00Z",
      apps: [{ id: "fp", packageType: "flatpak" }],
    }),
    true,
  );
  assert.equal(
    isDegraded({
      sourceGeneratedAt: "2027-01-01T00:00:00Z",
      unavailable: false,
      stateReason: "kept previous data",
      apps: [{ id: "fp", packageType: "flatpak" }],
    }),
    true,
  );
});

test("enrichWithGitHubReleases sends pinned GitHub headers with token and skips cleanly without token", async (t) => {
  const prevGh = process.env.GITHUB_TOKEN;
  const prevCli = process.env.GH_TOKEN;
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
    if (prevCli === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = prevCli;
  });

  const sampleApps = [
    {
      id: "homebrew-bat",
      sourceRepo: {
        type: "github",
        url: "https://github.com/sharkdp/bat",
        owner: "sharkdp",
        repo: "bat",
      },
      releases: [],
    },
  ];

  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  let called = 0;
  const skipped = await enrichWithGitHubReleases(sampleApps, {
    fetchImpl: async () => {
      called++;
      return new Response("[]", { status: 200 });
    },
  });
  assert.equal(
    called,
    0,
    "must skip GitHub release fan-out when unauthenticated",
  );
  assert.equal(skipped[0].releaseRefreshFailed, true);
  assert.equal(skipped[0].releaseRefreshSystemic, true);

  process.env.GITHUB_TOKEN = "ghs_example";
  let seenHeaders = null;
  const enriched = await enrichWithGitHubReleases(sampleApps, {
    fetchImpl: async (_url, opts) => {
      seenHeaders = opts.headers;
      return new Response(
        JSON.stringify([
          {
            tag_name: "v0.26.0",
            name: "v0.26.0",
            draft: false,
            prerelease: false,
            published_at: "2026-11-15T00:00:00Z",
            html_url: "https://github.com/sharkdp/bat/releases/tag/v0.26.0",
          },
        ]),
        { status: 200 },
      );
    },
  });
  assert.equal(seenHeaders.Authorization, "Bearer ghs_example");
  assert.equal(seenHeaders["x-github-api-version"], "2022-11-28");
  assert.equal(seenHeaders.accept, "application/vnd.github+json");
  assert.equal(enriched[0].releases[0].version, "v0.26.0");
});

test("GitLab and Mozilla enrichment mark failed apps for reconciliation", async () => {
  const glApps = [
    {
      id: "io.github.kolunmi.Bazaar",
      sourceRepo: {
        type: "gitlab",
        url: "https://gitlab.gnome.org/World/bazaar",
        owner: "World",
        repo: "bazaar",
      },
      releases: [],
    },
  ];
  const glOut = await enrichWithGitLabReleases(glApps, {
    fetchImpl: async () => new Response("err", { status: 503 }),
  });
  assert.equal(glOut[0].releaseRefreshFailed, true);

  const mozApps = [{ id: "org.mozilla.firefox", releases: [] }];
  const mozOut = await enrichWithMozillaReleases(mozApps, {
    fetchImpl: async () => new Response("err", { status: 503 }),
  });
  assert.equal(mozOut[0].releaseRefreshFailed, true);
});

test("pages.yml caches only gitignored .cache/firehose-apps.json and schedules daily refreshes", () => {
  const workflow = yaml.load(
    fs.readFileSync(
      path.join(__dirname, "..", ".github", "workflows", "pages.yml"),
      "utf8",
    ),
  );
  const schedules = workflow.on?.schedule ?? [];
  assert.ok(schedules.length > 0, "pages.yml must keep a scheduled trigger");

  const dataSteps = workflow.jobs.data.steps;
  const restore = dataSteps.find((s) => s.name === "Restore GitHub data cache");
  const save = dataSteps.find((s) => s.name === "Save GitHub data cache");
  assert.match(restore.with.path, /\.cache\/firehose-apps\.json/);
  assert.match(save.with.path, /\.cache\/firehose-apps\.json/);
  assert.doesNotMatch(restore.with.path, /static\/data\/firehose-apps\.json/);
  assert.doesNotMatch(save.with.path, /static\/data\/firehose-apps\.json/);
});
