const fs = require("fs");
const path = require("path");
const sanitizeHtml = require("sanitize-html");
const {
  buildNvidiaMapFromSbomStream,
  resolveCompanionNvidia,
} = require("./fetch-github-driver-versions.js");
const { seedIsFresh, seedAgeMs } = require("./lib/seed-cache.js");
const {
  collectCatalog,
  computeCatalogStats,
  nonOsAppsFrom,
  selectLastGoodSnapshot,
  reconcileCatalogSections,
} = require("./lib/firehose-catalog.js");

// HTML allowlist — keep in sync with src/utils/sanitizeHtml.ts (ALLOWED_TAGS /
// ALLOWED_ATTR). External release-note HTML must be stripped of scripts,
// iframes, event handlers, and unsafe URL protocols before it is baked into
// the static site: the SSR branch of sanitizeHtml() returns input raw, so
// fetch-time sanitization is the only thing standing between an upstream feed
// and stored XSS on the docs domain.
const SANITIZE_OPTIONS = {
  allowedTags: [
    "a",
    "abbr",
    "b",
    "blockquote",
    "br",
    "code",
    "dd",
    "del",
    "details",
    "div",
    "dl",
    "dt",
    "em",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "i",
    "img",
    "ins",
    "kbd",
    "li",
    "ol",
    "p",
    "pre",
    "q",
    "s",
    "samp",
    "span",
    "strong",
    "sub",
    "summary",
    "sup",
    "table",
    "tbody",
    "td",
    "tfoot",
    "th",
    "thead",
    "tr",
    "tt",
    "ul",
    "var",
  ],
  allowedAttributes: {
    "*": [
      "href",
      "target",
      "rel",
      "src",
      "alt",
      "title",
      "class",
      "id",
      "width",
      "height",
      "align",
      "colspan",
      "rowspan",
      "scope",
    ],
  },
  // sanitize-html defaults already restrict href/src to safe protocols
  // (http/https/mailto etc.) — javascript: URLs are dropped.
};

function cleanHtml(v, maxLen = 5000) {
  if (typeof v !== "string") {
    return null;
  }
  return sanitizeHtml(v.slice(0, maxLen), SANITIZE_OPTIONS);
}

const REPO_ROOT = path.join(__dirname, "..");
const OUTPUT_DIR = path.join(REPO_ROOT, "static", "data");
const OUTPUT_FILE = path.join(OUTPUT_DIR, "firehose-apps.json");
const DEFAULT_CACHE_FILE = path.join(REPO_ROOT, ".cache", "firehose-apps.json");
const SBOM_FILE = path.join(OUTPUT_DIR, "sbom-attestations.json");

/**
 * SBOM stream ID → OS entry metadata mapping.
 * Only stable is surfaced as an OS release card.
 * "latest" is a rolling edge stream — not shown as a discrete release.
 */
const OS_STREAM_SPECS = [
  {
    streamId: "bluefin-stable",
    appId: "bluefin-os-stable",
    name: "Bluefin OS (Stable)",
    summary: "The stable Bluefin release track.",
    imageRef: "ghcr.io/ublue-os/bluefin",
    ghReleasesUrl: "https://github.com/ublue-os/bluefin/releases",
  },
];

/**
 * Read sbom-attestations.json from disk.
 * Returns null if the file is absent, empty (seed), or unparseable.
 */
function readSbomCache(sbomFile = SBOM_FILE) {
  if (!fs.existsSync(sbomFile)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(sbomFile, "utf-8"));
    // Empty seed: { generatedAt: null, streams: {} }
    if (
      !data.generatedAt ||
      !data.streams ||
      Object.keys(data.streams).length === 0
    ) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Read a JSON snapshot from disk, returning null if absent or unparseable.
 */
function readSnapshot(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * True when an existing firehose snapshot is empty, undated, unavailable, or
 * carrying kept data from an earlier failed refresh — in all those cases, TTL
 * must not skip refetching.
 */
function isDegraded(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return true;
  if (snapshot.unavailable === true) return true;
  if (snapshot.stateReason || snapshot.keptFrom) return true;
  if (typeof snapshot.sourceGeneratedAt !== "string") return true;
  if (!Number.isFinite(Date.parse(snapshot.sourceGeneratedAt))) return true;
  return nonOsAppsFrom(snapshot).length === 0;
}

/**
 * Write JSON atomically (temp file + rename) so an interruption never leaves a
 * half-written catalog on disk.
 */
function writeJsonAtomic(filePath, payload) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2) + "\n", "utf-8");
  fs.renameSync(tmpFile, filePath);
}

/**
 * Get all releases for a stream, sorted descending (newest first).
 * Returns an array of { cacheKey, ...releaseEntry } objects.
 */
function sortedReleases(stream) {
  if (!stream?.releases) return [];
  return Object.entries(stream.releases)
    .map(([key, entry]) => ({ cacheKey: key, ...entry }))
    .sort((a, b) => b.cacheKey.localeCompare(a.cacheKey)); // YYYYMMDD desc
}

/**
 * Build a FirehoseOsInfo object from a SBOM packageVersions record.
 * Returns null if packageVersions is absent.
 */
function buildOsInfo(streamId, packageVersions) {
  if (!packageVersions) return null;

  const info = { stream: streamId };

  if (packageVersions.fedora) info.fedoraVersion = packageVersions.fedora;
  if (packageVersions.kernel) info.kernelVersion = packageVersions.kernel;
  if (packageVersions.gnome) info.gnomeVersion = packageVersions.gnome;
  if (packageVersions.mesa) info.mesaVersion = packageVersions.mesa;

  const majorPackages = {};
  if (packageVersions.podman) majorPackages["Podman"] = packageVersions.podman;
  if (packageVersions.systemd)
    majorPackages["systemd"] = packageVersions.systemd;
  if (packageVersions.bootc) majorPackages["bootc"] = packageVersions.bootc;
  if (packageVersions.nvidia) majorPackages["NVIDIA"] = packageVersions.nvidia;

  if (Object.keys(majorPackages).length > 0) {
    info.majorPackages = majorPackages;
  }

  return info;
}

/**
 * Compute the diff between two allPackages maps.
 *
 * @param {Record<string,string>} current  - packages in the newer release
 * @param {Record<string,string>} previous - packages in the older release
 * @returns {{ added: object[], changed: object[], removed: object[] }}
 *
 * Packages with identical version strings are excluded from the diff.
 * Version strings are compared as-is (epoch already stripped by fetch-github-sbom.js).
 */
function computePackageDiff(current, previous) {
  if (!current || !previous) return { added: [], changed: [], removed: [] };

  const added = [];
  const changed = [];
  const removed = [];

  for (const [name, newVer] of Object.entries(current)) {
    if (!(name in previous)) {
      added.push({ name, newVersion: newVer, oldVersion: null });
    } else if (previous[name] !== newVer) {
      changed.push({ name, newVersion: newVer, oldVersion: previous[name] });
    }
  }

  for (const [name, oldVer] of Object.entries(previous)) {
    if (!(name in current)) {
      removed.push({ name, newVersion: null, oldVersion: oldVer });
    }
  }

  // Sort alphabetically for stable display
  added.sort((a, b) => a.name.localeCompare(b.name));
  changed.sort((a, b) => a.name.localeCompare(b.name));
  removed.sort((a, b) => a.name.localeCompare(b.name));

  return { added, changed, removed };
}

/**
 * Synthesise a FirehoseApp object for a single OS stream from SBOM data.
 *
 * The "latest release" is the most recent SBOM cache entry with packageVersions.
 * Older entries (up to 9 more) are collected as releases[] for the older-releases toggle.
 */
function buildOsApp(spec, sbomCache) {
  const stream = sbomCache?.streams?.[spec.streamId];
  const releases = sortedReleases(stream);

  let nvidiaByTag = null;
  if (spec.streamId === "bluefin-stable") {
    nvidiaByTag = buildNvidiaMapFromSbomStream(
      sbomCache,
      "bluefin-nvidia-open-stable",
    );
  }
  // Find the most recent entry that has packageVersions populated
  const latestWithVersions = releases.find((r) => r.packageVersions != null);

  // Current version display: use the cache key date (e.g. "stable-20260401" → "2026-04-01")
  let currentReleaseVersion = null;
  let currentReleaseDate = null;
  let updatedAt = null;
  let osInfo = null;

  if (latestWithVersions) {
    // cacheKey is "<stream>-YYYYMMDD"
    const datePart = latestWithVersions.cacheKey.replace(/^.*?-(\d{8})$/, "$1");
    if (/^\d{8}$/.test(datePart)) {
      currentReleaseVersion = datePart.replace(
        /(\d{4})(\d{2})(\d{2})/,
        "$1-$2-$3",
      );
      currentReleaseDate = `${currentReleaseVersion}T00:00:00Z`;
      updatedAt = currentReleaseDate;
    }
    const companionNvidia = resolveCompanionNvidia(
      nvidiaByTag,
      latestWithVersions.cacheKey,
      latestWithVersions.releaseUrl,
    );
    const resolvedPackageVersions = {
      ...latestWithVersions.packageVersions,
      nvidia:
        latestWithVersions.packageVersions.nvidia || companionNvidia || null,
    };
    osInfo = buildOsInfo(spec.streamId, resolvedPackageVersions);
  } else if (releases.length > 0) {
    // Have releases but none with packageVersions yet (SBOM not populated for this entry)
    const first = releases[0];
    const datePart = first.cacheKey.replace(/^.*?-(\d{8})$/, "$1");
    if (/^\d{8}$/.test(datePart)) {
      currentReleaseVersion = datePart.replace(
        /(\d{4})(\d{2})(\d{2})/,
        "$1-$2-$3",
      );
      currentReleaseDate = `${currentReleaseVersion}T00:00:00Z`;
      updatedAt = currentReleaseDate;
    }
  }

  // Build releases[] — one entry per SBOM cache key, most recent first
  // Limit to 10 total (1 shown + 9 in older-releases toggle)
  const appReleases = releases.slice(0, 10).map((r, idx) => {
    const datePart = r.cacheKey.replace(/^.*?-(\d{8})$/, "$1");
    const dateStr = /^\d{8}$/.test(datePart)
      ? datePart.replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")
      : r.checkedAt;

    // Compute diff vs the next-older release entry (idx+1 is older because sorted desc)
    let packageDiff = null;
    const currentAllPkgs = r.packageVersions?.allPackages;
    const prevRelease = releases[idx + 1];
    const prevAllPkgs = prevRelease?.packageVersions?.allPackages;

    if (
      currentAllPkgs &&
      Object.keys(currentAllPkgs).length > 0 &&
      prevAllPkgs &&
      Object.keys(prevAllPkgs).length > 0
    ) {
      packageDiff = computePackageDiff(currentAllPkgs, prevAllPkgs);
    }

    const companionNvidia = r.packageVersions
      ? resolveCompanionNvidia(nvidiaByTag, r.cacheKey, r.releaseUrl)
      : null;
    const nvidiaVersion = r.packageVersions
      ? r.packageVersions.nvidia || companionNvidia || null
      : null;

    return {
      version: dateStr || r.cacheKey,
      date: (dateStr ? `${dateStr}T00:00:00Z` : null) || r.checkedAt,
      title: dateStr || r.cacheKey,
      description: null,
      url: spec.ghReleasesUrl || null,
      type: "os-sbom",
      // Carry packageVersions for OS chip rendering in older-releases toggle
      // Strip allPackages from the per-release entry — it's large and only used above
      packageVersions: r.packageVersions
        ? {
            kernel: r.packageVersions.kernel,
            gnome: r.packageVersions.gnome,
            mesa: r.packageVersions.mesa,
            podman: r.packageVersions.podman,
            systemd: r.packageVersions.systemd,
            bootc: r.packageVersions.bootc,
            fedora: r.packageVersions.fedora,
            nvidia: nvidiaVersion,
          }
        : null,
      packageDiff,
    };
  });

  return {
    id: spec.appId,
    name: spec.name,
    summary: spec.summary,
    description: null,
    icon: null,
    updatedAt,
    currentReleaseVersion,
    currentReleaseDate,
    osInfo,
    releases: appReleases,
    fetchedAt: new Date().toISOString(),
    isVerified: false,
    appSet: "core",
    packageType: "os",
  };
}

/**
 * Sanitize a non-OS app entry — only keep expected fields with expected types.
 * Prevents unexpected upstream data shapes or unsafe HTML from entering the
 * static site build.
 */
function sanitizeRemoteApp(app) {
  const str = (v, maxLen = 5000) =>
    typeof v === "string" ? v.slice(0, maxLen) : null;
  const arr = (v) => (Array.isArray(v) ? v : []);

  const sanitized = {
    id: str(app.id, 200),
    name: str(app.name, 200),
    summary: str(app.summary, 500),
    description: cleanHtml(app.description),
    icon: str(app.icon, 2000),
    updatedAt: str(app.updatedAt, 30),
    currentReleaseVersion: str(app.currentReleaseVersion, 100),
    currentReleaseDate: str(app.currentReleaseDate, 30),
    fetchedAt: str(app.fetchedAt, 30),
    isVerified: typeof app.isVerified === "boolean" ? app.isVerified : false,
    appSet: str(app.appSet, 50),
    packageType: str(app.packageType, 50),
  };

  if (
    app.sourceRepo &&
    typeof app.sourceRepo === "object" &&
    typeof app.sourceRepo.type === "string" &&
    typeof app.sourceRepo.url === "string"
  ) {
    sanitized.sourceRepo = {
      type: str(app.sourceRepo.type, 50),
      url: str(app.sourceRepo.url, 2000),
      owner: str(app.sourceRepo.owner, 200),
      repo: str(app.sourceRepo.repo, 200),
    };
  }

  // Sanitize releases array — limit count and field sizes
  sanitized.releases = arr(app.releases)
    .slice(0, 50)
    .map((r) => ({
      version: str(r.version, 200),
      title: str(r.title, 500),
      date: str(r.date, 30),
      description: cleanHtml(r.description),
      url: str(r.url, 2000),
      type: str(r.type, 50),
    }));

  return sanitized;
}

/**
 * Assemble the file written to disk. `generatedAt` is when this script ran;
 * `sourceGeneratedAt` is when the non-OS catalog data was actually collected,
 * so retained data from an earlier run is never presented as newly collected.
 */
function buildOutput(metadata, apps, now = new Date()) {
  const rawSourceDate =
    metadata.sourceGeneratedAt !== undefined
      ? metadata.sourceGeneratedAt
      : metadata.generatedAt;
  return {
    ...metadata,
    generatedAt: now.toISOString(),
    sourceGeneratedAt:
      typeof rawSourceDate === "string" ? rawSourceDate.slice(0, 30) : null,
    apps,
  };
}

function buildOsApps(sbomFile = SBOM_FILE) {
  const sbomCache = readSbomCache(sbomFile);

  if (sbomCache) {
    console.log(`✓ SBOM cache loaded (generatedAt: ${sbomCache.generatedAt})`);
    console.log(
      `  Streams available: ${Object.keys(sbomCache.streams).join(", ")}`,
    );
  } else {
    console.log(
      "  SBOM cache is empty seed or unavailable — OS entries will have no version data.",
    );
  }

  return OS_STREAM_SPECS.map((spec) => {
    const app = buildOsApp(spec, sbomCache);
    console.log(
      `  OS entry: ${spec.appId} — version: ${app.currentReleaseVersion || "(none)"}, ` +
        `kernel: ${app.osInfo?.kernelVersion || "(none)"}`,
    );
    return app;
  });
}

async function fetchFirehoseData({
  outputFile = OUTPUT_FILE,
  cacheFile = process.env.FIREHOSE_CACHE_FILE || DEFAULT_CACHE_FILE,
  sbomFile = SBOM_FILE,
  fetchImpl = fetch,
  now = new Date(),
  force = process.argv.includes("--force"),
  cacheMaxAgeHours = Number(process.env.FIREHOSE_CACHE_HOURS ?? 6),
} = {}) {
  const existingOutput = readSnapshot(outputFile);
  const existingCache = readSnapshot(cacheFile);
  const lastGood = selectLastGoodSnapshot([existingCache, existingOutput]);

  const isForced = force || cacheMaxAgeHours === 0;
  if (
    !isForced &&
    cacheMaxAgeHours > 0 &&
    !isDegraded(existingOutput) &&
    seedIsFresh(outputFile, cacheMaxAgeHours, now.getTime())
  ) {
    const ageHours = (seedAgeMs(outputFile, now.getTime()) ?? 0) / 3_600_000;
    console.log(
      `✓ Firehose cache is ${ageHours.toFixed(1)}h old (max ${cacheMaxAgeHours}h). Skipping fetch.`,
    );
    console.log(`  Use --force flag or FIREHOSE_CACHE_HOURS=0 to bypass.`);
    return existingOutput;
  }

  console.log(
    "Building Bluefin application catalog from public upstream sources...",
  );
  const startMs = Date.now();
  const nowIso = now.toISOString();

  // ── Step 1: Collect non-OS catalog from public upstream sources ───────────
  const { flatpakResult, homebrewResult } = await collectCatalog({
    fetchImpl,
    nowIso,
  });

  if (flatpakResult.error) {
    console.warn(`⚠️  Flatpak collection failed: ${flatpakResult.error}`);
  } else {
    console.log(`✓ Flatpaks collected: ${flatpakResult.apps.length}`);
  }

  if (homebrewResult.error) {
    console.warn(`⚠️  Homebrew collection failed: ${homebrewResult.error}`);
  } else {
    console.log(`✓ Homebrew packages collected: ${homebrewResult.apps.length}`);
  }

  const reconciled = reconcileCatalogSections({
    flatpakResult,
    homebrewResult,
    lastGood,
    nowIso,
  });

  if (reconciled.stateReason) {
    console.warn(`⚠️  Catalog refresh degraded: ${reconciled.stateReason}`);
  }

  const sanitizedNonOsApps = reconciled.apps.map((app) =>
    sanitizeRemoteApp(app),
  );

  // ── Step 2: Build OS entries from sbom-attestations.json ─────────────────
  const osApps = buildOsApps(sbomFile);

  // ── Step 3: Merge, compute stats, and write atomically ───────────────────
  const allApps = [...osApps, ...sanitizedNonOsApps];
  const stats = computeCatalogStats(allApps);
  const buildDuration = `${((Date.now() - startMs) / 1000).toFixed(2)}s`;

  const metadata = {
    schemaVersion: "1.0.0",
    generatedBy: "projectbluefin/documentation fetch-firehose",
    buildDuration,
    sourceGeneratedAt: reconciled.sourceGeneratedAt,
    unavailable: reconciled.unavailable,
    stateReason: reconciled.stateReason,
    ...(reconciled.keptFrom ? { keptFrom: reconciled.keptFrom } : {}),
    stats,
  };

  const output = buildOutput(metadata, allApps, now);
  writeJsonAtomic(outputFile, output);

  // Persist only a clean, complete snapshot into the gitignored CI cache file
  // so an incomplete or degraded refresh never overwrites the last good copy.
  if (
    !reconciled.unavailable &&
    !reconciled.keptFrom &&
    !reconciled.stateReason &&
    sanitizedNonOsApps.length > 0 &&
    cacheFile
  ) {
    try {
      writeJsonAtomic(cacheFile, output);
    } catch (err) {
      console.warn(
        `⚠️  Could not update firehose cache file (${cacheFile}): ${err.message}`,
      );
    }
  }

  console.log(
    `✓ Firehose data saved: ${allApps.length} apps (${osApps.length} OS + ${sanitizedNonOsApps.length} other, collectedAt=${output.sourceGeneratedAt || "none"}) to ${outputFile}`,
  );
  return output;
}

if (require.main === module) {
  fetchFirehoseData().catch((error) => {
    const msg = error instanceof Error ? error.message : String(error);
    console.error(`⚠️  Unexpected error in fetch-firehose: ${msg}`);
    // Never fail the site build: preserve last good catalog if one exists,
    // otherwise write an explicit unavailable payload and exit 0.
    const cacheFile = process.env.FIREHOSE_CACHE_FILE || DEFAULT_CACHE_FILE;
    const lastGood = selectLastGoodSnapshot([
      readSnapshot(cacheFile),
      readSnapshot(OUTPUT_FILE),
    ]);
    const now = new Date();
    const osApps = buildOsApps(SBOM_FILE);

    if (lastGood) {
      const keptApps = lastGood.apps.map((app) => sanitizeRemoteApp(app));
      const allApps = [...osApps, ...keptApps];
      const output = buildOutput(
        {
          schemaVersion: "1.0.0",
          generatedBy: "projectbluefin/documentation fetch-firehose",
          sourceGeneratedAt: lastGood.collectedAt,
          unavailable: false,
          keptFrom: lastGood.collectedAt,
          stateReason: `kept previous data from ${lastGood.collectedAt ?? "an earlier run"}: ${msg}`,
          stats: computeCatalogStats(allApps),
        },
        allApps,
        now,
      );
      writeJsonAtomic(OUTPUT_FILE, output);
    } else {
      const output = buildOutput(
        {
          schemaVersion: "1.0.0",
          generatedBy: "projectbluefin/documentation fetch-firehose",
          sourceGeneratedAt: null,
          unavailable: true,
          stateReason: `Application catalog unavailable: ${msg}`,
          stats: computeCatalogStats(osApps),
        },
        osApps,
        now,
      );
      writeJsonAtomic(OUTPUT_FILE, output);
    }
  });
}

module.exports = {
  OS_STREAM_SPECS,
  buildOsApp,
  buildOsInfo,
  buildOutput,
  computePackageDiff,
  sanitizeRemoteApp,
  isDegraded,
  readSnapshot,
  fetchFirehoseData,
};
