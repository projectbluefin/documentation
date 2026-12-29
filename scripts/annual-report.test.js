const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.join(__dirname, "..");

test("parseBlogFrontmatter handles explicit slug, date URL fallback, and quoted titles", async () => {
  const { parseBlogFrontmatter } = await import("./lib/annual-report.mjs");

  const withSlug = parseBlogFrontmatter(
    [
      "---",
      'title: "Welcome: All New Bluefin"',
      "slug: welcome-all-new",
      "date: 2026-12-07T19:38:00-05:00",
      "tags: [announcements, dakota]",
      "---",
      "Body",
    ].join("\n"),
    "2026-12-07-welcome.mdx",
  );
  assert.equal(withSlug.title, "Welcome: All New Bluefin");
  assert.equal(withSlug.date, "2026-12-07");
  assert.equal(withSlug.url, "/blog/welcome-all-new");
  assert.equal(withSlug.isMonthlyReport, false);

  const withoutSlug = parseBlogFrontmatter(
    [
      "---",
      'title: "Bluefin LTS: Now with GNOME 49 and 50"',
      "tags: [lts, monthly-report]",
      "---",
    ].join("\n"),
    "2026-03-27-bluefin-lts-gnome-49-50.md",
  );
  assert.equal(withoutSlug.date, "2026-03-27");
  assert.equal(withoutSlug.url, "/blog/2026/03/27/bluefin-lts-gnome-49-50");
  assert.equal(withoutSlug.isMonthlyReport, true);
});

test("parseV1MonthlyReport extracts summary metrics and keeps missing fields null", async () => {
  const { parseV1MonthlyReport } = await import("./lib/annual-report.mjs");

  const parsed = parseV1MonthlyReport(
    [
      "| **Total Items** | 129 (36 planned, 93 opportunistic) |",
      "| **Automation** | 53.9% (151 bot PRs out of 280 total PRs) |",
      "| **Contributors** | 19 total, 9 new |",
      "**75 automated updates** this month",
    ].join("\n"),
  );
  assert.deepEqual(parsed, {
    totalItems: 129,
    plannedItems: 36,
    opportunisticItems: 93,
    botPRs: 151,
    totalPRs: 280,
    humanPRs: 129,
    contributors: 19,
    newContributors: 9,
    homebrewUpdates: 75,
  });

  const empty = parseV1MonthlyReport("# Empty");
  assert.equal(empty.totalPRs, null);
  assert.equal(empty.humanPRs, null);
  assert.equal(empty.botPRs, null);
  assert.equal(empty.contributors, null);
});

test("summarizeFirstPartyCountme preserves null gaps and avoids infrastructure details when unavailable", async () => {
  const { summarizeFirstPartyCountme } =
    await import("./lib/annual-report.mjs");
  const { FIRST_PARTY_PENDING_REASON } =
    await import("./lib/countme-sources.mjs");

  const unavailable = summarizeFirstPartyCountme(null, 2026);
  assert.equal(unavailable.unavailable, true);
  assert.equal(unavailable.stateReason, FIRST_PARTY_PENDING_REASON);
  assert.equal(unavailable.bluefin, null);
  assert.doesNotMatch(unavailable.stateReason, /cloudflare|D1|worker|https?:/i);

  const summary = summarizeFirstPartyCountme(
    {
      unit: "active systems",
      days: [
        { day: "2026-10-10", image: "dakota/main:stable", n: 100 },
        { day: "2026-10-10", image: "dakota/main:testing", n: 20 },
        { day: "2026-10-12", image: "dakota/main:stable", n: 150 },
        { day: "2026-10-12", image: "server/base:latest", n: 50 },
      ],
    },
    2026,
    new Date("2026-10-13T12:00:00Z"),
  );
  assert.equal(summary.unavailable, false);
  assert.deepEqual(summary.bluefin.days, [
    "2026-10-10",
    "2026-10-11",
    "2026-10-12",
  ]);
  assert.deepEqual(summary.bluefin.values, [120, null, 150]);
  assert.deepEqual(summary.bluefin.latest, { day: "2026-10-12", value: 150 });
  assert.deepEqual(summary.server.latest, { day: "2026-10-12", value: 50 });

  // Bluefin excludes :unknown streams to match /analytics
  const withUnknown = summarizeFirstPartyCountme(
    {
      unit: "active systems",
      days: [
        { day: "2026-10-12", image: "dakota/main:stable", n: 100 },
        { day: "2026-10-12", image: "dakota/main:testing", n: 20 },
        { day: "2026-10-12", image: "dakota/main:unknown", n: 40 },
      ],
    },
    2026,
    new Date("2026-10-13T12:00:00Z"),
  );
  assert.equal(withUnknown.bluefin.latest.value, 120);
});

test("detectCountmeOutliers flags isolated spikes without flagging sustained growth", async () => {
  const { detectCountmeOutliers } = await import("./lib/annual-report.mjs");

  const spikes = detectCountmeOutliers([
    { date: "2026-08-13", count: 4300 },
    { date: "2026-08-20", count: 6000 },
    { date: "2026-08-28", count: 3900 },
  ]);
  assert.deepEqual(spikes, [{ date: "2026-08-20", count: 6000 }]);

  const growth = detectCountmeOutliers([
    { date: "2026-08-13", count: 4300 },
    { date: "2026-08-20", count: 5800 },
    { date: "2026-08-28", count: 6000 },
    { date: "2026-09-03", count: 6100 },
  ]);
  assert.deepEqual(growth, []);
});

test("buildAnnualSnapshot is deterministic, excludes pending from pass rate, and filters bots", async () => {
  const { buildAnnualSnapshot } = await import("./lib/annual-report.mjs");

  const input = {
    year: 2026,
    generatedAt: "2026-12-26T00:00:00.000Z",
    now: new Date("2026-12-26T00:00:00.000Z"),
    reportHistory: {
      schemaVersion: 2,
      snapshots: [
        {
          schemaVersion: 2,
          period: { month: "2026-07" },
          activity: {
            calendar: { currentValue: "100" },
            repositories: {
              labels: ["projectbluefin/dakota", "projectbluefin/common"],
              series: [{ values: [60, 40] }],
            },
          },
          delivery: {
            releases: { currentValue: "10" },
            lanes: [
              {
                id: "dakota",
                label: "Dakota",
                repo: "projectbluefin/dakota",
                total: 10,
                passed: 4,
                failed: 1,
                pending: 5,
                medianDurationMin: 30,
              },
              {
                id: "bluefin-lts",
                label: "Bluefin LTS",
                repo: "projectbluefin/bluefin-lts",
                total: 5,
                passed: 3,
                failed: 2,
                pending: 0,
                medianDurationMin: 20,
              },
            ],
          },
          participation: {
            automation: {
              series: [
                { id: "human", values: [70] },
                { id: "automation", values: [30] },
              ],
            },
            leaderboard: {
              heroes: [
                { login: "alice", contributions: 20, repos: ["dakota"] },
                {
                  login: "renovate[bot]",
                  contributions: 99,
                  repos: ["dakota"],
                },
                {
                  login: "hivecommons-hive",
                  contributions: 50,
                  repos: ["common"],
                },
              ],
            },
          },
        },
      ],
    },
    v1Reports: [{ month: "2026-01", totalPRs: 50, humanPRs: 20, botPRs: 30 }],
    blogPosts: [],
  };

  const snapA = buildAnnualSnapshot(input);
  const snapB = buildAnnualSnapshot(input);
  assert.deepEqual(snapA, snapB);
  assert.equal(snapA.coverage.isFullYear, false);
  assert.equal(snapA.coverage.completedReportMonths, 2);
  assert.equal(snapA.headline.mergedPRs, 150);
  assert.equal(snapA.months[11].mergedPRs, null);
  assert.equal(snapA.shipping.lanes.length, 1);
  assert.equal(snapA.shipping.lanes[0].label, "Bluefin");
  assert.equal(snapA.shipping.lanes[0].successRate, 80); // 4 / (4 + 1), pending excluded
  assert.deepEqual(
    snapA.community.topHeroes.map((h) => h.login),
    ["alice"],
  );

  // Verify topHeroes is not capped at 12 and otherContributors excludes heroes (case-insensitively) and bots
  const manyHeroes = Array.from({ length: 28 }, (_, i) => ({
    login: `user${String(i + 1).padStart(2, "0")}`,
    contributions: 100 - i,
    repos: ["dakota"],
  }));
  const manySnap = buildAnnualSnapshot({
    ...input,
    reportHistory: {
      schemaVersion: 2,
      snapshots: [
        {
          schemaVersion: 2,
          period: { month: "2026-07" },
          activity: { calendar: { currentValue: "100" } },
          delivery: { releases: { currentValue: "10" }, lanes: [] },
          participation: { leaderboard: { heroes: manyHeroes } },
        },
      ],
    },
    contributorMetrics: {
      contributors: [
        {
          login: "USER01",
          firstContributionAt: "2026-05-01T00:00:00Z",
          lastContributionAt: "2026-10-01T00:00:00Z",
        },
        {
          login: "bob",
          firstContributionAt: "2026-05-01T00:00:00Z",
          lastContributionAt: "2026-10-01T00:00:00Z",
        },
        {
          login: "dependabot[bot]",
          firstContributionAt: "2026-05-01T00:00:00Z",
          lastContributionAt: "2026-10-01T00:00:00Z",
        },
      ],
    },
  });
  assert.equal(manySnap.community.topHeroes.length, 28);
  assert.deepEqual(manySnap.community.otherContributors, [
    { login: "bob", isNew: true },
  ]);
});

test("a January contribution does not remove someone from the previous year", async () => {
  const { buildAnnualSnapshot } = await import("./lib/annual-report.mjs");
  const person = (login, first, last, activeYears) => ({
    login,
    firstContributionAt: `${first}T00:00:00.000Z`,
    lastContributionAt: `${last}T00:00:00.000Z`,
    ...(activeYears ? { activeYears } : {}),
  });
  const snap = buildAnnualSnapshot({
    year: 2026,
    generatedAt: "2027-01-04T00:00:00.000Z",
    now: new Date("2027-01-04T00:00:00.000Z"),
    reportHistory: { schemaVersion: 2, snapshots: [] },
    v1Reports: [],
    blogPosts: [],
    contributorMetrics: {
      contributors: [
        person("returning", "2025-03-01", "2027-01-02", [2025, 2026, 2027]),
        person("skipped-2026", "2025-03-01", "2027-01-02", [2025, 2027]),
        // Without activeYears, a first or last date inside the year is proof.
        person("old-data-first", "2026-05-01", "2027-01-02"),
        person("old-data-last", "2025-05-01", "2026-12-31"),
        person("old-data-unproven", "2025-05-01", "2027-01-02"),
      ],
    },
  });
  assert.equal(snap.headline.activeContributors, 3);
  assert.equal(snap.community.activeInYear, 3);
  assert.deepEqual(snap.community.otherContributors, [
    { login: "old-data-first", isNew: true },
    { login: "old-data-last", isNew: false },
    { login: "returning", isNew: false },
  ]);
});

test("findDroppedSources flags sources that regress from available or partial to unavailable", async () => {
  const { findDroppedSources } = await import("./lib/annual-report.mjs");

  const existing = {
    sources: [
      {
        id: "projectbluefin-releases",
        label: "GitHub Releases",
        status: "available",
      },
      { id: "flathub", label: "Flathub statistics", status: "available" },
      {
        id: "github-monthly-reports",
        label: "Monthly report archives",
        status: "partial",
      },
      { id: "classic-countme", label: "Classic countme", status: "available" },
      { id: "iso-downloads", label: "ISO downloads", status: "unavailable" },
      { id: "removed-source", label: "Removed source", status: "available" },
    ],
  };

  const next = {
    sources: [
      {
        id: "projectbluefin-releases",
        label: "GitHub Releases",
        status: "unavailable",
        stateReason: "missing",
      },
      {
        id: "flathub",
        label: "Flathub statistics",
        status: "available",
        stateReason: null,
      },
      {
        id: "github-monthly-reports",
        label: "Monthly report archives",
        status: "unavailable",
        stateReason: "0 reports",
      },
      {
        id: "classic-countme",
        label: "Classic countme",
        status: "partial",
        stateReason: null,
      },
      {
        id: "iso-downloads",
        label: "ISO downloads",
        status: "unavailable",
        stateReason: "still pending",
      },
    ],
  };

  assert.deepEqual(findDroppedSources(null, next), []);
  assert.deepEqual(findDroppedSources({}, next), []);
  assert.deepEqual(
    findDroppedSources(existing, next).map((s) => ({
      id: s.id,
      previousStatus: s.previousStatus,
      nextStatus: s.nextStatus,
    })),
    [
      {
        id: "projectbluefin-releases",
        previousStatus: "available",
        nextStatus: "unavailable",
      },
      {
        id: "github-monthly-reports",
        previousStatus: "partial",
        nextStatus: "unavailable",
      },
      {
        id: "removed-source",
        previousStatus: "available",
        nextStatus: "unavailable",
      },
    ],
  );
});

test("generated annual-report-2026.json satisfies schema invariants", () => {
  const filePath = path.join(repoRoot, "scripts/data/annual-report-2026.json");
  assert.ok(fs.existsSync(filePath), "annual-report-2026.json must exist");
  const snap = JSON.parse(fs.readFileSync(filePath, "utf8"));
  assert.equal(snap.schemaVersion, 1);
  assert.equal(snap.year, 2026);
  assert.equal(snap.months.length, 12);
  assert.ok(snap.sources.length >= 6);
  assert.equal(
    typeof snap.fleetAndEcosystem.classicCountme.medianCount,
    "number",
  );
  assert.ok(Array.isArray(snap.fleetAndEcosystem.classicCountme.outliers));
  for (const src of snap.sources) {
    assert.ok(typeof src.url === "string" && src.url.startsWith("https://"));
    assert.ok(["available", "partial", "unavailable"].includes(src.status));
  }
  for (const m of snap.months) {
    assert.ok(m.dinosaurTitle.length > 0);
    for (const ms of m.milestones) {
      assert.ok(ms.url.startsWith("/blog/"), `unexpected URL: ${ms.url}`);
    }
  }
});
