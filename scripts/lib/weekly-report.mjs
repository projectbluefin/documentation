/**
 * Weekly report: pure helpers.
 *
 * The weekly report is a short blog post covering one Monday-to-Sunday week
 * (America/New_York) of merged pull requests across the organization. Each
 * repository with something to list gets a section: its GitHub description,
 * its counts, then the pull requests the hive wrote and the features and fixes
 * people merged.
 *
 * Everything here is deterministic and network-free so it can be unit tested;
 * scripts/generate-weekly-report.mjs does the fetching and file writing.
 *
 * The post never contains agent-written prose. The intro is left as an MDX
 * comment for a maintainer to write (AGENTS.md, "Never write in a maintainer's
 * voice"); every other line is a count, a chart of those counts, a pull
 * request title as merged, a repository description as set on GitHub, or a
 * fixed line pointing readers at Hive.
 */

export const DEFAULT_ORG = "projectbluefin";
export const DEFAULT_TIME_ZONE = "America/New_York";
/** GitHub login (without the "[bot]" suffix) the hive merges and authors as. */
export const DEFAULT_HIVE_LOGIN = "hivecommons-hive";
/** Highlights listed per repository before "and N more". */
export const PEOPLE_HIGHLIGHTS_PER_REPO = 6;
export const HIVE_ITEMS_PER_REPO = 8;
/** Where readers can get a hive of their own. */
export const HIVE_URL = "https://hive.hivecommons.dev";

const DAY_MS = 24 * 60 * 60 * 1000;
const DEPENDENCY_TITLE = /^(?:chore|fix|build)\(deps(?:-dev)?\)!?:/i;
const HIGHLIGHT_TYPE = /^(?:\p{Extended_Pictographic}️?\s*)*(feat|fix)(?:\([^)]*\))?!?:/iu;
const TEST_TYPE = /^(?:\p{Extended_Pictographic}️?\s*)*test(?:\([^)]*\))?!?:/iu;
const DOCS_TYPE = /^(?:\p{Extended_Pictographic}️?\s*)*docs(?:\([^)]*\)|\[[^\]]*\])?!?:/iu;

const MONTHS = [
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

/** Parse "YYYY-MM-DD" into its parts, throwing on anything else. */
export function parseDate(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr ?? "");
  if (!match) throw new Error(`Expected a YYYY-MM-DD date, got ${dateStr}`);
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error(`Not a calendar date: ${dateStr}`);
  }
  return { year, month, day };
}

/** Add whole days to a "YYYY-MM-DD" date. */
export function addDays(dateStr, days) {
  const { year, month, day } = parseDate(dateStr);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/**
 * ISO 8601 week number and week-year of a "YYYY-MM-DD" date.
 * The report is numbered by the week it publishes in (the Monday after the
 * reported week), so the week of November 23-29, 2026 is "Week 49".
 */
export function isoWeek(dateStr) {
  const { year, month, day } = parseDate(dateStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = (date.getUTCDay() + 6) % 7; // Monday = 0
  date.setUTCDate(date.getUTCDate() - weekday + 3); // Thursday of this week
  const weekYear = date.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(weekYear, 0, 4));
  firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
  return { year: weekYear, week: 1 + Math.round((date - firstThursday) / (7 * DAY_MS)) };
}

/** The local calendar date ("YYYY-MM-DD") of an instant in a time zone. */
export function localDate(instant, timeZone = DEFAULT_TIME_ZONE) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Offset of a time zone from UTC at an instant, in milliseconds. */
function zoneOffsetMs(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The UTC instant of local midnight at the start of a date in a time zone. */
export function zonedMidnight(dateStr, timeZone = DEFAULT_TIME_ZONE) {
  const { year, month, day } = parseDate(dateStr);
  const guess = Date.UTC(year, month - 1, day);
  // Two passes settle the offset even when the guess lands across a DST change.
  let instant = guess - zoneOffsetMs(new Date(guess), timeZone);
  instant = guess - zoneOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

/**
 * The reporting window for the week that starts on `monday`.
 *
 * `start` is inclusive and `end` exclusive; both are UTC instants of local
 * midnight, so a week spanning a DST change is 167 or 169 hours long.
 */
export function weekWindow(monday, timeZone = DEFAULT_TIME_ZONE) {
  const { year, month, day } = parseDate(monday);
  if (new Date(Date.UTC(year, month - 1, day)).getUTCDay() !== 1) {
    throw new Error(`${monday} is not a Monday`);
  }
  const sunday = addDays(monday, 6);
  const nextMonday = addDays(monday, 7);
  return {
    monday,
    sunday,
    publishDate: nextMonday,
    timeZone,
    start: zonedMidnight(monday, timeZone),
    end: zonedMidnight(nextMonday, timeZone),
  };
}

/** The Monday of the last full week before `now` in a time zone. */
export function previousWeekMonday(now = new Date(), timeZone = DEFAULT_TIME_ZONE) {
  const today = localDate(now, timeZone);
  const { year, month, day } = parseDate(today);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const daysSinceMonday = (weekday + 6) % 7;
  return addDays(today, -daysSinceMonday - 7);
}

/** One search window per local day, so no single search nears GitHub's 1,000-result cap. */
export function dailyWindows(window) {
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDays(window.monday, i);
    days.push({
      date,
      start: zonedMidnight(date, window.timeZone),
      end: zonedMidnight(addDays(date, 1), window.timeZone),
    });
  }
  return days;
}

/** GitHub search qualifier for merged pull requests in [start, end). */
export function mergedSearchQuery(org, start, end) {
  const last = new Date(end.getTime() - 1000);
  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
  return `org:${org} is:public is:pr is:merged merged:${iso(start)}..${iso(last)}`;
}

function bareLogin(login) {
  return (login ?? "").replace(/\[bot\]$/i, "");
}

function isBotActor(actor) {
  if (!actor) return false;
  return actor.type === "Bot" || /\[bot\]$/i.test(actor.login ?? "");
}

/**
 * Sort one merged pull request into the report's kinds.
 *
 * - `hive`: written by the hive.
 * - `dependency`: a dependency or pin update from a bot (Renovate, Dependabot).
 * - `routine`: any other bot-written pull request (promotions, data refreshes).
 * - `people`: written by a person, including work their AI agents did.
 */
export function classifyPullRequest(pr, { hiveLogin = DEFAULT_HIVE_LOGIN } = {}) {
  const author = pr.author;
  if (bareLogin(author?.login) === hiveLogin) return "hive";
  if (isBotActor(author)) {
    return DEPENDENCY_TITLE.test(pr.title) ? "dependency" : "routine";
  }
  return "people";
}

/** How a pull request was merged: by the hive, by another bot, or by a person. */
export function mergeKind(pr, { hiveLogin = DEFAULT_HIVE_LOGIN } = {}) {
  if (bareLogin(pr.mergedBy?.login) === hiveLogin) return "hive";
  if (isBotActor(pr.mergedBy)) return "bot";
  return "person";
}

export function isHighlightTitle(title) {
  return HIGHLIGHT_TYPE.test(title);
}

function highlightRank(title) {
  return /feat/i.test(HIGHLIGHT_TYPE.exec(title)?.[1] ?? "") ? 0 : 1;
}

function byNewest(a, b) {
  return Date.parse(b.mergedAt) - Date.parse(a.mergedAt) || b.number - a.number;
}

function groupByRepo(prs) {
  const groups = new Map();
  for (const pr of prs) {
    const list = groups.get(pr.repository) ?? [];
    list.push(pr);
    groups.set(pr.repository, list);
  }
  return [...groups.entries()]
    .map(([repository, items]) => ({ repository, items }))
    .sort((a, b) => b.items.length - a.items.length || a.repository.localeCompare(b.repository));
}

/**
 * Normalize a GraphQL search node into the shape the report uses.
 * Returns null for anything that is not a merged pull request.
 */
export function normalizePullRequest(node) {
  if (!node?.mergedAt || !node.repository?.nameWithOwner) return null;
  return {
    repository: node.repository.nameWithOwner,
    repositoryDescription: node.repository.description || null,
    number: node.number,
    title: node.title,
    url: node.url,
    mergedAt: node.mergedAt,
    author: node.author ? { login: node.author.login, type: node.author.__typename } : null,
    mergedBy: node.mergedBy
      ? { login: node.mergedBy.login, type: node.mergedBy.__typename }
      : null,
    approvedBy: uniqueActors(
      (node.reviews?.nodes ?? [])
        .map((review) => review?.author)
        .filter(Boolean)
        .map((a) => ({ login: a.login, type: a.__typename })),
    ),
  };
}

function uniqueActors(actors) {
  const seen = new Set();
  return actors.filter((a) => {
    if (!a.login || seen.has(a.login)) return false;
    seen.add(a.login);
    return true;
  });
}

/** Count and group one week of merged pull requests. */
export function summarizeWeek(prs, { hiveLogin = DEFAULT_HIVE_LOGIN } = {}) {
  const seen = new Set();
  const unique = [];
  for (const pr of prs) {
    const key = `${pr.repository}#${pr.number}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({
      ...pr,
      kind: classifyPullRequest(pr, { hiveLogin }),
      merge: mergeKind(pr, { hiveLogin }),
    });
  }

  const count = (pred) => unique.filter(pred).length;
  const people = unique.filter((pr) => pr.kind === "people");
  const hiveWritten = unique.filter((pr) => pr.kind === "hive");

  // What each person did this week: wrote, merged by hand, or approved.
  const activity = new Map();
  const bump = (login, field) => {
    const row = activity.get(login) ?? { login, wrote: 0, merged: 0, approved: 0 };
    row[field] += 1;
    activity.set(login, row);
  };
  for (const pr of people) bump(pr.author?.login ?? "ghost", "wrote");
  for (const pr of unique) {
    if (pr.merge === "person" && pr.mergedBy?.login) bump(pr.mergedBy.login, "merged");
    for (const approver of pr.approvedBy ?? []) {
      if (!isBotActor(approver)) bump(approver.login, "approved");
    }
  }

  const repositories = groupByRepo(unique).map(({ repository, items }) => ({
    repository,
    merged: items.length,
    automatic: items.filter((pr) => pr.merge !== "person").length,
    dependency: items.filter((pr) => pr.kind === "dependency").length,
  }));

  // One section per repository with something to list: every pull request
  // the hive wrote, then features and fixes from people.
  const repoSections = groupByRepo(unique)
    .map(({ repository, items }) => ({
      repository,
      description: items.find((pr) => pr.repositoryDescription)?.repositoryDescription ?? null,
      merged: items.length,
      automatic: items.filter((pr) => pr.merge !== "person").length,
      dependency: items.filter((pr) => pr.kind === "dependency").length,
      hive: items.filter((pr) => pr.kind === "hive").sort(byNewest),
      people: items
        .filter((pr) => pr.kind === "people" && isHighlightTitle(pr.title))
        .sort((a, b) => highlightRank(a.title) - highlightRank(b.title) || byNewest(a, b)),
    }))
    .filter((section) => section.hive.length || section.people.length);

  return {
    total: unique.length,
    mergedByHive: count((pr) => pr.merge === "hive"),
    mergedByOtherBots: count((pr) => pr.merge === "bot"),
    mergedByPeople: count((pr) => pr.merge === "person"),
    kinds: {
      dependency: count((pr) => pr.kind === "dependency"),
      routine: count((pr) => pr.kind === "routine"),
      hive: hiveWritten.length,
      people: people.length,
      peopleTests: people.filter((pr) => TEST_TYPE.test(pr.title)).length,
      peopleDocs: people.filter((pr) => DOCS_TYPE.test(pr.title)).length,
    },
    repositories,
    authors: people.length ? new Set(people.map((pr) => pr.author?.login ?? "ghost")).size : 0,
    contributors: [...activity.values()].sort(
      (a, b) =>
        b.wrote + b.merged + b.approved - (a.wrote + a.merged + a.approved) ||
        a.login.localeCompare(b.login),
    ),
    repoSections,
  };
}

/** Escape a pull request title for MDX body text. */
export function escapeMdx(text) {
  return String(text).replace(/[\\`*_[\]<>{}|]/g, (ch) => `\\${ch}`);
}

function formatDay(dateStr, { withYear = false, withMonth = true } = {}) {
  const { year, month, day } = parseDate(dateStr);
  const base = withMonth ? `${MONTHS[month - 1]} ${day}` : `${day}`;
  return withYear ? `${base}, ${year}` : base;
}

/** "November 23–29, 2026", "November 30 – December 6, 2026", or across a year. */
export function formatWeekRange(monday, sunday) {
  const a = parseDate(monday);
  const b = parseDate(sunday);
  if (a.year !== b.year) {
    return `${formatDay(monday, { withYear: true })} – ${formatDay(sunday, { withYear: true })}`;
  }
  if (a.month !== b.month) {
    return `${formatDay(monday)} – ${formatDay(sunday)}, ${b.year}`;
  }
  return `${MONTHS[a.month - 1]} ${a.day}–${b.day}, ${b.year}`;
}

function zoneLabel(instant, timeZone) {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(instant)
      .find((p) => p.type === "timeZoneName")?.value ?? timeZone
  );
}

function percent(part, whole) {
  return whole ? Math.round((part / whole) * 100) : 0;
}

/** Render a Markdown table with padded, aligned columns. */
export function renderTable(header, rows, align) {
  const all = [header, ...rows].map((row) => row.map(String));
  const widths = header.map((_, i) => Math.max(3, ...all.map((row) => row[i].length)));
  const cell = (value, i) => (align[i] === "r" ? value.padStart(widths[i]) : value.padEnd(widths[i]));
  const line = (row) => `| ${row.map(cell).join(" | ")} |`;
  const rule = `| ${widths.map((w, i) => (align[i] === "r" ? `${"-".repeat(w - 1)}:` : "-".repeat(w))).join(" | ")} |`;
  return [line(all[0]), rule, ...all.slice(1).map(line)].join("\n");
}

function repoName(repository) {
  return repository.split("/")[1] ?? repository;
}

function mergedSearchUrl(repository, window, extra = "") {
  const last = new Date(window.end.getTime() - 1000);
  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
  const q = `is:pr is:merged merged:${iso(window.start)}..${iso(last)}${extra}`;
  return `https://github.com/${repository}/pulls?q=${encodeURIComponent(q)}`;
}

function prLine(pr) {
  return `- ${escapeMdx(pr.title)} ([${repoName(pr.repository)}#${pr.number}](${pr.url}))`;
}

function renderList(items, perRepo, moreLink) {
  const out = items.slice(0, perRepo).map(prLine);
  const more = items.length - perRepo;
  if (more > 0) out.push(`- and ${more} more (${moreLink})`);
  return out;
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function renderRepoSections(sections, window, hiveLogin) {
  const out = [];
  for (const section of sections) {
    const name = repoName(section.repository);
    out.push(
      `### [${name}](https://github.com/${section.repository})`,
      "",
      section.description ? `_${escapeMdx(section.description)}_` : "_No description on GitHub yet._",
      "",
      `${section.merged} merged · ${section.automatic} automatic · ${plural(section.dependency, "dependency update")}`,
      "",
    );
    if (section.hive.length) {
      out.push(
        "**From the hive**",
        "",
        ...renderList(
          section.hive,
          HIVE_ITEMS_PER_REPO,
          `[everything the hive wrote in ${name}](${mergedSearchUrl(section.repository, window, ` author:app/${hiveLogin}`)})`,
        ),
        "",
      );
    }
    if (section.people.length) {
      out.push(
        "**From people**",
        "",
        ...renderList(
          section.people,
          PEOPLE_HIGHLIGHTS_PER_REPO,
          `[all merged pull requests in ${name}](${mergedSearchUrl(section.repository, window, "")})`,
        ),
        "",
      );
    }
  }
  return out;
}

/**
 * Props for the WeeklyDonuts chart: who merged and who wrote the week's pull
 * requests, each split the same three ways. Returned as JSX object literals.
 */
export function donutProps(summary) {
  const k = summary.kinds;
  const literal = (split) =>
    `{ hive: ${split.hive}, people: ${split.people}, automation: ${split.automation} }`;
  return {
    merged: literal({
      hive: summary.mergedByHive,
      people: summary.mergedByPeople,
      automation: summary.mergedByOtherBots,
    }),
    wrote: literal({
      hive: k.hive,
      people: k.people,
      automation: k.dependency + k.routine,
    }),
  };
}

/** The blog post for one week. */
export function renderWeeklyReport(summary, window, { org = DEFAULT_ORG, hiveLogin = DEFAULT_HIVE_LOGIN } = {}) {
  const { year: weekYear, week } = isoWeek(window.publishDate);
  const startZone = zoneLabel(window.start, window.timeZone);
  const endZone = zoneLabel(new Date(window.end.getTime() - 1000), window.timeZone);
  const automatic = summary.mergedByHive + summary.mergedByOtherBots;
  const k = summary.kinds;

  const glance = renderTable(
    ["", "Count"],
    [
      ["Pull requests merged", summary.total],
      [
        "Merged with no person clicking merge",
        `${automatic} (${percent(automatic, summary.total)}%)`,
      ],
      ["… merged by the hive", summary.mergedByHive],
      ["… merged by other automation (Renovate automerge and similar)", summary.mergedByOtherBots],
      ["Merged by a person", summary.mergedByPeople],
      ["Repositories with merges", summary.repositories.length],
      ["People who wrote merged pull requests", summary.authors],
    ],
    ["l", "r"],
  );

  const kinds = renderTable(
    ["Kind", "Pull requests"],
    [
      ["Dependency and pin updates", k.dependency],
      ["Routine automated refreshes", k.routine],
      ["Written by the hive", k.hive],
      ["Written by contributors and their AI agents", k.people],
      ["… of which tests", k.peopleTests],
      ["… of which docs", k.peopleDocs],
    ],
    ["l", "r"],
  );

  const repos = renderTable(
    ["Repository", "Merged", "Automatic", "Dependency updates"],
    summary.repositories.map((r) => [
      `[${repoName(r.repository)}](https://github.com/${r.repository})`,
      r.merged,
      r.automatic,
      r.dependency,
    ]),
    ["l", "r", "r", "r"],
  );

  const contributors = renderTable(
    ["Person", "Wrote", "Merged", "Approved"],
    summary.contributors.map((c) => [
      `[${c.login}](https://github.com/${c.login})`,
      c.wrote,
      c.merged,
      c.approved,
    ]),
    ["l", "r", "r", "r"],
  );

  const lines = [
    "---",
    `title: "This Week in Bluefin: Week ${week}"`,
    // Explicit date overrides Docusaurus's filename date parser, which takes the
    // last date in <publish Monday>-weekly-report-<Sunday>.mdx.
    `date: ${window.publishDate}`,
    // The ISO week-year keeps week numbers unique across years.
    `slug: weekly-report-${weekYear}-${week}`,
    "authors: [bluefin]",
    "tags: [weekly-report, project-activity]",
    `description: "What merged across Project Bluefin from Monday, ${formatDay(window.monday)} to Sunday, ${formatDay(window.sunday, { withYear: true })}."`,
    "---",
    "",
    'import WeeklyDonuts from "@site/src/components/reports/WeeklyDonuts";',
    "",
    "{/* Maintainer intro goes here: a few sentences in your own words. Agents do not write this part (AGENTS.md, \"Never write in a maintainer's voice\"). */}",
    "",
    "<!-- truncate -->",
    "",
    `<WeeklyDonuts merged={${donutProps(summary).merged}} wrote={${donutProps(summary).wrote}} />`,
    "",
    `"The hive" is [Hive](${HIVE_URL}) from Hive Commons. To run one for your own project, start at [hive.hivecommons.dev](${HIVE_URL}).`,
    "",
    "## The week at a glance",
    "",
    `Monday, ${formatDay(window.monday)} 12:00 AM ${startZone} to Sunday, ${formatDay(window.sunday)} 11:59 PM ${endZone}.`,
    "",
    glance,
    "",
    "## What merged",
    "",
    kinds,
    "",
    "## By repository",
    "",
    `For each repository: the pull requests the hive wrote, then new features and fixes from people. Under each name is the repository's description on GitHub. Repositories with neither are in the totals below.`,
    "",
    ...(summary.repoSections.length
      ? renderRepoSections(summary.repoSections, window, hiveLogin)
      : ["Nothing to list this week.", ""]),
    "## Totals by repository",
    "",
    "\"Automatic\" counts merges by the hive or other automation.",
    "",
    repos,
    "",
    "## Contributors",
    "",
    "Everyone who wrote, merged or approved a pull request that merged this week. *Wrote*: pull requests they authored. *Merged*: pull requests they merged themselves. *Approved*: pull requests they approved in review. Bot accounts are not listed.",
    "",
    contributors,
    "",
    "## About the numbers",
    "",
    `Counts come from GitHub: every pull request merged in a public \`${org}\` repository during the week, with the account that wrote it, the account that merged it, and the people who approved it. Pull request titles are shown as merged.`,
    "",
  ];
  return lines.join("\n");
}

/** Blog file name for a week's post. */
export function weeklyReportFileName(window) {
  return `${window.publishDate}-weekly-report-${window.sunday}.mdx`;
}
