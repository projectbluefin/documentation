---
name: factory-dashboard-content
version: "1.2"
last_updated: "2026-11-23"
id: factory-dashboard-content
one_line_purpose: Write and verify copy, data, and charts on /factory and /leaderboards.
entry_point: docs/skills/factory-dashboard-content.md
category: meta
status: active
tags: [factory, leaderboards, dashboard, echarts, theming]
description: >-
  Write and verify copy, data, and charts on the /factory, /analytics, and
  /leaderboards pages. Use when editing a factory or contributor panel title or
  summary, adding a lane or image to the dashboard, touching countme adoption or
  contributor analytics numbers, or styling an ECharts chart in
  src/components/factory/ or src/components/analytics/.
metadata:
  type: procedure
---

# Factory dashboard content

The `/factory` dashboard (`src/components/HiveFactoryDashboard.tsx` and the panels
under `src/components/factory/panels/`) reports on Bluefin with live data. Chart
titles, summaries and captions are public-facing copy, so they follow the same
rules as any other page — plus a few that are specific to this data.

## When to Use

- Editing a panel title, summary, caption, or `Unavailable` reason.
- Adding or removing an image lane on the dashboard.
- Changing countme adoption numbers or their labels.
- Updating contributor analytics presentation, activity streams, or metrics charts.
- Styling an ECharts chart under `src/components/factory/` or `src/components/analytics/`.

## When NOT to Use

- The embeddable release card PNGs — see
  [`release-card-images.md`](release-card-images.md).
- Data-pipeline contracts in general — those are in
  [`AGENTS.md`](https://github.com/projectbluefin/documentation/blob/main/AGENTS.md) → _Data pipelines_.

## Core Process

### Brand terminology in panel copy

Panel titles and summaries must follow [`/press-kit`](/press-kit). In practice:

- **Never** call Bluefin or its peers an "immutable distribution" or an
  "immutable desktop" — the press kit bans it, and there is no such thing as an
  "immutable desktop". Bluefin is a bootc image / a cloud-native operating
  system.
- The peers shown in the ecosystem and Flathub comparisons — Bluefin, Aurora,
  Bazzite — are Universal Blue **cloud-native desktops** (or just "images").
  Fedora is the shared base they build on, not a peer image.
- Do not invent grouping terms. "peer immutable distributions" was made up;
  "peer cloud-native desktops" is accurate.

### Only projectbluefin images belong on the dashboard

The GHCR inventory (`scripts/fetch-ghcr-packages.js`) reports images owned by the
`projectbluefin` org only. When adding a lane to `FALLBACK_LANES`, confirm the
image actually belongs to us. Images like `bluefin-toolbox` and `ubuntu-toolbox`
do **not** and were removed. If removing a lane empties a whole UI section,
remove the section too — a permanently-empty panel that says "no data found"
misleads readers into thinking there is a gap.

### Hosted Hive flows stay hosted

Only the signed-in queue supplies the urgent issue count. When it fails,
clear the last count and pass `null` to `computeVerdict`. Show that urgent
issues are unknown even alongside a registry warning or failure. A successful
response with an empty P0 list supplies zero.

The standalone `/leaderboards` page presents contribution statistics; do not
duplicate hosted Hive setup controls there. Link individual contributor rows to
their hosted dossiers rather than building another profile surface.

Individual contributor cards and rows link to
`https://hosted-projectbluefin-common-nmq5.hive.hivecommons.dev/contribute/dossier/{username}`.
The dossier owns contributor-specific Hive statistics and milestones.

`/leaderboards` is a standalone docs page, not a Factory tab. It owns the
shared Hive data provider directly; do not add top-level pages to
`FACTORY_ROUTES`.

`scripts/fetch-hive-history.js` discovers active project repositories through
the GitHub API. It excludes `projectbluefin/lab` and archived repos, includes
the three explicitly tracked factory forks (`dakota-iso`, `chairlift`,
`media-writer`), and uses the verified fallback list during discovery failures.

### Contributor leaderboard and freshness rules

- **Ranked by Hive tasks, not commits:** On `/leaderboards`, standings
  rank contributors by all-time Hive tasks completed via `hiveHistory.hiveContributorTiers[login].tasks`.
  Commits are not used for overall standings.
- **De-duplicated 4-quadrant layout:** The `/leaderboards` page avoids repetitive top-12
  listings of the same contributors. It organizes community participation into distinct quadrants:
  1. **Hive Standings** (`ContributorLeaderboard`): Top-25 ranked all-time task finishers with repo breadth and milestone badges.
  2. **Recent Milestones** (`RecentMilestonesLeaderboard`): Live ledger of teamwork tracking tier promotions, task landmarks, and project breadth unlocks.
  3. **New Hive Recruits & Operatives** (in `ContributorWall`): Showcases newly registered Hive members (`trust_tier: "newcomer"`) so new joiners get immediate recognition.
  4. **Active Season Builders** (in `ContributorWall`): Highlights active code contributors in the current GNOME release season.
- **Newcomer surfacing from hosted Hive:** The data pipeline captures `registered_at` timestamps from
  the hosted Hive `/api/leaderboard` response, allowing newly registered operatives to be displayed in newest-first order.
- **Hosted Hive API source:** Human trust tiers and task completions are snapshotted
  at build/cache time from the hosted Hive instance's `/api/leaderboard` endpoint
  (`leaderboard[]`). Autonomous agents (`trust_tier: "agent"`) and bots are excluded.
  The central registry leaderboard is agents-only and is not used for human rankings.
- **Resilient refresh prevents corrupted partial state:** Network fetches for
  all-time contributors and weekly stats validate every repository response. If
  all repositories fail, prior data is preserved, timestamps are not bumped, and
  an explicit error notice (`contributorError`, `weeklyStatsError`) is recorded.
- **Agents are not humans:** Autonomous agent accounts carry `trust_tier: "agent"`
  in the Hive registry and must be excluded from attributed contributor cards.
  System accounts like `web-flow` also require exclusion. A GitHub login or
  profile bio does not establish who produced a commit.
- **Graceful partial handling for computing endpoints:** When a busy repository
  returns 202 while GitHub computes stats, available repositories are still folded
  in, and an explicit notice indicates in-flight status without freezing all data.
- **Unavailability is visible:** Neither the contributor table nor the task grid
  collapses silently when filtered or quiet. Render an explicit notice when zero
  human entries remain. When `hiveContributorTiers` is empty (such as on a fresh
  checkout or prior to `update-hive-cache.yml`'s initial post-merge run),
  panels render an explicit "Hive task data unavailable" notice (incorporating
  `milestonesError` if present) rather than displaying misleading zeros or empty tables.
- **Publishing cadence:** `pages.yml` publishes on a daily
  schedule (`0 6 * * *`) for analytics refreshes (and on `dakota-release` dispatches).
- **Recent Milestones ledger of teamwork:** The Recent Milestones leaderboard celebrates
  collaborative milestones alongside individual standings:
  - Tracks contributors levelling up trust tiers (Contributor, Trusted, Merger, Advisor),
    crossing task landmarks (1, 10, 25, 50, 100, 250, 500 tasks shipped), and reaching
    project breadth thresholds (2, 3, 5, 7, 10 distinct repos) in the GNOME release cycle.
  - Hive tier promotions and landmark thresholds mirror `hivecommons/hive`
    `src/pkg/dashboard/me_profile.go` (`taskShippedMilestones`, `tierRankValue`).
  - Hive milestone events are diffed between runs and stored in `hive-history.json`
    via `update-hive-cache.yml` (labeled "detected <date>").
  - Season breadth unlocks are recomputed fresh per release into
    `history.season.breadthUnlocks` (dated by the commit landed time) to avoid
    cache pollution.
  - **First contributions are gold:** `extractSeasonFirstContributions` dates
    each login by their earliest in-window commit. Each season caches its raw
    candidates in `firstContributionCandidates`, then
    `assignFirstContributionOwners` resolves exactly one marker per login into
    the season holding the earliest commit — recomputed every run, so a season
    whose sources failed earlier reclaims the contributor on recovery without a
    duplicate in a newer season. The owned set lands in
    `history.season.firstContributions`; rendered through the same milestone
    emblem with `badge: { label: "FIRST", color: "var(--fx-gold)" }`, so the
    existing `--emblem-accent` styling makes the whole card gold. Each marker
    keeps the earliest commit's `commitUrl` (from `fetchSeasonCommits`) and the
    card links to that exact commit instead of the dossier, so a FIRST is
    verifiable in one click. Gold takes precedence over the local-model platinum
    treatment (the Local tag remains). Bump `SEASON_FIRST_CONTRIB_VERSION` when
    the derived shape changes so cached historical seasons refetch and gain the
    markers.
  - Render the **whole** season ledger, newest-first, and lead the
    `/leaderboards` page with it. Truncation happens in two places — a newest-N
    display slice and `mergeMilestonesLedger`'s persistence cap — and either one
    silently drops the oldest season weeks (including Week 1). The pipeline
    keeps every milestone (pass an unlimited cap) and the UI renders the
    combined `milestones` + `season.breadthUnlocks` + `season.firstContributions`
    list in full. Group week labels only from events that exist (empty weeks are
    intentionally not synthesized); test the >50-event case so Week 1 stays
    visible.
  - `/feeds/moments-of-triumph.xml` mirrors that same complete stream as RSS,
    including `season.firstContributions` (`TYPE_LABELS.first_contribution` =
    "First contribution"). `scripts/generate-leaderboard-feed.js` writes it
    before every build, and `/leaderboards` advertises it with a page-only
    `<link rel="alternate">` and the "Subscribe via RSS" pill under the
    description. Do not cap the feed: it is a stream readers subscribe to, not a
    preview.
  - A baseline run without prior diff state displays "Milestone ledger accumulating".

### GNOME release seasons on /leaderboards

- Read published major GNOME releases from
  [`release.gnome.org/atom.xml`](https://release.gnome.org/atom.xml), then read
  each official release notes `<h1>` heading for its nickname. GNOME 51 is
  **A Coruña** (published September 16, 2026 at 00:00 UTC), and backfilled
  seasons cover GNOME 43 (**Guadalajara**) through GNOME 50 (**Tokyo**) with no
  overlaps and no gaps. Do not infer a release from an OS or Fedora version,
  and never invent a nickname — if a GNOME release has no official nickname
  (e.g., GNOME 42), store `name: null` with an explicit `nicknameNote` and fall
  back to `Season of GNOME <version>`.
- Enforce a 6-month (`183`-day) cap per season (`MAX_SEASON_DURATION_MS` in
  `scripts/lib/gnome-season.js`). Every standard 26-week GNOME cycle (182 days)
  satisfies this cap; if any interval exceeds 6 months, split it at the nearest
  meaningful `ublue-os/bluefin` release and record `splitRule`.
- A season starts at the release timestamp (half-open `[start, end)` for
  completed seasons; `[start, now]` for the active current season). Count only
  default-branch **non-merge** commits (`parents.length <= 1`) whose committer
  timestamp lands within the season and whose GitHub author resolves to a login.
  GitHub's `/stats/contributors` excludes merge commits; including them here
  inflates the season relative to Month and Week. Keep `parents` when projecting
  the `/commits` response. The all-time `/contributors` count is a separate
  contract and never resets.
- Leave the active current season (`history.season`) untouched when backfilling.
  Backfilled prior seasons draw from the full tracked source set: all
  `projectbluefin/*` repositories (including archived `projectbluefin/bluefin`
  for historical coverage) plus read-only `ublue-os/bluefin` and
  `ublue-os/bluefin-lts`. Completed historical seasons are stored in
  `history.seasons` (ordered newest-to-oldest alongside `history.season`) and
  reused by `generatedAt` freshness unless `--force` is passed.
- Present all seasons as a newest-to-oldest tab strip (`SeasonTabStrip` +
  `src/components/factory/seasonTabs.ts`) with the current season selected and
  highlighted by default. Tab bars must wrap responsively (`flex-wrap: wrap`)
  rather than scrolling horizontally (`overflow-x: auto`), which introduces
  unwanted scrollbars across desktop and mobile viewports. When an upstream
  source fails during backfill, record `failedRepos` and `stateReason` (and
  `unavailable: true` with `totalCommits: null` if all sources fail) so missing
  data is never mistaken for zero commits, and render the explicit reason in the
  UI.
- Keep the last complete season if discovery or collection fails, with a
  visible `seasonError`. If no season has been collected, show unavailability,
  not zero. The tracked `static/data/hive-history.json` is only a seed; inspect
  `lastContributorFetch`, `season.updatedAt`, and `seasonsGeneratedAt` in the
  published JSON when auditing freshness.
- Use the actual light/dark Bluefin wordmark assets for the page heading: only
  the **f** has the brand-blue accent. On narrow layouts, keep “Leaderboards”
  horizontally aligned with the mark. Broken hosted contribution tiles do not
  belong above the standings.

The public Hive registry accepts anonymous requests. Do not forward GitHub
authorization to it.

### Contributor analytics: methodology, scoping, and data integrity

`/analytics` reads the tracked schema-2 snapshot generated by
`scripts/fetch-contributor-metrics.js`. The source is public GitHub resource
history, not a leaderboard, monthly report snapshots, or hosted Hive.

- **Count account unions, not events or per-repo sums.** The total is the union
  of stable GitHub account IDs across every discovered public repository. Include
  archived repositories and native activity in forks; exclude imported fork git
  history. Keep the identity records in the dataset so the total is auditable.
- **Recognize non-code work.** Issue authors, commenters, reviewers and discussion
  participants count alongside change authors. Documentation uses the same change
  pipeline as code; a repository name does not establish that every change is docs.
- **Use one source contract end to end.** Summary values, cumulative history,
  monthly participation, offline render fixtures, tables and chart options must
  come from the same schema. Do not synthesize missing fields, add a ratio fallback,
  or advertise a series with no producer.
- **Make identity limits visible.** Exclude canonical known-bot patterns and bot
  account types, not guessed employers or profile bios. An ordinary account may
  use AI. Deleted or unlinked identities are not invented people.
- **Account types alone miss legacy bots.** Some automated accounts appear as
  GitHub users. Add verified legacy logins to the shared exact-match bot filter,
  and test both the classification and its effect on contributor totals.
- **Require complete pagination.** Follow all repository, resource and nested
  comment/review/reply cursors. A failed page invalidates the refreshed snapshot
  and the last good history and `generatedAt` are kept. The analytics panels show
  those retained values with no unavailability notice, so on the page itself a
  stale snapshot is not distinguishable from a fresh one.
- **Do not sum overlapping participation.** Each contribution-type figure is a
  distinct-account count; one account may appear in several types. Monthly active
  counts are not cumulative growth. The cumulative curve uses first observed
  dates from full surviving public history, including pre-org repository history.
- **Verify the actual surface.** Check both themes and narrow layouts, a verified
  zero, missing data and too few points. `EChart` owns the accessible numbers table
  and accumulating state; component tests should exercise it, not a mocked echo.
- **Development flow & PR velocity:** `/analytics` includes a rolling 7-day
  development flow section derived from public merged PR history.
  - Merged PR count tracks completed collaboration in a trailing 168-hour UTC window.
  - Elapsed time (`mergedAt - createdAt`) measures open-to-merge duration (including draft time),
    reflecting maintainer responsiveness rather than developer productivity.
  - Known automated bots are excluded. Gaps are displayed as gaps (`null`), never coerced to zero.

### CountMe: first-party stream counts only

`/analytics` reads `https://countme.projectbluefin.io/v1/daily.json` at
runtime: one row per UTC day and image, `{day, image, n}`, where `image` is
`<image-name>/<image-flavor>:<stream>`. The rows come from
`projectbluefin-countme`: the `projectbluefin/common` client for bootc images
(common#1205), which pings at most once per day with the booted `stable` or
`testing` tag (else `unknown`), and Bluefin Server's own copy, which reports
`server/main:latest`. An empty card can mean no image ships that client yet;
see `cloudflare-workers.md` → _Diagnosing an empty countme panel_.
No machine ID is transmitted, so `n` estimates systems active that day rather
than counting distinct devices. Classic is the separate `ublue-os/bluefin`
counter from `ublue-os/countme`. Fedora's `totals.csv` and the tracked
`countme-history.json` are not sources for a Project Bluefin image count.

- The cards read **All Bluefins**, **Bluefin** (`dakota…`), **Bluefin Classic**,
  then **Bluefin Server** (`server…`). All use `CountPanel`; its visible
  current number comes from the plotted data.
- First-party cards use `familyDaily(rows, family)` and plot daily stream
  counts on a zero-anchored domain. Daily buckets include only completed UTC
  days; in-progress partial UTC days are omitted so partial readings never
  distort the chart. An unreported day is a null gap, not zero.
- `fetch-classic-countme-history.mjs` collects real revisions of the permitted
  Bluefin badge, never other upstream counters. `classicPopulation` supplies
  the same weekly-publication series to Classic and `sumBluefinHistories`.
- The top curve adds same-day family totals (`dakota`, plus `server` from its
  first reporting day onward) and Classic's latest reading published on or before
  that date. A missing family after it has started reporting or an explicit
  Classic gap leaves the total null. Never substitute a daily-only curve beneath
  a combined headline, backfill today's badge through the past, or add days into
  weekly users.
- Empty first-party cards show their generic countme reason; missing Classic
  history is visible rather than silently omitted from the sum.

Verify suspicious numbers against the read-only D1 `daily_pings` rows grouped
by `day` and `image`, then compare `/v1/daily.json`. Re-running a fetcher only
proves determinism. Never send a synthetic production ping to test a chart.

### Charts follow the site theme

ECharts paints to canvas, where `var(--fx-*)` in an option string does **not**
resolve. That fact was once used to justify a hardcoded dark palette, which
survived the light-mode switch and left axis labels near-white on white.
`getComputedStyle` resolves custom properties fine, so the palette is read from
the DOM at init instead:

`EChart.tsx` → `resolvePalette()` reads the `--fx-*` tokens off the mounted
element, `chartTheme.ts` → `fxEchartsTheme()` turns them into an ECharts theme
object, and `core.registerTheme()` + `core.init(el, "fx")` install it.

Rules:

- **`FX_CHART_THEME` carries no colours.** It is spread over every option, so
  anything coloured in it would override the registered theme in both modes.
  Colour belongs in the registered theme or in the panel's own series.
- **`categoryAxis` / `valueAxis` are theme keys, not option keys.** ECharts
  honours them only through `registerTheme`; putting them in an option object
  does nothing at all, silently.
- **The chart must live inside `.fxRoot`.** The tokens are scoped to that class,
  so a chart mounted outside it silently falls back to the dark literals in
  `FX_COLORS`. A standalone page imports `src/components/factory/tokens.css` and
  wraps its root — see `src/pages/leaderboards.tsx` and
  `src/components/analytics/CountmeAnalyticsCharts.tsx`.
- **A theme flip disposes and re-inits the instance.** `EChart` watches
  `data-theme` with a `MutationObserver`. The re-init is keyed on a **counter**,
  not a `ready` boolean: a dispose/re-init pair that lands in one React batch
  coalesces `false`→`true` into no state change, the `setOption` effect never
  re-runs, and the fresh canvas stays blank.
- **Register every component you use.** `EChart`'s `core.use([...])` list is the
  whole allowlist. A missing `TitleComponent` does not throw — the titles simply
  never paint. Add the component in the same change as the chart that needs it.
- **Turn the shared legend off when it is wrong.** A single-series heatmap gets
  a legend that lands on the axis labels, and a multi-grid chart that titles its
  own lanes gets the same five names repeated underneath. Both pass
  `legend: { show: false }`.
- **A heatmap needs the table pivot.** `toTableRows` detects
  `type: "heatmap"` and rebuilds the y-by-x grid from each cell's `text`. Without
  it the `<details>` table lists raw `[x, y, value]` triples and the screen
  reader is told less than the sighted reader.

**Check both themes before claiming a visual fix.** A dashboard that is only
ever opened in dark mode hides half its contrast bugs.

### Application catalog on `/factory/applications`

`scripts/fetch-firehose.js` (backed by `scripts/lib/firehose-catalog.js` and
`scripts/lib/firehose-source-overrides.json`, derived from Apache-2.0
`castrojo/bluefin-releases`) builds `static/data/firehose-apps.json` directly
from public upstream sources — `projectbluefin/common` Flatpak `preinstall.d`
and Brewfiles, Flathub API v2, Homebrew APIs and Bluefin/ublue-os taps,
GitHub/GitLab/Mozilla releases, and local SBOM attestations for the Bluefin OS
row. It does not read the external `castrojo.github.io/bluefin-releases` feed.

- `pages.yml` rebuilds the catalog on every `main` push and on its daily
  `0 6 * * *` schedule, caching the gitignored `.cache/firehose-apps.json`
  snapshot across runs (never cache the tracked seed `static/data/firehose-apps.json`).
- On a refresh failure — including widespread or systemic release-lookup
  failures (GitHub rate limits, missing `GITHUB_TOKEN`/`GH_TOKEN`, or multiple
  failing upstream endpoints) — keep the last good non-OS entries and their
  real `sourceGeneratedAt` timestamp (`keptFrom` + `stateReason`), surface the
  incomplete-refresh reason on `/factory/applications`, and never overwrite
  `.cache/firehose-apps.json` with a degraded copy. An isolated single-app
  lookup failure retains that app's release history without holding back the rest
  of the catalog. A GitHub 403 counts as a rate limit only when its headers or
  message say so; any other 403 is that one repository's own refusal.
- When a Flatpak release lookup fails, keep the saved release history. Use the
  Flathub version and date for the Applications table when the version is
  present and its release date is strictly newer than the saved date.
- For Homebrew packages, preserve the version Homebrew installs and only borrow
  a release date from a matching upstream release tag so monorepo or prerelease
  tags never overwrite the packaged version; resolve short formula aliases
  (`nvim` → `neovim`, `kubectl` → `kubernetes-cli`) via `FORMULA_ALIASES`.
- Freshness checks use `scripts/lib/seed-cache.js` (`generatedAt`), never file
  mtime, and never skip refetching a degraded or kept snapshot.

### Only tracked seeds may be imported

`import data from "@site/static/data/thing.json"` works only for the seeds
tracked in git. Everything else under `static/data/` is generated by
`npm run build` and absent from a fresh worktree, from `build:ci`, and from any
checkout that has not run the fetchers — a static import of one fails the whole
build instead of rendering a panel that explains itself.

Check before importing:

```bash
git ls-files static/data/ | grep thing.json
```

No match means fetch it at runtime from `/data/thing.json` and render
`Unavailable` with the reason on failure, the way `FactoryDataProvider` and
`CountmeAnalyticsCharts` do.

### GHCR image lists are derived from `execute-release.yml`

**The promoted image list is derived from each repository's `execute-release.yml`
promotion matrix — not from `common` → `docs/skills/image-registry.md`.** That
file is a convenient summary and omitted `dakota-gaming` and `dakota-nvidia-gaming`
entirely, so `FALLBACK_LANES` in `scripts/fetch-ghcr-packages.js` had been
written from the same incomplete summary.

Re-derive before editing `FALLBACK_LANES`:

```bash
for r in bluefin dakota; do
  gh api "repos/projectbluefin/$r/contents/.github/workflows/execute-release.yml" \
    --jq .content | base64 -d | grep -E '"image"'
done

# Cross-check against the registry, which answers anonymously:
tok=$(curl -s "https://ghcr.io/token?scope=repository:projectbluefin/dakota-gaming:pull" | jq -r .token)
curl -s -H "Authorization: Bearer $tok" https://ghcr.io/v2/projectbluefin/dakota-gaming/tags/list | jq '.tags'
```

**`FALLBACK_LANES` is not a nicety — in CI it is the only list.**
`github.token` is repository-scoped and cannot list an org's packages, so the
Packages API returns nothing and the fetcher falls back to those lanes every
time. `scripts/fetch-ghcr-packages.test.js` pins
`PROMOTED_IMAGES ⊆ FALLBACK_LANES`.

### Tests pin the copy

Panel tests assert on rendered titles and headings
(`scripts/*-panels.test.js`). When you change a chart `title`, section heading,
or `Unavailable` `what=` string, update the matching assertion in the same
change.

## Common Rationalizations

| Rationalization                                    | Reality                                                                           |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| "'Immutable distro' is what everyone calls it."    | The press kit bans it and the thing does not exist. Bluefin is a bootc image.     |
| "I need a grouping term, I'll coin one."           | Coined terms publish as fact. Use the press kit's vocabulary or none.             |
| "Re-ran the fetcher, no diff — the data is right." | That proves determinism, not arithmetic. Check an independent source.             |
| "The number looks off, I'll relabel the chart."    | Relabelling hid a 6× overcount. Investigate the arithmetic instead.               |
| "A hex is fine, it's just this one series."        | `factory-theming.test.js` fails the build, and it survives the next theme switch. |
| "Looks good in dark mode."                         | Half the contrast bugs only appear in light. Check both.                          |
| "An empty panel is harmless."                      | It reads as a real gap in the data. Remove the section instead.                   |

## Red Flags

- The words "immutable distribution", "immutable desktop", or any invented
  grouping term in panel copy.
- A hex colour literal in a chart option anywhere under `src/components/factory/`.
- `categoryAxis` or `valueAxis` set inside an option object rather than applied
  by `applyAxisTheme()`.
- A lane in `FALLBACK_LANES` for an image the `projectbluefin` org does not own.
- An unclassified count attributed to `:stable` or `:testing`, or a
  Fedora-derived number labeled as a Project Bluefin image.
- A panel that renders nothing rather than saying it is unavailable and why.
- A changed chart title with no matching update in `scripts/*-panels.test.js`.

## Verification

- [ ] `node --test scripts/factory-theming.test.js scripts/tests-panels.test.js`
      passes.
- [ ] Panel copy matches [`/press-kit`](/press-kit) vocabulary.
- [ ] Per-stream daily counts agree with the D1 `daily_pings` rows for that
      image family.
- [ ] The dashboard was opened in **both** light and dark mode.
- [ ] Every unavailable panel states a reason —
      `scripts/panel-unavailability.test.js` passes.
- [ ] No new empty sections.
- [ ] `node --test scripts/gnome-season.test.js scripts/leaderboards-standalone.test.js`
      passes; GNOME release rollover resets seasonal counts but leaves all-time
      totals intact.
- [ ] `/leaderboards` is readable at desktop and 390px in both themes; the
      wordmark and heading remain on one line with no horizontal overflow.
- [ ] Each `/leaderboards` First Contribution card links to its exact GitHub
      commit, stays gold for local contributors, and the RSS item uses the same URL.

## Sources

- [`/press-kit`](/press-kit) — brand vocabulary for panel copy.
- `workers/countme-proxy/ping.mjs`,
  `src/components/analytics/firstPartyCountme.ts`, and
  `scripts/lib/countme-sources.mjs` — first-party counting contract.
- [`ublue-os/countme`](https://github.com/ublue-os/countme) — upstream source
  only for separately labeled Bluefin Classic.
- `scripts/fetch-ghcr-packages.js` — image publication, not countme adoption.
- `scripts/fetch-homebrew-tap-downloads.js` and
  `src/components/analytics/HomebrewTapDownloadsCharts.tsx` — `projectbluefin/homebrew-tap`
  rolling 30d/90d/365d Homebrew analytics and upstream GitHub release archive
  download counts for `/analytics`.
- `src/components/factory/chartTheme.ts`,
  `src/components/factory/useFactoryTheme.ts` — theme-token plumbing.
- [GNOME release Atom feed](https://release.gnome.org/atom.xml) and
  [GNOME 51 release notes](https://release.gnome.org/51/) — canonical release
  version, published UTC boundary, and nickname.
- Apache ECharts official handbook `/apache/echarts-handbook` — category/value
  line-axis configuration used through the local `EChart` wrapper.
- [`adr/0004-countme-counting-method.md`](https://github.com/projectbluefin/documentation/blob/main/adr/0004-countme-counting-method.md)
  — why a hit is not a device and `sys_age = -1` is excluded.
