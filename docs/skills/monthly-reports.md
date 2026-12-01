---
name: monthly-reports
version: "1.1"
last_updated: "2026-10-05"
id: monthly-reports
one_line_purpose: Generate, validate, and publish automated monthly and weekly report blog posts.
entry_point: docs/skills/monthly-reports.md
category: meta
status: active
tags: [reports, blog, factory, automation, infogram]
description: >-
  Generate, validate, and publish automated monthly reports as rich infogram blog
  posts under blog/. Use when generating a monthly report, testing the report
  pipeline, updating infogram components, or debugging monthly report workflows.
metadata:
  type: procedure
---

# Monthly Reports

Automated monthly reports are published directly as blog posts under `blog/`
using dinosaur-themed monthly slugs (e.g. `archaeopteryx-august-2026`). They
combine public GitHub activity, publishing-lane outcomes, countme source
state, Homebrew tap updates, release events, and contributor
activity into an immutable SSR-safe report snapshot. ECharts is already a site
dependency for substantive interactive charts; no report-specific dependency is
added.

## When to Use

- Generating a monthly report for the current or prior month.
- Running or maintaining `scripts/generate-report.mjs` and related pipeline modules.
- Adding or editing report infogram components in `src/components/reports/`.
- Verifying client redirects from legacy `/reports/*` URLs to `/blog/*`.

## When NOT to Use

- Writing standard narrative or announcement blog posts — use [`blog-posts.md`](blog-posts.md).
- Editing factory status dashboard pages (`/factory`) — use [`factory-dashboard-content.md`](factory-dashboard-content.md).
- Editing repository-wide GitHub Actions workflows not related to monthly reports.

## Core Process

1. **Run the generator:**
   To run for the previous month (default):

   ```bash
   npm run generate-report
   ```

   Or specify a target month:

   ```bash
   node scripts/generate-report.mjs 2026-08
   ```

2. **Data dependencies:**
   The generator requires network access to GitHub GraphQL and REST APIs (using
   `GITHUB_TOKEN` or `GH_TOKEN`), reads local Countme statistics from
   `static/data/countme-history.json`, reads the refreshed Flathub snapshot from
   `static/data/flathub-stats.json`, and extracts runs from the configured
   public publishing lanes. The scheduled workflow runs both data fetchers with
   `--force` before generating the report so a tracked or ignored local cache
   cannot silently become the report's source window.

3. **Output format:**
   The report is written to:
   `blog/YYYY-MM-DD-<dinosaur>-<month>-<year>.mdx`
   with author `[bluefin]` and tags
   `[monthly-report, project-activity, announcements]`.

4. **Infogram components:**
   The report body imports SSR-safe React components from
   `@site/src/components/reports`:
   - `<ReportHeroKPIs>`: Responsive cards for top-level velocity & adoption KPIs.
   - `<ReportLeaderboard>`: Hive Leaderboard celebrating top community heroes, ranked roster, and new lights.
   - `<ReportActivity>`: Daily activity, repository/category comparisons, and
     stable versus experimental portfolio labels.
   - `<ReportDelivery>`: Publishing-lane outcomes, cadence, and release events.
   - `<ReportParticipation>`: Human and automation activity plus contributors.
   - `<ReportEcosystem>`: Countme, Homebrew, and Flathub source states.
   - `<ReportLaneHealth>`: Publishing lane metrics (Testing, Dakota).
   - `<ReportCountmeTrend>`: Weekly active systems from countme. Unavailable
     until first-party counts are published; it states
     that reason rather than charting an upstream number.
   - `<ReportAutomationStats>`: Factory autonomous vs human PR breakdown.
   - `<ReportDoraCadence>`: Deployment cadence and velocity indicators.

5. **Verify build and tests:**
   ```bash
   npm test
   npm run typecheck
   npm run lint
   npm run build:ci
   ```

## Reports 2.0 snapshot contract

Each generated post embeds one `Report Snapshot` with `schemaVersion: 2` and
these sections:

- `period`: the UTC month and its inclusive start and end dates.
- `sources`: public source URLs, measurement windows, availability status, and
  an unavailability reason when applicable.
- `activity`, `delivery`, `participation`, and `ecosystem`: the four
  source-attributed report sections.
- `history`: prior compatible snapshots without nested history.

The generator writes the blog post first, then merges the snapshot into
`scripts/data/report-history.json`, replacing only the same month and sorting
snapshots by month. The tracked seed is
`scripts/data/report-history-seed.json`. The scheduled archive workflow commits
the generated post together with the history, the committed
`scripts/data/known-contributors.json`, and
`static/data/countme-history.json`. Blog posts are created with an exclusive
file write; rerunning a month whose post already exists fails instead of
rewriting the public archive or its corresponding history.

`scripts/data/known-contributors.json` is the committed, authoritative record
of every contributor seen in any prior monthly report. The scheduled workflow
no longer restores it from `actions/cache`: the file is already present after
checkout, and a stale cache restore can silently revert hand additions made
between reports (restoring a cache saved before
[`d1708ad8`](https://github.com/projectbluefin/documentation/commit/d1708ad8)
would have overwritten the file and dropped the contributors added in that
commit). If `known-contributors.json` is missing or unreadable, the generator's
`loadKnownContributors()` falls back to
`scripts/data/known-contributors-seed.json`.

## Portfolio and source rules

The report portfolio is explicit configuration, not organization membership.
Only repositories listed in `scripts/lib/report-portfolio.mjs` contribute
portfolio activity. Stable and Experimental entries remain labeled separately;
unconfigured repositories, lab-cluster data, internal URLs, and tokens are
excluded. `ublue-os/*` measurements are external ecosystem context rather than
Project Bluefin portfolio activity: the configured Homebrew taps provide
promotion measurements only, and no `ublue-os/*` repository enters activity or
participation totals.

Adapters use original public sources and retain a source record when a request
is unavailable. A missing measurement is `null`, not zero. Publishing lanes
retain their identity when unavailable, with measurements set to `null` and the
reason shown.

`projectbluefin/bluefin` is not in the portfolio; Dakota is the only publishing
lane. Bot accounts (`isBot` in `scripts/lib/contributor-tracker.mjs`, including
`hivecommons*`, `kubestellar*` and `*-bot`) never enter contributor counts or
the leaderboard.

To regenerate a published month after a portfolio change, delete the post (the
generator refuses to overwrite), restore `scripts/data/known-contributors.json`
from the commit before that month's original run, run
`GITHUB_TOKEN=$(gh auth token) node scripts/generate-report.mjs --month=YYYY-MM`,
then restore `known-contributors.json` to `HEAD`. Skipping the baseline restore
erases that month's first-time contributors. `report-history.json` replaces the
month in place.

## Chart accessibility contract

Every chart must expose its current numeric value, unit, source label, and
source window. It must retain `null` gaps, state `accumulating data` below its
minimum point count, and provide the snapshot values in an accessible
`<details>` table. Severity uses a glyph as well as intensity; color is never
the only distinction. ECharts runs only in the client boundary, while the
snapshot and its provenance remain available to server-rendered output.

Charts are drawn by data shape (`chartShape` in `ReportChartClient.tsx`), not
by the snapshot's recorded `kind`, so already-published reports get the same
rules:

- Named comparisons: horizontal bars, largest first, full names, value at the
  bar end, at most 15 rows. Never vertical bars with rotated or truncated labels.
- Date series: about one tick per week, short dates, never rotated.
  Out-of-order series are sorted with gaps kept as `null`.
- Event lists (repeated dates, e.g. release events): counted per day.
- One period split between series: a single labelled horizontal bar.
- One chart per row at article width; the chart frame owns the title.

## Public-source adapter invariants

- Report adapters use original public endpoints only. A source record
  includes its public API URL and the exact report measurement window, whether
  the request is available or unavailable.
- Release adapters follow the GitHub `Link` pagination chain before deciding
  that a repository has no release event in the window; a failed later page
  marks that repository source unavailable.
- Release events contain release metadata only; never copy release bodies into
  an immutable report snapshot.
- Every configured publishing lane remains in the result. A failed lane keeps
  its identity and reason while its measurements are `null`, not zero.
- Delivery cadence is a date-based trend with one series per configured lane;
  lane totals are not used as a substitute for a time axis.
- Workflow runs without a terminal verdict are `pending`, not failed, and are
  excluded from the success-rate denominator.
- Partial GitHub pagination makes participation unavailable rather than
  presenting a human/automation split or leaderboard derived from an
  incomplete result.
- **A Project Bluefin count comes from our own deployment only.** Every count
  for `bluefin`, `dakota`, `utah`, or `server` comes from
  `countme.projectbluefin.io`. Fedora's `totals.csv` — the source behind
  `static/data/countme-history.json` — counts mirror hits for a Fedora repo
  and is never a substitute for one of our images. Until the first-party
  counts are published, `extractCountmeMetrics()` returns an
  unavailable measurement carrying `FIRST_PARTY_PENDING_REASON` from
  `scripts/lib/countme-sources.mjs`: the report keeps the countme panel and
  states the reason, and the Active Systems hero KPI does not appear.
  `scripts/countme-first-party.test.js` enforces this.
- Countme and Flathub gaps remain `null` or unavailable. A missing variant,
  failed refresh, or incomplete daily window is never coerced to zero.
- Activity aggregation skips missing repository and category values instead of
  creating `"undefined"` buckets. Add adapter tests before implementation and
  observe the expected red test run before writing production code.

## Weekly reports

A shorter companion to the monthly report, on the same weekly cadence as the
leaderboards. It is plain Markdown (no infogram components) and covers what
merged across the organization in one week.

- **Generator:** `scripts/generate-weekly-report.mjs`, with pure helpers in
  `scripts/lib/weekly-report.mjs` (tested by `scripts/weekly-report.test.js`).
  It uses only Node built-ins, so it runs without `npm ci`.
- **Run it:** `npm run generate-weekly-report` for the last full week, or
  `node scripts/generate-weekly-report.mjs 2026-11-22` for the week starting
  that Sunday. `--stdout` prints the post instead of writing it. Needs
  `GITHUB_TOKEN` or `GH_TOKEN`, and reaches `release.gnome.org` for the season.
- **Week:** the leaderboards' week, Sunday 00:00 UTC to the next Sunday
  00:00 UTC (the post also gives the Eastern start time). Searches run one
  UTC day at a time so none nears GitHub's 1,000-result search cap; a day over
  the cap fails the run instead of undercounting.
- **Numbering:** the title is "This Week in Bluefin: Week N", where N is the
  week of the year the report publishes in, counting Sunday-start weeks with
  week 1 holding January 1 (`weekOfYear()`; the week ending Saturday,
  November 28, 2026 publishes as Week 49, and the week holding January 1,
  2027 is Week 1 of 2027).
- **Season subtitle:** `<p className="blog-post-subtitle">✦ Season of A Coruña
  · Week 11</p>`, computed like the leaderboards: the season is the latest
  GNOME release at or before the publish moment (Sunday 00:00 UTC), named by
  its release nickname, and season weeks count from the release day starting
  at Week 1 (`seasonAt()`, `seasonLine()`). The generator reads the release
  feed with `parseGnomeReleases()` and `parseGnomeNickname()` from
  `scripts/lib/gnome-season.js`, the same parsing the leaderboards use. If
  the feed is unreachable the draft gets an MDX comment saying so instead of
  a subtitle; a missing nickname falls back to "Season of GNOME N".
- **Source:** GitHub search for merged pull requests in public
  `projectbluefin` repositories, with each pull request's author and merger.
  Unlike the monthly report, it is not limited to the report portfolio.
- **Sections:** two donut charts, a line pointing readers at Hive, at a
  glance, what merged by kind, by repository, totals by repository,
  contributors, and where the numbers come from.
- **Donuts:** `src/components/reports/WeeklyDonuts.tsx`, plain SSR-safe SVG
  (no chart library). *Who merged it* and *Who wrote it*, each split into
  the same three short groups, **The hive**, **People** and **Automation**,
  in the same colors, with one note under the charts defining People and
  Automation. The center of each donut shows the hive's share; the card
  subheading carries the total. Legend labels never wrap. The colors
  are categorical slots 1-3 of the dataviz reference palette with separate
  light and dark steps, validated all-pairs on the light (#ffffff) and dark
  (#242526) card surfaces; each slice also has a text legend with its count.
  The generator writes the props from `donutProps()`.
- **Hive link:** a fixed line under the donuts says "the hive" is Hive from
  Hive Commons and links to `https://hive.hivecommons.dev` (`HIVE_URL`) so
  readers can run their own.
- **By repository:** one section per repository that has hive-written or
  feature/fix pull requests. Each shows the repository's GitHub description
  (fix a poor description on GitHub and the next report picks it up; a missing
  one shows "No description on GitHub yet"), its merged / automatic /
  dependency counts, then **From the hive** (every pull request the hive wrote,
  eight shown) and **From people** (feature and fix titles, six shown), each
  followed by a link to the rest.
- **Contributors:** one row per person who wrote, merged or approved a pull
  request that merged that week, with *Wrote* (authored, excluding bots),
  *Merged* (merged by hand) and *Approved* (approving reviews, once per pull
  request). The *Merged* column adds up to the at-a-glance "Merged by a
  person" count.
- **Kinds:** written by the hive (`hivecommons-hive`); dependency and pin
  updates (a bot author and a `chore(deps)` / `fix(deps)` / `build(deps)`
  title); routine automated refreshes (any other bot author); and people
  (everyone else, including work their AI agents did).
- **Output:** `weekly/<publish Sunday>-weekly-report-<Saturday>.mdx`, with
  explicit `date: <publish Sunday>` front matter (the file name carries two
  dates, and Docusaurus otherwise takes the last one, Saturday),
  `slug: weekly-report-<year>-<week>` (so week numbers do not collide across
  years), author `[bluefin]`, and tags
  `[weekly-report, project-activity]`. Written with an exclusive write; an
  existing post is never overwritten.
- **Where it publishes:** a second blog at `/weekly` ("This Week in Bluefin"),
  set up as its own `@docusaurus/plugin-content-blog` instance (`id: "weekly"`)
  in `docusaurus.config.ts`, with its own RSS/Atom feeds
  (`/weekly/rss.xml`, `/weekly/atom.xml`) and a **Weekly** navbar link. It is
  kept off the main blog so automation does not crowd out human-written posts;
  the monthly reports stay on the main blog. Authors come from
  `weekly/authors.yaml`, which lists only the `bluefin` account (a shared list
  would publish empty author pages). Weekly posts are in site search
  (`blogRouteBasePath` and `blogDir` in the search plugin options). Like the main blog it is English-only, so `weekly` is in
  `englishOnlyRoutes()` (`scripts/lib/translated-locales.mjs`). Week 49 was
  first published at `/blog/weekly-report-49` (and briefly at
  `/weekly/weekly-report-49`); client redirects keep both links pointing to
  `/weekly/weekly-report-2026-49`.
- **Workflow:** `.github/workflows/weekly-reports.yml` runs Sundays at
  10:00 UTC, after the leaderboard week closes, and opens the post as a **draft** PR through the mergeraptor app.
  Before pushing, it checks for an open PR on `weekly-report/<Saturday>` and
  exits without pushing if one exists, so re-runs cannot overwrite a
  maintainer's intro commit (close the PR or delete the branch first to
  regenerate).
  The intro is an MDX comment for a maintainer to replace before marking the
  PR ready. The generator writes no prose: every line is a count, a chart of
  those counts, a pull request title as merged, a repository description as
  set on GitHub, or the fixed Hive line.

## Common Rationalizations

- _"We should just put a live dashboard iframe in the post instead of static props."_
  Wrong. Monthly reports are historical archives. They must capture immutable snapshots
  of factory state as of that month, committed cleanly to git.
- _"We should write narrative editorializing about why numbers went up or down."_
  Banned. Maintainer voice rules apply: agents report data and structure, never
  invented narrative or opinions.

## Red Flags

- The generated report is written to `reports/` instead of `blog/`.
- The report attempts to make client-side network requests during rendering.
- An infogram component crashes during SSR with `window` or `document` undefined.
- Hardcoded dark-mode background colors that clash with light mode.

## Verification

- `scripts/*.test.js` passes (`npm test`).
- Production build succeeds without broken links (`npm run build:ci`).
- Redirect check confirms legacy `/reports/YYYY/MM` routes redirect to the corresponding blog slug.

## Sources

- `scripts/generate-report.mjs`
- `scripts/generate-weekly-report.mjs`
- `scripts/lib/weekly-report.mjs`
- `scripts/lib/factory-monthly-metrics.mjs`
- `scripts/lib/report-history.mjs`
- `scripts/lib/report-portfolio.mjs`
- `scripts/lib/report-ecosystem-metrics.mjs`
- `scripts/lib/report-snapshot.mjs`
- `scripts/lib/markdown-generator.mjs`
- `scripts/report-archive.test.js`
- `scripts/report-ecosystem.test.js`
- Context7 library ID: `apache/echarts`
- `src/components/reports/`
