/**
 * Cloudflare Worker for exact Bluefin ISO download counting on projectbluefin.dev.
 *
 * Serves `.iso` objects from the `BUCKET` R2 binding and counts completed
 * initial `GET` requests (excluding `HEAD` and non-zero `Range` resume chunks)
 * in the `iso_downloads` D1 table. Exposes `/iso-downloads.json` with daily
 * totals. Only the unified `bluefin-*` ISOs are counted; Classic and LTS ISOs
 * are not.
 */

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS iso_downloads (
  day TEXT NOT NULL,
  track TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, track)
)`;

const UPSERT_SQL = `INSERT INTO iso_downloads (day, track, n) VALUES (?, ?, 1)
  ON CONFLICT (day, track) DO UPDATE SET n = n + 1`;

const SELECT_SQL = `SELECT day, track, n FROM iso_downloads ORDER BY day, track`;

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

export function shouldCountRequest(request) {
  if (request.method !== "GET") return false;
  const range = request.headers.get("range");
  if (!range) return true;
  return /^bytes=0-(?:\d+)?$/i.test(range.trim());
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

function buildHeaders(object, rangeHeader) {
  const headers = new Headers();
  if (typeof object.writeHttpMetadata === "function") {
    object.writeHttpMetadata(headers);
  }
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/octet-stream");
  }
  if (object.httpEtag) {
    headers.set("etag", object.httpEtag);
  }
  headers.set("accept-ranges", "bytes");

  if (rangeHeader && object.range && typeof object.size === "number") {
    const suffix = object.range.suffix;
    const length =
      typeof suffix === "number"
        ? Math.min(suffix, object.size)
        : (object.range.length ??
          object.size - (object.range.offset ?? 0));
    const offset =
      typeof suffix === "number"
        ? object.size - length
        : (object.range.offset ?? 0);
    const end = offset + length - 1;
    headers.set("content-range", `bytes ${offset}-${end}/${object.size}`);
    headers.set("content-length", String(length));
  } else if (typeof object.size === "number") {
    headers.set("content-length", String(object.size));
  }

  return headers;
}

async function recordDownload(env, track, day) {
  try {
    await env.DB.batch([
      env.DB.prepare(TABLE_SQL),
      env.DB.prepare(UPSERT_SQL).bind(day, track),
    ]);
  } catch (err) {
    console.error("Failed to record ISO download:", err);
  }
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

export async function handleIsoRequest(request, env, ctx, now = new Date()) {
  const url = new URL(request.url);
  let key;
  try {
    key = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  if (key === "iso-downloads.json") {
    if (request.method !== "GET") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { allow: "GET" },
      });
    }
    return handleCountsRequest(env, now);
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { allow: "GET, HEAD" },
    });
  }

  if (!env?.BUCKET) {
    return new Response("R2 bucket binding is not configured", { status: 503 });
  }

  if (request.method === "HEAD") {
    const object = await env.BUCKET.head(key);
    if (!object) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(null, {
      status: 200,
      headers: buildHeaders(object, null),
    });
  }

  const rangeHeader = request.headers.get("range");
  const object = await env.BUCKET.get(
    key,
    rangeHeader ? { range: request.headers } : undefined,
  );
  if (!object) {
    return new Response("Not Found", { status: 404 });
  }

  const track = classifyIsoTrack(key);
  if (track && env?.DB && shouldCountRequest(request)) {
    const day = now.toISOString().slice(0, 10);
    const work = recordDownload(env, track, day);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(work);
    } else {
      await work;
    }
  }

  const status = rangeHeader && object.range ? 206 : 200;
  return new Response(object.body, {
    status,
    headers: buildHeaders(object, rangeHeader),
  });
}
