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
export const SCHEMA_VERSION = 1;

/**
 * Classify an R2 object key as the counted `dakota` track, or return `null`.
 *
 * Only unified `bluefin-*` ISOs count; Classic and LTS builds, legacy
 * `dakota-*`/`utah-*` live artifacts, and non-ISO files (checksums,
 * signatures, metadata) return `null`.
 */
export function classifyIsoKey(key) {
  if (typeof key !== "string" || !/\.iso$/i.test(key)) return null;
  const base = key.split("/").pop().toLowerCase();
  if (!base.startsWith("bluefin-")) return null;
  if (base.includes("-classic") || base.includes("-lts")) return null;
  return "dakota";
}

/**
 * Parse the Worker `/iso-downloads.json` payload into sorted daily records:
 * `[{ date: "YYYY-MM-DD", dakota: number, utah: number, other: number, total: number }]`.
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
    const dakota = typeof day.dakota === "number" ? day.dakota : 0;
    const utah = typeof day.utah === "number" ? day.utah : 0;
    const other = typeof day.other === "number" ? day.other : 0;
    const total =
      typeof day.total === "number" ? day.total : dakota + utah + other;
    rows.push({ date: day.date, dakota, utah, other, total });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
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

    const freshDays = parseWorkerResponse(data);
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
