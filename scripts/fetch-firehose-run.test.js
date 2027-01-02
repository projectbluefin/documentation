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
  assert.equal(bat.currentReleaseVersion, "0.26.0");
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
      !r.match.includes("flatpak/preinstall") &&
      !r.match.includes(".preinstall") &&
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
    "0.26.0",
  );
  assert.equal(
    fs.existsSync(ws.cacheFile),
    false,
    "degraded partial refresh must not write cache file",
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

function makeMultiGithubFixture(names) {
  const apps = names.map((n) => ({
    id: `homebrew-${n}`,
    name: n,
    summary: `Tool ${n}`,
    currentReleaseVersion: "1.0.0",
    currentReleaseDate: "2026-12-20T00:00:00.000Z",
    updatedAt: "2026-12-20T00:00:00.000Z",
    packageType: "homebrew",
    appSet: null,
    isVerified: false,
    sourceRepo: {
      type: "github",
      url: `https://github.com/example/${n}`,
      owner: "example",
      repo: n,
    },
    releases: [
      {
        version: "v1.0.0",
        title: "v1.0.0",
        date: "2026-12-20T00:00:00.000Z",
        description: null,
        url: `https://github.com/example/${n}/releases/tag/v1.0.0`,
        type: "github-release",
      },
    ],
  }));

  const snapshot = makeSeedSnapshot(CACHE_DATE, {
    apps: [
      makeSeedSnapshot(CACHE_DATE).apps[0],
      makeSeedSnapshot(CACHE_DATE).apps[1],
      ...apps,
    ],
  });

  const baseRoutes = [
    ...HEALTHY_ROUTES.filter(
      (r) =>
        r.match !== "homebrew/cli.Brewfile" &&
        !r.match.includes("formula/bat.json") &&
        !r.match.includes("sharkdp/bat"),
    ),
    {
      match: "homebrew/cli.Brewfile",
      body: names.map((n) => `brew "${n}"`).join("\n") + "\n",
    },
    ...names.map((n) => ({
      match: `formulae.brew.sh/api/formula/${n}.json`,
      body: {
        name: n,
        desc: `Tool ${n}`,
        versions: { stable: "1.1.0" },
        urls: {
          stable: {
            url: `https://github.com/example/${n}/archive/v1.1.0.tar.gz`,
          },
        },
        bottle: { stable: { files: { x86_64_linux: {} } } },
      },
    })),
  ];

  return { snapshot, baseRoutes };
}

test("GitHub rate limit keeps last good release data, real date, stateReason, and leaves cache untouched", async (t) => {
  const ws = makeWorkspace(t);
  const tools = ["alpha", "bravo", "charlie", "delta", "echo"];
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const routes = [
    ...baseRoutes,
    ...tools.map((n) => ({
      match: `repos/example/${n}/releases`,
      status: 403,
      body: { message: "API rate limit exceeded" },
    })),
  ];

  const { fetchImpl } = makeStubFetch(routes);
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
  assert.match(out.stateReason, /GitHub API rate-limited/);

  for (const n of tools) {
    const app = out.apps.find((a) => a.id === `homebrew-${n}`);
    assert.ok(app, `${n} must stay present`);
    assert.equal(
      app.currentReleaseDate,
      "2026-12-20T00:00:00.000Z",
      `${n} must keep last good release date`,
    );
    assert.equal(app.releases.length, 1);
  }

  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, CACHE_DATE);
  assert.equal(cachedAfter.stateReason, null);
});

test("missing GITHUB_TOKEN keeps last good release data with real date and never overwrites cache", async (t) => {
  const ws = makeWorkspace(t);
  const tools = ["alpha", "bravo", "charlie", "delta", "echo"];
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  const prevCli = process.env.GH_TOKEN;
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
    if (prevCli === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = prevCli;
  });

  const { fetchImpl } = makeStubFetch(baseRoutes);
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
  assert.match(out.stateReason, /GITHUB_TOKEN\/GH_TOKEN/);
  for (const n of tools) {
    const app = out.apps.find((a) => a.id === `homebrew-${n}`);
    assert.equal(app.currentReleaseDate, "2026-12-20T00:00:00.000Z");
  }

  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, CACHE_DATE);
  assert.equal(cachedAfter.stateReason, null);
});

test("widespread non-rate-limit GitHub release errors keep last good release data and cache intact", async (t) => {
  const ws = makeWorkspace(t);
  const tools = ["alpha", "bravo", "charlie", "delta", "echo"];
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const failing = new Set(["alpha", "bravo", "charlie"]);
  const routes = [
    ...baseRoutes,
    ...tools.map((n) =>
      failing.has(n)
        ? {
            match: `repos/example/${n}/releases`,
            status: 500,
            body: { message: "Internal Server Error" },
          }
        : {
            match: `repos/example/${n}/releases`,
            body: [
              {
                tag_name: "v1.1.0",
                name: "v1.1.0",
                draft: false,
                prerelease: false,
                published_at: "2026-12-31T00:00:00Z",
                html_url: `https://github.com/example/${n}/releases/tag/v1.1.0`,
              },
            ],
          },
    ),
  ];

  const { fetchImpl } = makeStubFetch(routes);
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
  assert.match(out.stateReason, /3 release lookups failed/);
  assert.equal(
    out.apps.find((a) => a.id === "homebrew-alpha").currentReleaseDate,
    "2026-12-20T00:00:00.000Z",
  );
  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, CACHE_DATE);
});

test("one app whose release lookup fails reuses its prior data without holding back all other apps", async (t) => {
  const ws = makeWorkspace(t);
  const tools = ["alpha", "bravo", "charlie", "delta", "echo"];
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const routes = [
    ...baseRoutes,
    ...tools.map((n) =>
      n === "alpha"
        ? {
            match: `repos/example/${n}/releases`,
            status: 500,
            body: { message: "Temporary single-repo error" },
          }
        : {
            match: `repos/example/${n}/releases`,
            body: [
              {
                tag_name: "v1.1.0",
                name: "v1.1.0",
                draft: false,
                prerelease: false,
                published_at: "2026-12-31T00:00:00Z",
                html_url: `https://github.com/example/${n}/releases/tag/v1.1.0`,
              },
            ],
          },
    ),
  ];

  const { fetchImpl } = makeStubFetch(routes);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.unavailable, false);
  assert.equal(out.sourceGeneratedAt, NOW.toISOString());
  assert.equal(out.stateReason, null);
  assert.equal(out.keptFrom, undefined);

  // The single failing app keeps its prior release data instead of going blank
  const alpha = out.apps.find((a) => a.id === "homebrew-alpha");
  assert.equal(alpha.currentReleaseDate, "2026-12-20T00:00:00.000Z");

  // All other apps refresh cleanly
  for (const n of ["bravo", "charlie", "delta", "echo"]) {
    const app = out.apps.find((a) => a.id === `homebrew-${n}`);
    assert.equal(app.currentReleaseVersion, "1.1.0");
    assert.equal(app.currentReleaseDate, "2026-12-31T00:00:00.000Z");
  }

  // Cache updates because the catalog improved without losing release data
  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, NOW.toISOString());
});

test("a 403 from one repository's own access rules does not stop the other GitHub lookups", async (t) => {
  const ws = makeWorkspace(t);
  // More tools than lookups in flight, so a stopped queue would skip some.
  const tools = Array.from({ length: 12 }, (_, i) => `tool${i + 10}`);
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const [blocked, ...open] = tools;
  const routes = [
    ...baseRoutes,
    {
      match: `repos/example/${blocked}/releases`,
      status: 403,
      body: { message: "The organization has an IP allow list enabled" },
    },
    ...open.map((n) => ({
      match: `repos/example/${n}/releases`,
      body: [
        {
          tag_name: "v1.1.0",
          name: "v1.1.0",
          draft: false,
          prerelease: false,
          published_at: "2026-12-31T00:00:00Z",
          html_url: `https://github.com/example/${n}/releases/tag/v1.1.0`,
        },
      ],
    })),
  ];

  const { fetchImpl } = makeStubFetch(routes);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.sourceGeneratedAt, NOW.toISOString());
  assert.equal(out.stateReason, null);
  assert.equal(
    out.apps.find((a) => a.id === `homebrew-${blocked}`).currentReleaseDate,
    "2026-12-20T00:00:00.000Z",
  );
  for (const n of open) {
    assert.equal(
      out.apps.find((a) => a.id === `homebrew-${n}`).currentReleaseDate,
      "2026-12-31T00:00:00.000Z",
      `${n} must refresh`,
    );
  }
});

test("one tap .rb file download failure reuses its prior data without holding back all other Homebrew apps", async (t) => {
  const ws = makeWorkspace(t);
  const tools = ["alpha", "bravo", "charlie", "delta", "echo"];
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  snapshot.apps.push(
    {
      id: "homebrew-ublue-os-tap-good-cask",
      name: "good-cask",
      summary: "Good tap cask",
      currentReleaseVersion: "1.0.0",
      currentReleaseDate: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      packageType: "homebrew",
      appSet: null,
      isVerified: false,
      sourceRepo: null,
      releases: [],
    },
    {
      id: "homebrew-ublue-os-tap-flaky-cask",
      name: "flaky-cask",
      summary: "Flaky tap cask",
      currentReleaseVersion: "2.0.0",
      currentReleaseDate: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      packageType: "homebrew",
      appSet: null,
      isVerified: false,
      sourceRepo: null,
      releases: [],
    },
  );
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const routes = [
    {
      match: "repos/ublue-os/homebrew-tap/contents/Casks",
      body: [
        {
          type: "file",
          name: "good-cask.rb",
          download_url: "https://example.test/taps/good-cask.rb",
        },
        {
          type: "file",
          name: "flaky-cask.rb",
          download_url: "https://example.test/taps/flaky-cask.rb",
        },
      ],
    },
    {
      match: "https://example.test/taps/good-cask.rb",
      body: 'cask "good-cask" do\n  desc "Good tap cask"\n  version "1.1.0"\nend\n',
    },
    {
      match: "https://example.test/taps/flaky-cask.rb",
      status: 503,
      body: "Service Unavailable",
    },
    ...baseRoutes,
    ...tools.map((n) => ({
      match: `repos/example/${n}/releases`,
      body: [
        {
          tag_name: "v1.1.0",
          name: "v1.1.0",
          draft: false,
          prerelease: false,
          published_at: "2026-12-31T00:00:00Z",
          html_url: `https://github.com/example/${n}/releases/tag/v1.1.0`,
        },
      ],
    })),
  ];

  const { fetchImpl } = makeStubFetch(routes);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(out.unavailable, false);
  assert.equal(out.sourceGeneratedAt, NOW.toISOString());
  assert.equal(out.stateReason, null);
  assert.equal(out.keptFrom, undefined);

  // The single failing tap file keeps its prior entry
  const flaky = out.apps.find(
    (a) => a.id === "homebrew-ublue-os-tap-flaky-cask",
  );
  assert.ok(flaky, "flaky tap app must remain present from lastGood");
  assert.equal(flaky.currentReleaseVersion, "2.0.0");
  assert.equal(flaky.currentReleaseDate, "2026-12-20T00:00:00.000Z");

  // Other tap apps and curated Homebrew apps still refresh
  const good = out.apps.find((a) => a.id === "homebrew-ublue-os-tap-good-cask");
  assert.equal(good.currentReleaseVersion, "1.1.0");
  for (const n of tools) {
    const app = out.apps.find((a) => a.id === `homebrew-${n}`);
    assert.equal(app.currentReleaseVersion, "1.1.0");
    assert.equal(app.currentReleaseDate, "2026-12-31T00:00:00.000Z");
  }

  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, NOW.toISOString());
});

test("widespread tap .rb file failures keep previous date and leave cache untouched", async (t) => {
  const ws = makeWorkspace(t);
  const tools = ["alpha", "bravo", "charlie", "delta", "echo"];
  const { snapshot, baseRoutes } = makeMultiGithubFixture(tools);
  const tapNames = ["tap-one", "tap-two", "tap-three"];
  for (const name of tapNames) {
    snapshot.apps.push({
      id: `homebrew-ublue-os-tap-${name}`,
      name,
      summary: `Tap ${name}`,
      currentReleaseVersion: "1.0.0",
      currentReleaseDate: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
      packageType: "homebrew",
      appSet: null,
      isVerified: false,
      sourceRepo: null,
      releases: [],
    });
  }
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(snapshot));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const routes = [
    {
      match: "repos/ublue-os/homebrew-tap/contents/Casks",
      body: tapNames.map((name) => ({
        type: "file",
        name: `${name}.rb`,
        download_url: `https://example.test/taps/${name}.rb`,
      })),
    },
    ...tapNames.map((name) => ({
      match: `https://example.test/taps/${name}.rb`,
      status: 503,
      body: "Service Unavailable",
    })),
    ...baseRoutes,
    ...tools.map((n) => ({
      match: `repos/example/${n}/releases`,
      body: [
        {
          tag_name: "v1.1.0",
          name: "v1.1.0",
          draft: false,
          prerelease: false,
          published_at: "2026-12-31T00:00:00Z",
          html_url: `https://github.com/example/${n}/releases/tag/v1.1.0`,
        },
      ],
    })),
  ];

  const { fetchImpl } = makeStubFetch(routes);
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
  assert.match(out.stateReason, /3 app lookups failed/);
  for (const name of tapNames) {
    const app = out.apps.find((a) => a.id === `homebrew-ublue-os-tap-${name}`);
    assert.ok(app, `${name} must remain present from lastGood`);
    assert.equal(app.currentReleaseVersion, "1.0.0");
  }
  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, CACHE_DATE);
});

test("Homebrew formula aliases resolve nvim and kubectl via canonical formulae.brew.sh names", async (t) => {
  const ws = makeWorkspace(t);
  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const routes = [
    ...HEALTHY_ROUTES.filter((r) => r.match !== "homebrew/cli.Brewfile"),
    {
      match: "homebrew/cli.Brewfile",
      body: 'brew "nvim"\nbrew "kubectl"\n',
    },
    {
      match: "formulae.brew.sh/api/formula/neovim.json",
      body: {
        name: "neovim",
        desc: "Ambitious Vim-fork focused on extensibility and usability",
        versions: { stable: "0.13.0" },
        urls: {
          stable: {
            url: "https://github.com/neovim/neovim/archive/v0.13.0.tar.gz",
          },
        },
        bottle: { stable: { files: { x86_64_linux: {} } } },
      },
    },
    {
      match: "formulae.brew.sh/api/formula/kubernetes-cli.json",
      body: {
        name: "kubernetes-cli",
        desc: "Kubernetes command-line interface",
        versions: { stable: "1.38.0" },
        urls: {
          stable: {
            url: "https://github.com/kubernetes/kubernetes/archive/v1.38.0.tar.gz",
          },
        },
        bottle: { stable: { files: { x86_64_linux: {} } } },
      },
    },
    { match: "repos/neovim/neovim/releases", body: [] },
    { match: "repos/kubernetes/kubernetes/releases", body: [] },
  ];

  const { fetchImpl } = makeStubFetch(routes);
  const out = await fetchFirehoseData({
    outputFile: ws.outputFile,
    cacheFile: ws.cacheFile,
    sbomFile: ws.sbomFile,
    fetchImpl,
    now: NOW,
    force: true,
  });

  assert.equal(
    out.apps.find((a) => a.id === "homebrew-nvim").currentReleaseVersion,
    "0.13.0",
  );
  assert.equal(
    out.apps.find((a) => a.id === "homebrew-kubectl").currentReleaseVersion,
    "1.38.0",
  );
});

test("Flathub 503 preserves affected apps from lastGood instead of dropping them", async (t) => {
  const ws = makeWorkspace(t);
  const seed = makeSeedSnapshot(CACHE_DATE);
  fs.writeFileSync(ws.outputFile, JSON.stringify(makeSeedSnapshot(OLD_DATE)));
  fs.mkdirSync(path.dirname(ws.cacheFile), { recursive: true });
  fs.writeFileSync(ws.cacheFile, JSON.stringify(seed));

  const prevGh = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "test-token";
  t.after(() => {
    if (prevGh === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGh;
  });

  const routes = [
    ...HEALTHY_ROUTES.filter((r) => !r.match.includes("flathub.org")),
    {
      match: "flathub.org/api/v2/appstream/io.github.kolunmi.Bazaar",
      status: 503,
      body: { error: "Service Unavailable" },
    },
  ];

  const { fetchImpl } = makeStubFetch(routes);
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
  assert.match(out.stateReason, /kept previous Flatpak data/);
  const bazaar = out.apps.find((a) => a.id === "io.github.kolunmi.Bazaar");
  assert.ok(bazaar, "Bazaar must not disappear on Flathub 503");
  assert.equal(bazaar.currentReleaseVersion, "0.9.1");
  const cachedAfter = JSON.parse(fs.readFileSync(ws.cacheFile, "utf8"));
  assert.equal(cachedAfter.sourceGeneratedAt, CACHE_DATE);
});
