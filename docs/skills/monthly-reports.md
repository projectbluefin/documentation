---
name: monthly-reports
version: "1.1"
last_updated: "2026-12-02"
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
   The scheduled workflow (`.github/workflows/monthly-reports.yml`) runs on the
   sixth day of each month at 10:00 UTC (`0 10 6 * *`), independent of day of
   the week. This gives Flathub time to publish the previous month’s final
   daily totals. The workflow supports `workflow_dispatch` for manual runs.

   To run locally for the previous month (default):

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
- GitHub lists at most 1,000 workflow runs per dated query, newest first. The
  lane fetch splits a busier month by date; do not cap its pages instead, or the
  start of the month reads as zero.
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

Automated weekly reports (`weekly/*.mdx`, generated by
`scripts/generate-weekly-report.mjs` and `.github/workflows/weekly-reports.yml`)
are integrated directly into `/changelogs` via `scripts/build-weekly-index.mjs`
(`src/generated/weeklyReports.ts`) and rendered inline alongside `projectbluefin`
GitHub release announcements by `src/components/ChangelogsFeed.tsx` and
`src/components/WeeklyReportCard.tsx`. Legacy `/weekly` URLs redirect to
`/changelogs`. Draft and pre-release GitHub releases are filtered out in the
dataset builder, `ChangelogsFeed`, and RSS/Atom feeds so repositories with a
testing-to-stable promotion flow (such as `projectbluefin/server`) only appear
once promoted to stable. Pre-cutover `projectbluefin/server` builds published
before `v26.12.4951` (`2026-12-23T23:34:44Z`, the latest non-prerelease before
weekly promotion cutover) are truncated via `SERVER_STABLE_CUTOFF_PUBLISHED_AT`.

The workflow opens each weekly post as a ready (non-draft) PR from mergeraptor,
and the hive reviews and merges it like the other workflow PRs, usually within
15 minutes. The intro stays an MDX comment. A maintainer adds one any time with
an ordinary PR that edits the post, or converts the weekly PR to a draft before
it merges (the hive skips drafts).

The contributor table and the count of people who wrote pull requests skip
GitHub App bots and any login `isBot` matches, such as `*-bot` user accounts,
which GitHub reports as type `User`. Pull requests from those user accounts
still count as written by contributors and their AI agents.

## Annual retrospective reports

Annual year-in-review infographics (such as `/2026`) are compiled from the
year's monthly reports and public datasets into an immutable snapshot at
`scripts/data/annual-report-<year>.json` by `scripts/generate-annual-report.mjs`
and rendered by `src/components/retrospective/AnnualRetrospective.tsx` via
`src/pages/2026.tsx`.

- Before refreshing the snapshot on a fresh checkout, fetch the gitignored
  datasets it reads: run `npm run fetch-projectbluefin-releases` (needs
  `GITHUB_TOKEN` or `GH_TOKEN`) and `npm run fetch-flathub-stats` first.
- Run `npm run generate-annual-report -- --year=2026` to refresh the snapshot
  (add `--offline` to skip fetching `countme.projectbluefin.io/v1/daily.json` and
  live `ublue-os/countme` badge revisions; the first-party source is then always
  `unavailable`, so a snapshot that already has it needs an online run). Before
  overwriting an existing snapshot, the generator checks `sources` and exits `1`
  without touching the file if any previously `available` or `partial` source
  becomes `unavailable`; pass `--allow-missing` only when intentionally dropping
  a source.
- Unpublished months stay `null` gaps; once December closes and its monthly
  report merges, rerun the generator so `coverage.isFullYear` flips to `true`.
- Count who was active in a year with `wasActiveInYear`, which reads
  `activeYears` in `static/data/contributor-metrics.json`. Never compare
  `lastContributionAt` with the year: it moves on once someone contributes in
  the next year. Before a January rerun, check that the committed dataset has
  `activeYears`; older data undercounts.
- Classic countme median and single-week upstream spike outliers (`>= 1.25×`
  both neighbors) are recorded directly on `classicCountme` so an isolated
  spike is never presented without context. First-party Bluefin daily totals
  exclude `:unknown` streams to match `/analytics`.
- Annual retrospective surfaces use the product name **Bluefin** (never the
  internal codename `Dakota`) and omit LTS lanes/repositories from display.
- Take artwork credits from the snapshot's `months[].artwork.author`, never a
  name typed into the page, and give each pull request total a `Source:` label.
- Keep all styling on `--fx-*` tokens inside `.fxRoot`, use `<Unavailable>` for
  missing datasets, and never read Project Bluefin counts from the upstream
  Fedora CSV (`static/data/countme-history.json`).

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
- `scripts/generate-annual-report.mjs`
- `scripts/lib/annual-report.mjs`
- `scripts/data/annual-report-2026.json`
- `scripts/annual-report.test.js`
- `scripts/generate-annual-report-run.test.js`
- `scripts/retrospective-components.test.js`
- `src/components/retrospective/`
- `src/pages/2026.tsx`
- `scripts/fetch-projectbluefin-releases.mjs`
- `scripts/lib/projectbluefin-releases.mjs`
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
