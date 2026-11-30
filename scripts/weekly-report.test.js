import { test } from "node:test";
import assert from "node:assert/strict";

import {
  addDays,
  classifyPullRequest,
  dailyWindows,
  escapeMdx,
  formatWeekRange,
  isHighlightTitle,
  isoWeek,
  donutProps,
  HIVE_URL,
  mergeKind,
  mergedSearchQuery,
  normalizePullRequest,
  previousWeekMonday,
  renderTable,
  renderWeeklyReport,
  summarizeWeek,
  weekWindow,
  weeklyReportFileName,
  zonedMidnight,
} from "./lib/weekly-report.mjs";

const HIVE = { login: "hivecommons-hive", type: "Bot" };
const RENOVATE = { login: "mergeraptor", type: "Bot" };
const PERSON = { login: "alice", type: "User" };
const OTHER = { login: "bob", type: "User" };

let nextNumber = 1;
function pr(overrides = {}) {
  const number = overrides.number ?? nextNumber++;
  return {
    repository: "projectbluefin/utah",
    number,
    title: "fix: something",
    url: `https://github.com/projectbluefin/utah/pull/${number}`,
    mergedAt: "2026-11-24T12:00:00Z",
    author: PERSON,
    mergedBy: HIVE,
    ...overrides,
  };
}

test("zonedMidnight follows Eastern standard and daylight time", () => {
  assert.equal(zonedMidnight("2026-11-23").toISOString(), "2026-11-23T05:00:00.000Z");
  assert.equal(zonedMidnight("2026-07-06").toISOString(), "2026-07-06T04:00:00.000Z");
});

test("weekWindow covers Monday to the next Monday, across a DST change", () => {
  const week = weekWindow("2026-11-23");
  assert.equal(week.sunday, "2026-11-29");
  assert.equal(week.publishDate, "2026-11-30");
  assert.equal(week.start.toISOString(), "2026-11-23T05:00:00.000Z");
  assert.equal(week.end.toISOString(), "2026-11-30T05:00:00.000Z");

  // Daylight time ends Sunday, November 1, 2026: the week is 169 hours long.
  const dst = weekWindow("2026-10-26");
  assert.equal(dst.start.toISOString(), "2026-10-26T04:00:00.000Z");
  assert.equal(dst.end.toISOString(), "2026-11-02T05:00:00.000Z");
});

test("weekWindow refuses a day that is not a Monday", () => {
  assert.throws(() => weekWindow("2026-11-24"), /not a Monday/);
  assert.throws(() => weekWindow("2026-02-30"), /Not a calendar date/);
});

test("previousWeekMonday picks the last full week in Eastern time", () => {
  // Monday 10:00 UTC (the workflow's schedule) is 5 AM Eastern on Monday.
  assert.equal(previousWeekMonday(new Date("2026-11-30T10:00:00Z")), "2026-11-23");
  // Sunday evening Eastern is still inside the current week.
  assert.equal(previousWeekMonday(new Date("2026-11-30T03:00:00Z")), "2026-11-16");
  assert.equal(previousWeekMonday(new Date("2026-12-02T15:00:00Z")), "2026-11-23");
});

test("dailyWindows splits a week into seven touching days", () => {
  const days = dailyWindows(weekWindow("2026-11-23"));
  assert.equal(days.length, 7);
  assert.equal(days[0].start.toISOString(), "2026-11-23T05:00:00.000Z");
  assert.equal(days[6].end.toISOString(), "2026-11-30T05:00:00.000Z");
  for (let i = 1; i < 7; i += 1) {
    assert.equal(days[i].start.getTime(), days[i - 1].end.getTime());
  }
});

test("mergedSearchQuery is public-only and ends one second before the window", () => {
  const week = weekWindow("2026-11-23");
  assert.equal(
    mergedSearchQuery("projectbluefin", week.start, week.end),
    "org:projectbluefin is:public is:pr is:merged merged:2026-11-23T05:00:00Z..2026-11-30T04:59:59Z",
  );
});

test("classifyPullRequest separates hive, dependency, routine and people", () => {
  assert.equal(classifyPullRequest(pr({ author: HIVE })), "hive");
  assert.equal(
    classifyPullRequest(pr({ author: { login: "hivecommons-hive[bot]" } })),
    "hive",
  );
  assert.equal(
    classifyPullRequest(pr({ author: RENOVATE, title: "chore(deps): update node to v26" })),
    "dependency",
  );
  assert.equal(
    classifyPullRequest(pr({ author: { login: "dependabot[bot]" }, title: "fix(deps): bump x" })),
    "dependency",
  );
  assert.equal(
    classifyPullRequest(pr({ author: RENOVATE, title: "ci(promote): main → stable" })),
    "routine",
  );
  // A person's dependency PR is still the person's work.
  assert.equal(classifyPullRequest(pr({ title: "chore(deps): move the kernel" })), "people");
  assert.equal(classifyPullRequest(pr({ author: null })), "people");
});

test("mergeKind separates the hive, other automation and people", () => {
  assert.equal(mergeKind(pr({ mergedBy: HIVE })), "hive");
  assert.equal(mergeKind(pr({ mergedBy: RENOVATE })), "bot");
  assert.equal(mergeKind(pr({ mergedBy: PERSON })), "person");
});

test("isHighlightTitle accepts feat and fix, with scopes and emoji", () => {
  assert.equal(isHighlightTitle("feat(udev): print to USB printers"), true);
  assert.equal(isHighlightTitle("🐛 fix(x): y"), true);
  assert.equal(isHighlightTitle("fix!: breaking"), true);
  assert.equal(isHighlightTitle("test: check things"), false);
  assert.equal(isHighlightTitle("docs: fix a typo"), false);
});

test("summarizeWeek counts kinds, merges, repositories and contributors", () => {
  const prs = [
    pr({ number: 1, author: HIVE, mergedBy: HIVE, title: "fix: hive work" }),
    pr({ number: 2, author: RENOVATE, mergedBy: RENOVATE, title: "chore(deps): bump" }),
    pr({ number: 3, author: RENOVATE, mergedBy: HIVE, title: "docs: refresh link" }),
    pr({
      number: 4,
      author: PERSON,
      mergedBy: OTHER,
      title: "feat: new thing",
      approvedBy: [OTHER, { login: "copilot-reviewer", type: "Bot" }],
    }),
    pr({ number: 5, author: PERSON, mergedBy: HIVE, title: "test: check it", approvedBy: [OTHER] }),
    pr({
      number: 6,
      repository: "projectbluefin/common",
      author: OTHER,
      mergedBy: HIVE,
      title: "docs: explain",
    }),
    // A duplicate from overlapping searches counts once.
    pr({ number: 4, author: PERSON, mergedBy: OTHER, title: "feat: new thing" }),
  ];
  const s = summarizeWeek(prs);
  assert.equal(s.total, 6);
  assert.equal(s.mergedByHive, 4);
  assert.equal(s.mergedByOtherBots, 1);
  assert.equal(s.mergedByPeople, 1);
  assert.deepEqual(s.kinds, {
    dependency: 1,
    routine: 1,
    hive: 1,
    people: 3,
    peopleTests: 1,
    peopleDocs: 1,
  });
  assert.deepEqual(s.repositories, [
    { repository: "projectbluefin/utah", merged: 5, automatic: 4, dependency: 1 },
    { repository: "projectbluefin/common", merged: 1, automatic: 1, dependency: 0 },
  ]);
  // bob wrote one, merged one by hand and approved two; the bot approval is dropped.
  assert.equal(s.authors, 2);
  assert.deepEqual(s.contributors, [
    { login: "bob", wrote: 1, merged: 1, approved: 2 },
    { login: "alice", wrote: 2, merged: 0, approved: 0 },
  ]);
  // Only utah has hive-written or feature/fix work to list; common had docs only.
  assert.deepEqual(
    s.repoSections.map((r) => [
      r.repository,
      r.hive.map((p) => p.number),
      r.people.map((p) => p.number),
    ]),
    [["projectbluefin/utah", [1], [4]]],
  );
});

test("repoSections carry the repository description and counts", () => {
  const s = summarizeWeek([
    pr({ number: 1, author: HIVE, title: "fix: a", repositoryDescription: null }),
    pr({ number: 2, title: "feat: b", mergedBy: PERSON, repositoryDescription: "Utah: the image" }),
    pr({ number: 3, author: RENOVATE, mergedBy: RENOVATE, title: "chore(deps): c" }),
  ]);
  assert.deepEqual(
    { ...s.repoSections[0], hive: s.repoSections[0].hive.length, people: s.repoSections[0].people.length },
    {
      repository: "projectbluefin/utah",
      description: "Utah: the image",
      merged: 3,
      automatic: 2,
      dependency: 1,
      hive: 1,
      people: 1,
    },
  );
});

test("people highlights list features before fixes, newest first", () => {
  const s = summarizeWeek([
    pr({ number: 10, title: "fix: old fix", mergedAt: "2026-11-23T10:00:00Z" }),
    pr({ number: 11, title: "feat: old feature", mergedAt: "2026-11-23T11:00:00Z" }),
    pr({ number: 12, title: "fix: new fix", mergedAt: "2026-11-25T10:00:00Z" }),
    pr({ number: 13, title: "feat: new feature", mergedAt: "2026-11-25T11:00:00Z" }),
  ]);
  assert.deepEqual(
    s.repoSections[0].people.map((p) => p.number),
    [13, 11, 12, 10],
  );
});

test("normalizePullRequest keeps merged pull requests only", () => {
  assert.equal(normalizePullRequest({}), null);
  assert.equal(normalizePullRequest({ mergedAt: null, repository: { nameWithOwner: "a/b" } }), null);
  assert.deepEqual(
    normalizePullRequest({
      number: 7,
      title: "t",
      url: "u",
      mergedAt: "2026-11-24T00:00:00Z",
      repository: { nameWithOwner: "projectbluefin/utah" },
      author: { __typename: "Bot", login: "hivecommons-hive" },
      mergedBy: { __typename: "User", login: "alice" },
      reviews: {
        nodes: [
          { author: { __typename: "User", login: "bob" } },
          { author: { __typename: "User", login: "bob" } },
          { author: null },
        ],
      },
    }),
    {
      repository: "projectbluefin/utah",
      repositoryDescription: null,
      number: 7,
      title: "t",
      url: "u",
      mergedAt: "2026-11-24T00:00:00Z",
      author: { login: "hivecommons-hive", type: "Bot" },
      mergedBy: { login: "alice", type: "User" },
      approvedBy: [{ login: "bob", type: "User" }],
    },
  );
});

test("escapeMdx neutralizes MDX and Markdown syntax in titles", () => {
  assert.equal(escapeMdx("use {x} <y> in a_b [c]"), "use \\{x\\} \\<y\\> in a\\_b \\[c\\]");
});

test("formatWeekRange handles one month, two months and two years", () => {
  assert.equal(formatWeekRange("2026-11-23", "2026-11-29"), "November 23–29, 2026");
  assert.equal(formatWeekRange("2026-11-30", "2026-12-06"), "November 30 – December 6, 2026");
  assert.equal(
    formatWeekRange("2029-12-31", "2030-01-06"),
    "December 31, 2029 – January 6, 2030",
  );
});

test("isoWeek numbers weeks the ISO way, including year edges", () => {
  assert.deepEqual(isoWeek("2026-11-30"), { year: 2026, week: 49 });
  assert.deepEqual(isoWeek("2026-11-23"), { year: 2026, week: 48 });
  assert.deepEqual(isoWeek("2025-12-29"), { year: 2026, week: 1 });
  assert.deepEqual(isoWeek("2027-01-03"), { year: 2026, week: 53 });
  assert.deepEqual(isoWeek("2027-01-04"), { year: 2027, week: 1 });
});

test("renderTable pads and right-aligns columns", () => {
  assert.equal(
    renderTable(["Name", "N"], [["a", 5], ["bbbb", 10]], ["l", "r"]),
    ["| Name |   N |", "| ---- | --: |", "| a    |   5 |", "| bbbb |  10 |"].join("\n"),
  );
});

test("renderWeeklyReport writes front matter, sections and an empty intro", () => {
  const week = weekWindow("2026-11-23");
  const prs = [
    pr({ number: 1, author: HIVE, title: "fix: hive work", repositoryDescription: "Utah: the image" }),
    ...Array.from({ length: 8 }, (_, i) =>
      pr({ number: 100 + i, title: `feat: feature ${i}`, mergedBy: PERSON }),
    ),
    pr({
      number: 200,
      repository: "projectbluefin/common",
      url: "https://github.com/projectbluefin/common/pull/200",
      title: "feat: shared thing",
      mergedBy: PERSON,
    }),
  ];
  const post = renderWeeklyReport(summarizeWeek(prs), week);
  assert.match(post, /^---\ntitle: "This Week in Bluefin: Week 49"\n/);
  assert.match(post, /\ndate: 2026-11-30\n/);
  assert.match(post, /\nslug: weekly-report-2026-49\n/);
  assert.match(post, /\ntags: \[weekly-report, project-activity\]\n/);
  assert.match(post, /\n\{\/\* Maintainer intro goes here/);
  assert.match(post, /Monday, November 23 12:00 AM EST to Sunday, November 29 11:59 PM EST\./);
  for (const heading of [
    "The week at a glance",
    "What merged",
    "By repository",
    "Totals by repository",
    "Contributors",
    "About the numbers",
  ]) {
    assert.match(post, new RegExp(`\\n## ${heading}\\n`));
  }
  // Per repository: title, description, counts, then hive and people lists.
  assert.match(
    post,
    /\n### \[utah\]\(https:\/\/github.com\/projectbluefin\/utah\)\n\n_Utah: the image_\n\n9 merged · 1 automatic · 0 dependency updates\n\n\*\*From the hive\*\*\n\n- fix: hive work \(\[utah#1\]/,
  );
  assert.match(post, /\n### \[common\][^\n]*\n\n_No description on GitHub yet\._\n/);
  assert.ok(post.indexOf("### [utah]") < post.indexOf("### [common]"));
  assert.ok(post.indexOf("**From the hive**") < post.indexOf("**From people**"));
  // Eight people features: six listed, then a link to the rest.
  assert.match(post, /- and 2 more \(\[all merged pull requests in utah\]/);
  assert.equal((post.match(/- feat: feature/g) ?? []).length, 6);
  assert.match(post, /\| Person +\| Wrote \| Merged \| Approved \|/);
});

test("donutProps splits merged and written pull requests three ways", () => {
  const s = summarizeWeek([
    pr({ number: 1, author: HIVE, mergedBy: HIVE, title: "fix: hive" }),
    pr({ number: 2, author: RENOVATE, mergedBy: RENOVATE, title: "chore(deps): bump" }),
    pr({ number: 3, author: RENOVATE, mergedBy: HIVE, title: "ci(promote): x" }),
    pr({ number: 4, author: PERSON, mergedBy: PERSON, title: "feat: y" }),
  ]);
  assert.deepEqual(donutProps(s), {
    merged: "{ hive: 2, people: 1, automation: 1 }",
    wrote: "{ hive: 1, people: 1, automation: 2 }",
  });
});

test("renderWeeklyReport puts the donuts and the Hive link above the tables", () => {
  const post = renderWeeklyReport(
    summarizeWeek([pr({ number: 1, author: HIVE, mergedBy: HIVE, title: "fix: a" })]),
    weekWindow("2026-11-23"),
  );
  assert.match(post, /\n---\n\nimport WeeklyDonuts from "@site\/src\/components\/reports\/WeeklyDonuts";\n/);
  const donuts = post.indexOf("<WeeklyDonuts merged={{ hive: 1, people: 0, automation: 0 }} wrote={{ hive: 1, people: 0, automation: 0 }} />");
  assert.ok(donuts > post.indexOf("<!-- truncate -->"));
  assert.ok(donuts < post.indexOf("## The week at a glance"));
  assert.ok(post.includes(`[Hive](${HIVE_URL}) from Hive Commons`));
  assert.equal(HIVE_URL, "https://hive.hivecommons.dev");
});

test("renderWeeklyReport says so when a section is empty", () => {
  const post = renderWeeklyReport(summarizeWeek([]), weekWindow("2026-11-23"));
  assert.match(post, /\nNothing to list this week\.\n/);
});

test("renderWeeklyReport uses the publish Monday as date and the ISO week-year in the slug", () => {
  // Monday 2025-12-29 is in ISO week 1 of 2026: date stays calendar publish Monday, slug uses ISO year 2026.
  const yearBoundary = renderWeeklyReport(summarizeWeek([]), weekWindow("2025-12-22"));
  assert.match(yearBoundary, /\ndate: 2025-12-29\n/);
  assert.match(yearBoundary, /\nslug: weekly-report-2026-1\n/);

  // Week 49 of 2027 does not collide with Week 49 of 2026.
  const nextYear = renderWeeklyReport(summarizeWeek([]), weekWindow("2027-11-29"));
  assert.match(nextYear, /\ndate: 2027-12-06\n/);
  assert.match(nextYear, /\nslug: weekly-report-2027-49\n/);
});

test("weeklyReportFileName dates the post on the Monday it publishes", () => {
  assert.equal(
    weeklyReportFileName(weekWindow("2026-11-23")),
    "2026-11-30-weekly-report-2026-11-29.mdx",
  );
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
});
