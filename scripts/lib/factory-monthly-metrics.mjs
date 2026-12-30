/**
 * Factory & Lab monthly metrics aggregator for monthly reports
 *
 * Extracts build health, active lanes, countme trends, and factory KPIs
 * for the monthly reporting window.
 */

import {
  isPublishRun,
  classifyRun,
  runDurationMin,
  median,
  successRate,
} from "../fetch-factory-stats.js";
import { FIRST_PARTY_PENDING_REASON } from "./countme-sources.mjs";
import { REPORT_PORTFOLIO } from "./report-portfolio.mjs";
import { githubHeaders, githubFetch, githubToken } from "./gh.js";

const GH_API = "https://api.github.com";

export const FACTORY_LANES = REPORT_PORTFOLIO.filter((entry) =>
  entry.signals?.includes("lanes"),
).map((entry) => ({
  id: entry.repository.split("/").pop(),
  label:
    entry.repository
      .split("/")
      .pop()
      .replace(
        /(^|-)([a-z])/g,
        (_, separator, letter) =>
          `${separator === "-" ? " " : ""}${letter.toUpperCase()}`,
      ),
  repo: entry.repository,
}));

// GitHub lists at most 1,000 runs for a query filtered by `created`.
const RUNS_PER_PAGE = 100;
const MAX_LISTED_RUNS = 1000;

/**
 * Every run a lane's repository started in the window. A busy month holds more
 * runs than one query can list, and the oldest are the ones left out, so such a
 * window is split by date until each part fits.
 */
async function fetchLaneRuns(lane, startISO, endISO, fetchImpl, headers) {
  const runs = [];
  for (let page = 1; page <= MAX_LISTED_RUNS / RUNS_PER_PAGE; page += 1) {
    const url = `${GH_API}/repos/${lane.repo}/actions/runs?per_page=${RUNS_PER_PAGE}&page=${page}&created=${encodeURIComponent(`${startISO}..${endISO}`)}`;
    const res = await githubFetch(url, {
      headers,
      signal: AbortSignal.timeout(15000),
      fetchImpl,
    });
    const data = await res.json();
    if (data.total_count > MAX_LISTED_RUNS) {
      const dates = datesInclusive(startISO, endISO);
      if (dates.length === 1) {
        throw new Error(
          `${lane.repo} started ${data.total_count} runs on ${startISO}, more than the ${MAX_LISTED_RUNS} GitHub lists`,
        );
      }
      const middle = Math.floor(dates.length / 2);
      return [
        ...(await fetchLaneRuns(
          lane,
          startISO,
          dates[middle - 1],
          fetchImpl,
          headers,
        )),
        ...(await fetchLaneRuns(
          lane,
          dates[middle],
          endISO,
          fetchImpl,
          headers,
        )),
      ];
    }
    const batch = data.workflow_runs ?? [];
    runs.push(...batch);
    if (batch.length < RUNS_PER_PAGE) break;
  }
  return runs;
}

function datesInclusive(start, end) {
  const dates = [];
  for (
    let current = new Date(`${start}T00:00:00.000Z`);
    current <= new Date(`${end}T00:00:00.000Z`);
    current.setUTCDate(current.getUTCDate() + 1)
  ) {
    dates.push(current.toISOString().slice(0, 10));
  }
  return dates;
}

function buildLaneMetrics(lane, runs, startMs, endMs, startISO, endISO) {
  const publishRuns = (runs ?? []).filter((run) => {
    const created = Date.parse(run.run_started_at ?? run.created_at ?? "");
    return (
      Number.isFinite(created) &&
      created >= startMs &&
      created <= endMs &&
      isPublishRun(run)
    );
  });

  const classified = publishRuns.map((run) => ({
    run,
    status: classifyRun(run),
  }));
  const passed = classified.filter(({ status }) => status === "passed").length;
  const failed = classified.filter(({ status }) => status === "failed").length;
  const pending = classified.filter(
    ({ status }) => status === "running",
  ).length;
  const durations = classified
    .filter(({ status }) => status !== "running")
    .map(({ run }) => runDurationMin(run))
    .filter(
      (duration) => typeof duration === "number" && Number.isFinite(duration),
    );

  const dailyCounts = {};
  for (const run of publishRuns) {
    const day = (run.run_started_at ?? run.created_at ?? "").slice(0, 10);
    if (day) dailyCounts[day] = (dailyCounts[day] ?? 0) + 1;
  }
  const trendLabels = datesInclusive(startISO, endISO);
  const trendValues = trendLabels.map((day) => dailyCounts[day] ?? 0);

  return {
    id: lane.id,
    label: lane.label,
    repo: lane.repo,
    total: publishRuns.length,
    passed,
    failed,
    pending,
    successRate: successRate(passed, failed),
    medianDurationMin: median(durations),
    sparklineData: trendValues.length > 1 ? trendValues : [passed, failed],
    trend: {
      labels: trendLabels,
      values: trendValues,
    },
    unavailableReason: null,
  };
}

function unavailableLane(lane, reason) {
  return {
    id: lane.id,
    label: lane.label,
    repo: lane.repo,
    total: null,
    passed: null,
    failed: null,
    pending: null,
    successRate: null,
    medianDurationMin: null,
    sparklineData: null,
    trend: null,
    unavailableReason: reason,
  };
}

/**
 * Fetch factory publishing lane statistics for a date window
 *
 * @param {Date} startDate
 * @param {Date} endDate
 * @returns {Promise<{lanes: Array, totals: Object}>}
 */
export async function fetchFactoryMonthlyStats(
  startDate,
  endDate,
  fetchImpl = globalThis.fetch,
) {
  const headers = githubHeaders(githubToken(), {
    accept: "application/vnd.github.v3+json",
    userAgent: "bluefin-docs/generate-report",
  });

  const startISO = startDate.toISOString().split("T")[0];
  const endISO = endDate.toISOString().split("T")[0];
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();

  const laneResults = await Promise.all(
    FACTORY_LANES.map(async (lane) => {
      try {
        const runs = await fetchLaneRuns(
          lane,
          startISO,
          endISO,
          fetchImpl,
          headers,
        );
        return buildLaneMetrics(lane, runs, startMs, endMs, startISO, endISO);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.warn(`[factory-metrics] ${lane.repo} unavailable — ${reason}`);
        return unavailableLane(lane, reason);
      }
    }),
  );

  const availableLanes = laneResults.filter(
    (lane) => lane.unavailableReason === null,
  );
  const allPassed = availableLanes.reduce((sum, lane) => sum + lane.passed, 0);
  const allFailed = availableLanes.reduce((sum, lane) => sum + lane.failed, 0);
  const allPending = availableLanes.reduce(
    (sum, lane) => sum + lane.pending,
    0,
  );
  const allTotal = availableLanes.reduce((sum, lane) => sum + lane.total, 0);
  const overallRate = successRate(allPassed, allFailed);

  return {
    lanes: laneResults,
    totals: {
      totalRuns: allTotal,
      passed: allPassed,
      failed: allFailed,
      pending: allPending,
      successRate: overallRate,
    },
  };
}

/**
 * Active systems for the report period.
 *
 * There is no Project Bluefin adoption number to return, and there was never a
 * legitimate one here. This used to sum per-image keys out of
 * `static/data/countme-history.json`, a dataset built from Fedora's
 * `totals.csv` — mirror hits for a Fedora repo, published in the monthly
 * report as our installed base. Those keys are gone and do not come back.
 *
 * Every Project Bluefin count comes from `countme.projectbluefin.io` and
 * nothing else; see `./countme-sources.mjs`. That service is collecting but
 * publishes no read endpoint yet, so the honest report states why instead of
 * substituting an upstream figure.
 *
 * The result stays a metrics object with `null` measurements rather than
 * `null` itself: the report only emits `<ReportCountmeTrend>` when it has an
 * object, and a report that quietly drops the panel is indistinguishable from
 * one that had a number to show.
 *
 * @returns {{unavailable: true, unavailableReason: string, currentTotal: null,
 *   previousTotal: null, historyPoints: [], variants: [], sourceDate: null}}
 */
function countmeUnavailable() {
  return {
    unavailable: true,
    unavailableReason: FIRST_PARTY_PENDING_REASON,
    currentTotal: null,
    previousTotal: null,
    historyPoints: [],
    variants: [],
    sourceDate: null,
  };
}

/**
 * The upstream countme payload carries no count we may publish, whatever it
 * holds, so it is not read.
 */
export function extractCountmeMetricsFromPayload() {
  return countmeUnavailable();
}

export function extractCountmeMetrics() {
  return countmeUnavailable();
}

/**
 * Extract Hive leaderboard heroes and new lights for monthly report
 *
 * @param {Array} allHumanItems - Closed/merged human items
 * @param {Array<string>} [newContributors=[]] - List of first-time contributor logins
 * @returns {{heroes: Array, newLights: Array}}
 */
export function extractLeaderboardHeroes(
  allHumanItems = [],
  newContributors = [],
) {
  const newSet = new Set(newContributors);
  const byAuthor = new Map();

  for (const item of allHumanItems) {
    const type = item.content?.__typename || item.type;
    if (type && type !== "PullRequest") continue;

    const login = item.content?.author?.login || item.author;
    if (!login) continue;

    const rawRepo =
      item.content?.repository?.nameWithOwner || item.repository || "";
    const repo = rawRepo
      .replace(/^projectbluefin\//, "")
      .replace(/^ublue-os\//, "");

    let entry = byAuthor.get(login);
    if (!entry) {
      entry = {
        login,
        contributions: 0,
        repos: new Set(),
        isNew: newSet.has(login),
      };
      byAuthor.set(login, entry);
    }
    entry.contributions += 1;
    if (repo) entry.repos.add(repo);
  }

  // Sort by contributions desc, projects desc, login asc
  const sorted = Array.from(byAuthor.values())
    .map((e) => ({
      login: e.login,
      contributions: e.contributions,
      projects: e.repos.size,
      repos: Array.from(e.repos),
      isNew: e.isNew,
    }))
    .sort((a, b) => {
      if (b.contributions !== a.contributions)
        return b.contributions - a.contributions;
      if (b.projects !== a.projects) return b.projects - a.projects;
      return a.login.localeCompare(b.login);
    });

  const heroes = sorted.map((hero, idx) => {
    const rank = idx + 1;
    let badge = undefined;
    if (rank === 1) {
      badge = { label: "Top Hero", color: "#F9C74F", title: "Month MVP" };
    } else if (hero.isNew) {
      badge = {
        label: "New Light",
        color: "#1D76DB",
        title: "First-time Contributor",
      };
    } else if (hero.contributions >= 5) {
      badge = {
        label: "High Velocity",
        color: "#2AA198",
        title: "5+ Merged PRs",
      };
    } else if (hero.projects >= 3) {
      badge = {
        label: "Cross-Fleet",
        color: "#8A63D2",
        title: "Multi-Repo Impact",
      };
    }

    return {
      rank,
      login: hero.login,
      avatarUrl: `https://github.com/${hero.login}.png?size=64`,
      contributions: hero.contributions,
      projects: hero.projects,
      repos: hero.repos,
      badge,
      isNew: hero.isNew,
    };
  });

  const newLights = newContributors.map((login) => {
    const hero = byAuthor.get(login);
    return {
      login,
      avatarUrl: `https://github.com/${login}.png?size=32`,
      repos: hero ? Array.from(hero.repos) : [],
    };
  });

  return { heroes, newLights };
}
