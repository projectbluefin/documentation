#!/usr/bin/env node
/**
 * Fetches daily public ISO download counts from Cloudflare R2 Data Access Logs
 * (Workers Observability `r2` dataset) and merges them into
 * static/data/iso-downloads.json.
 *
 * Covers the `testing` bucket (`projectbluefin.dev`), which serves ISOs
 * published by both `projectbluefin/dakota-iso` (`dakota-live-*.iso`,
 * `utah-live-*.iso`) and `projectbluefin/dakota` (`dakota-*.iso` PR ISOs).
 *
 * Because R2 Data Access Logs retain 7 days, each run merges fresh daily
 * counts into the tracked seed so historical data accumulates over time.
 *
 * Degradation: when `CF_OBSERVABILITY_TOKEN` is absent or the upstream request
 * fails, retains any existing daily history (or writes an empty payload with
 * `unavailable: true, stateReason`) and exits 0. Never throws past main or
 * emits tokens/internal URLs.
 *
 * Usage: node scripts/fetch-iso-downloads.js [--force]
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { seedIsFresh, seedAgeMs } from "./lib/seed-cache.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../static/data/iso-downloads.json");

export const DEFAULT_ACCOUNT_ID = "2a4147f637f7d9e6a67ca185357d3b0a";
export const DEFAULT_BUCKET = "testing";
export const SCHEMA_VERSION = 1;
const WINDOW_DAYS = 7;

/**
 * Classify an R2 object key into a track (`dakota`, `utah`, `other`), or
 * return `null` for non-ISO artifacts (checksums, signatures, metadata).
 */
export function classifyIsoKey(key) {
  if (typeof key !== "string" || !/\.iso$/i.test(key)) return null;
  const base = key.split("/").pop().toLowerCase();
  if (base.startsWith("dakota")) return "dakota";
  if (base.startsWith("utah")) return "utah";
  return "other";
}

/**
 * Build the Cloudflare Workers Observability `telemetry/query` payload for
 * public `GetObject` `200` responses in the `r2` dataset.
 */
export function buildTelemetryQueryPayload(
  fromMs,
  toMs,
  bucket = DEFAULT_BUCKET,
) {
  return {
    queryId: "iso-downloads",
    timeframe: { from: fromMs, to: toMs },
    chart: true,
    chartType: "timeseries_and_aggregate",
    parameters: {
      datasets: ["r2"],
      filterCombination: "and",
      filters: [
        {
          key: "$metadata.service",
          operation: "eq",
          type: "string",
          value: bucket,
        },
        { key: "interface", operation: "eq", type: "string", value: "Public" },
        { key: "action", operation: "eq", type: "string", value: "GetObject" },
        { key: "response.status", operation: "eq", type: "number", value: 200 },
      ],
      calculations: [{ operator: "count" }],
      groupBys: [{ type: "string", value: "resource.key" }],
      limit: 200,
    },
  };
}

function extractKeyFromGroup(groups) {
  if (!groups) return null;
  if (Array.isArray(groups)) {
    for (const g of groups) {
      if (g?.key === "resource.key" && typeof g.value === "string") {
        return g.value;
      }
    }
    return null;
  }
  if (
    typeof groups === "object" &&
    typeof groups["resource.key"] === "string"
  ) {
    return groups["resource.key"];
  }
  return null;
}

/**
 * Parse a Cloudflare `telemetry/query` JSON response into sorted daily records:
 * `[{ date: "YYYY-MM-DD", dakota: number, utah: number, other: number, total: number }]`.
 */
export function parseTelemetryResponse(payload) {
  const series = payload?.result?.calculations?.[0]?.series;
  if (!Array.isArray(series)) return [];

  const byDate = new Map();
  for (const bucket of series) {
    const rawTime = bucket?.time;
    if (typeof rawTime !== "string" || rawTime.length < 10) continue;
    const date = rawTime.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    let entry = byDate.get(date);
    if (!entry) {
      entry = { date, dakota: 0, utah: 0, other: 0, total: 0 };
      byDate.set(date, entry);
    }

    const rows = Array.isArray(bucket?.data) ? bucket.data : [];
    for (const row of rows) {
      const key =
        extractKeyFromGroup(row?.groups) ??
        (typeof row?.["resource.key"] === "string"
          ? row["resource.key"]
          : null);
      const track = classifyIsoKey(key);
      if (!track) continue;
      const value = Number(row?.count ?? row?.value ?? 0);
      if (!Number.isFinite(value) || value < 0) continue;
      entry[track] += value;
      entry.total += value;
    }
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Merge newly fetched daily records with previously stored `days`, letting
 * fresh readings overwrite overlapping dates while preserving older history.
 */
export function mergeDays(existingDays, freshDays) {
  const byDate = new Map();
  for (const day of Array.isArray(existingDays) ? existingDays : []) {
    if (
      day &&
      typeof day.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(day.date)
    ) {
      byDate.set(day.date, {
        date: day.date,
        dakota: day.dakota ?? null,
        utah: day.utah ?? null,
        other: day.other ?? null,
        total: day.total ?? null,
      });
    }
  }
  for (const day of Array.isArray(freshDays) ? freshDays : []) {
    if (
      day &&
      typeof day.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(day.date)
    ) {
      byDate.set(day.date, {
        date: day.date,
        dakota: day.dakota ?? null,
        utah: day.utah ?? null,
        other: day.other ?? null,
        total: day.total ?? null,
      });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function readExistingSeed(file = OUT) {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

// The CI history cache is separate from the tracked seed so restoring a cache
// cannot replace newly committed seed data.
export function mergeHistory(seed, history) {
  if (!history || history.unavailable || !Array.isArray(history.days))
    return seed;
  return {
    ...seed,
    ...history,
    days: mergeDays(seed?.days, history.days),
  };
}

export function buildSummary(days) {
  const totalDownloads = days.reduce(
    (sum, d) => sum + (typeof d.total === "number" ? d.total : 0),
    0,
  );
  const dakotaDownloads = days.reduce(
    (sum, d) => sum + (typeof d.dakota === "number" ? d.dakota : 0),
    0,
  );
  const utahDownloads = days.reduce(
    (sum, d) => sum + (typeof d.utah === "number" ? d.utah : 0),
    0,
  );
  const recent7d = days.slice(-7);
  const last7dTotal = recent7d.reduce(
    (sum, d) => sum + (typeof d.total === "number" ? d.total : 0),
    0,
  );
  return {
    totalDownloads: days.length > 0 ? totalDownloads : null,
    dakotaDownloads: days.length > 0 ? dakotaDownloads : null,
    utahDownloads: days.length > 0 ? utahDownloads : null,
    last7dTotal: days.length > 0 ? last7dTotal : null,
  };
}

function writePayload(file, payload) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function degrade(file, existing, reason, nowIso) {
  const days = Array.isArray(existing?.days) ? existing.days : [];
  writePayload(file, {
    schemaVersion: SCHEMA_VERSION,
    bucket: DEFAULT_BUCKET,
    generatedAt: existing?.generatedAt ?? nowIso,
    unavailable: true,
    stateReason: reason,
    summary: buildSummary(days),
    days,
  });
}

async function main() {
  const force = process.argv.includes("--force");
  const ttlHours = Number(process.env.ISO_DOWNLOADS_CACHE_HOURS ?? 6);
  const existing = mergeHistory(
    readExistingSeed(OUT),
    readExistingSeed(
      resolve(__dirname, "../static/data/iso-downloads-history.json"),
    ),
  );

  if (
    !force &&
    existing &&
    !existing.unavailable &&
    seedIsFresh(OUT, ttlHours)
  ) {
    const age = seedAgeMs(OUT) ?? 0;
    console.log(
      `fetch-iso-downloads: cache fresh (${Math.round(age / 60000)}m old), skipping`,
    );
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const token = process.env.CF_OBSERVABILITY_TOKEN?.trim();
  if (!token) {
    console.warn("fetch-iso-downloads: CF_OBSERVABILITY_TOKEN not set");
    degrade(OUT, existing, "CF_OBSERVABILITY_TOKEN is not configured", nowIso);
    return;
  }

  const accountId = process.env.CF_ACCOUNT_ID?.trim() || DEFAULT_ACCOUNT_ID;
  const toMs = now.getTime();
  const fromMs = toMs - WINDOW_DAYS * 86_400_000;
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/workers/observability/telemetry/query`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(buildTelemetryQueryPayload(fromMs, toMs)),
      signal: AbortSignal.timeout(20_000),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      const msg =
        data?.errors?.[0]?.message || `Cloudflare API HTTP ${response.status}`;
      console.warn(`fetch-iso-downloads: ${msg}`);
      degrade(OUT, existing, msg, nowIso);
      return;
    }

    const freshDays = parseTelemetryResponse(data);
    const merged = mergeDays(existing?.days, freshDays);
    writePayload(OUT, {
      schemaVersion: SCHEMA_VERSION,
      bucket: DEFAULT_BUCKET,
      generatedAt: nowIso,
      unavailable: false,
      stateReason: null,
      summary: buildSummary(merged),
      days: merged,
    });
    console.log(
      `fetch-iso-downloads: wrote ${OUT} (${merged.length} days, ${freshDays.length} refreshed)`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`fetch-iso-downloads: ${msg}`);
    degrade(OUT, existing, msg, nowIso);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
