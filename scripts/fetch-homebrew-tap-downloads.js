#!/usr/bin/env node
/**
 * Fetches download/install analytics for projectbluefin/homebrew-tap from two
 * complementary public sources and writes static/data/homebrew-tap-downloads.json:
 *
 *   1. Homebrew Public Analytics API (rolling 30d, 90d, 365d):
 *      https://formulae.brew.sh/api/analytics/{cask-install,install}/{window}.json
 *      Filtered strictly to `projectbluefin/tap/`.
 *
 *   2. Upstream GitHub Release Asset download_count:
 *      Auto-discovers Casks/*.rb in projectbluefin/homebrew-tap via GitHub API
 *      and sums matching archive asset downloads from each upstream repository.
 *
 * Degradation: the output file is a tracked seed, so a failed fetch must not
 * throw away the last good numbers. When a Homebrew window or the releases
 * section fails and the previous file had it available, the previous data is
 * kept, with `keptFrom` (when it was fetched) and a `stateReason` of
 * "kept previous data from <keptFrom>: <failure>". Only a part with no previous
 * data records `unavailable: true`; top-level `unavailable` is true only when
 * both sections end up unavailable. When nothing new was fetched the previous
 * `generatedAt` is kept. Never exits non-zero.
 *
 * Cache TTL: 12 hours (override with HOMEBREW_TAP_CACHE_HOURS), bypassed with
 * --force. A seed with any unavailable or kept part is always refetched.
 *
 * Usage: node scripts/fetch-homebrew-tap-downloads.js [--force]
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ghFetch,
  ghPaginate,
  githubFetch,
  githubHeaders,
  githubToken,
} from "./lib/gh.js";
import { seedIsFresh, seedAgeMs } from "./lib/seed-cache.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "../static/data/homebrew-tap-downloads.json");

export const SCHEMA_VERSION = 1;
export const TAP_NAME = "projectbluefin/tap";
export const TAP_REPO = "projectbluefin/homebrew-tap";
export const BREW_ANALYTICS_BASE = "https://formulae.brew.sh/api/analytics";
export const WINDOWS = ["30d", "90d", "365d"];

/**
 * Parse a count string with thousands separators into a finite number.
 * Returns null (never 0) for undefined or unparseable values.
 */
export function parseCount(s) {
  if (s == null) return null;
  const cleaned = String(s).replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Pick items belonging strictly to `projectbluefin/tap/` from a Homebrew
 * analytics response array.
 */
export function pickTapItems(items, kind = "cask") {
  const prefix = `${TAP_NAME}/`;
  return (items ?? [])
    .filter((item) => {
      const name = kind === "cask" ? item?.cask : item?.formula;
      return typeof name === "string" && name.startsWith(prefix);
    })
    .map((item) => {
      const fullName = kind === "cask" ? item.cask : item.formula;
      const shortName = fullName.slice(prefix.length);
      return {
        id: shortName,
        fullName,
        name: shortName,
        kind,
        rank: typeof item.number === "number" ? item.number : null,
        count: parseCount(item.count),
        percent: parseCount(item.percent),
      };
    })
    .sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
}

/**
 * Build a single rolling window entry from Homebrew cask-install and install
 * responses.
 */
export function buildHomebrewWindow(caskData, formulaData) {
  const caskItems = caskData ? pickTapItems(caskData.items, "cask") : [];
  const formulaItems = formulaData
    ? pickTapItems(formulaData.items, "formula")
    : [];
  const items = [...caskItems, ...formulaItems].sort(
    (a, b) => (b.count ?? -1) - (a.count ?? -1),
  );
  const numericCounts = items
    .map((i) => i.count)
    .filter((c) => typeof c === "number");
  const totalInstalls =
    items.length > 0 && numericCounts.length > 0
      ? numericCounts.reduce((sum, c) => sum + c, 0)
      : items.length === 0
        ? 0
        : null;

  return {
    startDate: caskData?.start_date ?? formulaData?.start_date ?? null,
    endDate: caskData?.end_date ?? formulaData?.end_date ?? null,
    totalInstalls,
    items,
    unavailable: false,
    stateReason: null,
  };
}

/**
 * Extract upstream GitHub Release metadata from a Homebrew cask `.rb` file.
 * Returns null if the cask does not point to a GitHub Releases download URL.
 */
export function parseCaskMetadata(source, filename = "") {
  if (typeof source !== "string") return null;

  const caskMatch = /^\s*cask\s+["']([^"']+)["']/m.exec(source);
  const caskName = caskMatch?.[1] ?? filename.replace(/\.rb$/, "");
  if (!caskName) return null;

  const versionMatch = /^\s*version\s+["']([^"']+)["']/m.exec(source);
  const latestVersion = versionMatch?.[1] ?? null;

  const urlMatch =
    /url\s+["'](https:\/\/github\.com\/([^/"']+\/[^/"']+)\/releases\/download\/([^/"']+)\/([^"']+))["']/.exec(
      source,
    );
  if (!urlMatch) return null;

  const upstreamRepo = urlMatch[2];
  const tagTemplate = urlMatch[3];
  const assetTemplate = urlMatch[4];

  const tagPrefix = tagTemplate.includes("#{")
    ? tagTemplate.slice(0, tagTemplate.indexOf("#{"))
    : tagTemplate;

  const extMatch = /\.(tar\.(?:gz|zstd|xz|bz2)|tgz|zip)$/i.exec(assetTemplate);
  const assetExtension = extMatch ? extMatch[0].toLowerCase() : null;

  const assetPrefix = assetTemplate.includes("#{")
    ? assetTemplate.slice(0, assetTemplate.indexOf("#{"))
    : assetExtension
      ? assetTemplate.slice(0, -assetExtension.length)
      : assetTemplate;

  return {
    caskName,
    latestVersion,
    upstreamRepo,
    tagPrefix,
    assetPrefix,
    assetExtension,
  };
}

/**
 * Classify a release asset filename into `amd64`, `arm64`, or `noarch`.
 */
export function classifyAssetArch(assetName) {
  const lower = String(assetName ?? "").toLowerCase();
  if (/arm64|aarch64/.test(lower)) return "arm64";
  if (/amd64|x86_64|x64/.test(lower)) return "amd64";
  return "noarch";
}

function isMatchingArchiveAsset(assetName, caskMeta) {
  if (typeof assetName !== "string" || !assetName) return false;
  const lower = assetName.toLowerCase();
  if (
    lower.includes("checksum") ||
    lower.endsWith(".sbom.json") ||
    lower.endsWith(".sigstore.json") ||
    lower.endsWith(".png") ||
    lower.endsWith(".json")
  ) {
    return false;
  }
  if (caskMeta.assetExtension && !lower.endsWith(caskMeta.assetExtension)) {
    return false;
  }
  if (caskMeta.assetPrefix && !assetName.startsWith(caskMeta.assetPrefix)) {
    return false;
  }
  return true;
}

/**
 * Aggregate release asset download counts for a single cask from its upstream
 * repository releases.
 */
export function summarizeRepoReleases(releases, caskMeta) {
  const matchingReleases = (releases ?? []).filter((rel) => {
    if (!rel || rel.draft) return false;
    if (caskMeta.tagPrefix) {
      return (rel.tag_name ?? "").startsWith(caskMeta.tagPrefix);
    }
    return true;
  });

  const byArch = { amd64: 0, arm64: 0, noarch: 0 };
  let totalDownloads = 0;
  let latestRelease = null;
  const perRelease = [];

  for (const rel of matchingReleases) {
    let relDownloads = 0;
    const relByArch = { amd64: 0, arm64: 0, noarch: 0 };
    for (const asset of rel.assets ?? []) {
      if (!isMatchingArchiveAsset(asset?.name, caskMeta)) continue;
      const count =
        typeof asset.download_count === "number" ? asset.download_count : 0;
      const arch = classifyAssetArch(asset.name);
      byArch[arch] += count;
      relByArch[arch] += count;
      totalDownloads += count;
      relDownloads += count;
    }

    perRelease.push({
      tag: rel.tag_name ?? null,
      publishedAt: rel.published_at ?? null,
      date:
        typeof rel.published_at === "string"
          ? rel.published_at.slice(0, 10)
          : null,
      downloads: relDownloads,
      byArch: relByArch,
    });

    if (
      !latestRelease ||
      (rel.published_at ?? "") > (latestRelease.publishedAt ?? "")
    ) {
      latestRelease = {
        tag: rel.tag_name ?? null,
        publishedAt: rel.published_at ?? null,
        downloads: relDownloads,
      };
    }
  }

  const recentReleases = perRelease
    .slice()
    .sort((a, b) => (a.publishedAt ?? "").localeCompare(b.publishedAt ?? ""))
    .slice(-12)
    .map(({ tag, date, downloads, byArch: relByArch }) => ({
      tag,
      date,
      downloads,
      byArch: relByArch,
    }));

  return {
    cask: caskMeta.caskName,
    repo: caskMeta.upstreamRepo,
    latestVersion: caskMeta.latestVersion,
    releaseCount: matchingReleases.length,
    totalDownloads,
    byArch,
    latestRelease,
    recentReleases,
  };
}

/**
 * Assemble the final static/data/homebrew-tap-downloads.json payload.
 */
export function buildPayload({ homebrew, releases, generatedAt }) {
  const bothUnavailable = Boolean(homebrew.unavailable && releases.unavailable);
  const reasons = [homebrew.stateReason, releases.stateReason].filter(Boolean);
  return {
    schemaVersion: SCHEMA_VERSION,
    tap: TAP_NAME,
    generatedAt: generatedAt ?? new Date().toISOString(),
    unavailable: bothUnavailable,
    stateReason: bothUnavailable ? reasons.join("; ") : null,
    homebrew,
    releases,
  };
}

/**
 * The payload a previous run left at `file`, or null when it is missing,
 * unreadable, or from another schema version.
 */
export function readPreviousPayload(file, read = readFileSync) {
  try {
    const parsed = JSON.parse(read(file, "utf8"));
    return parsed?.schemaVersion === SCHEMA_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * True when any part of a payload is unavailable or carries previous data, so
 * a cache hit on it must not skip the next fetch.
 */
export function isDegraded(payload) {
  const parts = [
    payload?.homebrew,
    payload?.releases,
    ...WINDOWS.map((w) => payload?.homebrew?.windows?.[w]),
  ];
  return (
    !payload ||
    payload.unavailable !== false ||
    parts.some(
      (part) => !part || part.unavailable !== false || part.stateReason,
    )
  );
}

/**
 * Replace each unavailable Homebrew window and an unavailable releases section
 * of a freshly built payload with the previous payload's copy when that copy
 * was available. Keeps the previous `generatedAt` when nothing new was fetched.
 */
export function keepPreviousData(fresh, previous) {
  const previousAt = previous?.generatedAt ?? null;
  const keep = (next, prior) => {
    if (!next.unavailable || prior?.unavailable !== false) return next;
    const keptFrom = prior.keptFrom ?? previousAt;
    return {
      ...prior,
      keptFrom,
      stateReason: `kept previous data from ${keptFrom ?? "an earlier run"}: ${next.stateReason}`,
    };
  };

  const windows = Object.fromEntries(
    WINDOWS.map((w) => [
      w,
      keep(fresh.homebrew.windows[w], previous?.homebrew?.windows?.[w]),
    ]),
  );
  const allUnavailable = WINDOWS.every((w) => windows[w].unavailable);
  const homebrew = {
    ...fresh.homebrew,
    unavailable: allUnavailable,
    stateReason: allUnavailable ? fresh.homebrew.stateReason : null,
    windows,
  };
  const releases = keep(fresh.releases, previous?.releases);

  const fetchedAnything =
    !fresh.releases.unavailable ||
    WINDOWS.some((w) => !fresh.homebrew.windows[w].unavailable);
  return buildPayload({
    homebrew,
    releases,
    generatedAt: fetchedAnything
      ? fresh.generatedAt
      : (previousAt ?? fresh.generatedAt),
  });
}

function writePayload(payload) {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

// ── fetchers ─────────────────────────────────────────────────────────────

async function fetchBrewEndpoint(category, window) {
  const url = `${BREW_ANALYTICS_BASE}/${category}/${window}.json`;
  const res = await fetch(url, {
    headers: { "User-Agent": "bluefin-docs/fetch-homebrew-tap-downloads" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function fetchHomebrewSection() {
  const windows = {};
  await Promise.all(
    WINDOWS.map(async (w) => {
      try {
        const [caskData, formulaData] = await Promise.all([
          fetchBrewEndpoint("cask-install", w),
          fetchBrewEndpoint("install", w).catch(() => null),
        ]);
        windows[w] = buildHomebrewWindow(caskData, formulaData);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`fetch-homebrew-tap-downloads: ${w} unavailable — ${msg}`);
        windows[w] = {
          startDate: null,
          endDate: null,
          totalInstalls: null,
          items: [],
          unavailable: true,
          stateReason: `Homebrew analytics ${w} unavailable: ${msg}`,
        };
      }
    }),
  );

  const allUnavailable = WINDOWS.every((w) => windows[w]?.unavailable);
  return {
    source: `${BREW_ANALYTICS_BASE}/{cask-install,install}/{window}.json`,
    unavailable: allUnavailable,
    stateReason: allUnavailable
      ? "All Homebrew analytics windows unavailable"
      : null,
    windows,
  };
}

async function fetchReleasesSection() {
  const token = githubToken();
  const signal = AbortSignal.timeout(30_000);
  const source = `https://api.github.com/repos/${TAP_REPO}/contents/Casks`;

  try {
    const entries = await ghFetch(`/repos/${TAP_REPO}/contents/Casks`, {
      token,
      signal,
    });
    const rbFiles = (Array.isArray(entries) ? entries : []).filter(
      (entry) =>
        entry?.type === "file" &&
        typeof entry?.name === "string" &&
        entry.name.endsWith(".rb"),
    );

    const caskMetas = [];
    for (const file of rbFiles) {
      const res = await githubFetch(
        `/repos/${TAP_REPO}/contents/Casks/${file.name}`,
        {
          headers: githubHeaders(token, {
            accept: "application/vnd.github.v3.raw",
          }),
          signal,
        },
      );
      const rawSource = await res.text();
      const meta = parseCaskMetadata(rawSource, file.name);
      if (meta) caskMetas.push(meta);
    }

    const repoCache = new Map();
    const packages = [];
    for (const meta of caskMetas) {
      if (!repoCache.has(meta.upstreamRepo)) {
        const rels = await ghPaginate(`/repos/${meta.upstreamRepo}/releases`, {
          token,
          maxPages: 10,
          signal,
        });
        repoCache.set(meta.upstreamRepo, rels);
      }
      packages.push(
        summarizeRepoReleases(repoCache.get(meta.upstreamRepo), meta),
      );
    }

    packages.sort((a, b) => b.totalDownloads - a.totalDownloads);

    const byArch = packages.reduce(
      (acc, pkg) => ({
        amd64: acc.amd64 + pkg.byArch.amd64,
        arm64: acc.arm64 + pkg.byArch.arm64,
        noarch: acc.noarch + pkg.byArch.noarch,
      }),
      { amd64: 0, arm64: 0, noarch: 0 },
    );
    const totalDownloads = packages.reduce(
      (sum, pkg) => sum + pkg.totalDownloads,
      0,
    );

    return {
      source,
      unavailable: false,
      stateReason: null,
      totalDownloads,
      byArch,
      packages,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`fetch-homebrew-tap-downloads: releases unavailable — ${msg}`);
    return {
      source,
      unavailable: true,
      stateReason: `GitHub release downloads unavailable: ${msg}`,
      totalDownloads: null,
      byArch: { amd64: null, arm64: null, noarch: null },
      packages: [],
    };
  }
}

function unavailablePayload(reason, nowIso) {
  const windows = {};
  for (const w of WINDOWS) {
    windows[w] = {
      startDate: null,
      endDate: null,
      totalInstalls: null,
      items: [],
      unavailable: true,
      stateReason: reason,
    };
  }
  return buildPayload({
    generatedAt: nowIso,
    homebrew: {
      source: `${BREW_ANALYTICS_BASE}/{cask-install,install}/{window}.json`,
      unavailable: true,
      stateReason: reason,
      windows,
    },
    releases: {
      source: `https://api.github.com/repos/${TAP_REPO}/contents/Casks`,
      unavailable: true,
      stateReason: reason,
      totalDownloads: null,
      byArch: { amd64: null, arm64: null, noarch: null },
      packages: [],
    },
  });
}

async function main() {
  const ttlHours = parseFloat(process.env.HOMEBREW_TAP_CACHE_HOURS ?? "12");
  const force = process.argv.includes("--force");

  const previous = readPreviousPayload(OUT);
  if (!force && !isDegraded(previous) && seedIsFresh(OUT, ttlHours)) {
    const age = seedAgeMs(OUT) ?? 0;
    console.log(
      `fetch-homebrew-tap-downloads: cache fresh (${Math.round(age / 60000)}m old), skipping`,
    );
    return;
  }

  const [homebrew, releases] = await Promise.all([
    fetchHomebrewSection(),
    fetchReleasesSection(),
  ]);

  writePayload(
    keepPreviousData(
      buildPayload({
        homebrew,
        releases,
        generatedAt: new Date().toISOString(),
      }),
      previous,
    ),
  );

  if (!homebrew.unavailable) {
    const w30 = homebrew.windows["30d"]?.totalInstalls ?? "n/a";
    const w365 = homebrew.windows["365d"]?.totalInstalls ?? "n/a";
    console.log(
      `fetch-homebrew-tap-downloads: homebrew 30d=${w30}, 365d=${w365}`,
    );
  }
  if (!releases.unavailable) {
    console.log(
      `fetch-homebrew-tap-downloads: releases total=${releases.totalDownloads} across ${releases.packages.length} packages`,
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await main();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`fetch-homebrew-tap-downloads: ${msg}`);
    writePayload(
      keepPreviousData(
        unavailablePayload(
          `Homebrew tap downloads could not be fetched: ${msg}`,
          new Date().toISOString(),
        ),
        readPreviousPayload(OUT),
      ),
    );
  }
}
