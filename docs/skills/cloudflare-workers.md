---
name: cloudflare-workers
version: "1.4"
last_updated: "2026-12-07"
id: cloudflare-workers
one_line_purpose: Build and ship a Cloudflare Worker on a projectbluefin.io subdomain.
entry_point: docs/skills/cloudflare-workers.md
category: ci-ops
status: active
tags: [cloudflare, workers, wrangler, kv, mcp, subdomain]
description: >-
  Conventions and hard-won failure modes for the Workers this repository ships
  on projectbluefin.io subdomains. Use when adding, changing, or debugging a
  Worker, a wrangler config, or a Workers KV binding.
metadata:
  type: procedure
  context7-sources:
    - /websites/developers_cloudflare_agents
    - /cloudflare/agents
    - /cloudflare/wrangler-action
---

# Cloudflare Workers

This repository is the org's home for Cloudflare Workers. Two ship from here
today: `workers/countme-proxy` (`countme.projectbluefin.io`) and
`workers/iso-downloads` (`projectbluefin.dev/*`). (`mcp.projectbluefin.io` now
lives in `projectbluefin/knowledge-mcp`.)

The ISO counter classifies by object name: only unified `bluefin-*` ISOs are
counted, under the single `bluefin` track. Classic and LTS ISOs are excluded.
`/iso-downloads.json` is schema v2 and reports only daily `total` values — the
retired per-track fields are gone, and legacy rows are summed into the Bluefin
total. `/iso-downloads.json` returns all D1 days including the live UTC day,
while `scripts/fetch-iso-downloads.js` and
`src/components/analytics/IsoDownloadsCharts.tsx` filter to completed UTC days
(`date < today`) so builds at any hour never plot a partial-day drop. Changing
that rule means updating `classifyIsoTrack`, `classifyIsoKey`, and both test
files together.

## Layout convention

One directory per Worker under `workers/`, one `wrangler.<name>.toml` at the
repository root, one `deploy-<name>.yml` workflow. Follow the existing pair
rather than inventing a layout.

Deploy workflows can watch both the Worker directory and its root Wrangler
config. Changing the config alone can trigger a production deploy, so when a
task must leave a Worker untouched, protect both paths and check the matching
workflow's `paths` filter.

Deploy workflows pin every action by SHA, run `npm ci` first, and deploy with
`npm exec --no -- wrangler deploy --config wrangler.<name>.toml`, using
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. `npm exec --no` runs the
wrangler already installed from `package-lock.json` and fails if it is absent,
so the deploy uses the same version Renovate and `npm audit` track; never pin a
separate `wrangler@<version>` in a `run:` line, because Renovate cannot see it
and it drifts behind the security bumps in `package.json`. Check both secrets in the
first step and fail with the missing names (see `Check Cloudflare credentials`
in `deploy-countme-worker.yml`): an empty token otherwise surfaces only deep in
wrangler's output, which hid a broken deploy for weeks (projectbluefin/common#1091).

Route a subdomain the way the existing Workers do — this is a DNS-shaped
problem, so solve it in the route table, not with a redirect Worker:

```toml
workers_dev = false
routes = [{ pattern = "<sub>.projectbluefin.io/*", zone_name = "projectbluefin.io" }]
```

For vanity cross-domain redirects (such as `hive.projectbluefin.io/*` to
the hosted Hive instance on `*.hive.hivecommons.dev`), lightweight module
workers (e.g. `hive-redirect`) handle path and search query forwarding via 301
redirects.

## Failure modes that cost real time

**Every named export is treated as an entrypoint.** A stray constant export
kills startup with a message that names the constant, not the cause:

```
Uncaught TypeError: Incorrect type for map entry 'INDEX_KEY':
the provided value is not of type 'function or ExportedHandler'.
```

Export only the default handler (and genuine Durable Object classes). Keep
constants module-local, or export pure helper logic from a separate module
(e.g. `routes.mjs`) so unit tests can exercise them offline without leaking
named exports on the Worker entrypoint.

**`main` resolves relative to the config file, not the working directory.** An
override config written to `/tmp` cannot use a repo-relative `main`. Use an
absolute path in throwaway configs.

**The free plan's 10 ms CPU cap is per invocation, and it binds.** Anything
that parses a large payload will not fit. Do the expensive work in GitHub
Actions and have the Worker read the finished artifact from KV. Then cache the
parsed value in module scope — isolates survive between requests, so a warm
request does no parsing at all:

```js
let cache = { at: 0, value: null };
async function load(env) {
  if (cache.value && Date.now() - cache.at < TTL_MS) return cache.value;
  cache = { at: Date.now(), value: await env.KB.get(KEY, "json") };
  return cache.value;
}
```

**Keep a Worker's dependencies out of the Docusaurus root.** Give the Worker
its own `package.json`, `package-lock.json`, and nested `.gitignore`, and
install with `working-directory:` in CI. The root `.gitignore` entry is
`/node_modules` — anchored — so a nested `node_modules` is **not** ignored
unless the Worker directory ships its own `.gitignore`.

**Check peer ranges before writing a version.** `agents@0.22` requires
`zod@^4`; pinning `zod@^3` fails `ERESOLVE`. Resolve the real versions rather
than reaching for `--legacy-peer-deps`.

**The stateless MCP handler expects an SDK v2 server.** `createMcpHandler`
from `agents/mcp/server` takes an SDK v2 `McpServer` from
`@modelcontextprotocol/server`; a v1 `McpServer` from
`@modelcontextprotocol/sdk/server/mcp.js` passes envelope validation but
crashes `server/discover` with `-32603 Internal server error`. Modern clients
(OMP 19.4+) open with `server/discover` and treat that error as fatal — they
never retry the legacy `initialize` handshake — so the server shows up
connected to nothing. Keep `@modelcontextprotocol/server` as a **direct**
dependency and pin the `overrides` entry to the direct version
(`"@modelcontextprotocol/server": "$@modelcontextprotocol/server"`); it is what
`agents` resolves. Every `agents` release pins `@modelcontextprotocol/client`
and `@modelcontextprotocol/server` to one exact version, so when `npm audit`
flags either peer, raise the matching `overrides` entry (`^<patched>`), run
`npm install`, and confirm the lock ends with a single
`node_modules/@modelcontextprotocol/core` — a nested second copy means the
override did not take.

## CountMe Worker (countme.projectbluefin.io)

`workers/countme-proxy` is the **one** countme service: Worker
`projectbluefin-countme`, D1 `projectbluefin-countme`, route
`countme.projectbluefin.io/*`. It deploys only through
`.github/workflows/deploy-countme-worker.yml`. There is no migration step:
the CI token has no D1 permission, so the Worker creates any table it needs
with `CREATE TABLE IF NOT EXISTS` through its binding. Never stand up a second
countme Worker or D1, and never `wrangler deploy` it by hand. It handles four
workloads:

1. **First-party counts:** Every Project Bluefin series is aggregated from its
   own D1 rows, never fetched from another service. One weekly query, grouped
   by Monday-anchored week and `repo`, feeds `/counts.json`, the per-repo
   charts (`/`, `/growth.svg`, `/<repo>/growth.svg`) and the shields.io badges
   (`/badge-endpoints/<repo>.json`). `scripts/lib/countme-sources.mjs` is
   imported directly rather than restated, so the Worker and the site enforce
   one definition of where a count may come from.
   - A repo with no rows in a week is `null`, never `0`: the service cannot
     tell "nobody reported" from "nobody was running it". SVG charts break the
     line at a gap instead of interpolating across it.
   - Unbound binding, failing query, or zero rows all return HTTP 200 with
     `unavailable: true` and `FIRST_PARTY_PENDING_REASON`. A counts endpoint
     that 500s is a chart that renders nothing.
2. **Upstream artifact proxy:** Only `ublue-os/bluefin:stable` (rebadged as
   **Bluefin Classic**), the upstream pre-migration image — `/growth_bluefins.svg`,
   `/sources/ublue-os/bluefin/growth.svg`, `/badge-endpoints/bluefin.json`.
   That is the whole exception; no other `ublue-os/countme` series may be
   republished as ours.
3. **Client ingestion (`/metalink`):** Receives weekly anonymous countme pings
   from Project Bluefin clients and writes the rows the counts query reads.
   - Query parameters: `repo` (one of `bluefin`, `dakota`, `utah`, `server`),
     `tag` (e.g. `stable`), `flavor` (e.g. `main`), `arch` (`x86_64`,
     `aarch64`), `countme` (integer bucket 1–4).
   - `metalink.mjs` enforces the shape before any write: each of `repo`,
     `tag`, `flavor`, `arch` must match `METALINK_FIELD_RE`
     (`^[a-z0-9][a-z0-9._-]{0,63}$`), and `countme` must be an integer 1–4.
     A present-but-malformed value is a 400 with no `INSERT`; an absent one
     keeps its `unknown` / bucket-1 default. This bounds what one anonymous
     request can store in the shared D1 database; it cannot authenticate
     callers.
   - Responses are HTTP 200 with `cache-control: no-store`.
   - The endpoint strictly disallows persistent machine identifiers or tokens.
4. **Active-system count (`PUT /v1/ping`, `GET /v1/daily.json`):** Each
   Project Bluefin system sends at most one `{"image": "<image-name>/<image-flavor>:<stream>"}`
   per day from `projectbluefin-countme`: the `projectbluefin/common` client
   for bootc images (introduced in common#1205, timer and service follow
   upstream `eos-phone-home`), and Bluefin Server's own copy in
   `files/os/libexec/projectbluefin-countme`. The Worker accepting pings does
   not mean any image sends them: confirm the client exists at the image's
   pinned ref first (common ref for bootc images, `files/os/libexec/` for
   Server). The Worker keeps one counter per UTC day and image in
   `daily_pings`, created with `CREATE TABLE IF NOT EXISTS` in the same `batch`
   as the upsert. No per-system rows, no IPs.
   - `image` must match `PING_IMAGE_FAMILIES` (`dakota`, `utah`, `server`,
     `ghostscript-printer-app`, `hplip-printer-app`, `gutenprint-printer-app`,
     `ps-printer-app`). Each of up to three variant segments has its own
     32-character limit. The flavor also has a 32-character limit. Test both
     boundaries with the stub database in `scripts/countme-worker.test.js`
     because the full image name becomes part of the stored key.
     Bootc images and printer containers accept `stable`,
     `testing`, or `unknown`; `server` is exact-match and accepts `latest`
     (plus `unknown` when the baked tag is outside the known channel; a DDI
     has no variants or flavors). Anything else is a 400 with no write. This
     rejects non-Bluefin shapes; it cannot authenticate callers.
   - For host OS images (`dakota`, `utah`), the stream is the booted ref's
     tag (`bootc status`), never `image-info.json`'s `image-tag`, which is
     fixed at build time. For printer containers, ChairLift pins immutable
     digests, reporting the stream as `unknown`. Deduplication is enforced
     client-side by a persistent `.countme_day` UTC date marker in the
     container's bind-mounted volume (`/var/lib/<family>-printer-app`).
     Bluefin Server is a DDI: its reporter reads `image-info.json`'s
     `image-tag` (the `latest` channel systemd-sysupdate follows) and reports
     `server/main:latest`.
   - `{"success": true}` only after D1 confirms every statement; anything
     else is a 503, and the client retries on its next timer run.
   - `/v1/daily.json` returns `[{day, image, n}]` for 90 days. A day's `n` is
     systems active that day; never sum days into weekly users.

## Diagnosing an empty countme panel

Trace the chain one hop at a time: client in the image, endpoint, D1 rows, page
reader. Stop at the first hop that fails.

1. **Render the page.** A text fetch of `/analytics/` returns the markup from
   before hydration, which shows the stream matrix and upstream badge as
   unavailable even when both are fine. Load it in a browser and record which
   endpoints it requested.
2. **Query D1 read-only.** `telemetry_events` holds weekly `/metalink` rows;
   `daily_pings` holds `/v1/ping` counters:

   ```bash
   npx wrangler d1 execute projectbluefin-countme --remote --json \
     --config wrangler.countme.toml --command \
     "SELECT repo, tag, COUNT(*) n, MAX(received_at) last FROM telemetry_events GROUP BY 1,2 ORDER BY last DESC"
   ```

   Never send a well-formed ping to test; it becomes a count. A malformed
   `image` must return 400 and write nothing.

3. **Find the client that actually ships.** Code search sees default branches
   only; images build from pins and other branches.
   - Dakota copies common's whole `system_files/shared` tree through the
     `ref:` in `elements/bluefin/common.bst`. Map the image's
     `org.opencontainers.image.revision` label (`skopeo inspect`) to that pin,
     then check the client file at the pin.
   - Bluefin LTS merges features to `testing` before `main`; check both refs.
   - Settle the question by running the shipped script inside the image, with
     a stub `curl` on `PATH` and `BOOTED_IMAGE_FILE` set to a fake ref, so it
     prints the request it would send instead of sending it.
4. **Check both filters.** A row can be dropped twice: by the client's
   `image-name` prefix check, then by the Worker's `PING_IMAGE_FAMILIES` or
   `PROJECTBLUEFIN_REPOS`.

## Verifying before deploy

`wrangler dev` against an override config catches entrypoint and binding errors
that only appear at runtime. Seed KV locally and drive the Worker over real
HTTP:

```bash
wrangler kv key put <key> --path <file> --binding KB \
  --config /tmp/override.toml --local --persist-to /tmp/kvdata
wrangler dev --config /tmp/override.toml --local --persist-to /tmp/kvdata --port 8799
curl -s http://127.0.0.1:8799/health
```

Do not point a local run at the production `wrangler.<name>.toml` — it carries
the live route.

## Publishing derived data

A Worker that republishes data from another system is a disclosure decision,
not a config choice. Audit the corpus before it goes public, filter at the
indexer, and verify the filter through the live endpoint by querying the
withheld content verbatim — a filter that has not been queried is untested.

Prefer withholding a single flagged record over failing the whole refresh: one
false positive must not be able to freeze a published index. Fail the run only
when flags spike, which signals the upstream classification changed.

## Red flags

- Deploying a Worker to make a hostname resolve. That is a DNS job.
- Exporting anything but the default handler from a Worker entrypoint.
- Parsing a large document inside a Worker on the free plan.
- Adding a Worker's dependencies to the site's root `package.json`.
- Publishing data from an authenticated upstream without auditing it first.
- Claiming a subdomain works from a successful deploy alone — check DNS and the
  live HTTPS response.
