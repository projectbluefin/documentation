import { MONTHLY_TITLES } from "./markdown-generator.mjs";
import { isBot } from "./contributor-tracker.mjs";
import {
  FIRST_PARTY,
  FIRST_PARTY_PENDING_REASON,
  UPSTREAM_ALLOWED,
} from "./countme-sources.mjs";

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function stripQuotes(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).replace(/\\(["'])/g, "$1");
  }
  return trimmed;
}

function parseInlineTags(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed
      .slice(1, -1)
      .split(",")
      .map((t) => stripQuotes(t))
      .filter(Boolean);
  }
  return [];
}

/**
 * Parse YAML frontmatter from a blog post and compute its canonical Docusaurus URL.
 */
export function parseBlogFrontmatter(content, filename) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(content ?? ""));
  const raw = match ? match[1] : "";

  const fields = {
    title: null,
    date: null,
    slug: null,
    tags: [],
  };

  let inTagsList = false;
  for (const line of raw.split(/\r?\n/)) {
    if (inTagsList) {
      const itemMatch = /^\s*-\s+(.+)$/.exec(line);
      if (itemMatch) {
        fields.tags.push(stripQuotes(itemMatch[1]));
        continue;
      }
      if (/^\S/.test(line)) {
        inTagsList = false;
      }
    }

    const kv = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();

    if (key === "title" && val) {
      fields.title = stripQuotes(val);
    } else if (key === "date" && val) {
      const iso = /^(\d{4}-\d{2}-\d{2})/.exec(stripQuotes(val));
      fields.date = iso ? iso[1] : stripQuotes(val);
    } else if (key === "slug" && val) {
      fields.slug = stripQuotes(val);
    } else if (key === "tags") {
      if (val.startsWith("[")) {
        fields.tags = parseInlineTags(val);
      } else if (!val) {
        inTagsList = true;
      } else {
        fields.tags = [stripQuotes(val)];
      }
    }
  }

  const fileMatch = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.mdx?$/.exec(
    String(filename ?? ""),
  );
  if (!fields.date && fileMatch) {
    fields.date = `${fileMatch[1]}-${fileMatch[2]}-${fileMatch[3]}`;
  }

  let url = null;
  if (fields.slug) {
    url = fields.slug.startsWith("/") ? fields.slug : `/blog/${fields.slug}`;
  } else if (fileMatch) {
    url = `/blog/${fileMatch[1]}/${fileMatch[2]}/${fileMatch[3]}/${fileMatch[4]}`;
  }

  const isMonthlyReport = fields.tags.includes("monthly-report");

  return {
    title: fields.title,
    date: fields.date,
    slug: fields.slug,
    tags: fields.tags,
    url,
    isMonthlyReport,
    filename: filename ?? null,
  };
}

/**
 * Extract structured metrics from a v1 monthly report summary table.
 * Missing values remain null, never 0.
 */
export function parseV1MonthlyReport(content) {
  const text = String(content ?? "");
  const itemsMatch =
    /\*\*Total Items\*\*\s*\|\s*(\d+)\s*\((\d+)\s+planned,\s*(\d+)\s+opportunistic\)/i.exec(
      text,
    );
  const autoMatch = /\((\d+)\s+bot PRs out of\s+(\d+)\s+total PRs\)/i.exec(
    text,
  );
  const contribMatch =
    /\*\*Contributors\*\*\s*\|\s*(\d+)\s+total,\s*(\d+)\s+new/i.exec(text);
  const hbMatch = /\*\*(\d+)\s+automated updates\*\*/i.exec(text);

  const botPRs = autoMatch ? Number(autoMatch[1]) : null;
  const totalPRs = autoMatch ? Number(autoMatch[2]) : null;
  const humanPRs =
    totalPRs !== null && botPRs !== null ? totalPRs - botPRs : null;

  return {
    totalItems: itemsMatch ? Number(itemsMatch[1]) : null,
    plannedItems: itemsMatch ? Number(itemsMatch[2]) : null,
    opportunisticItems: itemsMatch ? Number(itemsMatch[3]) : null,
    botPRs,
    totalPRs,
    humanPRs,
    contributors: contribMatch ? Number(contribMatch[1]) : null,
    newContributors: contribMatch ? Number(contribMatch[2]) : null,
    homebrewUpdates: hbMatch ? Number(hbMatch[1]) : null,
  };
}

/**
 * Extract summary data from a Reports 2.0 (schemaVersion: 2) monthly snapshot.
 */
export function extractV2MonthlySummary(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || !snapshot.period?.month) {
    return null;
  }

  const rawTotal = snapshot.activity?.calendar?.currentValue;
  const totalPRs =
    rawTotal !== undefined && rawTotal !== null && rawTotal !== ""
      ? Number(rawTotal)
      : null;

  const autoSeries = snapshot.participation?.automation?.series ?? [];
  const humanSeries = autoSeries.find((s) => s.id === "human");
  const botSeries = autoSeries.find(
    (s) => s.id === "automation" || s.id === "bot",
  );
  const humanPRs =
    typeof humanSeries?.values?.[0] === "number" ? humanSeries.values[0] : null;
  const automationPRs =
    typeof botSeries?.values?.[0] === "number" ? botSeries.values[0] : null;

  const repositories = {};
  const repoChart = snapshot.activity?.repositories;
  if (
    Array.isArray(repoChart?.labels) &&
    Array.isArray(repoChart?.series?.[0]?.values)
  ) {
    repoChart.labels.forEach((label, idx) => {
      const value = repoChart.series[0].values[idx];
      if (typeof label === "string" && typeof value === "number") {
        repositories[label] = value;
      }
    });
  }

  const rawReleases = snapshot.delivery?.releases?.currentValue;
  const releases =
    rawReleases !== undefined && rawReleases !== null && rawReleases !== ""
      ? Number(rawReleases)
      : null;

  const rawHb = snapshot.ecosystem?.homebrew?.currentValue;
  const homebrewAdditions =
    rawHb !== undefined && rawHb !== null && rawHb !== ""
      ? Number(rawHb)
      : null;

  return {
    month: snapshot.period.month,
    totalPRs: Number.isFinite(totalPRs) ? totalPRs : null,
    humanPRs,
    automationPRs,
    repositories,
    releases: Number.isFinite(releases) ? releases : null,
    lanes: Array.isArray(snapshot.delivery?.lanes)
      ? snapshot.delivery.lanes
      : [],
    heroes: Array.isArray(snapshot.participation?.leaderboard?.heroes)
      ? snapshot.participation.leaderboard.heroes
      : [],
    newLights: Array.isArray(snapshot.participation?.leaderboard?.newLights)
      ? snapshot.participation.leaderboard.newLights
      : [],
    homebrewAdditions: Number.isFinite(homebrewAdditions)
      ? homebrewAdditions
      : null,
  };
}

function buildDailyFamilySummary(rows, matcher, yearStart, yearEnd, todayUtc) {
  const filtered = rows.filter(
    (r) =>
      r &&
      typeof r.day === "string" &&
      typeof r.image === "string" &&
      typeof r.n === "number" &&
      Number.isFinite(r.n) &&
      r.day >= yearStart &&
      r.day <= yearEnd &&
      r.day < todayUtc &&
      matcher(r.image),
  );

  if (filtered.length === 0) {
    return null;
  }

  const totalsByDay = new Map();
  for (const row of filtered) {
    totalsByDay.set(row.day, (totalsByDay.get(row.day) ?? 0) + row.n);
  }

  const sortedDays = [...totalsByDay.keys()].sort();
  const firstMs = Date.parse(`${sortedDays[0]}T00:00:00Z`);
  const lastMs = Date.parse(`${sortedDays[sortedDays.length - 1]}T00:00:00Z`);
  const days = [];
  const values = [];

  for (let ms = firstMs; ms <= lastMs; ms += 86_400_000) {
    const day = new Date(ms).toISOString().slice(0, 10);
    days.push(day);
    values.push(totalsByDay.has(day) ? totalsByDay.get(day) : null);
  }

  let latest = null;
  let peak = null;
  for (let i = 0; i < days.length; i += 1) {
    const value = values[i];
    if (value === null) continue;
    latest = { day: days[i], value };
    if (peak === null || value > peak.value) {
      peak = { day: days[i], value };
    }
  }

  return { days, values, latest, peak };
}

/**
 * Summarize first-party daily countme readings for a given year.
 * Preserves missing dates as null gaps and never discloses infrastructure details.
 */
export function summarizeFirstPartyCountme(
  dailyDataset,
  year,
  now = new Date(),
) {
  const source = `${FIRST_PARTY.origin}/v1/daily.json`;
  if (
    !dailyDataset ||
    dailyDataset.unavailable ||
    !Array.isArray(dailyDataset.days)
  ) {
    return {
      unavailable: true,
      stateReason: FIRST_PARTY_PENDING_REASON,
      source,
      window: null,
      bluefin: null,
      server: null,
      printerApps: null,
    };
  }

  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const todayUtc = now.toISOString().slice(0, 10);

  const bluefin = buildDailyFamilySummary(
    dailyDataset.days,
    (image) =>
      (image.startsWith("dakota/") || image.startsWith("dakota-")) &&
      !image.endsWith(":unknown"),
    yearStart,
    yearEnd,
    todayUtc,
  );
  const server = buildDailyFamilySummary(
    dailyDataset.days,
    (image) => image.startsWith("server/") || image.startsWith("server-"),
    yearStart,
    yearEnd,
    todayUtc,
  );
  const printerApps = buildDailyFamilySummary(
    dailyDataset.days,
    (image) => image.includes("-printer-app/"),
    yearStart,
    yearEnd,
    todayUtc,
  );

  if (!bluefin && !server && !printerApps) {
    return {
      unavailable: true,
      stateReason: FIRST_PARTY_PENDING_REASON,
      source,
      window: null,
      bluefin: null,
      server: null,
      printerApps: null,
    };
  }

  const allDays = [
    ...(bluefin?.days ?? []),
    ...(server?.days ?? []),
    ...(printerApps?.days ?? []),
  ].sort();

  return {
    unavailable: false,
    stateReason: null,
    source,
    window: {
      start: allDays[0],
      end: allDays[allDays.length - 1],
    },
    bluefin,
    server,
    printerApps,
  };
}

function median(numbers) {
  const valid = numbers.filter(
    (n) => typeof n === "number" && Number.isFinite(n),
  );
  if (valid.length === 0) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
}

/**
 * Identify isolated single-observation spikes where a countme point is >= 1.25x
 * both its immediate previous and immediate next non-null neighbors.
 */
export function detectCountmeOutliers(observations, factor = 1.25) {
  const valid = (observations ?? []).filter(
    (o) =>
      o &&
      typeof o.date === "string" &&
      typeof o.count === "number" &&
      Number.isFinite(o.count),
  );
  const outliers = [];
  for (let i = 1; i < valid.length - 1; i += 1) {
    const prev = valid[i - 1].count;
    const curr = valid[i].count;
    const next = valid[i + 1].count;
    if (
      prev > 0 &&
      next > 0 &&
      curr >= prev * factor &&
      curr >= next * factor
    ) {
      outliers.push({ date: valid[i].date, count: curr });
    }
  }
  return outliers;
}

function normalizeRepoLabel(repo) {
  if (repo === "projectbluefin/dakota" || repo === "dakota") return "Bluefin";
  if (repo === "projectbluefin/bluefin" || repo === "bluefin") {
    return "Bluefin (legacy)";
  }
  return repo;
}

function isExcludedAnnualRepo(repo) {
  return repo === "projectbluefin/bluefin-lts" || repo === "bluefin-lts";
}

function isExcludedAnnualLane(lane) {
  return (
    lane?.id === "bluefin-lts" ||
    /\blts\b/i.test(lane?.label ?? "") ||
    /bluefin-lts/i.test(lane?.repo ?? "")
  );
}

function formatMonthRange(months) {
  if (!months.length) return "No structured reports";
  const sorted = [...months].sort();
  const firstIdx = Number(sorted[0].slice(5, 7)) - 1;
  const lastIdx = Number(sorted[sorted.length - 1].slice(5, 7)) - 1;
  const year = sorted[0].slice(0, 4);
  if (firstIdx === lastIdx) {
    return `${SHORT_MONTHS[firstIdx]} ${year} structured report`;
  }
  return `${SHORT_MONTHS[firstIdx]}–${SHORT_MONTHS[lastIdx]} ${year} structured reports`;
}

/**
 * Compile an immutable annual retrospective snapshot from monthly reports and static datasets.
 */
/**
 * Whether a contributor-metrics person contributed during `year`. The last
 * contribution date moves on once they contribute in a later year, so prefer
 * the recorded `activeYears`. Data written before that field existed can only
 * prove activity when the first or last contribution falls inside the year.
 */
export function wasActiveInYear(contributor, year) {
  if (Array.isArray(contributor?.activeYears)) {
    return contributor.activeYears.includes(Number(year));
  }
  return [
    contributor?.firstContributionAt,
    contributor?.lastContributionAt,
  ].some((at) => typeof at === "string" && at.startsWith(`${year}-`));
}

/**
 * Return sources that were `available` or `partial` in `existingSnapshot`
 * and became `unavailable` (or disappeared) in `nextSnapshot`.
 */
export function findDroppedSources(existingSnapshot, nextSnapshot) {
  if (!Array.isArray(existingSnapshot?.sources)) {
    return [];
  }
  const nextById = new Map(
    (Array.isArray(nextSnapshot?.sources) ? nextSnapshot.sources : [])
      .filter((s) => s && typeof s.id === "string")
      .map((s) => [s.id, s]),
  );

  const dropped = [];
  for (const prev of existingSnapshot.sources) {
    if (!prev || typeof prev.id !== "string") continue;
    if (prev.status !== "available" && prev.status !== "partial") continue;
    const next = nextById.get(prev.id);
    if (!next || next.status === "unavailable") {
      dropped.push({
        id: prev.id,
        label: prev.label ?? next?.label ?? prev.id,
        previousStatus: prev.status,
        nextStatus: next?.status ?? "unavailable",
        stateReason: next?.stateReason ?? null,
      });
    }
  }
  return dropped;
}

export function buildAnnualSnapshot({
  year = 2026,
  generatedAt = new Date().toISOString(),
  reportHistory = { schemaVersion: 2, snapshots: [] },
  v1Reports = [],
  blogPosts = [],
  contributorMetrics = null,
  releases = null,
  classicCountme = null,
  firstPartyCountme = null,
  homebrewTap = null,
  flathubStats = null,
  isoDownloads = null,
  artwork = null,
  now = new Date(),
}) {
  const yearPrefix = `${year}-`;

  // 1. Index v2 monthly snapshots
  const v2ByMonth = new Map();
  for (const snap of reportHistory?.snapshots ?? []) {
    if (!snap?.period?.month?.startsWith(yearPrefix)) continue;
    const extracted = extractV2MonthlySummary(snap);
    if (extracted) v2ByMonth.set(extracted.month, extracted);
  }

  // 2. Index v1 monthly reports
  const v1ByMonth = new Map();
  for (const report of v1Reports ?? []) {
    if (!report?.month?.startsWith(yearPrefix)) continue;
    v1ByMonth.set(report.month, report);
  }

  // 3. Index blog posts by month
  const monthlyReportPostByMonth = new Map();
  const nonReportPostsByMonth = new Map();
  const yearBlogPosts = (blogPosts ?? []).filter((p) =>
    p?.date?.startsWith(yearPrefix),
  );

  for (const post of yearBlogPosts) {
    const month = post.date.slice(0, 7);
    if (post.isMonthlyReport) {
      monthlyReportPostByMonth.set(month, post);
    } else if (post.title && post.url) {
      const list = nonReportPostsByMonth.get(month) ?? [];
      list.push(post);
      nonReportPostsByMonth.set(month, list);
    }
  }

  // 4. Index artwork thumbnails
  const monthlyCollection = artwork?.projects?.bluefin?.collections?.find(
    (c) => c.id === "bluefin-monthly",
  );
  const artworkByMonth = new Map();
  for (const item of monthlyCollection?.wallpapers ?? []) {
    const idMatch = /^bluefin-(\d{2})$/.exec(item.id ?? "");
    if (!idMatch) continue;
    artworkByMonth.set(idMatch[1], {
      dayUrl: item.previewUrl ?? item.dayUrl ?? null,
      nightUrl: item.previewNightUrl ?? item.nightUrl ?? null,
      author: item.author ?? null,
    });
  }

  // 5. Index contributor metrics
  const cmMonthsByKey = new Map();
  for (const entry of contributorMetrics?.months ?? []) {
    if (entry?.month?.startsWith(yearPrefix)) {
      cmMonthsByKey.set(entry.month, entry);
    }
  }
  const activeInYear = Array.isArray(contributorMetrics?.contributors)
    ? contributorMetrics.contributors.filter(
        (c) => c?.login && !isBot(c.login) && wasActiveInYear(c, year),
      ).length
    : null;
  const newInYear = Array.isArray(contributorMetrics?.contributors)
    ? contributorMetrics.contributors.filter(
        (c) =>
          c?.login &&
          !isBot(c.login) &&
          typeof c.firstContributionAt === "string" &&
          c.firstContributionAt.startsWith(yearPrefix),
      ).length
    : null;

  // 6. Process releases
  const yearReleases = Array.isArray(releases?.releases)
    ? releases.releases.filter(
        (r) =>
          typeof r?.publishedAt === "string" &&
          r.publishedAt.startsWith(yearPrefix) &&
          !r.isPrerelease &&
          !r.isDraft &&
          !r.draft,
      )
    : [];
  const releasesByMonthMap = new Map();
  const releasesByRepoMap = new Map();
  for (const rel of yearReleases) {
    const month = rel.publishedAt.slice(0, 7);
    releasesByMonthMap.set(month, (releasesByMonthMap.get(month) ?? 0) + 1);
    const repo = rel.repo || "unknown";
    releasesByRepoMap.set(repo, (releasesByRepoMap.get(repo) ?? 0) + 1);
  }
  const releasesAvailable = Boolean(releases && !releases.unavailable);

  // 7. Build 12-month arrays
  const monthlyPRs = [];
  const monthlyContributors = [];
  const releasesByMonth = [];
  const months = [];

  let totalMergedPRs = 0;
  let totalHumanPRs = 0;
  let totalAutomationPRs = 0;
  let prReportMonthsCount = 0;
  let completedReportMonths = 0;

  for (let i = 0; i < 12; i += 1) {
    const mm = String(i + 1).padStart(2, "0");
    const monthKey = `${year}-${mm}`;
    const v2 = v2ByMonth.get(monthKey) ?? null;
    const v1 = v1ByMonth.get(monthKey) ?? null;
    const reportPublished = Boolean(
      v2 || v1 || monthlyReportPostByMonth.has(monthKey),
    );
    if (reportPublished) completedReportMonths += 1;

    const mergedPRs = v2?.totalPRs ?? v1?.totalPRs ?? null;
    const humanPRs = v2?.humanPRs ?? v1?.humanPRs ?? null;
    const automationPRs = v2?.automationPRs ?? v1?.botPRs ?? null;
    const source = v2 ? "v2" : v1 ? "v1" : null;

    if (mergedPRs !== null) {
      totalMergedPRs += mergedPRs;
      totalHumanPRs += humanPRs ?? 0;
      totalAutomationPRs += automationPRs ?? 0;
      prReportMonthsCount += 1;
    }

    monthlyPRs.push({
      month: monthKey,
      shortLabel: SHORT_MONTHS[i],
      total: mergedPRs,
      human: humanPRs,
      automation: automationPRs,
      source,
    });

    const cmEntry = cmMonthsByKey.get(monthKey) ?? null;
    monthlyContributors.push({
      month: monthKey,
      shortLabel: SHORT_MONTHS[i],
      active:
        typeof cmEntry?.contributors === "number" ? cmEntry.contributors : null,
      cumulative:
        typeof cmEntry?.cumulativeContributors === "number"
          ? cmEntry.cumulativeContributors
          : null,
    });

    const monthReleaseCount = releasesAvailable
      ? (releasesByMonthMap.get(monthKey) ?? 0)
      : null;
    releasesByMonth.push({
      month: monthKey,
      shortLabel: SHORT_MONTHS[i],
      count: monthReleaseCount,
    });

    const rawMilestones = nonReportPostsByMonth.get(monthKey) ?? [];
    const seenUrls = new Set();
    const milestones = rawMilestones
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((p) => {
        if (/\b(lts|dakota)\b/i.test(p.title ?? "")) return false;
        if (seenUrls.has(p.url)) return false;
        seenUrls.add(p.url);
        return true;
      })
      .slice(0, 3)
      .map((p) => ({
        date: p.date,
        title: p.title,
        url: p.url,
      }));

    const reportPost = monthlyReportPostByMonth.get(monthKey) ?? null;
    const defaultSlug = `${MONTHLY_TITLES[i].toLowerCase().replace(/\s+/g, "-")}-${year}`;

    months.push({
      month: monthKey,
      monthNumber: mm,
      monthName: FULL_MONTHS[i],
      shortName: SHORT_MONTHS[i],
      dinosaurTitle: MONTHLY_TITLES[i],
      reportPublished,
      reportUrl: reportPublished
        ? (reportPost?.url ?? `/blog/${defaultSlug}`)
        : null,
      mergedPRs,
      activeContributors:
        typeof cmEntry?.contributors === "number" ? cmEntry.contributors : null,
      releases: monthReleaseCount,
      artwork: artworkByMonth.get(mm) ?? {
        dayUrl: null,
        nightUrl: null,
        author: null,
      },
      milestones,
    });
  }

  // Peak month & multiplier
  const measuredPRMonths = monthlyPRs.filter((m) => m.total !== null);
  let peakMonth = null;
  for (const m of measuredPRMonths) {
    if (peakMonth === null || m.total > peakMonth.total) {
      const idx = Number(m.month.slice(5, 7)) - 1;
      peakMonth = {
        month: m.month,
        label: FULL_MONTHS[idx],
        total: m.total,
      };
    }
  }
  const firstMonthTotal = measuredPRMonths[0]?.total ?? null;
  const firstToPeakMultiplier =
    firstMonthTotal && firstMonthTotal > 0 && peakMonth
      ? Math.round((peakMonth.total / firstMonthTotal) * 10) / 10
      : null;

  // Weekly non-bot PRs from contributor-metrics
  const rawDevWindows = Array.isArray(contributorMetrics?.development?.windows)
    ? contributorMetrics.development.windows
    : [];
  const weeklySeries = rawDevWindows
    .filter(
      (w) =>
        typeof w?.start === "string" &&
        typeof w?.end === "string" &&
        w.end >= `${year}-01-01` &&
        w.start < `${year + 1}-01-01`,
    )
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((w) => ({
      weekStart: w.start.slice(0, 10),
      mergedPRs: typeof w.mergedPRs === "number" ? w.mergedPRs : null,
      medianDurationHours:
        typeof w.medianDurationHours === "number"
          ? w.medianDurationHours
          : null,
    }));
  const weeklyNonBotPRs = {
    weeks: weeklySeries.length,
    totalMergedPRs: weeklySeries.reduce(
      (acc, w) => acc + (w.mergedPRs ?? 0),
      0,
    ),
    medianCycleHours: median(weeklySeries.map((w) => w.medianDurationHours)),
    series: weeklySeries,
  };

  // Top repositories & heroes & lanes from v2 snapshots
  const v2Months = [...v2ByMonth.keys()].sort();
  const v2Window = formatMonthRange(v2Months);

  const repoTotals = new Map();
  const heroTotals = new Map();
  const laneTotals = new Map();

  for (const month of v2Months) {
    const v2 = v2ByMonth.get(month);
    for (const [repo, count] of Object.entries(v2.repositories)) {
      if (isExcludedAnnualRepo(repo)) continue;
      repoTotals.set(repo, (repoTotals.get(repo) ?? 0) + count);
    }
    for (const hero of v2.heroes) {
      if (!hero?.login || isBot(hero.login)) continue;
      const existing = heroTotals.get(hero.login) ?? {
        login: hero.login,
        avatarUrl:
          hero.avatarUrl ?? `https://github.com/${hero.login}.png?size=64`,
        contributions: 0,
        monthsFeatured: 0,
        repos: new Set(),
      };
      existing.contributions += hero.contributions ?? 0;
      existing.monthsFeatured += 1;
      for (const r of hero.repos ?? []) existing.repos.add(r);
      heroTotals.set(hero.login, existing);
    }
    for (const lane of v2.lanes) {
      if (!lane?.id || isExcludedAnnualLane(lane)) continue;
      const laneLabel =
        lane.id === "dakota" || /^dakota$/i.test(lane.label ?? "")
          ? "Bluefin"
          : (lane.label ?? lane.id);
      const existing = laneTotals.get(lane.id) ?? {
        id: lane.id,
        label: laneLabel,
        repo: lane.repo ?? null,
        total: 0,
        passed: 0,
        failed: 0,
        pending: 0,
        durations: [],
      };
      existing.total += lane.total ?? 0;
      existing.passed += lane.passed ?? 0;
      existing.failed += lane.failed ?? 0;
      existing.pending += lane.pending ?? 0;
      if (typeof lane.medianDurationMin === "number") {
        existing.durations.push(lane.medianDurationMin);
      }
      laneTotals.set(lane.id, existing);
    }
  }

  const topRepositories = [...repoTotals.entries()]
    .map(([repo, mergedPRs]) => ({ repo: normalizeRepoLabel(repo), mergedPRs }))
    .sort((a, b) => b.mergedPRs - a.mergedPRs || a.repo.localeCompare(b.repo))
    .slice(0, 12);

  const topHeroes = [...heroTotals.values()]
    .map((h) => ({
      login: h.login,
      avatarUrl: h.avatarUrl,
      contributions: h.contributions,
      monthsFeatured: h.monthsFeatured,
      repoCount: h.repos.size,
    }))
    .sort(
      (a, b) =>
        b.contributions - a.contributions || a.login.localeCompare(b.login),
    );

  const heroLoginsLower = new Set(topHeroes.map((h) => h.login.toLowerCase()));
  const seenOtherLower = new Set();
  const otherContributors = Array.isArray(contributorMetrics?.contributors)
    ? contributorMetrics.contributors
        .filter((c) => {
          if (!c?.login || isBot(c.login)) return false;
          const lower = c.login.toLowerCase();
          if (heroLoginsLower.has(lower) || seenOtherLower.has(lower)) {
            return false;
          }
          if (!wasActiveInYear(c, year)) return false;
          seenOtherLower.add(lower);
          return true;
        })
        .map((c) => ({
          login: c.login,
          isNew:
            typeof c.firstContributionAt === "string" &&
            c.firstContributionAt.startsWith(yearPrefix),
        }))
        .sort((a, b) =>
          a.login.localeCompare(b.login, "en", { sensitivity: "base" }),
        )
    : [];

  const lanes = [...laneTotals.values()]
    .map((l) => {
      const terminal = l.passed + l.failed;
      return {
        id: l.id,
        label: l.label,
        repo: l.repo,
        total: l.total,
        passed: l.passed,
        failed: l.failed,
        pending: l.pending,
        successRate:
          terminal > 0 ? Math.round((l.passed / terminal) * 100) : null,
        medianDurationMin: median(l.durations),
        window: v2Window,
      };
    })
    .sort((a, b) => {
      if (a.label === "Bluefin" && b.label !== "Bluefin") return -1;
      if (b.label === "Bluefin" && a.label !== "Bluefin") return 1;
      return a.label.localeCompare(b.label);
    });

  const releasesByRepo = [...releasesByRepoMap.entries()]
    .filter(([repo]) => !isExcludedAnnualRepo(repo))
    .map(([repo, count]) => ({ repo: normalizeRepoLabel(repo), count }))
    .sort((a, b) => b.count - a.count || a.repo.localeCompare(b.repo))
    .slice(0, 12);

  // Classic countme
  const classicObs = Array.isArray(classicCountme?.observations)
    ? classicCountme.observations
        .filter(
          (o) =>
            o &&
            typeof o.date === "string" &&
            o.date.startsWith(yearPrefix) &&
            (o.count === null ||
              (typeof o.count === "number" && Number.isFinite(o.count))),
        )
        .sort((a, b) => a.date.localeCompare(b.date))
    : [];
  const validClassicObs = classicObs.filter((o) => typeof o.count === "number");
  const classicStart = validClassicObs[0] ?? null;
  const classicLatest = validClassicObs[validClassicObs.length - 1] ?? null;
  const classicGrowthPct =
    classicStart && classicStart.count > 0 && classicLatest
      ? Math.round(
          ((classicLatest.count - classicStart.count) / classicStart.count) *
            100,
        )
      : null;
  const classicMedian = median(validClassicObs.map((o) => o.count));
  const classicOutliers = detectCountmeOutliers(classicObs);
  const classicUnavailable =
    !classicCountme ||
    Boolean(classicCountme.unavailable) ||
    validClassicObs.length === 0;
  const classicSummary = {
    unavailable: classicUnavailable,
    stateReason: classicUnavailable
      ? (classicCountme?.stateReason ??
        "Classic countme observations are not available.")
      : null,
    source: classicCountme?.source ?? UPSTREAM_ALLOWED.source,
    startDate: classicStart?.date ?? null,
    endDate: classicLatest?.date ?? null,
    startCount: classicStart?.count ?? null,
    latestCount: classicLatest?.count ?? null,
    medianCount: classicMedian,
    outliers: classicOutliers,
    growthPct: classicGrowthPct,
    observations: classicObs,
  };

  // First-party countme
  const firstPartySummary = summarizeFirstPartyCountme(
    firstPartyCountme,
    year,
    now,
  );

  // Homebrew tap
  const hb365 = homebrewTap?.homebrew?.windows?.["365d"] ?? null;
  const hbUnavailable =
    !homebrewTap ||
    Boolean(homebrewTap.unavailable) ||
    (hb365?.unavailable && homebrewTap.releases?.unavailable);
  const homebrewSummary = {
    unavailable: hbUnavailable,
    stateReason: hbUnavailable
      ? (homebrewTap?.stateReason ?? "Homebrew tap analytics are unavailable.")
      : null,
    window365d:
      hb365?.startDate && hb365?.endDate
        ? `${hb365.startDate} to ${hb365.endDate}`
        : null,
    totalInstalls365d:
      typeof hb365?.totalInstalls === "number" ? hb365.totalInstalls : null,
    totalReleaseDownloads:
      typeof homebrewTap?.releases?.totalDownloads === "number"
        ? homebrewTap.releases.totalDownloads
        : null,
    packages: Array.isArray(homebrewTap?.releases?.packages)
      ? homebrewTap.releases.packages.map((p) => ({
          cask: p.cask,
          repo: p.repo,
          latestVersion: p.latestVersion ?? null,
          totalDownloads:
            typeof p.totalDownloads === "number" ? p.totalDownloads : null,
          installs365d:
            hb365?.items?.find((item) => item.name === p.cask)?.count ?? null,
        }))
      : [],
  };

  // Flathub
  const bluefinFlathub = Array.isArray(flathubStats?.byOs)
    ? flathubStats.byOs.find((entry) => entry.id === "bluefin")
    : null;
  const flathubUnavailable =
    !flathubStats || Boolean(flathubStats.unavailable) || !bluefinFlathub;
  const flathubSummary = {
    unavailable: flathubUnavailable,
    stateReason: flathubUnavailable
      ? (flathubStats?.stateReason ?? "Flathub stats are unavailable.")
      : null,
    bluefinDownloads:
      typeof bluefinFlathub?.downloads === "number"
        ? bluefinFlathub.downloads
        : null,
    platformDownloads:
      typeof flathubStats?.platform?.downloads === "number"
        ? flathubStats.platform.downloads
        : null,
    platformApps:
      typeof flathubStats?.platform?.apps === "number"
        ? flathubStats.platform.apps
        : null,
    verifiedApps:
      typeof flathubStats?.platform?.verifiedApps === "number"
        ? flathubStats.platform.verifiedApps
        : null,
    byVersion: bluefinFlathub?.versions ?? null,
  };

  // ISO downloads
  const isoUnavailable =
    !isoDownloads ||
    Boolean(isoDownloads.unavailable) ||
    typeof isoDownloads?.summary?.totalDownloads !== "number";
  const isoSummary = {
    unavailable: isoUnavailable,
    stateReason: isoUnavailable
      ? (isoDownloads?.stateReason ??
        "ISO download counts are not available yet.")
      : null,
    totalDownloads: isoUnavailable ? null : isoDownloads.summary.totalDownloads,
  };

  // Contributor cumulative start / end
  const measuredContribMonths = monthlyContributors.filter(
    (m) => m.cumulative !== null,
  );
  const cumulativeStart = measuredContribMonths[0]?.cumulative ?? null;
  const cumulativeEnd =
    measuredContribMonths[measuredContribMonths.length - 1]?.cumulative ?? null;

  // Coverage end date
  const endDate =
    completedReportMonths === 12
      ? `${year}-12-31`
      : (generatedAt?.slice(0, 10) ?? `${year}-12-31`);

  // Provenance sources
  const sources = [
    {
      id: "github-monthly-reports",
      label: "Monthly report archives",
      url: "https://docs.projectbluefin.io/blog/tags/monthly-report",
      window: `${year} (${completedReportMonths} of 12 monthly reports)`,
      status:
        completedReportMonths === 12
          ? "available"
          : completedReportMonths > 0
            ? "partial"
            : "unavailable",
      stateReason:
        completedReportMonths === 12
          ? null
          : `${12 - completedReportMonths} month(s) not yet published.`,
    },
    {
      id: "contributor-metrics",
      label: "Contributor & development metrics",
      url: "https://api.github.com/graphql",
      window: contributorMetrics?.generatedAt
        ? `${year}-01-01 to ${contributorMetrics.generatedAt.slice(0, 10)}`
        : `${year}`,
      status:
        contributorMetrics && !contributorMetrics.unavailable
          ? "available"
          : "unavailable",
      stateReason:
        contributorMetrics && !contributorMetrics.unavailable
          ? null
          : (contributorMetrics?.stateReason ??
            "Contributor metrics dataset is unavailable."),
    },
    {
      id: "projectbluefin-releases",
      label: "GitHub Releases",
      url: "https://api.github.com/orgs/projectbluefin/repos",
      window: releases?.generatedAt
        ? `${year}-01-01 to ${releases.generatedAt.slice(0, 10)}`
        : `${year}`,
      status: releasesAvailable ? "available" : "unavailable",
      stateReason: releasesAvailable
        ? null
        : (releases?.stateReason ?? "Releases dataset is unavailable."),
    },
    {
      id: "classic-countme",
      label: "Bluefin Classic countme (ublue-os/countme)",
      url: classicSummary.source,
      window:
        classicSummary.startDate && classicSummary.endDate
          ? `${classicSummary.startDate} to ${classicSummary.endDate}`
          : `${year}`,
      status: classicSummary.unavailable ? "unavailable" : "available",
      stateReason: classicSummary.stateReason,
    },
    {
      id: "first-party-countme",
      label: "First-party daily countme",
      url: firstPartySummary.source,
      window: firstPartySummary.window
        ? `${firstPartySummary.window.start} to ${firstPartySummary.window.end}`
        : `${year}`,
      status: firstPartySummary.unavailable ? "unavailable" : "available",
      stateReason: firstPartySummary.stateReason,
    },
    {
      id: "homebrew-tap",
      label: "Homebrew tap analytics (projectbluefin/tap)",
      url: "https://formulae.brew.sh/analytics/cask-install/365d/",
      window: homebrewSummary.window365d ?? `${year}`,
      status: homebrewSummary.unavailable ? "unavailable" : "available",
      stateReason: homebrewSummary.stateReason,
    },
    {
      id: "flathub",
      label: "Flathub statistics",
      url: "https://flathub.org/api/v2/stats",
      window: flathubStats?.generatedAt
        ? `Snapshot ${flathubStats.generatedAt.slice(0, 10)}`
        : `${year}`,
      status: flathubSummary.unavailable ? "unavailable" : "available",
      stateReason: flathubSummary.stateReason,
    },
    {
      id: "iso-downloads",
      label: "ISO downloads",
      url: "https://docs.projectbluefin.io/analytics",
      window: `${year}`,
      status: isoSummary.unavailable ? "unavailable" : "available",
      stateReason: isoSummary.stateReason,
    },
  ];

  return {
    schemaVersion: 1,
    year,
    generatedAt,
    coverage: {
      startDate: `${year}-01-01`,
      endDate,
      completedReportMonths,
      totalMonths: 12,
      isFullYear: completedReportMonths === 12,
    },
    sources,
    headline: {
      mergedPRs: prReportMonthsCount > 0 ? totalMergedPRs : null,
      humanPRs: prReportMonthsCount > 0 ? totalHumanPRs : null,
      automationPRs: prReportMonthsCount > 0 ? totalAutomationPRs : null,
      prReportMonthsCount,
      activeContributors: activeInYear,
      newContributors: newInYear,
      cumulativeContributorsStart: cumulativeStart,
      cumulativeContributorsEnd: cumulativeEnd,
      totalReleases: releasesAvailable ? yearReleases.length : null,
      releaseReposCount: releasesAvailable ? releasesByRepoMap.size : null,
      classicLatestCount: classicSummary.latestCount,
      classicMedianCount: classicSummary.medianCount,
      classicGrowthPct: classicSummary.growthPct,
      bluefinLatestCount: firstPartySummary.bluefin?.latest?.value ?? null,
      bluefinLatestDay: firstPartySummary.bluefin?.latest?.day ?? null,
      bluefinPeakCount: firstPartySummary.bluefin?.peak?.value ?? null,
      combinedBluefinSystems:
        typeof firstPartySummary.bluefin?.latest?.value === "number" &&
        typeof classicSummary.latestCount === "number"
          ? firstPartySummary.bluefin.latest.value + classicSummary.latestCount
          : null,
      blogPostsCount: yearBlogPosts.length,
      monthlyReportsCount: completedReportMonths,
    },
    velocity: {
      monthlyPRs,
      peakMonth,
      firstToPeakMultiplier,
      weeklyNonBotPRs,
      topRepositories,
      repositoriesWindow: v2Window,
    },
    community: {
      monthlyContributors,
      activeInYear,
      newInYear,
      cumulativeStart,
      cumulativeEnd,
      byType90d: contributorMetrics?.summary?.byType90d ?? null,
      topHeroes,
      otherContributors,
      heroesWindow: v2Window,
    },
    shipping: {
      totalReleases: releasesAvailable ? yearReleases.length : null,
      reposCount: releasesAvailable ? releasesByRepoMap.size : null,
      releasesByMonth,
      releasesByRepo,
      lanes,
    },
    fleetAndEcosystem: {
      classicCountme: classicSummary,
      firstPartyCountme: firstPartySummary,
      homebrew: homebrewSummary,
      flathub: flathubSummary,
      isoDownloads: isoSummary,
    },
    months,
  };
}
