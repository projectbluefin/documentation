---
name: shipping-and-verifying
version: "1.3"
last_updated: "2026-11-30"
id: shipping-and-verifying
one_line_purpose: Land changes on main and verify live deployment on docs site.
entry_point: docs/skills/shipping-and-verifying.md
category: ci-ops
status: active
tags: [shipping, deployment, merge-queue, verification]
description: >-
  Land a change on main and prove it reached docs.projectbluefin.io. Use when a
  pull request cannot enter the merge queue, when merging stacked pull requests,
  or when verifying a live change across cache boundaries.
metadata:
  type: procedure
---

# Shipping and verifying

Merging is shipping: `.github/workflows/pages.yml` publishes on every push to
`main`. Two things in this repository reliably waste a session — a pull request
that cannot merge for a reason the error never states, and a "verified live"
check that silently proves nothing.

## When to Use

- A pull request shows `mergeStateStatus: BLOCKED` with every check green.
- Two pull requests are stacked and both need to land.
- You need to confirm a change is live, not merely merged.
- You touched `feedOptions`, the footer's "RSS Feeds" column, or
  `/feeds/moments-of-triumph.xml`, or you need to audit published feeds.

## When NOT to Use

- Deciding _what_ to change. This skill covers landing and proving it.

### Setting up a linked worktree for local validation

A freshly created git worktree lacks gitignored data and feeds. Running
`just check` or `npm run build:ci` directly in an unpopulated worktree fails
with missing JSON module imports (e.g. `playlist-metadata.json`, `file-contributors.json`,
or feeds under `@site/static/feeds/`).

Before running `just check` or `npm run build:ci` in a new worktree:

```bash
# 1. Install dependencies
npm install --legacy-peer-deps

# 2. Seed gitignored data and feed caches from the primary checkout
mkdir -p static/data static/feeds
cp -n ../../static/data/*.json static/data/ 2>/dev/null || true
cp -r ../../static/feeds/* static/feeds/ 2>/dev/null || true
```

## Core Process

### Identifying branch rules and merge blockers

`gh pr merge` reports `The merge strategy for main is set by the merge
queue`. That message is about strategy, not about the blocker.

Read the effective ruleset directly:

```bash
gh api repos/projectbluefin/documentation/rules/branches/main \
  -q '.[] | {type, params: .parameters}'
```

Currently, `main` enforces `deletion`, `non_fast_forward`, and `merge_queue`
rules. There is no `pull_request` rule and no classic branch protection
requiring reviews on `main`, so review thresholds (such as two-reviewer
requirements) are governance policies maintained by reviewers and maintainers,
not machine gates.

### Held workflow runs (`action_required`) on bot and fork PRs

Pull requests opened by automated bots (e.g. `github-actions[bot]`) or external
forks often trigger workflow runs that pause at `action_required` pending approval:

- `gh pr checks <n>` may report `no checks reported on the '<branch>' branch`
  or display an empty rollup, and `mergeStateStatus` reads `UNSTABLE`.
- Query all held runs across the repository:
  ```bash
  gh run list --repo projectbluefin/documentation --status action_required
  ```
- Maintainers approve a held run to release it (the API equivalent of the
  **Approve and run workflows** button on the pull request). `gh run rerun`
  targets runs that already executed and is not the approval path:
  ```bash
  gh api -X POST repos/projectbluefin/documentation/actions/runs/<run-id>/approve
  ```
  Once approved, the run transitions to `queued` / `in_progress` and status
  checks populate as expected.

### Stacked pull requests: merge, do not squash

When the second branch is built on the first, its branch literally contains the
first branch's commit. Squash-merging the base creates a _new_ commit with the
same content, so the follow-up lands a duplicate. Use `--merge` for both, so the
original commit enters `main`'s history once and the follow-up reduces to just
its own work.

Merge the base first, then wait — GitHub reports `mergeable: UNKNOWN` for a few
seconds afterwards while it recomputes, and acting on `UNKNOWN` is guesswork.

### Verifying that a change is actually live

Fetching the page and grepping for your text is **not** a verification. It
produces false negatives that look exactly like success.

- `docs.projectbluefin.io/factory` (no trailing slash) returns a **301**, so a
  `curl` without `-L` greps an nginx redirect stub and finds nothing.
- Everything under `/factory` is client-rendered. Panel copy lives in a
  lazy-loaded, content-hashed chunk that appears in **neither** the page HTML
  nor `main.<hash>.js`. The page HTML references only the stylesheet and the
  entry bundle; chunk names are assembled at runtime.

Grepping either one returns zero hits whether your change shipped or not.

The reliable check is to build the deployed commit locally, learn the real chunk
name, then fetch that chunk from production:

```bash
git fetch origin && git checkout main && git reset --hard origin/main
npm run build:ci                       # ~5 min; build without refetching data

cd build
f=$(grep -rl "<a string only your change introduces>" assets/js/ | head -1)
curl -sL -o /tmp/c.js "https://docs.projectbluefin.io/assets/js/$(basename "$f")"
grep -c "<new string>" /tmp/c.js       # expect ≥ 1
grep -c "<old string>" /tmp/c.js       # expect 0
```

Assert on **both** directions. A hit on the new string alone does not prove the
old copy is gone, and the old string is what a reader complains about.

Two supporting habits:

- Search for a string the change **introduces**, not one it removes — you need a
  positive anchor to locate the chunk at all.
- The CDN serves the previous copy briefly, so add `?cb=$RANDOM` to page
  requests. Hashed asset paths change per build and need no cache-buster.
- For a dark-mode screenshot, load the page with `?docusaurus-theme=dark`.
  Setting `data-theme` by hand leaves the Prism code theme light, so code
  blocks look broken when they aren't. Probe the DOM by matching CSS-module
  classes with a substring (`[class*="pill_"]`), because build-time names
  are hashed.

### Auditing every published feed

A feed can be published and still be broken: wrong content type, invalid XML,
or item links that 404. Audit the whole inventory, not one URL.

The changelog feeds use a full release archive with a recent-release fallback.
When checking outage behavior, test a parsed `unavailable: true` archive as well
as missing or malformed files: valid JSON can still contain no usable releases.

| Feed                                          | Written by                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------- |
| `/blog/rss.xml`, `/blog/atom.xml`             | Docusaurus blog `feedOptions` in `docusaurus.config.ts`                             |
| `/feeds/moments-of-triumph.xml`               | `scripts/generate-leaderboard-feed.js` at build time; advertised on `/leaderboards` |
| `projectbluefin/dakota/releases.atom`         | footer "RSS Feeds" column, "Releases Feed"                                          |
| `projectbluefin/discussions/discussions.atom` | footer "RSS Feeds" column, "Discussions Feed"                                       |
| `ublue-os/bluefin/releases.atom`              | consumed by `scripts/fetch-feeds.js`                                                |
| `release.gnome.org/atom.xml`                  | consumed for GNOME release seasons on `/leaderboards`                               |

For each feed assert HTTP 200, an XML content type, `xmllint --noout` clean, and
every **unique** item URL resolving with 2xx. Collapse duplicates first — blog
RSS and Atom repeat the same posts, and one Moments link appears once per
milestone — then check the whole set. Sampling a few links proves nothing.

```bash
for u in https://docs.projectbluefin.io/blog/rss.xml \
         https://docs.projectbluefin.io/blog/atom.xml \
         https://docs.projectbluefin.io/feeds/moments-of-triumph.xml \
         https://github.com/projectbluefin/dakota/releases.atom \
         https://github.com/projectbluefin/discussions/discussions.atom; do
  printf '%-62s ' "$u"
  curl -sS -o /tmp/feed.xml -w '%{http_code} %{content_type}\n' -L --max-time 25 "$u"
  xmllint --noout /tmp/feed.xml || echo "INVALID $u"
done
```

Two 404s are correct, not regressions:

- `/reports/rss.xml` — the `reports` blog plugin was removed; `docs/reports.md`
  points readers at `/blog/rss.xml`.
- `blog.projectbluefin.io/rss.xml` and `changelogs.projectbluefin.io/rss.xml` —
  those hosts are 301s to `/blog` and `/changelogs`; the feed lives at
  `docs.projectbluefin.io/blog/rss.xml`.

`scripts/fetch-feeds.js` also writes `/feeds/bluefin-releases.json` and
`/feeds/dakota-releases.json`. Those are product-page data, not subscribable
feeds; do not list them as RSS.

### Do not mistake a passing build for a deploy

`Deploy to GitHub Pages` reports `skipping` on pull requests; it only runs on
`main`. A green check on a pull request means the site _built_, not that it
published. After merging, watch the real run:

```bash
gh run list --repo projectbluefin/documentation --branch main --limit 2
gh run view <id> --repo projectbluefin/documentation \
  -q '{s: .status, c: .conclusion}'
```

`gh run watch --compact` streams build warnings and can exit without printing a
conclusion. Confirm with `gh run view` rather than trusting the tail of a watch.

The deploy job retries `actions/deploy-pages` once, a minute after a failure.
The Pages backend sometimes stalls in `syncing_files` until the action's fixed
10-minute cap aborts it, or rejects a deployment while the previous one is
still settling; both clear on a second attempt. A first-attempt failure with a
green job is that retry working. A job that fails after the retry is a real
outage: read `--log-failed` before re-running it.

### Cleanup

The merge deletes the remote branch automatically, so `git push origin --delete`
afterwards fails with `remote ref does not exist`. That error is expected and
means the cleanup already happened; only the local branch remains:

```bash
git branch -D <branch>
```

## Common Rationalizations

| Rationalization                             | Reality                                                                                                                      |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| "All checks are green, so it will merge."   | `BLOCKED` with green checks is a ruleset problem. Read the ruleset.                                                          |
| "The build passed, so the change is live."  | `Deploy to GitHub Pages` skips on pull requests. It only publishes from `main`.                                              |
| "I loaded the page and saw it."             | The CDN serves the old copy. Request it cache-busted.                                                                        |
| "`gh run watch` finished, so it succeeded." | Watch can exit without a conclusion. Confirm with `gh run view`.                                                             |
| "The feed URL returns 200, so it works."    | A feed can 200 and still be invalid XML or link to dead items. Check the content type, `xmllint`, and every unique item URL. |
| "I'll squash the stack into one merge."     | Stacked pull requests merge, not squash — squashing orphans the child.                                                       |
| "`--delete-branch` will tidy it up."        | The queue rejects it. Delete the local branch after the merge lands.                                                         |

## Red Flags

- Reporting a change as shipped without a cache-busted request against
  `docs.projectbluefin.io`.
- Concluding a run succeeded from `gh run watch` output alone.
- Retrying `gh pr merge` repeatedly instead of reading the ruleset once.
- Treating a green pull-request check as a deploy.
- Passing `--delete-branch` while the merge queue is enabled.

## Verification

- [ ] The pull request actually entered the queue and the queue landed it.
- [ ] `gh run list --branch main` shows the `Deploy to GitHub Pages` run for
      that commit with `conclusion: success`.
- [ ] The live URL was fetched with a cache buster and returned the new content:

  ```bash
  curl -s "https://docs.projectbluefin.io/<path>?cb=$RANDOM" | grep "<marker>"
  ```

- [ ] The local branch is deleted; the remote one was removed by the merge.

## Sources

- `.github/workflows/pages.yml` — deploys on every push to `main` and on
  `repository_dispatch` (types: `[dakota-release]`); skips deploy on pull requests.
- `projectbluefin/dakota:.github/workflows/execute-release.yml` — dispatches
  `dakota-release` via Mergeraptor App token (`contents: write`) on stable promotion.
- `gh api repos/projectbluefin/documentation/rules/branches/main` — the
  ruleset; merge queue requires PRs to land through the queue rather than direct pushes.
- [`AGENTS.md`](https://github.com/projectbluefin/documentation/blob/main/AGENTS.md)
  → _Git, branches, and shipping_ — merge queue and branch protection rules.
