---
name: ci-workflows
version: "1.3"
last_updated: "2027-01-01"
id: ci-workflows
one_line_purpose: Edit GitHub Actions workflows without breaking caches, gates, or data.
entry_point: docs/skills/ci-workflows.md
category: ci-ops
status: active
tags: [ci, github-actions, cache, performance]
description: >-
  Use when editing anything under .github/workflows/ — adding a step, a cache,
  a job, or a concurrency group — or when a pages.yml build is slow.
metadata:
  type: procedure
  context7-sources:
    - /actions/checkout
---

# CI workflows

`pages.yml` runs `data` (fetch once, upload `site-data`) → a `build` matrix
(`en` plus translated shards of up to 4, from `build-site.mjs --matrix`) →
`assemble` (merge parts, check every locale, upload the Pages artifact on
main) → `deploy`, with `verify` (tests, lint) beside them. The cron
`update-*-cache.yml` workflows feed it data through the Actions cache. Most CI
mistakes here are silent: a cache that clobbers committed data, a gate that
stops firing, or a cache entry that carries corrupt build state.

## When to Use

- Adding or changing an `actions/cache` step, a job, or a `concurrency` block.
- Moving a check between jobs or workflows.
- Diagnosing a slow `pages.yml` run.

## When NOT to Use

- Writing a fetch script — see [`github-api-client.md`](github-api-client.md).
- Landing or verifying a deploy — see
  [`shipping-and-verifying.md`](shipping-and-verifying.md).

## Core Process

1. **Measure before changing anything.** Get per-step timings from a real run:
   `gh api repos/projectbluefin/documentation/actions/runs/<id>/jobs --jq '.jobs[] | .steps[] | "\(.name) \(.completed_at) \(.started_at)"'`.
   For `Fetch data`, split per script with `gh run view <id> --log` and each
   script's "wrote"/"saved" line. Local fetch timings are only comparable when
   `static/data/github-profiles.json` is warm; CI restores it from its own
   cache, so a cold local run measures a 250-profile refetch CI never does.

   Build time grows with live locales: one Docusaurus process builds them in
   sequence, and one 4-vCPU runner is CPU-bound (parallel builds on it saved
   only ~24% at 14 locales). Spread locales over runners instead; keep each
   shard's artifact small (translated builds drop `static/`), and check the
   shard out sparse for the same reason: the trees that only ever appear as
   article media — `static/img/user-attachments`, `static/img/blog`,
   `static/img/artwork` — are skipped by URL and never bundled, so excluding
   them drops 32 MiB per shard (`sparse-checkout` also implies
   `--filter=blob:none`, so their blobs are never fetched). The handful of
   images the bundler _does_ resolve (`url("/img/…")` in CSS modules, under
   `static/img/characters` and `static/img/portal`) must stay checked out.

   History is deliberately shallow. `future.faster` enables gitEagerVcs, which
   dates every file with one `git log --format=t:%ct,a:%an --name-status`, so a
   shallow checkout dates them all HEAD's — but nothing on today's `main`
   renders a git date: no plugin sets `showLastUpdateTime`, blog dates come from
   filenames, and a main-tip build carries zero `lastUpdatedAt` pages.
   `fetch-depth: 0` spent ~117 MiB per run on that headroom (all 71 branches and
   the tags, again in each of the six parts). When a date surface returns, add
   the ancestry fetch after the checkout:

   ```yaml
   - name: Fetch the built commit's history
     run: git fetch --no-tags --unshallow origin "$(git rev-parse HEAD)"
   ```

   That names the commit the build checked out, so it is right for a push, a PR
   head, or a merge-queue ref, and it inherits a sparse checkout's blob filter
   (commits and trees only). Verified byte-identical to a full-history clone's
   `git log` output; a shallow shard build is byte-identical to a full-history
   one, dates and all, which is what makes dropping it safe.

   Anything a job uploads for another must be named by `needs`: `deploy` needs
   `assemble`, not `build`, or it races the artifact. `upload-artifact` skips
   dotfiles by default — `build/.nojekyll` needs `include-hidden-files`. Matrix
   jobs sharing one job-level `concurrency` group cancel each other; include
   `matrix.part` in the group.

2. **Cache only gitignored fetcher output.** Run `git ls-files static/data`
   before adding a path to "Restore GitHub data cache". A tracked seed in that
   list is restored after checkout and replaces freshly committed data with a
   stale entry — and the cache re-saves the stale copy.
   For rolling histories, restore a separate gitignored cache file, merge it
   with the tracked seed, and save it from a scheduled default-branch job.
   Actions caches can expire or be evicted, so they are not permanent archives.
   For generated images, include every output dependency in the cache key,
   including `package-lock.json` when installed renderer versions affect the
   pixels. Test the content-hash function with changed version values instead
   of checking its source text.

3. **`node_modules`: split restore and save, and save before the build.**
   `future.faster` turns on rspack's persistent cache, which writes
   `node_modules/.cache/rspack` during `docusaurus build` (~1 GB, and known to
   corrupt — see `just clear`). A combined `actions/cache` saves in its post
   step, after the build, and archives that state. Use `actions/cache/restore`,
   `npm ci` on miss, then `actions/cache/save` immediately after install.

4. **No `restore-keys` on `node_modules`.** A partial hit still runs `npm ci`,
   which deletes `node_modules` first; the restore is pure download cost.

5. **Don't save from PRs or the merge queue.** Their saves land in scopes no
   other run can read (PR merge ref, `gh-readonly-queue/*`). PRs already read
   main's entries. Gate saves on `github.event_name` and let main populate.

6. **Keep gates out of workflow-level `cancel-in-progress`.** A workflow-level
   cancel kills every job in the run, so a test job there gives superseded main
   pushes no result. Put `concurrency` on the jobs that should be latest-wins
   (`build`, `deploy`), and none on the gate (`verify`).

7. **Install only what a job runs.** Cron workflows whose scripts use only Node
   builtins skip `npm ci`. Prove it before removing the install: run the exact
   command from a `git archive` copy with no `node_modules` and check for
   `MODULE_NOT_FOUND`.

8. **Containers are not a speedup here.** Jobs run on the bare
   `ubuntu-latest` VM, with no image to pull. A `container:` adds a pull on
   every run, and the org's fsdk-containers images are distroless: even
   `review-runtime` (Node 24) has no `sh` or `npm`, so it cannot host `run:`
   steps.

9. **Exercise alert shell steps offline and keep watched workflows in sync.**
   Run the checked-in shell with a strict `gh` stub on `PATH` and a temporary
   `GITHUB_OUTPUT`. Reject unknown flags and require an explicit GET method for
   requests using `-f` query fields; otherwise the CLI defaults to POST. Include
   paginated newer eligible runs, PR/merge-queue-only results, and no newer run.
   Verify both the output and continuation into alert handling without
   cancelling a live deployment. Whenever you add, rename, or remove a scheduled
   or production-deploy workflow, update `on.workflow_run.workflows` in
   `.github/workflows/ci-alert.yml` in the same PR —
   `node --test scripts/ci-alert.test.js` checks that every scheduled workflow
   is watched and no removed workflow name remains.

10. **Match automated PR metadata to the dataset's availability state.**
    Scheduled data-refresh workflows that still open or update a PR on failure
    (to publish `unavailable: true`) must not hardcode a "refresh" commit
    message, PR title, or PR body. Read `.unavailable` from the generated JSON
    (failing closed when it is not strictly `false`), choose distinct commit/PR
    copy for unavailable runs, and run `gh pr edit` when an open PR already
    exists on the branch so its title and body stay accurate if status flips
    between runs.

11. **Align cron cadences and cache pins.** Cron cache workflows use
    `actions/cache/*@v6` (`55cc8345863c7cc4c66a329aec7e433d2d1c52a9`). `pages.yml`
    runs daily (`0 6 * * *`) for analytics refreshes alongside
    `dakota-release` dispatches; keep `update-hive-cache.yml` and
    `update-ghcr-packages-cache.yml` on `30 */6 * * *` and
    `update-contributor-metrics.yml` weekly on Sundays (`0 2 * * 0`).

12. **Prune `node-modules-*` and never pair `cache: npm` with `node_modules` caching.**
    When `pages.yml` saves a new `node-modules-<os>-<hash>` entry on `main`, a
    separate main-only job deletes older `node-modules-<os>-*` entries so stale lockfile caches do not
    consume the 10 GB repo limit. Never set `cache: npm` on `actions/setup-node`
    in a workflow that already caches `node_modules` — `~/.npm` is unused on a
    cache hit and duplicates ~300 MB per lockfile hash.

13. **Keep `Build en` and PRs fast.** `pages.yml` caches the monthly social
    preview card (`social-card-YYYY-MM-*`) so `libjxl-tools`/`webp` install and
    card generation only run once per month, runs `npm run typecheck` in
    parallel with `npm run build:ci -- --part en`, and scopes
    `@easyops-cn/docusaurus-search-local` `language` to `["en"]` (or
    `["en", SEARCH_LANGUAGES[locale]]` per translated process). Non-i18n PRs
    (`pull_request` not touching `i18n/**`, `docusaurus.config.ts`,
    `scripts/build-site.mjs`, or `scripts/lib/translated-locales.mjs`) build
    English only; `merge_group` and `main` always build every locale.

14. **Post-build PDF generation (`pdf.yml`).** `pdf.yml` builds the English
    site (`npm run build:ci -- --part en`) and runs `scripts/generate-pdf.mjs`
    (`puppeteer-core` + `pdf-lib`, open-source) against `./build` and
    `.docusaurus` sidebar metadata, producing `pdf/bluefin.pdf` with a cover
    page, clickable TOC jump links, and 2-level PDF outline bookmarks. Keep
    dependency installation and site generation in the read-only job. Pass the
    PDF as data to the job that can write releases, and keep that job free of
    package commands, build caches, and source checkout. Keep concurrency at
    the workflow level so scheduled and manual runs serialize version selection
    and release creation.

15. **Incremental SBOM refresh on release dispatches (`pages.yml`).** `pages.yml`
    restores `github-data-sbom-v2-*` first, then installs `cosign` and `oras`
    and runs `node scripts/fetch-github-sbom.js` on cache miss,
    `repository_dispatch` (`dakota-release`, `server-release`), or
    `workflow_dispatch` with `refresh_sbom: true`. On `main` (never
    `pull_request` or `merge_group`),
    it validates that `static/data/sbom-attestations.json` is non-empty and not
    `unavailable` before saving `github-data-sbom-v2-${{ github.run_id }}`, so
    subsequent builds keep the fresh SBOMs (`update-sbom-cache.yml` has no
    cron schedule and is manual-only).
    Both workflows set `cosign-release` so the installer's default does not
    decide the cosign version. `verifyAttestation` in `scripts/lib/sbom/api.js`
    checks signature-only images with `--new-bundle-format=false` first, then
    without it, using the same identity or key both times.
    In `data`, `pages.yml` sparse-checkouts `projectbluefin/server` (`docs/`),
    runs `scripts/fetch-server-docs.mjs` once into `docs/server/`, and uploads
    it as the `server-docs` artifact so build shards set
    `SKIP_FETCH_SERVER_DOCS=1`.

16. **Check dependency overrides against the installed tree.** After
    `npm ci`, run `npm ls <package> --all` to check which version each parent
    uses. An override can remove a nested lockfile entry when npm reuses a
    top-level copy. On a fresh checkout, run `npm run fetch-data` before
    typechecking, as in `pages.yml`. The site imports generated JSON from
    `static/data/` even when the change only affects preview tools.

17. **Pass the workflow safety check (`audit-actions.yml`).** The
    `Audit GitHub Actions` job runs zizmor on pull requests that change
    `.github/`, and on every merge queue entry. It fails on findings of at least
    medium severity and medium confidence, such as:
    - an app token with no `permission-*` inputs (`github-app`);
    - `secrets: inherit` (`secrets-inherit`);
    - an expression such as `${{ matrix.part }}` pasted into `run:`
      (`template-injection`; pass it through `env:` instead).

    Fix the finding where you can. To accept one on purpose, put the rule name
    in a comment on a line zizmor underlines, with the reason in a comment above:

    ```yaml
    # Reason: why this is safe here.
    secrets: inherit # zizmor: ignore[secrets-inherit]
    ```

    The check is not required. Before a maintainer makes it required, remove the
    `paths` filter under `pull_request`, or pull requests that leave `.github/`
    alone wait forever for a result. Keep the `merge_group` trigger, or the merge
    queue waits the same way.

## Common Rationalizations

- _"Caching all of `node_modules` is simpler."_ It archives rspack state that
  the Justfile documents as crash-prone. Save before the build.
- _"The seed and the cache hold the same file, so restoring it is harmless."_
  The cache entry is write-once per key; the seed moves on every commit.
- _"Tests in `pages.yml` block deploy, so that's the safer home."_ Only if the
  workflow-level cancel can't delete their result — see step 6.

## Red Flags

- A `static/data/*.json` path in a cache that `git ls-files` lists.
- `path: node_modules` on a combined `actions/cache` in a job that builds.
- `restore-keys` beside a `cache-hit`-gated `npm ci`.
- A `concurrency` block with `cancel-in-progress: true` at workflow level in a
  workflow that also runs a gate.
- Hardcoded "refresh" commit/PR copy in a workflow that commits `unavailable: true`
  markers on failed scans, or skipping `gh pr edit` when reusing an open branch.

## Verification

- `npx --yes @action-validator/cli@0.6.0 .github/workflows/<file>.yml`.
- The `Audit GitHub Actions` check on the pull request, after editing anything
  under `.github/` (step 17).
- `node --test scripts/pages-sbom-refresh.test.js` checks the `pages.yml`
  `dakota-release` SBOM refresh and cache-save gates.
- `node --test scripts/pages-cache-prune.test.js` checks that the
  `pages.yml` cache-prune job runs only on `main`, keeps `actions: write` out
  of the `data` job, and starts with the same Harden Runner step as `data`.
  After merging `main`, copy the full step from `data` if its pinned SHA changed.
- `node --test scripts/pdf-workflow.test.js` checks that the PDF release job
  has no package commands, checkout, Node setup, or cache actions.
- The first `pages.yml` run after merge: compare step timings with the
  pre-change run, and confirm "Restore node_modules" hits on the second run.

## Sources

- `gh api --help` — query fields select POST unless `--method GET` is explicit.
- `scripts/ci-alert.test.js` — offline execution of cancellation and alert steps.
- `.github/workflows/update-contributor-metrics.yml` and
  `scripts/fetch-contributor-metrics.test.js` — availability-aware PR titles,
  existing-PR edits, and offline shell-step verification.
- `.github/workflows/pages.yml` — build/verify/deploy split, cache layout.
- `Justfile` — `clear` / `dev-safe` document rspack cache corruption.
- actions/cache README — branch scoping, 10 GB LRU, restore/save split.
- `actions/checkout` at the pinned commit, `src/git-source-provider.ts` — a
  sparse checkout sets `filter: blob:none` for you, and `fetch-tags` is only
  read on the `fetch-depth > 0` branch (library id `/actions/checkout`).
