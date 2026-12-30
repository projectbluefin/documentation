const fs = require("fs");
const path = require("path");
const {
  readSbomCache,
  lookupVersionsForRelease,
  companionReleaseKeys,
} = require("./lib/sbom-versions");

const OUTPUT_DIR = path.join(__dirname, "..", "static", "data");
const OUTPUT_FILE = path.join(OUTPUT_DIR, "driver-versions.json");
const SBOM_FILE = path.join(OUTPUT_DIR, "sbom-attestations.json");

const CACHE_MAX_AGE_HOURS = Number(
  process.env.DRIVER_VERSIONS_CACHE_HOURS || 168,
);
const HISTORY_DAYS = Number(process.env.DRIVER_VERSIONS_HISTORY_DAYS || 90);
const FORCE_REFRESH = process.argv.includes("--force");
const SBOM_UNAVAILABLE_REASON =
  "SBOM attestation cache not found or empty — run fetch-github-sbom.js first";

const FULL_DIGEST_RE = /^sha256:[a-f0-9]{64}$/i;

// Bluefin Server cutover: v26.12.4951 is the first stable release after
// continuous main builds switched to prereleases. Cap to 7 weekly releases.
const SERVER_STABLE_CUTOFF_PUBLISHED_AT = "2026-12-23T23:34:44Z";
const SERVER_STABLE_CUTOFF_MS = Date.parse(SERVER_STABLE_CUTOFF_PUBLISHED_AT);
const SERVER_MAX_STABLE_RELEASES = 7;

const RELEASE_URL_BY_STREAM = {
  "bluefin-stable": "https://github.com/ublue-os/bluefin/releases",
  "dakota-stable": "https://github.com/projectbluefin/dakota/releases",
  "utah-testing": "https://github.com/projectbluefin/utah/releases",
  "bluefin-server": "https://github.com/projectbluefin/server/releases",
};

const RELEASE_REPO_BY_STREAM = {
  "bluefin-stable": "ublue-os/bluefin",
  "dakota-stable": "projectbluefin/dakota",
  "utah-testing": "projectbluefin/utah",
  "bluefin-server": "projectbluefin/server",
};

/**
 * Look up packageVersions from the SBOM cache for a specific stream + cacheKey.
 * cacheKey format matches fetch-github-sbom.js: e.g. "stable-20260331".
 * Returns null if not found.
 */
function lookupSbomVersionsForTag(sbomCache, sbomStreamId, cacheKey) {
  return lookupVersionsForRelease(sbomCache, sbomStreamId, cacheKey);
}

function readJsonIfExists(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return fallback;
  }
}

function cacheAgeHours(output = readJsonIfExists(OUTPUT_FILE)) {
  const generatedAt = Date.parse(output?.generatedAt || "");
  if (Number.isNaN(generatedAt)) return Number.POSITIVE_INFINITY;
  return (Date.now() - generatedAt) / (1000 * 60 * 60);
}

function writeOutput(output, outputFile = OUTPUT_FILE) {
  const outputDir = path.dirname(outputFile);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2), "utf-8");
}

function buildUnavailableOutput(reason = SBOM_UNAVAILABLE_REASON) {
  return {
    generatedAt: new Date().toISOString(),
    cacheHours: CACHE_MAX_AGE_HOURS,
    historyDays: HISTORY_DAYS,
    streams: [],
    unavailable: true,
    stateReason: reason,
  };
}

function isSbomOutput(output) {
  return (
    !output?.unavailable &&
    Array.isArray(output?.streams) &&
    output.streams.length > 0 &&
    output.streams.every((stream) => stream?.source === "sbom")
  );
}

function requiredStreamIds(sbomCache) {
  const required = ["bluefin-stable", "utah-testing"];
  for (const streamId of ["dakota-stable"]) {
    if (
      Object.keys(sbomCache?.streams?.[streamId]?.releases || {}).length > 0
    ) {
      required.push(streamId);
    }
  }
  return required;
}

function isValidCachedOutput(output, sbomCache) {
  if (!isSbomOutput(output)) return false;

  const cachedStreamIds = new Set(output.streams.map((stream) => stream?.id));
  return (
    output.streams.every((stream) => {
      if (stream.id === "bluefin-server") {
        const sbomServerHasSysexts = Object.values(
          sbomCache?.streams?.["bluefin-server"]?.releases || {},
        ).some(
          (entry) =>
            entry?.packageVersions?.sysexts &&
            Object.keys(entry.packageVersions.sysexts).length > 0,
        );
        return (
          RELEASE_URL_BY_STREAM[stream.id] &&
          stream.command === null &&
          stream.imageRef === null &&
          stream.rowCount <= SERVER_MAX_STABLE_RELEASES &&
          (!sbomServerHasSysexts || stream.latest?.sysexts != null)
        );
      }
      const expectedRef = `ghcr.io/${RELEASE_REPO_BY_STREAM[stream.id]}:${stream.id === "utah-testing" ? "testing" : "stable"}`;
      const unavailableUtah =
        stream.id === "utah-testing" &&
        stream.imageRef === null &&
        (!sbomCache ||
          !Object.keys(sbomCache.streams?.["utah-testing"]?.releases || {})
            .length);
      return (
        RELEASE_URL_BY_STREAM[stream.id] &&
        (stream.imageRef === expectedRef || unavailableUtah)
      );
    }) &&
    requiredStreamIds(sbomCache).every((streamId) =>
      cachedStreamIds.has(streamId),
    )
  );
}

function handleUnavailableCache(
  reason = SBOM_UNAVAILABLE_REASON,
  outputFile = OUTPUT_FILE,
) {
  const existing = readJsonIfExists(outputFile);
  if (isValidCachedOutput(existing, null)) {
    console.warn(
      "SBOM attestation cache unavailable. Preserving existing SBOM-derived driver versions.",
    );
    return existing;
  }

  const output = buildUnavailableOutput(reason);
  writeOutput(output, outputFile);
  console.warn(`Driver versions unavailable: ${reason}`);
  return output;
}

function rowFromSbomRelease(streamId, cacheKey, releaseEntry, nvidiaVersion) {
  const pkg = releaseEntry?.packageVersions || {};
  const datePart =
    String(cacheKey || releaseEntry?.tag || "").match(/(\d{8})/)?.[1] || null;
  let publishedAt = null;
  if (datePart) {
    publishedAt = datePart.replace(
      /(\d{4})(\d{2})(\d{2})/,
      "$1-$2-$3T00:00:00.000Z",
    );
  } else if (releaseEntry?.checkedAt) {
    publishedAt = releaseEntry.checkedAt;
  }

  return {
    stream: streamId,
    tag: releaseEntry?.tag || cacheKey,
    title: releaseEntry?.tag || cacheKey,
    releaseUrl: (() => {
      if (releaseEntry?.releaseUrl) return releaseEntry.releaseUrl;
      const tag = releaseEntry?.tag;
      const repo = RELEASE_REPO_BY_STREAM[streamId];
      return repo && typeof tag === "string" && /[.-]\d{8}$/.test(tag)
        ? `https://github.com/${repo}/releases/tag/${tag}`
        : RELEASE_URL_BY_STREAM[streamId] || null;
    })(),
    imageRef: (() => {
      if (streamId === "bluefin-server") return null;
      if (/[.-]\d{8}$/.test(releaseEntry?.tag || "")) {
        return releaseEntry?.imageRef || null;
      }
      const digest =
        typeof releaseEntry?.digest === "string" ? releaseEntry.digest : "";
      const repo = RELEASE_REPO_BY_STREAM[streamId];
      if (repo && FULL_DIGEST_RE.test(digest)) {
        return `ghcr.io/${repo}@${digest.toLowerCase()}`;
      }
      return null;
    })(),
    publishedAt,
    versions: {
      kernel: pkg.kernel || null,
      mesa: pkg.mesa || null,
      nvidia: nvidiaVersion || null,
      gnome: pkg.gnome || null,
      systemd: pkg.systemd || null,
      bootc: pkg.bootc || null,
      pipewire: pkg.pipewire || null,
      zfs: pkg.zfs || null,
      k0s: pkg.k0s || null,
      kubeadm: pkg.kubeadm || null,
      containerToolkit: pkg.containerToolkit || null,
    },
    ...(pkg.sysexts &&
    typeof pkg.sysexts === "object" &&
    Object.keys(pkg.sysexts).length > 0
      ? {
          sysexts: Object.fromEntries(
            Object.keys(pkg.sysexts)
              .sort()
              .map((key) => [key, pkg.sysexts[key] ?? null]),
          ),
        }
      : {}),
  };
}

/**
 * A companion version is valid only for the same release: the companion entry
 * under this cache key, or under the release tag the base entry links to.
 */
function resolveCompanionNvidia(nvidiaByTag, cacheKey, releaseUrl = null) {
  for (const key of companionReleaseKeys(cacheKey, releaseUrl)) {
    if (nvidiaByTag?.[key]) return nvidiaByTag[key];
  }
  return null;
}

function sameFloatingBuild(a, b) {
  const digestA = a.digest;
  const digestB = b.digest;
  if (digestA && digestB) {
    return digestA.startsWith(digestB) || digestB.startsWith(digestA);
  }
  const hasSpecificReleaseUrl =
    a.row.releaseUrl &&
    b.row.releaseUrl &&
    a.row.releaseUrl === b.row.releaseUrl &&
    /\/releases\/tag\//.test(a.row.releaseUrl);
  if (!hasSpecificReleaseUrl) return false;
  const aFull = Boolean(digestA && FULL_DIGEST_RE.test(digestA));
  const bFull = Boolean(digestB && FULL_DIGEST_RE.test(digestB));
  return aFull !== bFull;
}

function deduplicateFloatingRows(items) {
  const deduped = [];
  for (const item of items) {
    const existingIndex = deduped.findIndex((existing) =>
      sameFloatingBuild(existing, item),
    );
    if (existingIndex === -1) {
      deduped.push(item);
      continue;
    }
    const existing = deduped[existingIndex];
    const existingFull = Boolean(
      existing.digest && FULL_DIGEST_RE.test(existing.digest),
    );
    const itemFull = Boolean(item.digest && FULL_DIGEST_RE.test(item.digest));
    if (itemFull && !existingFull) {
      deduped[existingIndex] = item;
    }
  }
  return deduped;
}

function buildStreamFromSbom(
  streamId,
  name,
  subtitle,
  command,
  sbomCache,
  nvidiaByTag,
  historyDays = HISTORY_DAYS,
) {
  const stream = sbomCache?.streams?.[streamId];
  const releases = stream?.releases || {};
  const cutoff = Date.now() - historyDays * 24 * 60 * 60 * 1000;

  const allItems = Object.entries(releases)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([cacheKey, entry]) => {
      const pkg = entry?.packageVersions || {};
      const hasPackageVersions = Boolean(
        pkg.kernel || pkg.mesa || pkg.gnome || pkg.nvidia,
      );
      const companionNvidia = hasPackageVersions
        ? resolveCompanionNvidia(nvidiaByTag, cacheKey, entry?.releaseUrl)
        : null;
      const nvidiaVersion = pkg.nvidia || companionNvidia;
      return {
        row: rowFromSbomRelease(streamId, cacheKey, entry, nvidiaVersion),
        digest:
          typeof entry?.digest === "string" ? entry.digest.toLowerCase() : null,
      };
    })
    .filter(({ row }) => {
      const parsed = Date.parse(row.publishedAt || "");
      return !Number.isNaN(parsed);
    });

  const validItems = allItems.filter(({ row }) => {
    const v = row.versions || {};
    return Boolean(
      v.kernel ||
      v.mesa ||
      v.nvidia ||
      v.gnome ||
      v.systemd ||
      v.zfs ||
      v.k0s ||
      v.kubeadm,
    );
  });

  validItems.sort(
    (a, b) => Date.parse(b.row.publishedAt) - Date.parse(a.row.publishedAt),
  );

  const dedupedRows = deduplicateFloatingRows(validItems).map(({ row }) => row);

  let history;
  if (streamId === "bluefin-server") {
    history = dedupedRows
      .filter((row) => Date.parse(row.publishedAt) >= SERVER_STABLE_CUTOFF_MS)
      .slice(0, SERVER_MAX_STABLE_RELEASES);
  } else {
    const withinCutoff = dedupedRows.filter(
      (row) => Date.parse(row.publishedAt) >= cutoff,
    );
    history = withinCutoff.length < 5 ? dedupedRows.slice(0, 5) : withinCutoff;
  }

  return {
    id: streamId,
    name,
    subtitle,
    command,
    imageRef: command
      ? streamId === "bluefin-stable"
        ? "ghcr.io/ublue-os/bluefin:stable"
        : streamId === "dakota-stable"
          ? "ghcr.io/projectbluefin/dakota:stable"
          : "ghcr.io/projectbluefin/utah:testing"
      : null,
    source: "sbom",
    rowCount: history.length,
    latest: history[0] || null,
    history,
  };
}

/** NVIDIA companion releases are indexed only by their own cache key. */
function buildNvidiaMapFromSbomStream(sbomCache, streamId) {
  const stream = sbomCache?.streams?.[streamId];
  const expectedPackage = {
    "bluefin-nvidia-open-stable": "ublue-os/bluefin-nvidia-open",
    "dakota-nvidia-stable": "projectbluefin/dakota-nvidia",
    "utah-nvidia-testing": "projectbluefin/utah-nvidia",
  }[streamId];
  if (
    !expectedPackage ||
    `${stream?.org}/${stream?.package}` !== expectedPackage
  )
    return {};
  const releases = stream.releases || {};
  const map = {};
  for (const [cacheKey, entry] of Object.entries(releases)) {
    if (entry?.packageVersions?.nvidia)
      map[cacheKey] = entry.packageVersions.nvidia;
  }
  return map;
}

async function main() {
  const sbomCache = readSbomCache(SBOM_FILE);
  const hasSbomStreams =
    sbomCache?.streams &&
    typeof sbomCache.streams === "object" &&
    !Array.isArray(sbomCache.streams);
  const sbomLoaded =
    Boolean(sbomCache?.generatedAt) &&
    Boolean(hasSbomStreams) &&
    sbomCache.streams?.["bluefin-stable"]?.org === "ublue-os" &&
    sbomCache.streams["bluefin-stable"].package === "bluefin";
  if (!sbomLoaded) {
    handleUnavailableCache();
    return;
  }

  const populated = Object.values(sbomCache.streams).filter(
    (s) => Object.keys(s?.releases || {}).length > 0,
  ).length;
  if (populated === 0) {
    handleUnavailableCache(
      "SBOM attestation cache contains no release data — run fetch-github-sbom.js first",
    );
    return;
  }
  console.log(
    `SBOM attestation cache loaded (${populated}/${Object.keys(sbomCache.streams).length} streams have release data).`,
  );

  const cachedOutput = readJsonIfExists(OUTPUT_FILE);
  const ageHours = cacheAgeHours(cachedOutput);
  if (
    ageHours < CACHE_MAX_AGE_HOURS &&
    !FORCE_REFRESH &&
    isValidCachedOutput(cachedOutput, sbomCache)
  ) {
    console.log(
      `Driver versions cache is ${ageHours.toFixed(1)}h old (max ${CACHE_MAX_AGE_HOURS}h). Skipping fetch.`,
    );
    return;
  }

  const nvidiaOpenStableByTag = buildNvidiaMapFromSbomStream(
    sbomCache,
    "bluefin-nvidia-open-stable",
  );
  console.log(
    `Nvidia-open stable map: ${Object.keys(nvidiaOpenStableByTag).length} entries`,
  );

  const stableStream = buildStreamFromSbom(
    "bluefin-stable",
    "Bluefin",
    "Current stable stream from ublue-os/bluefin.",
    "sudo bootc switch ghcr.io/ublue-os/bluefin:stable --enforce-container-sigpolicy",
    sbomCache,
    nvidiaOpenStableByTag,
  );

  const hasSbomDakota =
    Object.keys(sbomCache.streams?.["dakota-stable"]?.releases || {}).length >
    0;
  const dakotaNvidiaByTag = buildNvidiaMapFromSbomStream(
    sbomCache,
    "dakota-nvidia-stable",
  );
  console.log(
    `Dakota nvidia map: ${Object.keys(dakotaNvidiaByTag).length} entries`,
  );
  const dakotaStream = hasSbomDakota
    ? buildStreamFromSbom(
        "dakota-stable",
        "Dakota",
        "GNOME OS-based image from projectbluefin/dakota.",
        "sudo bootc switch --enforce-container-sigpolicy ghcr.io/projectbluefin/dakota:stable",
        sbomCache,
        dakotaNvidiaByTag,
      )
    : null;

  const hasSbomUtah =
    Object.keys(sbomCache.streams?.["utah-testing"]?.releases || {}).length > 0;
  const utahNvidiaByTag = buildNvidiaMapFromSbomStream(
    sbomCache,
    "utah-nvidia-testing",
  );
  console.log(
    `Utah nvidia map: ${Object.keys(utahNvidiaByTag).length} entries`,
  );
  const utahStream = buildStreamFromSbom(
    "utah-testing",
    "Utah",
    "Project Hummingbird-based image from projectbluefin/utah.",
    hasSbomUtah
      ? "sudo bootc switch --enforce-container-sigpolicy ghcr.io/projectbluefin/utah:testing"
      : null,
    sbomCache,
    utahNvidiaByTag,
  );
  const hasSbomServer =
    Object.keys(sbomCache.streams?.["bluefin-server"]?.releases || {}).length >
    0;
  const serverStream = hasSbomServer
    ? buildStreamFromSbom(
        "bluefin-server",
        "Bluefin Server",
        "FSDK-based DDI server image from projectbluefin/server.",
        null,
        sbomCache,
        {},
      )
    : null;

  const output = {
    generatedAt: new Date().toISOString(),
    cacheHours: CACHE_MAX_AGE_HOURS,
    historyDays: HISTORY_DAYS,
    streams: [
      ...(dakotaStream ? [dakotaStream] : []),
      ...(serverStream ? [serverStream] : []),
      stableStream,
      utahStream,
    ],
  };
  writeOutput(output);
  console.log(`Driver versions data saved to ${OUTPUT_FILE} (SBOM-only)`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    handleUnavailableCache(`Driver versions generation failed: ${err.message}`);
  });
}

module.exports = {
  SERVER_STABLE_CUTOFF_PUBLISHED_AT,
  SERVER_MAX_STABLE_RELEASES,
  buildUnavailableOutput,
  lookupSbomVersionsForTag,
  rowFromSbomRelease,
  buildStreamFromSbom,
  buildNvidiaMapFromSbomStream,
  resolveCompanionNvidia,
  cacheAgeHours,
  isValidCachedOutput,
  handleUnavailableCache,
};
