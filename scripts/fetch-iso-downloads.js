#!/usr/bin/env node
/**
 * Fetches daily Bluefin ISO download counts from the first-party
 * projectbluefin-iso-downloads Worker (`https://projectbluefin.dev/iso-downloads.json`)
 * and merges them into static/data/iso-downloads.json.
 *
 * Degradation: when the upstream request fails, retains any existing daily
 * history (or writes an empty payload with `unavailable: true, stateReason`)
 * and exits 0. Never throws past main or emits tokens/internal URLs.
 *
 * Usage: node scripts/fetch-iso-downloads.js [--force]
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { seedIsFresh, seedAgeMs } from "./lib/seed-cache.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../static/data/iso-downloads.json");

export const DEFAULT_ENDPOINT = "https://projectbluefin.dev/iso-downloads.json";
export const DEFAULT_BUCKET = "testing";
export const SCHEMA_VERSION = 2;

/**
 * Classify an R2 object key as a counted Bluefin download, or return `null`.
 *
 * Only unified `bluefin-*` ISOs count; Classic and LTS ISOs, legacy live
 * artifacts, and non-ISO files (checksums, signatures, metadata) return
 * `null`.
 */
export function classifyIsoKey(key) {
  if (typeof key !== "string" || !/\.iso$/i.test(key)) return null;
  const base = key.split("/").pop().toLowerCase();
  if (!base.startsWith("bluefin-")) return null;
  if (base.includes("-classic") || base.includes("-lts")) return null;
  return "bluefin";
}

/**
 * Parse the Worker `/iso-downloads.json` payload into sorted daily records:
 * `[{ date: "YYYY-MM-DD", total: number }]`.
 */
export function parseWorkerResponse(payload) {
  if (!payload || payload.unavailable || !Array.isArray(payload.days)) {
    return [];
  }
  const rows = [];
  for (const day of payload.days) {
    if (
      !day ||
      typeof day.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(day.date)
    ) {
      continue;
    }
    rows.push({ date: day.date, total: dayTotal(day) });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Read a day's download count, summing the retired per-track fields when the
 * record predates the single-metric schema. A day with no numeric count stays
 * a gap (`null`); only real counts produce a number.
 */
function dayTotal(day) {
  if (typeof day.total === "number") return day.total;
  const tracks = ["bluefin", "dakota", "utah", "other"];
  let sum = 0;
  let counted = false;
  for (const track of tracks) {
    if (typeof day[track] === "number") {
      sum += day[track];
      counted = true;
    }
  }
  return counted ? sum : null;
}

/**
 * Exclude the current in-progress UTC day (and any future dates) so charts
 * and summaries only report completed UTC days.
 */
export function filterCompleteDays(days, today) {
  if (!Array.isArray(days)) return [];
  if (typeof today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return days;
  }
  return days.filter((d) => d && typeof d.date === "string" && d.date < today);
}

/**
 * Merge newly fetched daily records with previously stored `days`, letting
 * fresh readings overwrite overlapping dates while preserving older history.
 */
export function mergeDays(existingDays, freshDays) {
  const byDate = new Map();
  const add = (days) => {
    for (const day of Array.isArray(days) ? days : []) {
      if (
        day &&
        typeof day.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(day.date)
      ) {
        byDate.set(day.date, { date: day.date, total: dayTotal(day) });
      }
    }
  };
  add(existingDays);
  add(freshDays);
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
  const sum = (rows) => {
    const counted = rows.filter((d) => typeof d.total === "number");
    if (counted.length === 0) return null;
    return counted.reduce((total, d) => total + d.total, 0);
  };
  return {
    totalDownloads: sum(days),
    last7dTotal: sum(days.slice(-7)),
  };
}

function writePayload(file, payload) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

function degrade(file, existing, reason, nowIso) {
  const today = nowIso.slice(0, 10);
  const days = filterCompleteDays(
    Array.isArray(existing?.days) ? existing.days : [],
    today,
  );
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

  const nowIso = new Date().toISOString();
  const endpoint = process.env.ISO_DOWNLOADS_URL?.trim() || DEFAULT_ENDPOINT;

  try {
    const response = await fetch(endpoint, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.unavailable) {
      const msg =
        data?.stateReason || `ISO downloads endpoint HTTP ${response.status}`;
      console.warn(`fetch-iso-downloads: ${msg}`);
      degrade(OUT, existing, msg, nowIso);
      return;
    }

    const today = nowIso.slice(0, 10);
    const freshDays = filterCompleteDays(parseWorkerResponse(data), today);
    const merged = filterCompleteDays(
      mergeDays(existing?.days, freshDays),
      today,
    );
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
