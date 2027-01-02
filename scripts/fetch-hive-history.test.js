const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");

const {
  accumulateRepoStats,
  ALLOWED_CORE_FORKS,
  backfillReposForHistory,
  computeStatsWindows,
  createStatsAccumulator,
  extractHiveContributorTiers,
  EXTERNAL_LEADERBOARD_REPOS,
  extractMetrics,
  fetchBluefinReleases,
  fetchContributors,
  fetchContributorWeeklyStats,
  fetchTrackedProjectRepos,
  finalizeContributorStats,
  HISTORICAL_ARCHIVED_ORG_REPOS,
  loadHistory,
  MAX_WEEKS,
  registryHeaders,
  resolveGnomeNicknames,
  safeNum,
  summarizeCurrentBluefinReleases,
  trackedProjectRepos,
} = require("./fetch-hive-history.js");

const WEEK = 7 * 86400;
// Fixed "now" so the window maths is deterministic: a Sunday 00:00 UTC.
const NOW_MS = Date.UTC(2026, 0, 4); // 2026-01-04
const NOW_SEC = Math.floor(NOW_MS / 1000);

/** Build a weeks[] array ending at the current week, oldest-first. */
function weeksEndingNow(commits) {
  const start = NOW_SEC - (commits.length - 1) * WEEK;
  return commits.map((c, i) => ({ w: start + i * WEEK, c, a: c * 10, d: c }));
}

function entry(login, weeks) {
  return {
    author: { login },
    total: weeks.reduce((s, w) => s + w.c, 0),
    weeks,
  };
}

test("weekly buckets are summed across repos by matching timestamp", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  accumulateRepoStats(
    acc,
    "bluefin",
    [entry("castrojo", weeksEndingNow([1, 2, 3]))],
    windows,
  );
  accumulateRepoStats(
    acc,
    "common",
    [entry("castrojo", weeksEndingNow([10, 0, 5]))],
    windows,
  );

  const { stats, weekStarts } = finalizeContributorStats(acc);

  assert.equal(weekStarts.length, 3);
  assert.deepEqual(stats.castrojo.weeks, [11, 2, 8]);
  assert.equal(stats.castrojo.weeks.length, weekStarts.length);
  assert.equal(stats.castrojo.total, 6 + 15);
  assert.deepEqual(stats.castrojo.byRepo, { bluefin: 6, common: 15 });
});

test("week starts are oldest-first and align index-for-index with weeks[]", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  const weeks = weeksEndingNow([4, 0, 9]);
  accumulateRepoStats(acc, "bluefin", [entry("tulip", weeks)], windows);

  const { stats, weekStarts } = finalizeContributorStats(acc);

  assert.deepEqual(
    weekStarts,
    weeks.map((w) => w.w),
  );
  assert.ok(weekStarts[0] < weekStarts[weekStarts.length - 1]);
  weekStarts.forEach((ts, i) => {
    const bucket = weeks.find((w) => w.w === ts);
    assert.equal(stats.tulip.weeks[i], bucket.c);
  });
});

test("a contributor present in only one repo still gets a full aligned series", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  accumulateRepoStats(
    acc,
    "bluefin",
    [entry("castrojo", weeksEndingNow([1, 1, 1]))],
    windows,
  );
  // Different repo, different contributor, wider week grid.
  accumulateRepoStats(
    acc,
    "dakota",
    [entry("solo", weeksEndingNow([0, 0, 2, 3]))],
    windows,
  );

  const { stats, weekStarts } = finalizeContributorStats(acc);

  assert.equal(weekStarts.length, 4);
  // castrojo has no data for the oldest week — zero-padded, not shifted.
  assert.deepEqual(stats.castrojo.weeks, [0, 1, 1, 1]);
  assert.deepEqual(stats.solo.weeks, [0, 0, 2, 3]);
});

test("missing, empty or malformed weeks[] degrades to an empty array", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  accumulateRepoStats(
    acc,
    "bluefin",
    [
      { author: { login: "noweeks" }, total: 5 },
      { author: { login: "emptyweeks" }, total: 5, weeks: [] },
      { author: { login: "junkweeks" }, total: 5, weeks: [{}, { w: null }] },
      { author: null, total: 5, weeks: weeksEndingNow([1]) },
      entry("real", weeksEndingNow([1, 2])),
    ],
    windows,
  );

  const { stats } = finalizeContributorStats(acc);

  assert.deepEqual(stats.noweeks.weeks, []);
  assert.deepEqual(stats.emptyweeks.weeks, []);
  assert.deepEqual(stats.junkweeks.weeks, []);
  assert.equal(stats.noweeks.lastWeek, 0);
  assert.deepEqual(stats.real.weeks, [1, 2]);
});

test("non-array repo payloads are ignored instead of throwing", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  for (const payload of [null, undefined, {}, "202", { message: "nope" }]) {
    assert.doesNotThrow(() =>
      accumulateRepoStats(acc, "bluefin", payload, windows),
    );
  }
  const { stats, weekStarts } = finalizeContributorStats(acc);
  assert.deepEqual(stats, {});
  assert.deepEqual(weekStarts, []);
});

test("bots and zero-total entries are excluded", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  accumulateRepoStats(
    acc,
    "bluefin",
    [
      entry("renovate[bot]", weeksEndingNow([9])),
      entry("mergeraptor", weeksEndingNow([9])),
      { author: { login: "silent" }, total: 0, weeks: weeksEndingNow([0]) },
      entry("human", weeksEndingNow([9])),
    ],
    windows,
  );

  const { stats } = finalizeContributorStats(acc);
  assert.deepEqual(Object.keys(stats), ["human"]);
});

test("lastWeek/lastMonth/last3Months windows are unchanged by the refactor", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  // 20 weeks, one commit each, ending at the current week.
  const weeks = weeksEndingNow(new Array(20).fill(1));
  accumulateRepoStats(acc, "bluefin", [entry("castrojo", weeks)], windows);

  // Reference implementation: the original inline summation.
  const nowSec = Math.floor(NOW_MS / 1000);
  const expected = { lastWeek: 0, lastMonth: 0, last3Months: 0 };
  for (const w of weeks) {
    if (w.c === 0) continue;
    if (w.w >= nowSec - 7 * 86400) expected.lastWeek += w.c;
    if (w.w >= nowSec - 28 * 86400) expected.lastMonth += w.c;
    if (w.w >= nowSec - 91 * 86400) expected.last3Months += w.c;
  }

  const { stats } = finalizeContributorStats(acc);
  assert.equal(stats.castrojo.lastWeek, expected.lastWeek);
  assert.equal(stats.castrojo.lastMonth, expected.lastMonth);
  assert.equal(stats.castrojo.last3Months, expected.last3Months);
  assert.equal(stats.castrojo.total, 20);
});

test("series and grid are capped at 52 weeks, keeping the most recent", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  const commits = Array.from({ length: 60 }, (_, i) => i + 1);
  accumulateRepoStats(
    acc,
    "bluefin",
    [entry("castrojo", weeksEndingNow(commits))],
    windows,
  );

  const { stats, weekStarts } = finalizeContributorStats(acc);

  assert.equal(weekStarts.length, MAX_WEEKS);
  assert.equal(stats.castrojo.weeks.length, MAX_WEEKS);
  assert.deepEqual(stats.castrojo.weeks, commits.slice(-MAX_WEEKS));
});

test("only the top N contributors by windowed commits keep a weekly series", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  const payload = Array.from({ length: 5 }, (_, i) =>
    entry(`user${i}`, weeksEndingNow([i + 1, i + 1])),
  );
  accumulateRepoStats(acc, "bluefin", payload, windows);

  const { stats } = finalizeContributorStats(acc, { maxSeries: 2 });

  // user4 and user3 have the highest totals.
  assert.deepEqual(stats.user4.weeks, [5, 5]);
  assert.deepEqual(stats.user3.weeks, [4, 4]);
  assert.deepEqual(stats.user2.weeks, []);
  assert.deepEqual(stats.user0.weeks, []);
  // Aggregates survive the cap.
  assert.equal(stats.user0.total, 2);
});

test("every contributor always has a weeks array", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  accumulateRepoStats(
    acc,
    "bluefin",
    [entry("a", weeksEndingNow([1])), { author: { login: "b" }, total: 3 }],
    windows,
  );

  const { stats } = finalizeContributorStats(acc);
  for (const s of Object.values(stats)) {
    assert.ok(Array.isArray(s.weeks));
  }
});

test("the cap prefers recent activity over all-time totals", () => {
  const windows = computeStatsWindows(NOW_MS);
  const acc = createStatsAccumulator();
  // A 60-week grid: only the newest 52 weeks survive.
  const veteranWeeks = weeksEndingNow(
    new Array(60).fill(0).map((_, i) => (i < 8 ? 100 : 0)),
  );
  accumulateRepoStats(
    acc,
    "bluefin",
    [
      { author: { login: "veteran" }, total: 800, weeks: veteranWeeks },
      entry("newcomer", weeksEndingNow([1, 1])),
    ],
    windows,
  );

  const { stats } = finalizeContributorStats(acc, { maxSeries: 1 });

  assert.equal(stats.veteran.total, 800);
  // veteran's commits all predate the 52-week grid, so it has nothing to plot.
  assert.deepEqual(stats.veteran.weeks, []);
  assert.equal(stats.newcomer.weeks.length, MAX_WEEKS);
  assert.equal(
    stats.newcomer.weeks.reduce((s, n) => s + n, 0),
    2,
  );
});

test("computeStatsWindows returns ordered unix-second cut-offs", () => {
  const { weekAgo, monthAgo, threeMonthsAgo } = computeStatsWindows(NOW_MS);
  assert.equal(weekAgo, NOW_SEC - 7 * 86400);
  assert.equal(monthAgo, NOW_SEC - 28 * 86400);
  assert.equal(threeMonthsAgo, NOW_SEC - 91 * 86400);
  assert.ok(threeMonthsAgo < monthAgo && monthAgo < weekAgo);
});

test("tracked Project Bluefin repositories come from the Hive registry", () => {
  assert.deepEqual(
    trackedProjectRepos({
      hives: [
        { org: "other", repos: ["ignored"] },
        {
          org: "projectbluefin",
          repos: ["common", "server", "fsdk-containers"],
        },
      ],
    }),
    ["common", "server", "fsdk-containers"],
  );
});

test("fetchTrackedProjectRepos retains allowed core forks including media-writer on the live org listing path", async () => {
  assert.ok(ALLOWED_CORE_FORKS.has("media-writer"));
  assert.ok(ALLOWED_CORE_FORKS.has("dakota-iso"));
  assert.ok(ALLOWED_CORE_FORKS.has("chairlift"));

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/orgs\/projectbluefin\/repos\?/);
    return {
      ok: true,
      status: 200,
      json: async () => [
        { name: "common", fork: false, archived: false },
        { name: "documentation", fork: false, archived: false },
        { name: "media-writer", fork: true, archived: false },
        { name: "dakota-iso", fork: true, archived: false },
        { name: "chairlift", fork: true, archived: false },
        { name: "wolfictl", fork: true, archived: false },
        { name: "lab", fork: false, archived: false },
        { name: "bluefin", fork: false, archived: true },
      ],
    };
  };
  try {
    const repos = await fetchTrackedProjectRepos();
    assert.ok(repos.includes("common"));
    assert.ok(repos.includes("documentation"));
    assert.ok(repos.includes("media-writer"));
    assert.ok(repos.includes("dakota-iso"));
    assert.ok(repos.includes("chairlift"));
    assert.ok(!repos.includes("wolfictl"), "unlisted forks must be dropped");
    assert.ok(!repos.includes("lab"), "excluded repos must be dropped");
    assert.ok(!repos.includes("bluefin"), "archived repos must be dropped");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("media-writer discovered via fetchTrackedProjectRepos flows into contributor history output", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/orgs/projectbluefin/repos?")) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { name: "common", fork: false, archived: false },
          { name: "media-writer", fork: true, archived: false },
          { name: "untracked-fork", fork: true, archived: false },
        ],
      };
    }
    if (u.includes("/repos/projectbluefin/media-writer/contributors")) {
      return {
        ok: true,
        status: 200,
        json: async () => [{ login: "alice", contributions: 7 }],
        headers: { get: () => null },
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => [{ login: "bob", contributions: 3 }],
      headers: { get: () => null },
    };
  };
  try {
    const trackedRepos = await fetchTrackedProjectRepos();
    assert.ok(trackedRepos.includes("media-writer"));
    assert.ok(!trackedRepos.includes("untracked-fork"));
    const { totals, byRepo } = await fetchContributors(trackedRepos);
    assert.deepEqual(byRepo["media-writer"], { alice: 7 });
    assert.equal(totals.alice, 7);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Hive registry requests never include GitHub authorization", () => {
  assert.deepEqual(registryHeaders(), {
    "User-Agent": "bluefin-hive-history/1.0",
  });
});

// extractMetrics is the sole reader of the live hive payload. Every field it
// emits is a history data point, and a wrong-but-plausible value here is not a
// crash — it is a wrong chart. These tests pin the fallbacks and the coercion.

test("extractMetrics returns null for a missing payload", () => {
  assert.equal(extractMetrics(null), null);
  assert.equal(extractMetrics(undefined), null);
});

test("extractMetrics reads a fully populated payload", () => {
  const metrics = extractMetrics({
    acmmLevel: 3,
    governor: {
      mode: "conservative",
      budgetPct: 42,
      queue: 7,
      budget: { totalTokens: 1000, used: 420 },
    },
    agents: [{ paused: false }, { paused: true }, {}],
    advisoryItems: [{}, {}],
    mergeActivity: { today: 4, week: 19 },
    issueToMerge: { median_minutes: 88, avg_minutes: 120 },
  });

  assert.deepEqual(metrics, {
    acmmLevel: 3,
    govMode: "conservative",
    budgetPct: 42,
    budgetTotal: 1000,
    budgetUsed: 420,
    queue: 7,
    agents: 3,
    // An agent with no `paused` key counts as running, not as unknown.
    runningAgents: 2,
    advisories: 2,
    mergedToday: 4,
    mergedWeek: 19,
    // median wins over avg when both are present.
    medianMergeMins: 88,
  });
});

test("extractMetrics yields undefined fields, never zeros, for an empty payload", () => {
  const metrics = extractMetrics({});

  // Counts are real lengths of absent collections, so 0 is correct for them.
  assert.equal(metrics.agents, 0);
  assert.equal(metrics.runningAgents, 0);
  assert.equal(metrics.advisories, 0);

  // Everything else must stay undefined so the chart plots a gap rather than
  // a fabricated zero reading.
  for (const key of [
    "acmmLevel",
    "govMode",
    "budgetPct",
    "budgetTotal",
    "budgetUsed",
    "queue",
    "mergedToday",
    "mergedWeek",
    "medianMergeMins",
  ]) {
    assert.equal(metrics[key], undefined, `${key} should be undefined`);
  }
});

test("extractMetrics falls back to the legacy top-level tokenBudget", () => {
  const metrics = extractMetrics({
    tokenBudget: { total: 900, used: 300 },
    budgetPct: 33,
  });

  // governor.budget is absent, so the older tokenBudget shape supplies these,
  // and `total` is accepted where `totalTokens` is missing.
  assert.equal(metrics.budgetTotal, 900);
  assert.equal(metrics.budgetUsed, 300);
  assert.equal(metrics.budgetPct, 33);
});

test("extractMetrics prefers governor.budgetPct over the top-level one", () => {
  const metrics = extractMetrics({
    governor: { budgetPct: 10 },
    budgetPct: 99,
  });
  assert.equal(metrics.budgetPct, 10);
});

test("extractMetrics treats governor.issues as the queue when queue is absent", () => {
  assert.equal(extractMetrics({ governor: { issues: 12 } }).queue, 12);
  // An explicit queue wins over issues.
  assert.equal(extractMetrics({ governor: { queue: 3, issues: 12 } }).queue, 3);
});

test("extractMetrics falls back to avg_minutes when there is no median", () => {
  assert.equal(
    extractMetrics({ issueToMerge: { avg_minutes: 150 } }).medianMergeMins,
    150,
  );
});

test("extractMetrics rejects non-finite and non-numeric readings", () => {
  const metrics = extractMetrics({
    acmmLevel: Infinity,
    governor: {
      mode: 7,
      budgetPct: NaN,
      queue: "12",
      budget: { totalTokens: -Infinity, used: null },
    },
    mergeActivity: { today: "4", week: undefined },
  });

  // A numeric string is not a number: coercing "12" would let a string leak
  // into a chart series that is summed elsewhere.
  assert.equal(metrics.queue, undefined);
  assert.equal(metrics.mergedToday, undefined);
  assert.equal(metrics.acmmLevel, undefined);
  assert.equal(metrics.budgetPct, undefined);
  assert.equal(metrics.budgetTotal, undefined);
  assert.equal(metrics.budgetUsed, undefined);
  assert.equal(metrics.mergedWeek, undefined);
  // mode must be a string or nothing.
  assert.equal(metrics.govMode, undefined);
});

test("extractMetrics survives wrong-typed containers without throwing", () => {
  const metrics = extractMetrics({
    governor: "down",
    agents: "many",
    advisoryItems: null,
    mergeActivity: 42,
    issueToMerge: "unknown",
  });

  assert.equal(metrics.agents, 0);
  assert.equal(metrics.runningAgents, 0);
  assert.equal(metrics.advisories, 0);
  assert.equal(metrics.queue, undefined);
  assert.equal(metrics.mergedToday, undefined);
  assert.equal(metrics.medianMergeMins, undefined);
});

// safeNum is the coercion gate behind every numeric field: it turns anything
// that is not a finite number into undefined so a chart plots a gap, not a
// garbage value. loadHistory is the read path for the tracked seed file — a
// regression here either silently drops history or crashes the run.

test("safeNum keeps only finite numbers", () => {
  assert.equal(safeNum(42), 42);
  assert.equal(safeNum(0), 0);
  assert.equal(safeNum(3.14), 3.14);
});

test("safeNum rejects non-numbers, NaN and +/- Infinity", () => {
  for (const v of [
    NaN,
    Infinity,
    -Infinity,
    "12",
    null,
    undefined,
    {},
    [],
    true,
    { a: 1 },
  ]) {
    assert.equal(safeNum(v), undefined, `expected undefined for ${String(v)}`);
  }
});

test("loadHistory returns the seeded default when no file exists", () => {
  const missing = path.join(tmpdir(), `hive-missing-${process.pid}.json`);
  assert.equal(fs.existsSync(missing), false);

  const history = loadHistory(missing);

  assert.deepEqual(history, {
    entries: [],
    contributors: {},
    contributorsByRepo: {},
    contributorStats: {},
    contributorWeekStarts: [],
    lastContributorFetch: null,
    lastWeeklyStatsFetch: null,
    contributorError: null,
    weeklyStatsError: null,
    milestonesError: null,
    hiveContributorTiers: {},
    milestones: [],
  });
});

test("loadHistory parses a valid history file", () => {
  const file = path.join(tmpdir(), `hive-valid-${process.pid}.json`);
  const seed = {
    entries: [{ t: 1, acmmLevel: 3 }],
    contributors: { a: 5 },
    contributorWeekStarts: [1735689600],
  };
  fs.writeFileSync(file, JSON.stringify(seed), "utf8");
  try {
    assert.deepEqual(loadHistory(file), seed);
  } finally {
    fs.rmSync(file);
  }
});

test("loadHistory starts fresh on a corrupt file instead of throwing", () => {
  const file = path.join(tmpdir(), `hive-corrupt-${process.pid}.json`);
  fs.writeFileSync(file, "{ not: valid json,,, ", "utf8");
  try {
    const history = loadHistory(file);
    assert.deepEqual(history.entries, []);
    assert.deepEqual(history.contributors, {});
    assert.deepEqual(history.contributorWeekStarts, []);
  } finally {
    fs.rmSync(file);
  }
});

test("fetchContributors rejects when any tracked repository request fails", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("server")) {
      return { status: 403, ok: false };
    }
    return {
      status: 200,
      ok: true,
      json: async () => [{ login: "jorge", contributions: 10 }],
      headers: { get: () => null },
    };
  };
  try {
    await assert.rejects(
      () => fetchContributors(["common", "server"]),
      /server: HTTP 403/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("fetchContributorWeeklyStats rejects when stats stay in computing state", async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ status: 202, ok: false });
  // Record the retry waits instead of sitting through them (9 s in total).
  const waits = [];
  t.mock.method(globalThis, "setTimeout", (callback, milliseconds) => {
    waits.push(milliseconds);
    queueMicrotask(callback);
  });
  try {
    await assert.rejects(
      () => fetchContributorWeeklyStats(["common"]),
      /common \(computing\)/,
    );
    assert.deepEqual(waits, [1500, 3000, 4500]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("loadHistory includes null error slots on fresh instantiation", () => {
  const file = path.join(tmpdir(), `hive-empty-${process.pid}.json`);
  try {
    const history = loadHistory(file);
    assert.equal(history.contributorError, null);
    assert.equal(history.weeklyStatsError, null);
  } finally {
    if (fs.existsSync(file)) fs.rmSync(file);
  }
});

test("extractHiveContributorTiers filters out agents and preserves registration timestamps", () => {
  const rows = [
    {
      github_username: "newbie",
      trust_tier: "newcomer",
      tasks_completed: 0,
      registered_at: "2026-09-28T12:00:00Z",
    },
    {
      github_username: "veteran",
      trust_tier: "trusted",
      tasks_completed: 42,
      registered_at: "2026-08-01T00:00:00Z",
      achievement_2: { local: 1, tiers: { solo: 3 } },
    },
    {
      github_username: "scanner",
      trust_tier: "agent",
      tasks_completed: 999,
    },
    null,
    {},
  ];
  const tiers = extractHiveContributorTiers(rows);
  assert.equal(tiers.scanner, undefined, "agents must be excluded");
  assert.deepEqual(tiers.newbie, {
    tier: "newcomer",
    tasks: 0,
    registeredAt: "2026-09-28T12:00:00Z",
  });
  assert.deepEqual(tiers.veteran, {
    tier: "trusted",
    tasks: 42,
    local: 1,
    primaryModel: "local",
    registeredAt: "2026-08-01T00:00:00Z",
  });
});

// ── Season backfill helpers ──────────────────────────────────────────────────

/** Minimal fetch-like Response stand-in for injected request functions. */
function fakeResponse({ ok = true, status = 200, body, text, link } = {}) {
  return {
    ok,
    status,
    headers: { get: (name) => (name === "Link" ? (link ?? null) : null) },
    json: async () => body,
    text: async () => text,
  };
}

test("backfillReposForHistory adds archived and upstream repos, drops excluded, dedupes and sorts", () => {
  const repos = backfillReposForHistory(["utah", "lab", "common", "common"]);
  assert.deepEqual(
    repos,
    [
      ...new Set([
        "common",
        "utah",
        ...HISTORICAL_ARCHIVED_ORG_REPOS,
        ...EXTERNAL_LEADERBOARD_REPOS,
      ]),
    ].sort(),
  );
  assert.ok(!repos.includes("lab"), "excluded repo must not be backfilled");
});

test("backfillReposForHistory with no tracked repos still covers historical sources", () => {
  const repos = backfillReposForHistory();
  for (const r of [
    ...HISTORICAL_ARCHIVED_ORG_REPOS,
    ...EXTERNAL_LEADERBOARD_REPOS,
  ])
    assert.ok(repos.includes(r), `${r} missing`);
});

test("fetchBluefinReleases follows GitHub pagination and normalizes entries", async () => {
  const page2 =
    "https://api.github.com/repos/ublue-os/bluefin/releases?per_page=100&page=2";
  const seen = [];
  const request = async (url) => {
    seen.push(url);
    if (seen.length === 1)
      return fakeResponse({
        link: `<${page2}>; rel="next", <${page2}>; rel="last"`,
        body: [
          {
            tag_name: "v1",
            published_at: "2024-01-01T00:00:00Z",
            prerelease: false,
          },
          {
            tag_name: "v2-rc",
            published_at: null,
            created_at: "2024-02-01T00:00:00Z",
            prerelease: 1,
          },
          { tag_name: "draft-no-dates" },
          { published_at: "2024-03-01T00:00:00Z" },
          null,
        ],
      });
    return fakeResponse({
      body: [{ tag_name: "v3", published_at: "2024-04-01T00:00:00Z" }],
    });
  };

  const releases = await fetchBluefinReleases(request);

  assert.deepEqual(seen, [
    "https://api.github.com/repos/ublue-os/bluefin/releases?per_page=100",
    page2,
  ]);
  assert.deepEqual(releases, [
    { tag_name: "v1", published_at: "2024-01-01T00:00:00Z", prerelease: false },
    {
      tag_name: "v2-rc",
      published_at: "2024-02-01T00:00:00Z",
      prerelease: true,
    },
    { tag_name: "v3", published_at: "2024-04-01T00:00:00Z", prerelease: false },
  ]);
});

test("fetchBluefinReleases refuses a next-page link off api.github.com", async () => {
  let calls = 0;
  const request = async () => {
    calls++;
    // Only the first page advertises a next link, so a broken guard ends
    // after one extra request instead of looping.
    return fakeResponse({
      link:
        calls === 1
          ? '<https://evil.example/repos/ublue-os/bluefin/releases?page=2>; rel="next"'
          : null,
      body: [],
    });
  };
  await assert.rejects(fetchBluefinReleases(request), /unsafe pagination URL/);
  assert.equal(calls, 1, "must not follow the off-origin link");
});

test("fetchBluefinReleases rejects on HTTP errors and non-array bodies", async () => {
  await assert.rejects(
    fetchBluefinReleases(async () => fakeResponse({ ok: false, status: 403 })),
    /ublue-os\/bluefin releases: HTTP 403/,
  );
  await assert.rejects(
    fetchBluefinReleases(async () =>
      fakeResponse({ body: { message: "nope" } }),
    ),
    /invalid response/,
  );
});

test("resolveGnomeNicknames records a nickname or a reason for every release", async () => {
  const releases = [
    { version: "48", source: "https://release.gnome.org/48/" },
    { version: "47", source: "https://release.gnome.org/47/" },
    { version: "46", source: "https://release.gnome.org/46/" },
    { version: "45", source: "https://release.gnome.org/45/" },
    { version: "44", source: "https://release.gnome.org/44/" },
  ];
  const pages = {
    "https://release.gnome.org/48/": fakeResponse({
      text: "<h1>GNOME 48, &ldquo;Bengaluru&rdquo;</h1>".replace(
        /&ldquo;|&rdquo;/g,
        '"',
      ),
    }),
    "https://release.gnome.org/47/": fakeResponse({
      text: "<h1>GNOME 47</h1>",
    }),
    "https://release.gnome.org/46/": fakeResponse({ ok: false, status: 404 }),
    // Heading names a different release: parseGnomeNickname throws.
    "https://release.gnome.org/44/": fakeResponse({
      text: '<h1>GNOME 43, "Guadalajara"</h1>',
    }),
  };
  const request = async (url) => {
    if (url === "https://release.gnome.org/45/")
      throw new Error("socket hang up");
    return pages[url];
  };

  const resolved = await resolveGnomeNicknames(releases, request);

  assert.equal(
    resolved.length,
    releases.length,
    "one entry per release, in order",
  );
  assert.deepEqual(
    resolved.map((r) => r.version),
    ["48", "47", "46", "45", "44"],
  );
  assert.equal(resolved[0].name, "Bengaluru");
  assert.equal(resolved[0].nicknameNote, null);
  assert.equal(resolved[0].source, "https://release.gnome.org/48/");

  assert.equal(resolved[1].name, null);
  assert.equal(
    resolved[1].nicknameNote,
    "GNOME 47 has no official release nickname",
  );

  assert.equal(resolved[2].name, null);
  assert.equal(
    resolved[2].nicknameNote,
    "GNOME 46 release notes unavailable (HTTP 404)",
  );

  assert.equal(resolved[3].name, null);
  assert.equal(
    resolved[3].nicknameNote,
    "GNOME 45 nickname lookup failed: socket hang up",
  );

  assert.equal(resolved[4].name, null);
  assert.match(
    resolved[4].nicknameNote,
    /^GNOME 44 nickname lookup failed: .*mismatch/,
  );
});

test("summarizeCurrentBluefinReleases summarizes in-window releases oldest to newest", () => {
  const releases = [
    { tag_name: "late", published_at: "2026-03-20T00:00:00Z" },
    { tag_name: "before", published_at: "2026-02-28T23:59:59Z" },
    { tag_name: "boundary", published_at: "2026-03-01T00:00:00Z" },
    { tag_name: "mid", published_at: "2026-03-10T00:00:00Z" },
    { tag_name: "bad-date", published_at: "not a date" },
  ];
  assert.deepEqual(
    summarizeCurrentBluefinReleases(releases, "2026-03-01T00:00:00Z"),
    {
      count: 3,
      first: "boundary",
      last: "late",
      firstDate: "2026-03-01T00:00:00Z",
      lastDate: "2026-03-20T00:00:00Z",
    },
  );
});

test("summarizeCurrentBluefinReleases returns an empty summary when nothing is in window", () => {
  assert.deepEqual(
    summarizeCurrentBluefinReleases(
      [{ tag_name: "old", published_at: "2025-01-01T00:00:00Z" }],
      "2026-03-01T00:00:00Z",
    ),
    { count: 0, first: null, last: null, firstDate: null, lastDate: null },
  );
});

test("summarizeCurrentBluefinReleases returns null for an invalid start or non-array input", () => {
  assert.equal(summarizeCurrentBluefinReleases([], "garbage"), null);
  assert.equal(
    summarizeCurrentBluefinReleases(null, "2026-03-01T00:00:00Z"),
    null,
  );
  assert.equal(summarizeCurrentBluefinReleases(undefined, undefined), null);
});
