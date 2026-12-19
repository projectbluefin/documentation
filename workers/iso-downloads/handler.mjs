/**
 * Cloudflare Worker for Bluefin ISO download counts on projectbluefin.dev.
 *
 * `projectbluefin.dev` serves ISOs, checksums, and torrents directly from R2
 * (zero Worker invocations for downloads or BitTorrent web-seed Range
 * requests). This Worker handles only:
 *   - `GET /iso-downloads.json` — reads daily totals from D1 (`iso_downloads`)
 *   - daily Cron Trigger — queries Cloudflare GraphQL analytics for `GET 200`
 *     requests to unified `bluefin-*.iso` objects and writes the completed
 *     UTC day counts into D1 (requires `CF_ANALYTICS_TOKEN` secret and
 *     `CLOUDFLARE_ZONE_ID` var).
 */

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS iso_downloads (
  day TEXT NOT NULL,
  track TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, track)
)`;

const SET_COUNT_SQL = `INSERT INTO iso_downloads (day, track, n) VALUES (?, ?, ?)
  ON CONFLICT (day, track) DO UPDATE SET n = excluded.n`;

const SELECT_SQL = `SELECT day, track, n FROM iso_downloads ORDER BY day, track`;

const ANALYTICS_QUERY = `
query($zone: String!, $start: Time!, $end: Time!) {
  viewer {
    zones(filter: { zoneTag: $zone }) {
      httpRequestsAdaptiveGroups(
        limit: 500
        filter: {
          datetime_geq: $start,
          datetime_lt: $end,
          clientRequestHTTPMethodName: "GET",
          edgeResponseStatus: 200,
          clientRequestPath_like: "/bluefin-%.iso"
        }
        orderBy: [date_DESC, count_DESC]
      ) {
        count
        dimensions {
          date
          clientRequestPath
        }
      }
    }
  }
}`;

/**
 * Return the counted track for a unified Bluefin ISO key, or `null` for
 * everything else.
 *
 * The bucket also holds Classic, LTS, and legacy live builds. Only the
 * unified `bluefin-*` ISOs count, and every counted download is recorded
 * under the single `bluefin` track.
 */
export function classifyIsoTrack(key) {
  if (typeof key !== "string" || !/\.iso$/i.test(key)) return null;
  const base = key.split("/").pop().toLowerCase();
  if (!base.startsWith("bluefin-")) return null;
  if (base.includes("-classic") || base.includes("-lts")) return null;
  return "bluefin";
}

/**
 * Aggregate GraphQL `httpRequestsAdaptiveGroups` rows into a Map of
 * `YYYY-MM-DD` -> total `GET 200` unified Bluefin ISO downloads.
 */
export function aggregateAnalyticsRows(rows) {
  const totals = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const day = row?.dimensions?.date;
    const path = row?.dimensions?.clientRequestPath;
    const count = Number(row?.count ?? 0);
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    if (!classifyIsoTrack(path)) continue;
    if (!Number.isFinite(count) || count < 0) continue;
    totals.set(day, (totals.get(day) ?? 0) + count);
  }
  return totals;
}

/**
 * Sync the last `lookbackDays` completed UTC days from Cloudflare GraphQL
 * analytics into `iso_downloads`. Skips silently when `CF_ANALYTICS_TOKEN`,
 * `CLOUDFLARE_ZONE_ID`, or `DB` is not configured.
 */
export async function syncDailyDownloads(
  env,
  now = new Date(),
  { fetchImpl = fetch, lookbackDays = 2 } = {},
) {
  if (!env?.DB || !env?.CF_ANALYTICS_TOKEN || !env?.CLOUDFLARE_ZONE_ID) {
    return { skipped: true, updated: [] };
  }

  const endDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const startDate = new Date(endDate.getTime() - lookbackDays * 86_400_000);

  const res = await fetchImpl("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: ANALYTICS_QUERY,
      variables: {
        zone: env.CLOUDFLARE_ZONE_ID,
        start: startDate.toISOString(),
        end: endDate.toISOString(),
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Cloudflare GraphQL API HTTP ${res.status}`);
  }

  const payload = await res.json();
  if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
    throw new Error(
      `Cloudflare GraphQL error: ${payload.errors[0]?.message ?? "unknown"}`,
    );
  }

  const groups =
    payload?.data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups ?? [];
  const totals = aggregateAnalyticsRows(groups);
  const updated = [];

  const statements = [env.DB.prepare(TABLE_SQL)];
  for (const [day, count] of [...totals.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    statements.push(env.DB.prepare(SET_COUNT_SQL).bind(day, "bluefin", count));
    updated.push({ date: day, total: count });
  }

  if (updated.length > 0) {
    await env.DB.batch(statements);
  }

  return { skipped: false, updated };
}

function jsonResponse(body, status = 200) {
  return new Response(`${JSON.stringify(body, null, 2)}\n`, {
    status,
    headers: {
      "access-control-allow-origin": "*",
      "content-type": "application/json;charset=UTF-8",
      "cache-control": "no-store",
    },
  });
}

export async function handleCountsRequest(env, now = new Date()) {
  if (!env?.DB) {
    return jsonResponse({
      schemaVersion: 2,
      bucket: "testing",
      generatedAt: now.toISOString(),
      unavailable: true,
      stateReason: "D1 database binding is not configured",
      summary: {
        totalDownloads: null,
        last7dTotal: null,
      },
      days: [],
    });
  }

  try {
    await env.DB.prepare(TABLE_SQL).run();
    const { results } = await env.DB.prepare(SELECT_SQL).all();
    const byDate = new Map();
    for (const row of Array.isArray(results) ? results : []) {
      if (!row?.day) continue;
      const n = Number(row.n ?? 0);
      if (!Number.isFinite(n) || n < 0) continue;
      let entry = byDate.get(row.day);
      if (!entry) {
        entry = { date: row.day, total: 0 };
        byDate.set(row.day, entry);
      }
      // Every stored row is a Bluefin ISO download. Legacy rows carry the
      // retired `dakota`/`utah`/`other` track labels; the chart reports one
      // Bluefin series, so they all count.
      entry.total += n;
    }

    const days = [...byDate.values()].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    const totalDownloads = days.reduce((s, d) => s + d.total, 0);
    const last7dTotal = days.slice(-7).reduce((s, d) => s + d.total, 0);

    return jsonResponse({
      schemaVersion: 2,
      bucket: "testing",
      generatedAt: now.toISOString(),
      unavailable: false,
      stateReason: null,
      summary: {
        totalDownloads: days.length > 0 ? totalDownloads : null,
        last7dTotal: days.length > 0 ? last7dTotal : null,
      },
      days,
    });
  } catch (err) {
    console.error("Failed to read ISO download counts:", err);
    return jsonResponse({
      schemaVersion: 2,
      bucket: "testing",
      generatedAt: now.toISOString(),
      unavailable: true,
      stateReason: "Failed to query ISO download counts",
      summary: {
        totalDownloads: null,
        last7dTotal: null,
      },
      days: [],
    });
  }
}

export async function handleIsoRequest(request, env, now = new Date()) {
  const url = new URL(request.url);
  let key;
  try {
    key = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  if (key !== "iso-downloads.json") {
    return new Response("Not Found", { status: 404 });
  }

  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET" },
    });
  }

  return handleCountsRequest(env, now);
}
