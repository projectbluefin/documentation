const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { fetchFirehoseData } = require("./fetch-firehose.js");

const OLD_DATE = "2026-07-14T00:44:17.000Z";
const CACHE_DATE = "2026-12-28T06:00:00.000Z";
const NOW = new Date("2027-01-01T12:00:00.000Z");

const SBOM_FIXTURE = {
  generatedAt: "2026-12-30T00:00:00.000Z",
  streams: {
    "bluefin-stable": {
      releases: {
        "stable-20261230": {
          packageVersions: {
            fedora: "44",
            kernel: "7.2.0-200.fc44",
            gnome: "51.1",
            mesa: "26.2.0",
          },
        },
      },
    },
  },
};

function makeSeedSnapshot(sourceGeneratedAt, overrides = {}) {
  return {
    schemaVersion: "1.0.0",
    generatedBy: "projectbluefin/documentation fetch-firehose",
    generatedAt: sourceGeneratedAt,
    sourceGeneratedAt,
    unavailable: false,
    stateReason: null,
    stats: {
      appsTotal: 3,
      appsWithGitHubRepo: 1,
      appsWithGitLabRepo: 1,
      appsWithChangelogs: 2,
      totalReleases: 2,
    },
    apps: [
      {
        id: "bluefin-os-stable",
        name: "Bluefin OS (Stable)",
        packageType: "os",
        currentReleaseVersion: "2026-07-01",
        currentReleaseDate: "2026-07-01T00:00:00Z",
        releases: [],
      },
      {
        id: "io.github.kolunmi.Bazaar",
        name: "Bazaar",
        summary: "Discover and install apps",
        currentReleaseVersion: "0.9.1",
        currentReleaseDate: "2026-07-08T00:00:00Z",
        updatedAt: "2026-07-08T00:00:00Z",
        packageType: "flatpak",
        appSet: "core",
        isVerified: false,
        sourceRepo: {
          type: "gitlab",
          url: "https://gitlab.gnome.org/World/bazaar",
          owner: "World",
          repo: "bazaar",
        },
        releases: [
          {
            version: "0.9.1",
            title: "Version 0.9.1",
            date: "2026-07-08T00:00:00Z",
            description: null,
            url: null,
            type: "appstream",
          },
        ],
      },
      {
        id: "homebrew-bat",
        name: "bat",
        summary: "Clone of cat(1) with syntax highlighting",
        currentReleaseVersion: "v0.25.0",
        currentReleaseDate: "2026-07-01T00:00:00Z",
        updatedAt: "2026-07-01T00:00:00Z",
        packageType: "homebrew",
        appSet: null,
        isVerified: false,
        sourceRepo: {
          type: "github",
          url: "https://github.com/sharkdp/bat",
          owner: "sharkdp",
          repo: "bat",
        },
        releases: [
          {
            version: "v0.25.0",
            title: "v0.25.0",
            date: "2026-07-01T00:00:00Z",
            description: null,
            url: "https://github.com/sharkdp/bat/releases/tag/v0.25.0",
            type: "github-release",
          },
        ],
      },
    ],
    ...overrides,
  };
}

function makeStubFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const u = String(url);
    calls.push({ url: u, headers: opts?.headers || {} });
    const route = routes.find((r) => u.includes(r.match));
    if (!route) throw new Error(`simulated outage for ${u}`);
    if (route.error) throw new Error(route.error);
    const body =
      typeof route.body === "string"
        ? route.body
        : JSON.stringify(route.body ?? null);
    return new Response(body, { status: route.status ?? 200 });
  };
  return { fetchImpl, calls };
}

const HEALTHY_ROUTES = [
  {
    match: "contents/system_files/bluefin/usr/share/flatpak/preinstall.d",
    body: [
      {
        type: "file",
        name: "bazaar.preinstall",
        download_url: "https://example.test/bazaar.preinstall",
      },
      {
        type: "file",
        name: "org.gtk.Gtk3theme.adw-gtk3.preinstall",
        download_url: "https://example.test/adw-gtk3.preinstall",
      },
    ],
  },
  {
    match: "https://example.test/bazaar.preinstall",
    body: "[Flatpak Preinstall io.github.kolunmi.Bazaar]\nBranch=stable\nIsRuntime=false\n",
  },
  {
    match: "https://example.test/adw-gtk3.preinstall",
    body: "[Flatpak Preinstall org.gtk.Gtk3theme.adw-gtk3]\nBranch=3.22\nIsRuntime=true\n",
  },
  {
    match: "flathub.org/api/v2/appstream/io.github.kolunmi.Bazaar",
    body: {
      id: "io.github.kolunmi.Bazaar",
      name: "Bazaar",
      summary: "Discover and install apps",
      urls: { vcs_browser: "https://gitlab.gnome.org/World/bazaar" },
      releases: [{ version: "0.10.2", timestamp: "1797897600" }],
    },
  },
  {
    match: "gitlab.gnome.org/api/v4/projects/World%2Fbazaar/releases",
    body: [
      {
        tag_name: "v0.10.2",
        name: "v0.10.2",
        released_at: "2026-12-23T12:00:00Z",
        description: "Latest release",
        _links: {
          self: "https://gitlab.gnome.org/World/bazaar/-/releases/v0.10.2",
        },
      },
    ],
  },
  {
    match: "homebrew/cli.Brewfile",
    body: 'brew "bat"\n',
  },
  { match: "homebrew/ai-tools.Brewfile", status: 404, body: "" },
  { match: "homebrew/k8s-tools.Brewfile", status: 404, body: "" },
  { match: "homebrew/ide.Brewfile", status: 404, body: "" },
  { match: "homebrew/preinstall.d/system-cli.Brewfile", status: 404, body: "" },
  {
    match: "formulae.brew.sh/api/formula/bat.json",
    body: {
      name: "bat",
      desc: "Clone of cat(1) with syntax highlighting",
      versions: { stable: "0.26.0" },
      urls: {
        stable: {
          url: "https://github.com/sharkdp/bat/archive/v0.26.0.tar.gz",
        },
      },
      bottle: { stable: { files: { x86_64_linux: {} } } },
    },
  },
  { match: "homebrew-tap/contents/", status: 404, body: {} },
  { match: "homebrew-experimental-tap/contents/", status: 404, body: {} },
  {
    match: "repos/sharkdp/bat/releases",
    body: [
      {
        tag_name: "v0.26.0",
        name: "v0.26.0",
        draft: false,
        prerelease: false,
        published_at: "2026-11-15T10:00:00Z",
        body: "Release notes",
        html_url: "https://github.com/sharkdp/bat/releases/tag/v0.26.0",
      },
    ],
  },
];

function makeWorkspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-firehose-run-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const outputFile = path.join(dir, "static", "data", "firehose-apps.json");
  const cacheFile = path.join(dir, ".cache", "firehose-apps.json");
  const sbomFile = path.join(dir, "static", "data", "sbom-attestations.json");
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(sbomFile, JSON.stringify(SBOM_FIXTURE));
  return { dir, outputFile, cacheFile, sbomFile };
}

test("healthy refresh builds fresh catalog, keeps Bluefin OS row, and updates cache", async (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));

  const prevToken = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevToken;
  });

  const { fetchImpl } = makeStubFetch(HEALTHY_ROUTES);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.unavailable, false);
  assert.equal(out.stateReason, null);
  assert.equal(out.sourceGeneratedAt, NOW.toISOString());
  assert.equal(out.stats.appsTotal, 3);
  assert.equal(out.stats.appsWithGitHubRepo, 1);
  assert.equal(out.stats.appsWithGitLabRepo, 1);

  const osApp = out.apps.find((a) => a.id === "bluefin-os-stable");
  assert.equal(osApp.currentReleaseVersion, "2026-12-30");
  assert.equal(osApp.osInfo.kernelVersion, "7.2.0-200.fc44");

  const bazaar = out.apps.find((a) => a.id === "io.github.kolunmi.Bazaar");
  assert.equal(bazaar.currentReleaseVersion, "v0.10.2");
  assert.equal(bazaar.currentReleaseDate, "2026-12-23T12:00:00.000Z");

  const bat = out.apps.find((a) => a.id === "homebrew-bat");
  assert.equal(bat.currentReleaseVersion, "v0.26.0");
  assert.equal(bat.currentReleaseDate, "2026-11-15T10:00:00.000Z");

  assert.ok(fs.existsSync(ws.cacheFile), "must persist last good cache file");
  const cached = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cached.sourceGeneratedAt, NOW.toISOString());
});

test("total outage prefers newer cache file over older seed and keeps its real date", async (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(makeSeedSnapshot(CACHE_DATE)));

  const { fetchImpl } = makeStubFetch([]);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.unavailable, false);
  assert.equal(out.sourceGeneratedAt, CACHE_DATE);
  assert.equal(out.keptFrom, CACHE_DATE);
  assert.match(out.stateReason, /kept previous/);
  // Bluefin OS row still comes from local SBOM cache
  assert.equal(
    out.apps.find((a) => a.id === "bluefin-os-stable").currentReleaseVersion,
    "2026-12-30",
  );
  // Retained non-OS apps stay present
  assert.ok(out.apps.some((a) => a.id === "io.github.kolunmi.Bazaar"));
  assert.ok(out.apps.some((a) => a.id === "homebrew-bat"));
});

test("partial outage (Flatpak down, Homebrew up) retains old Flatpaks without advancing sourceGeneratedAt", async (t) => {
  const ws = makeWorkspace(t);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));

  const prevGh = process.env.GITHUB_TOKEN;
  const prevCli = process.env.GH_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
    if (prevCli === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = prevCli;
  });

  const homebrewOnlyRoutes = HEALTHY_ROUTES.filter(
    (r) =>
      !r.match.includes("preinstall") &&
      !r.match.includes("flathub") &&
      !r.match.includes("gitlab"),
  );
  const { fetchImpl } = makeStubFetch(homebrewOnlyRoutes);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.unavailable, false);
  assert.equal(out.sourceGeneratedAt, OLD_DATE);
  assert.equal(out.keptFrom, OLD_DATE);
  assert.match(out.stateReason, /kept previous Flatpak data/);
  assert.ok(out.apps.some((a) => a.id === "io.github.kolunmi.Bazaar"));
  assert.equal(
    out.apps.find((a) => a.id === "homebrew-bat").currentReleaseVersion,
    "v0.26.0",
  );
});

test("cold cache outage writes unavailable payload with OS row and does not throw", async (t) => {
  const ws = makeWorkspace(t);
  const { fetchImpl } = makeStubFetch([]);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.unavailable, true);
  assert.equal(out.sourceGeneratedAt, null);
  assert.match(out.stateReason, /Flatpak catalog unavailable/);
  assert.equal(out.apps.length, 1);
  assert.equal(out.apps[0].id, "bluefin-os-stable");
});

test("cache freshness checks JSON generatedAt (not file mtime) and refetches degraded seeds", async (t) => {
  const ws = makeWorkspace(t);
  const freshAt = new Date(NOW.getTime() - 60 * 60 * 1000).toISOString();
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(freshAt)));

  const { fetchImpl, calls } = makeStubFetch(HEALTHY_ROUTES);
  await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: false,
    cacheMaxAgeHours: 6,
  });
  assert.equal(calls.length, 0, "clean fresh seed should skip refetch");

  // Degraded seed with fresh timestamp must still refetch
  fs.writeFileSync(
    ws.outputFile,
    JSON.stringify(
      makeSeedSnapshot(freshAt, {
        keptFrom: OLD_DATE,
        stateReason: `kept previous data from ${OLD_DATE}: earlier outage`,
      }),
    ),
  );
  await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: false,
    cacheMaxAgeHours: 6,
  });
  assert.ok(calls.length > 0, "degraded seed must not skip refetch");
});

test("CLI exits 0 on total offline outage and keeps last good seed intact", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fetch-firehose-cli-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.cpSync(path.join(__dirname), path.join(dir, "scripts"), {
    recursive: true,
  });
  fs.symlinkSync(
    path.join(__dirname, "..", "node_modules"),
    path.join(dir, "node_modules"),
  );
  fs.mkdirSync(path.join(dir, "static", "data"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "static", "data", "firehose-apps.json"),
    JSON.stringify(makeSeedSnapshot(OLD_DATE)),
  );
  fs.writeFileSync(
    path.join(dir, "static", "data", "sbom-attestations.json"),
    JSON.stringify(SBOM_FIXTURE),
  );
  const preload = path.join(dir, "offline-stub.js");
  fs.writeFileSync(
    preload,
    `globalThis.fetch = async () => { throw new Error("offline"); };\n`,
  );

  const res = spawnSync(
    process.execPath,
    [
      "--require",
      preload,
      path.join(dir, "scripts", "fetch-firehose.js"),
      "--force",
    ],
    {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir },
      encoding: "utf8",
      timeout: 30_000,
    },
  );

  assert.equal(res.status, 0, res.stderr);
  const written = JSON.parse(
    fs.readFileSync(
      path.join(dir, "static", "data", "firehose-apps.json"),
      "utf8",
    ),
  );
  assert.equal(written.unavailable, false);
  assert.equal(written.sourceGeneratedAt, OLD_DATE);
  assert.ok(written.apps.some((a) => a.id === "io.github.kolunmi.Bazaar"));
});
