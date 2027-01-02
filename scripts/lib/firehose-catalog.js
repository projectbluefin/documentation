/**
 * Self-hosted Bluefin application catalog builder.
 *
 * Derived from castrojo/bluefin-releases (https://github.com/castrojo/bluefin-releases),
 * originally written in Go and licensed under the Apache License, Version 2.0.
 *
 * Copyright castrojo/bluefin-releases contributors
 * Copyright Project Bluefin contributors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Builds the non-OS application catalog directly from public upstream sources:
 *   1. Flatpak list from projectbluefin/common (preinstall.d, with Brewfile fallback)
 *      enriched via Flathub API v2.
 *   2. Homebrew formulae and casks from projectbluefin/common Brewfiles enriched via
 *      formulae.brew.sh, plus custom taps (projectbluefin/homebrew-tap,
 *      ublue-os/homebrew-tap, ublue-os/homebrew-experimental-tap).
 *   3. Upstream release history from GitHub Releases, GitLab Releases, and
 *      Mozilla product-details JSON (for Firefox and Thunderbird).
 */

"use strict";

const {
  githubToken,
  githubHeaders,
  mapWithConcurrency,
  retryWithBackoff,
} = require("./request-queue.js");
const SOURCE_OVERRIDES_FILE = require("./firehose-source-overrides.json");

const COMMON_OWNER = "projectbluefin";
const COMMON_REPO = "common";
const COMMON_BRANCH = "main";

const FLATPAK_PREINSTALL_DIR =
  "system_files/bluefin/usr/share/flatpak/preinstall.d";
const FLATPAK_FALLBACK_BREWFILE =
  "system_files/bluefin/usr/share/ublue-os/homebrew/system-flatpaks.Brewfile";

const HOMEBREW_BREWFILES = [
  "system_files/shared/usr/share/ublue-os/homebrew/cli.Brewfile",
  "system_files/shared/usr/share/ublue-os/homebrew/ai-tools.Brewfile",
  "system_files/shared/usr/share/ublue-os/homebrew/k8s-tools.Brewfile",
  "system_files/shared/usr/share/ublue-os/homebrew/ide.Brewfile",
  "system_files/shared/usr/share/ublue-os/homebrew/preinstall.d/system-cli.Brewfile",
];

const HOMEBREW_TAPS = [
  { owner: "projectbluefin", repo: "homebrew-tap", experimental: false },
  { owner: "ublue-os", repo: "homebrew-tap", experimental: false },
  { owner: "ublue-os", repo: "homebrew-experimental-tap", experimental: true },
];

const FLATHUB_API_BASE = "https://flathub.org/api/v2";
const HOMEBREW_API_BASE = "https://formulae.brew.sh/api";
const MOZILLA_PRODUCT_DETAILS_BASE = "https://product-details.mozilla.org/1.0";
const USER_AGENT = "Bluefin-Docs-Build";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RELEASES_PER_APP = 5;
const WIDESPREAD_MIN_FAILURES = 3;
const WIDESPREAD_FAILURE_RATIO = 0.25;

// Short Homebrew aliases used in Bluefin Brewfiles whose formulae.brew.sh JSON
// endpoints live under the canonical formula name.
const FORMULA_ALIASES = {
  nvim: "neovim",
  kubectl: "kubernetes-cli",
};

const SOURCE_OVERRIDES = SOURCE_OVERRIDES_FILE.overrides || {};

// ── Pure parsers and helpers ────────────────────────────────────────────────

/**
 * Parse a flatpak-preinstall(1) INI file.
 * Extracts the app ID from `[Flatpak Preinstall <AppID>]` and whether it is a runtime.
 */
function parseFlatpakPreinstall(content) {
  if (typeof content !== "string") return null;
  const header = /^\s*\[Flatpak Preinstall\s+([^\]]+)\]/m.exec(content);
  if (!header) return null;
  const appId = header[1].trim();
  if (!appId) return null;
  const runtimeMatch = /^\s*IsRuntime\s*=\s*(true|false)\s*$/im.exec(content);
  const isRuntime = runtimeMatch
    ? runtimeMatch[1].toLowerCase() === "true"
    : false;
  return { appId, isRuntime };
}

/**
 * Parse a Brewfile and extract non-commented `flatpak "<id>"` entries.
 */
function parseFlatpakBrewfile(content) {
  if (typeof content !== "string") return [];
  const ids = [];
  const seen = new Set();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^flatpak\s+["']([^"']+)["']/.exec(line);
    if (match && !seen.has(match[1])) {
      seen.add(match[1]);
      ids.push(match[1]);
    }
  }
  return ids;
}

/**
 * Parse a Brewfile and extract non-commented `brew "<pkg>"` and `cask "<pkg>"` entries.
 * Ignores `tap`, `vscode`, and `flatpak` lines.
 */
function parseHomebrewBrewfile(content) {
  if (typeof content !== "string") return [];
  const entries = [];
  const seen = new Set();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^(brew|cask)\s+["']([^"']+)["']/.exec(line);
    if (!match) continue;
    const kind = match[1] === "cask" ? "cask" : "formula";
    const name = match[2].trim();
    const key = `${kind}:${name}`;
    if (name && !seen.has(key)) {
      seen.add(key);
      entries.push({ kind, name });
    }
  }
  return entries;
}

/**
 * Extract a GitHub or GitLab source repository reference from an arbitrary URL.
 * Returns `{ type, url, owner, repo }` or null when the URL is not a supported forge.
 */
function extractRepoFromUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();

  // GitHub: https://github.com/owner/repo[.git][/...]
  const ghMatch = /github\.com[/:]([^/\s"'?#]+)\/([^/\s"'?#]+)/i.exec(trimmed);
  if (ghMatch) {
    const owner = ghMatch[1];
    const repo = ghMatch[2].replace(/\.git$/i, "");
    if (owner && repo) {
      return {
        type: "github",
        url: `https://github.com/${owner}/${repo}`,
        owner,
        repo,
      };
    }
  }

  // GitLab (gitlab.com, gitlab.gnome.org, etc.)
  const glMatch =
    /https?:\/\/(gitlab\.[^/\s"'?#]+)\/([^/\s"'?#]+)\/([^/\s"'?#]+)/i.exec(
      trimmed,
    );
  if (glMatch) {
    const host = glMatch[1].toLowerCase();
    const owner = glMatch[2];
    const repo = glMatch[3].replace(/\.git$/i, "");
    if (owner && repo && repo !== "-") {
      return {
        type: "gitlab",
        url: `https://${host}/${owner}/${repo}`,
        owner,
        repo,
      };
    }
  }

  return null;
}

/**
 * Resolve the upstream source repository for a Flatpak app.
 * Checks curated overrides first, then falls back to Flathub appstream URLs
 * (`vcs_browser` → `homepage` → `bugtracker` → any other URL).
 */
function extractSourceRepo(appId, details, overrides = SOURCE_OVERRIDES) {
  if (appId && overrides && overrides[appId]) {
    const o = overrides[appId];
    return {
      type: o.type,
      url: o.url,
      owner: o.owner,
      repo: o.repo,
    };
  }

  const urls = details?.urls;
  if (!urls || typeof urls !== "object") return null;

  const preferredKeys = ["vcs_browser", "homepage", "bugtracker"];
  const candidates = [
    ...preferredKeys.map((k) => urls[k]).filter(Boolean),
    ...Object.entries(urls)
      .filter(([k]) => !preferredKeys.includes(k))
      .map(([, v]) => v)
      .filter(Boolean),
  ];

  for (const candidate of candidates) {
    const repo = extractRepoFromUrl(candidate);
    if (repo) return repo;
  }

  return null;
}

/**
 * Parse a Homebrew tap `.rb` formula or cask file for metadata.
 */
function parseRubyFormula(content) {
  if (typeof content !== "string") {
    return {
      description: null,
      homepage: null,
      version: null,
      sourceRepo: null,
    };
  }

  const descMatch = /^\s*desc\s+["']([^"']+)["']/m.exec(content);
  const homepageMatch = /^\s*homepage\s+["']([^"']+)["']/m.exec(content);
  const versionMatch = /^\s*version\s+["']([^"']+)["']/m.exec(content);

  let version = versionMatch ? versionMatch[1].trim() : null;
  if (!version) {
    const urlVerMatch = /url\s+["'][^"']*[/-]v?(\d+\.\d+(?:\.\d+)?)/i.exec(
      content,
    );
    if (urlVerMatch) version = urlVerMatch[1];
  }

  let sourceRepo = null;
  const repoRe =
    /(?:https?:\/\/(?:github\.com|gitlab\.[^/\s"']+)|github\.com:)[^\s"']+/gi;
  const matches = content.match(repoRe) || [];
  for (const raw of matches) {
    const parsed = extractRepoFromUrl(raw);
    if (!parsed) continue;
    // Skip tap repositories themselves (e.g. ublue-os/homebrew-tap)
    if (parsed.repo.includes("homebrew-")) continue;
    sourceRepo = parsed;
    break;
  }

  return {
    description: descMatch ? descMatch[1].trim() : null,
    homepage: homepageMatch ? homepageMatch[1].trim() : null,
    version,
    sourceRepo,
  };
}

/**
 * Check whether a Homebrew formula from formulae.brew.sh supports Linux.
 */
function isLinuxCompatibleFormula(formula) {
  const files = formula?.bottle?.stable?.files;
  if (!files || typeof files !== "object") return true;
  const keys = Object.keys(files);
  if (keys.length === 0) return true;
  return keys.some((k) => k.toLowerCase().includes("linux"));
}

/**
 * Normalize a timestamp or date string into an ISO 8601 UTC string.
 * Returns null rather than fabricating a date when the input is invalid.
 */
function normalizeDate(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const str = String(value).trim();
  if (/^\d{9,10}$/.test(str)) {
    const d = new Date(Number(str) * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(`${str}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Convert Flathub appstream releases into normalized FirehoseRelease entries.
 * Never fabricates a date when Flathub omits timestamp and date.
 */
function convertFlathubReleases(releases, maxReleases = MAX_RELEASES_PER_APP) {
  if (!Array.isArray(releases)) return [];
  const result = [];
  for (const rel of releases.slice(0, maxReleases)) {
    if (!rel || !rel.version) continue;
    const date = normalizeDate(rel.timestamp) || normalizeDate(rel.date);
    result.push({
      version: String(rel.version),
      title: `Version ${rel.version}`,
      date,
      description: typeof rel.description === "string" ? rel.description : null,
      url: typeof rel.url === "string" ? rel.url : null,
      type: "appstream",
    });
  }
  return result;
}

/**
 * Escape plain text so upstream release notes that arrive as Markdown can be
 * wrapped safely before sanitization.
 */
function plainTextToParagraphHtml(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const escaped = text
    .slice(0, 1500)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<p>${escaped.replace(/\r?\n\r?\n+/g, "</p><p>").replace(/\r?\n/g, "<br>")}</p>`;
}

/**
 * Build up to `maxReleases` Mozilla release entries from product-details JSON.
 */
function buildMozillaReleases(
  versionsData,
  majorHistory,
  stabilityHistory,
  product,
  maxReleases = MAX_RELEASES_PER_APP,
) {
  const isFirefox = product === "firefox";
  const latestVersion = isFirefox
    ? versionsData?.LATEST_FIREFOX_VERSION
    : versionsData?.LATEST_THUNDERBIRD_VERSION;
  const label = isFirefox ? "Firefox" : "Thunderbird";
  const urlFor = (ver) =>
    isFirefox
      ? `https://www.mozilla.org/en-US/firefox/${ver}/releasenotes/`
      : `https://www.thunderbird.net/en-US/thunderbird/${ver}/releasenotes/`;

  const combined = new Map();
  for (const source of [majorHistory, stabilityHistory]) {
    if (!source || typeof source !== "object") continue;
    for (const [ver, dateStr] of Object.entries(source)) {
      const iso = normalizeDate(dateStr);
      if (iso) combined.set(ver, iso);
    }
  }

  // Filter out older ESR branches when a newer latest major version is known
  const latestMajor =
    typeof latestVersion === "string"
      ? parseInt(latestVersion.split(".")[0], 10)
      : NaN;
  const minMajor = Number.isFinite(latestMajor) ? latestMajor - 3 : 0;

  const entries = [...combined.entries()]
    .filter(([ver]) => {
      const maj = parseInt(ver.split(".")[0], 10);
      return Number.isFinite(maj) && maj >= minMajor;
    })
    .sort((a, b) => b[1].localeCompare(a[1]) || b[0].localeCompare(a[0]));

  // Ensure latestVersion appears first when known
  if (typeof latestVersion === "string" && latestVersion) {
    const latestDate = combined.get(latestVersion) || null;
    const withoutLatest = entries.filter(([v]) => v !== latestVersion);
    entries.length = 0;
    entries.push([latestVersion, latestDate], ...withoutLatest);
  }

  return entries.slice(0, maxReleases).map(([version, date]) => ({
    version,
    title: `${label} ${version}`,
    date,
    description: null,
    url: urlFor(version),
    type: "mozilla-release",
  }));
}

/**
 * Remove `appstream` releases whenever actual upstream repo releases exist.
 */
function deduplicateReleases(apps) {
  return apps.map((app) => {
    if (!Array.isArray(app.releases) || app.releases.length === 0) return app;
    const hasRepoReleases = app.releases.some(
      (r) =>
        r.type === "github-release" ||
        r.type === "gitlab-release" ||
        r.type === "mozilla-release",
    );
    if (!hasRepoReleases) return app;
    return {
      ...app,
      releases: app.releases.filter((r) => r.type !== "appstream"),
    };
  });
}

/**
 * Check whether an upstream release tag matches a Homebrew packaged version
 * (e.g. `v0.26.0` or `rust-v0.180.0` matching `0.26.0`/`0.180.0`), while
 * rejecting unrelated products or prereleases from the same repository.
 */
function releaseMatchesVersion(releaseVersion, packagedVersion) {
  if (
    typeof releaseVersion !== "string" ||
    typeof packagedVersion !== "string"
  ) {
    return false;
  }
  const [wanted, build] = packagedVersion.split(",").map((s) => s.trim());
  if (!wanted) return false;
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escaped = escape(wanted.replace(/^v/i, ""));
  // Casks write "6.5.0,4" where the release tag says "6.5.0-4".
  const suffix = build ? `(?:-${escape(build)})?` : "";
  const pattern = new RegExp(`(?:^|[^a-zA-Z0-9])v?${escaped}${suffix}$`, "i");
  return pattern.test(releaseVersion.trim());
}

/**
 * Sort each app's releases newest-first and propagate the latest release
 * version and date to top-level fields. For Homebrew packages, keep the
 * version Homebrew installs and only borrow a date from a matching release.
 */
function normalizeReleaseDates(apps) {
  return apps.map((app) => {
    if (!Array.isArray(app.releases) || app.releases.length === 0) return app;
    const sorted = [...app.releases].sort((a, b) => {
      const ad = a.date || "";
      const bd = b.date || "";
      if (ad && bd && ad !== bd) return bd.localeCompare(ad);
      if (bd && !ad) return 1;
      if (ad && !bd) return -1;
      return 0;
    });
    if (app.packageType === "homebrew" && app.currentReleaseVersion) {
      const match = sorted.find((r) =>
        releaseMatchesVersion(r.version, app.currentReleaseVersion),
      );
      const date = match?.date || null;
      return {
        ...app,
        releases: sorted,
        currentReleaseDate: date,
        updatedAt: date,
      };
    }
    const latest = sorted[0];
    return {
      ...app,
      releases: sorted,
      currentReleaseDate: latest.date || app.currentReleaseDate || null,
      currentReleaseVersion:
        latest.version || app.currentReleaseVersion || null,
      updatedAt: latest.date || app.updatedAt || null,
    };
  });
}

/**
 * Compute top-level catalog statistics matching the FirehoseData contract.
 */
function computeCatalogStats(apps) {
  let appsWithGitHubRepo = 0;
  let appsWithGitLabRepo = 0;
  let appsWithChangelogs = 0;
  let totalReleases = 0;

  for (const app of apps) {
    if (app.sourceRepo?.type === "github") appsWithGitHubRepo++;
    else if (app.sourceRepo?.type === "gitlab") appsWithGitLabRepo++;
    else if (Array.isArray(app.releases)) {
      // Fallback for retained snapshots that predate persisted sourceRepo
      if (app.releases.some((r) => r.type === "github-release")) {
        appsWithGitHubRepo++;
      } else if (app.releases.some((r) => r.type === "gitlab-release")) {
        appsWithGitLabRepo++;
      }
    }

    if (Array.isArray(app.releases) && app.releases.length > 0) {
      appsWithChangelogs++;
      totalReleases += app.releases.length;
    }
  }

  return {
    appsTotal: apps.length,
    appsWithGitHubRepo,
    appsWithGitLabRepo,
    appsWithChangelogs,
    totalReleases,
  };
}

/**
 * Extract the real collection timestamp of a saved snapshot.
 * Prefers `sourceGeneratedAt`; falls back to `generatedAt` only when
 * `sourceGeneratedAt` is absent and the snapshot is not marked unavailable.
 */
function snapshotCollectedAt(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return null;
  if (
    typeof snapshot.sourceGeneratedAt === "string" &&
    Number.isFinite(Date.parse(snapshot.sourceGeneratedAt))
  ) {
    return snapshot.sourceGeneratedAt;
  }
  if (
    !snapshot.unavailable &&
    typeof snapshot.generatedAt === "string" &&
    Number.isFinite(Date.parse(snapshot.generatedAt))
  ) {
    return snapshot.generatedAt;
  }
  return null;
}

/**
 * Return non-OS apps from a saved snapshot.
 */
function nonOsAppsFrom(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.apps)) return [];
  return snapshot.apps.filter(
    (app) =>
      app && app.packageType !== "os" && app.packageType !== "os-release",
  );
}

/**
 * Pick the newest valid last-good snapshot from an array of candidate payloads
 * (e.g. gitignored CI cache + git-tracked seed).
 */
function selectLastGoodSnapshot(candidates) {
  let best = null;
  let bestTime = -Infinity;
  let bestIsDegraded = true;

  for (const candidate of candidates) {
    if (!candidate || candidate.unavailable === true) continue;
    const apps = nonOsAppsFrom(candidate);
    if (apps.length === 0) continue;
    const collectedAt = snapshotCollectedAt(candidate);
    const ts = collectedAt ? Date.parse(collectedAt) : 0;
    const degraded = Boolean(candidate.stateReason || candidate.keptFrom);
    if (ts > bestTime || (ts === bestTime && bestIsDegraded && !degraded)) {
      bestTime = ts;
      bestIsDegraded = degraded;
      best = {
        apps,
        collectedAt,
        snapshot: candidate,
      };
    }
  }

  return best;
}

function stripInternalRefreshFlags(app) {
  if (!app || typeof app !== "object") return app;
  const {
    refreshFailed: _rf,
    refreshFailureReason: _rfr,
    releaseRefreshFailed: _rrf,
    releaseRefreshSystemic: _rrs,
    releaseRefreshReason: _rrr,
    ...clean
  } = app;
  return clean;
}

function isReleaseLookupCandidate(app) {
  if (!app || app.refreshFailed) return false;
  if (
    app.sourceRepo?.type === "github" &&
    app.sourceRepo.owner &&
    app.sourceRepo.repo
  ) {
    return true;
  }
  if (
    app.sourceRepo?.type === "gitlab" &&
    app.sourceRepo.url &&
    app.sourceRepo.owner &&
    app.sourceRepo.repo
  ) {
    return true;
  }
  return (
    app.id === "org.mozilla.firefox" || app.id === "org.mozilla.Thunderbird"
  );
}

function hasReleaseData(app) {
  return Boolean(
    app &&
    (app.currentReleaseDate ||
      (Array.isArray(app.releases) && app.releases.length > 0)),
  );
}

/**
 * Reconcile freshly fetched Flatpak and Homebrew sections against the last good
 * snapshot. Never replaces good retained data with empty arrays or poorer
 * release data, and never stamps retained data with a fresh collection date.
 * Isolated single-app lookup failures retain prior release history without
 * holding back the rest of the catalog; widespread or systemic failures keep
 * the prior collection date and record an explicit stateReason.
 */
function reconcileCatalogSections({
  flatpakResult,
  homebrewResult,
  lastGood,
  nowIso,
}) {
  const flatpakOk =
    flatpakResult &&
    !flatpakResult.error &&
    Array.isArray(flatpakResult.apps) &&
    flatpakResult.apps.length > 0;
  const homebrewOk =
    homebrewResult &&
    !homebrewResult.error &&
    Array.isArray(homebrewResult.apps) &&
    homebrewResult.apps.length > 0;

  const priorFlatpaks = lastGood
    ? lastGood.apps.filter((a) => a.packageType === "flatpak")
    : [];
  const priorHomebrew = lastGood
    ? lastGood.apps.filter((a) => a.packageType === "homebrew")
    : [];
  const priorAt = lastGood?.collectedAt || null;

  const reasons = [];
  let keptPrevious = false;

  let flatpaks = [];
  if (flatpakOk) {
    flatpaks = flatpakResult.apps;
  } else {
    const errMsg =
      flatpakResult?.error || "Flatpak catalog returned zero entries";
    if (priorFlatpaks.length > 0) {
      flatpaks = priorFlatpaks;
      keptPrevious = true;
      reasons.push(
        `kept previous Flatpak data from ${priorAt ?? "an earlier run"}: ${errMsg}`,
      );
    } else {
      reasons.push(`Flatpak catalog unavailable: ${errMsg}`);
    }
  }

  let homebrew = [];
  if (homebrewOk) {
    homebrew = homebrewResult.apps;
  } else {
    const errMsg =
      homebrewResult?.error || "Homebrew catalog returned zero entries";
    if (priorHomebrew.length > 0) {
      homebrew = priorHomebrew;
      keptPrevious = true;
      reasons.push(
        `kept previous Homebrew data from ${priorAt ?? "an earlier run"}: ${errMsg}`,
      );
    } else {
      reasons.push(`Homebrew catalog unavailable: ${errMsg}`);
    }
  }

  const priorById = new Map((lastGood?.apps || []).map((a) => [a.id, a]));
  let totalMetadataCandidates = 0;
  let metadataFailedCount = 0;
  let releaseAttemptedCount = 0;
  let releaseFailedCount = 0;
  const systemicReasons = new Set();
  const releaseFailureReasons = new Set();

  const apps = [...flatpaks, ...homebrew].flatMap((app) => {
    if (app.refreshFailed) {
      totalMetadataCandidates++;
      metadataFailedCount++;
      const prior = priorById.get(app.id);
      if (prior) return [stripInternalRefreshFlags(prior)];
      return app.name ? [stripInternalRefreshFlags(app)] : [];
    }

    totalMetadataCandidates++;
    if (isReleaseLookupCandidate(app)) {
      releaseAttemptedCount++;
    }

    if (app.releaseRefreshFailed) {
      releaseFailedCount++;
      if (app.releaseRefreshSystemic && app.releaseRefreshReason) {
        systemicReasons.add(app.releaseRefreshReason);
      } else if (app.releaseRefreshReason) {
        releaseFailureReasons.add(app.releaseRefreshReason);
      }
      const prior = priorById.get(app.id);
      if (prior && hasReleaseData(prior)) {
        // Flathub can report a newer version even when the release host fails.
        // Keep the saved history so the cache retains upstream release notes.
        if (
          app.packageType === "flatpak" &&
          app.currentReleaseVersion?.trim() &&
          Date.parse(app.currentReleaseDate) >
            Date.parse(prior.currentReleaseDate)
        ) {
          return [
            {
              ...stripInternalRefreshFlags(prior),
              currentReleaseVersion: app.currentReleaseVersion,
              currentReleaseDate: app.currentReleaseDate,
              updatedAt: app.currentReleaseDate,
            },
          ];
        }
        return [stripInternalRefreshFlags(prior)];
      }
    }

    return [stripInternalRefreshFlags(app)];
  });

  const widespreadMetadataFailure =
    metadataFailedCount > 0 &&
    (metadataFailedCount >= WIDESPREAD_MIN_FAILURES ||
      (totalMetadataCandidates > 0 &&
        metadataFailedCount / totalMetadataCandidates >=
          WIDESPREAD_FAILURE_RATIO));

  const widespreadReleaseFailure =
    systemicReasons.size > 0 ||
    (releaseFailedCount > 0 &&
      (releaseFailedCount >= WIDESPREAD_MIN_FAILURES ||
        (releaseAttemptedCount > 0 &&
          releaseFailedCount / releaseAttemptedCount >=
            WIDESPREAD_FAILURE_RATIO)));

  if (widespreadMetadataFailure) {
    if (priorAt) {
      keptPrevious = true;
      reasons.push(
        `kept previous app data from ${priorAt}: ${metadataFailedCount} app lookups failed`,
      );
    } else {
      reasons.push(
        `incomplete catalog refresh: ${metadataFailedCount} app lookups failed`,
      );
    }
  }

  if (widespreadReleaseFailure) {
    const detailParts =
      systemicReasons.size > 0
        ? [...systemicReasons]
        : [...releaseFailureReasons];
    const detail =
      detailParts.length > 0
        ? `${detailParts.join("; ")} (${releaseFailedCount} release lookups failed)`
        : `${releaseFailedCount} release lookups failed`;
    if (priorAt) {
      keptPrevious = true;
      reasons.push(`kept previous release data from ${priorAt}: ${detail}`);
    } else {
      reasons.push(`incomplete release refresh: ${detail}`);
    }
  }

  if (!flatpakOk && !homebrewOk) {
    if (apps.length > 0) {
      return {
        apps,
        sourceGeneratedAt: priorAt,
        keptFrom: priorAt,
        unavailable: false,
        stateReason: reasons.join("; "),
      };
    }
    return {
      apps: [],
      sourceGeneratedAt: null,
      keptFrom: null,
      unavailable: true,
      stateReason: reasons.join("; "),
    };
  }

  if (keptPrevious) {
    return {
      apps,
      // Do not present retained old entries as freshly collected
      sourceGeneratedAt: priorAt,
      keptFrom: priorAt,
      unavailable: false,
      stateReason: reasons.join("; "),
    };
  }

  if (widespreadMetadataFailure || widespreadReleaseFailure) {
    return {
      apps,
      sourceGeneratedAt: null,
      keptFrom: null,
      unavailable: false,
      stateReason: reasons.join("; "),
    };
  }

  return {
    apps,
    sourceGeneratedAt: nowIso,
    keptFrom: null,
    unavailable: false,
    stateReason: reasons.length > 0 ? reasons.join("; ") : null,
  };
}

// ── Network fetchers ────────────────────────────────────────────────────────

/**
 * True when GitHub refused a request because of a rate limit. A 403 can also
 * come from one owner's own access rules, which says nothing about the others.
 */
async function isRateLimitResponse(res) {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  if (
    res.headers.get("x-ratelimit-remaining") === "0" ||
    res.headers.has("retry-after")
  ) {
    return true;
  }
  const body = await res.text().catch(() => "");
  return /rate limit/i.test(body);
}

async function fetchJson(url, { headers = {}, fetchImpl = fetch } = {}) {
  return retryWithBackoff(
    async () => {
      const res = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status === 404) return { status: 404, data: null, res };
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} ${res.statusText} (${url})`);
        err.status = res.status;
        err.rateLimited = await isRateLimitResponse(res);
        throw err;
      }
      return { status: res.status, data: await res.json(), res };
    },
    { maxRetries: 2 },
  );
}

async function fetchText(url, { headers = {}, fetchImpl = fetch } = {}) {
  return retryWithBackoff(
    async () => {
      const res = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (res.status === 404) return { status: 404, text: null, res };
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} ${res.statusText} (${url})`);
        err.status = res.status;
        throw err;
      }
      return { status: res.status, text: await res.text(), res };
    },
    { maxRetries: 2 },
  );
}

function ghApiHeaders() {
  return githubHeaders(githubToken(), {
    accept: "application/vnd.github+json",
    apiVersion: "2022-11-28",
  });
}

function rawGithubUrl(owner, repo, branch, filePath) {
  return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
}

/**
 * Discover Bluefin system Flatpak IDs from projectbluefin/common.
 * Reads `preinstall.d/*.preinstall` first and falls back to `system-flatpaks.Brewfile`.
 */
async function discoverFlatpakIds({ fetchImpl = fetch } = {}) {
  const listUrl = `https://api.github.com/repos/${COMMON_OWNER}/${COMMON_REPO}/contents/${FLATPAK_PREINSTALL_DIR}`;
  try {
    const { status, data } = await fetchJson(listUrl, {
      headers: ghApiHeaders(),
      fetchImpl,
    });
    if (status === 200 && Array.isArray(data)) {
      const preinstallFiles = data
        .filter(
          (entry) =>
            entry?.type === "file" &&
            typeof entry?.name === "string" &&
            entry.name.endsWith(".preinstall"),
        )
        .sort((a, b) => a.name.localeCompare(b.name));

      const parsed = await mapWithConcurrency(
        preinstallFiles,
        async (entry) => {
          const rawUrl =
            entry.download_url ||
            rawGithubUrl(
              COMMON_OWNER,
              COMMON_REPO,
              COMMON_BRANCH,
              `${FLATPAK_PREINSTALL_DIR}/${entry.name}`,
            );
          const { text } = await fetchText(rawUrl, { fetchImpl });
          return parseFlatpakPreinstall(text);
        },
        { concurrency: 8 },
      );

      const ids = [];
      const seen = new Set();
      for (const item of parsed) {
        if (!item || item.isRuntime) continue;
        if (!seen.has(item.appId)) {
          seen.add(item.appId);
          ids.push(item.appId);
        }
      }
      if (ids.length > 0) return ids;
    }
  } catch (err) {
    console.warn(
      `fetch-firehose: preinstall.d listing failed (${err.message}), trying system-flatpaks.Brewfile fallback`,
    );
  }

  const fallbackUrl = rawGithubUrl(
    COMMON_OWNER,
    COMMON_REPO,
    COMMON_BRANCH,
    FLATPAK_FALLBACK_BREWFILE,
  );
  const { text } = await fetchText(fallbackUrl, { fetchImpl });
  if (!text) {
    throw new Error("Could not read Flatpak list from projectbluefin/common");
  }
  const ids = parseFlatpakBrewfile(text).filter(
    (id) => !id.startsWith("org.gtk.Gtk3theme."),
  );
  if (ids.length === 0) {
    throw new Error("Flatpak Brewfile returned zero app IDs");
  }
  return ids;
}

/**
 * Fetch Flatpak apps from Flathub AppStream API v2.
 */
async function fetchFlatpakApps({ fetchImpl = fetch, nowIso } = {}) {
  const fetchedAt = nowIso || new Date().toISOString();
  const appIds = await discoverFlatpakIds({ fetchImpl });

  const results = await mapWithConcurrency(
    appIds,
    async (appId) => {
      try {
        const { status, data } = await fetchJson(
          `${FLATHUB_API_BASE}/appstream/${encodeURIComponent(appId)}`,
          { fetchImpl },
        );
        if (status === 404 || !data) return null;

        const releases = convertFlathubReleases(data.releases);
        const latest = releases[0] || null;
        const sourceRepo = extractSourceRepo(appId, data);
        const verified =
          data?.metadata?.["flathub::verification::verified"] === "true" ||
          data?.metadata?.["flathub::verification::verified"] === true;

        return {
          id: appId,
          name: data.name || appId,
          summary: data.summary || null,
          description: data.description || null,
          icon: data.icon || null,
          updatedAt: latest?.date || null,
          currentReleaseVersion: latest?.version || null,
          currentReleaseDate: latest?.date || null,
          sourceRepo,
          releases,
          fetchedAt,
          isVerified: verified,
          appSet: "core",
          packageType: "flatpak",
        };
      } catch (err) {
        console.warn(
          `fetch-firehose: Flathub lookup failed for ${appId}: ${err.message}`,
        );
        return {
          id: appId,
          packageType: "flatpak",
          refreshFailed: true,
          refreshFailureReason: `Flathub lookup failed (${err.message})`,
        };
      }
    },
    { concurrency: 8 },
  );

  const apps = results.filter(Boolean);
  if (apps.length === 0 || apps.every((app) => app.refreshFailed)) {
    throw new Error("Flathub AppStream API returned zero applications");
  }
  return apps;
}

/**
 * Fetch curated Homebrew formulae/casks from projectbluefin/common Brewfiles
 * and enrich core packages via formulae.brew.sh.
 */
async function fetchCuratedHomebrewApps({ fetchImpl = fetch, nowIso } = {}) {
  const fetchedAt = nowIso || new Date().toISOString();
  const brewfileResults = await mapWithConcurrency(
    HOMEBREW_BREWFILES,
    async (filePath) => {
      try {
        const { text } = await fetchText(
          rawGithubUrl(COMMON_OWNER, COMMON_REPO, COMMON_BRANCH, filePath),
          { fetchImpl },
        );
        return text ? parseHomebrewBrewfile(text) : [];
      } catch (err) {
        console.warn(
          `fetch-firehose: failed to fetch ${filePath}: ${err.message}`,
        );
        throw err;
      }
    },
    { concurrency: 5 },
  );

  const entries = [];
  const seen = new Set();
  for (const list of brewfileResults) {
    for (const item of list) {
      const key = `${item.kind}:${item.name}`;
      if (!seen.has(key)) {
        seen.add(key);
        entries.push(item);
      }
    }
  }

  const apps = await mapWithConcurrency(
    entries,
    async (entry) => {
      const { kind, name } = entry;

      // Custom tap entry (contains "/"): leave to tap scanner if from a tracked tap,
      // otherwise emit a minimal entry.
      if (name.includes("/")) {
        const parts = name.split("/");
        const shortName = parts[parts.length - 1];
        return {
          id: `homebrew-${name.replace(/\//g, "-")}`,
          name: shortName,
          summary: `Homebrew ${kind}: ${shortName}`,
          description: null,
          icon: null,
          updatedAt: null,
          currentReleaseVersion: null,
          currentReleaseDate: null,
          sourceRepo: null,
          releases: [],
          fetchedAt,
          isVerified: false,
          appSet: null,
          packageType: "homebrew",
        };
      }

      const lookupName =
        kind === "formula" ? FORMULA_ALIASES[name] || name : name;
      const endpoint =
        kind === "cask"
          ? `${HOMEBREW_API_BASE}/cask/${encodeURIComponent(lookupName)}.json`
          : `${HOMEBREW_API_BASE}/formula/${encodeURIComponent(lookupName)}.json`;

      try {
        const { status, data } = await fetchJson(endpoint, { fetchImpl });
        if (status === 404 || !data) {
          return {
            id: `homebrew-${name}`,
            name,
            summary: `Homebrew ${kind}: ${name}`,
            description: null,
            icon: null,
            updatedAt: null,
            currentReleaseVersion: null,
            currentReleaseDate: null,
            sourceRepo: null,
            releases: [],
            fetchedAt,
            isVerified: false,
            appSet: null,
            packageType: "homebrew",
          };
        }

        if (data.deprecated || data.disabled) return null;
        if (kind === "formula" && !isLinuxCompatibleFormula(data)) return null;

        const version =
          kind === "cask"
            ? typeof data.version === "string"
              ? data.version
              : null
            : data.versions?.stable || null;
        const sourceRepo =
          extractRepoFromUrl(data.urls?.stable?.url || data.url) ||
          extractRepoFromUrl(data.homepage);
        const cleanName = name.replace(/^homebrew-/, "");

        return {
          id: `homebrew-${name}`,
          name: cleanName,
          summary: data.desc || null,
          description: data.desc || null,
          icon: null,
          updatedAt: null,
          currentReleaseVersion: version,
          currentReleaseDate: null,
          sourceRepo,
          releases: [],
          fetchedAt,
          isVerified: false,
          appSet: null,
          packageType: "homebrew",
        };
      } catch (err) {
        console.warn(
          `fetch-firehose: Homebrew API lookup failed for ${name}: ${err.message}`,
        );
        return {
          id: `homebrew-${name}`,
          packageType: "homebrew",
          refreshFailed: true,
          refreshFailureReason: `Homebrew API lookup failed (${err.message})`,
        };
      }
    },
    { concurrency: 8 },
  );

  return apps.filter(Boolean);
}

/**
 * Discover and parse formulae/casks from Bluefin and ublue-os Homebrew taps.
 */
async function fetchTapHomebrewApps({ fetchImpl = fetch, nowIso } = {}) {
  const fetchedAt = nowIso || new Date().toISOString();
  const tapDirs = [];
  for (const tap of HOMEBREW_TAPS) {
    tapDirs.push({ ...tap, dir: "Formula", kind: "formula" });
    tapDirs.push({ ...tap, dir: "Casks", kind: "cask" });
  }

  const fileTasks = [];
  await mapWithConcurrency(
    tapDirs,
    async (target) => {
      const url = `https://api.github.com/repos/${target.owner}/${target.repo}/contents/${target.dir}`;
      try {
        const { status, data } = await fetchJson(url, {
          headers: ghApiHeaders(),
          fetchImpl,
        });
        if (status === 404 || !Array.isArray(data)) return;
        const rbFiles = data
          .filter(
            (entry) =>
              entry?.type === "file" &&
              typeof entry?.name === "string" &&
              entry.name.endsWith(".rb"),
          )
          .sort((a, b) => a.name.localeCompare(b.name));
        for (const entry of rbFiles) {
          fileTasks.push({
            ...target,
            filename: entry.name,
            pkgName: entry.name.replace(/\.rb$/, ""),
            downloadUrl:
              entry.download_url ||
              rawGithubUrl(
                target.owner,
                target.repo,
                "main",
                `${target.dir}/${entry.name}`,
              ),
          });
        }
      } catch (err) {
        console.warn(
          `fetch-firehose: tap listing failed for ${target.owner}/${target.repo}/${target.dir}: ${err.message}`,
        );
        throw err;
      }
    },
    { concurrency: 6 },
  );

  const tapApps = await mapWithConcurrency(
    fileTasks,
    async (task) => {
      try {
        const { text } = await fetchText(task.downloadUrl, { fetchImpl });
        if (!text) return null;
        const meta = parseRubyFormula(text);
        const tapShort = `${task.owner}/${task.repo.replace(/^homebrew-/, "")}`;
        const fullName = `${tapShort}/${task.pkgName}`;

        return {
          id: `homebrew-${fullName.replace(/\//g, "-")}`,
          name: task.pkgName,
          summary: meta.description || `Homebrew ${task.kind}: ${task.pkgName}`,
          description: meta.description || null,
          icon: null,
          updatedAt: null,
          currentReleaseVersion: meta.version || null,
          currentReleaseDate: null,
          sourceRepo: meta.sourceRepo,
          releases: [],
          fetchedAt,
          isVerified: false,
          appSet: null,
          packageType: "homebrew",
        };
      } catch (err) {
        console.warn(
          `fetch-firehose: failed to parse ${task.owner}/${task.repo}/${task.dir}/${task.filename}: ${err.message}`,
        );
        const tapShort = `${task.owner}/${task.repo.replace(/^homebrew-/, "")}`;
        return {
          id: `homebrew-${`${tapShort}/${task.pkgName}`.replace(/\//g, "-")}`,
          packageType: "homebrew",
          refreshFailed: true,
          refreshFailureReason: `Tap file lookup failed (${err.message})`,
        };
      }
    },
    { concurrency: 8 },
  );

  return tapApps.filter(Boolean);
}

/**
 * Fetch all Homebrew apps (curated Brewfiles + Bluefin/ublue-os taps),
 * deduplicating by app ID and preferring richer tap metadata over stubs.
 */
async function fetchHomebrewApps({ fetchImpl = fetch, nowIso } = {}) {
  const [curated, taps] = await Promise.all([
    fetchCuratedHomebrewApps({ fetchImpl, nowIso }),
    fetchTapHomebrewApps({ fetchImpl, nowIso }),
  ]);

  const byId = new Map();
  for (const app of curated) {
    byId.set(app.id, app);
  }
  for (const app of taps) {
    // Rich tap metadata overrides minimal Brewfile stub with the same ID
    byId.set(app.id, app);
  }

  const apps = [...byId.values()];
  if (apps.length === 0 || apps.every((app) => app.refreshFailed)) {
    throw new Error("Homebrew catalog sources returned zero packages");
  }
  return apps;
}

/**
 * Enrich apps that have a GitHub sourceRepo with up to 5 latest releases.
 * Skips network fan-out when no GITHUB_TOKEN/GH_TOKEN is available so anonymous
 * local runs do not burn the 60 req/hr quota, marking GitHub-backed apps so
 * reconciliation keeps last-good release data instead of stamping a fresh date.
 */
async function enrichWithGitHubReleases(apps, { fetchImpl = fetch } = {}) {
  const uniqueRepos = [];
  const seenRepos = new Set();
  for (const app of apps) {
    if (
      !app.refreshFailed &&
      app.sourceRepo?.type === "github" &&
      app.sourceRepo.owner &&
      app.sourceRepo.repo
    ) {
      const key = `${app.sourceRepo.owner}/${app.sourceRepo.repo}`;
      if (!seenRepos.has(key)) {
        seenRepos.add(key);
        uniqueRepos.push({
          key,
          owner: app.sourceRepo.owner,
          repo: app.sourceRepo.repo,
        });
      }
    }
  }

  if (uniqueRepos.length === 0) return apps;

  const token = githubToken();
  if (!token) {
    console.warn(
      "fetch-firehose: no GITHUB_TOKEN/GH_TOKEN set; skipping GitHub release enrichment",
    );
    return apps.map((app) => {
      if (
        app.refreshFailed ||
        app.sourceRepo?.type !== "github" ||
        !app.sourceRepo.owner ||
        !app.sourceRepo.repo
      ) {
        return app;
      }
      return {
        ...app,
        releaseRefreshFailed: true,
        releaseRefreshSystemic: true,
        releaseRefreshReason:
          "GitHub release enrichment skipped (no GITHUB_TOKEN/GH_TOKEN)",
      };
    });
  }

  let stopReason = null;
  const repoReleases = new Map();
  const failedRepos = new Map();

  await mapWithConcurrency(
    uniqueRepos,
    async ({ key, owner, repo }) => {
      if (stopReason) {
        failedRepos.set(key, { reason: stopReason, systemic: true });
        return;
      }
      const url = `https://api.github.com/repos/${owner}/${repo}/releases?per_page=20`;
      try {
        const { status, data } = await fetchJson(url, {
          headers: ghApiHeaders(),
          fetchImpl,
        });
        if (status === 404 || !Array.isArray(data)) return;
        const nonDraft = data.filter((gr) => gr && !gr.draft && gr.tag_name);
        const stable = nonDraft.filter((gr) => !gr.prerelease);
        const chosen = (stable.length > 0 ? stable : nonDraft).slice(
          0,
          MAX_RELEASES_PER_APP,
        );
        const parsed = chosen.map((gr) => ({
          version: String(gr.tag_name),
          title: String(gr.name || gr.tag_name),
          date: normalizeDate(gr.published_at) || normalizeDate(gr.created_at),
          description: plainTextToParagraphHtml(gr.body),
          url: typeof gr.html_url === "string" ? gr.html_url : null,
          type: "github-release",
        }));
        if (parsed.length > 0) repoReleases.set(key, parsed);
      } catch (err) {
        if (err.status === 401 || err.rateLimited) {
          stopReason =
            err.status === 401
              ? "GitHub API authentication failed (401)"
              : `GitHub API rate-limited (${err.status})`;
          failedRepos.set(key, { reason: stopReason, systemic: true });
          console.warn(
            `fetch-firehose: ${stopReason}; stopping further GitHub release lookups`,
          );
        } else {
          failedRepos.set(key, {
            reason: "GitHub release lookup failed",
            systemic: false,
          });
          console.warn(
            `fetch-firehose: GitHub releases failed for ${key}: ${err.message}`,
          );
        }
      }
    },
    { concurrency: 8 },
  );

  return apps.map((app) => {
    if (
      app.refreshFailed ||
      app.sourceRepo?.type !== "github" ||
      !app.sourceRepo.owner ||
      !app.sourceRepo.repo
    ) {
      return app;
    }
    const key = `${app.sourceRepo.owner}/${app.sourceRepo.repo}`;
    const failure = failedRepos.get(key);
    if (failure) {
      return {
        ...app,
        releaseRefreshFailed: true,
        releaseRefreshSystemic:
          Boolean(app.releaseRefreshSystemic) || failure.systemic,
        releaseRefreshReason: failure.reason,
      };
    }
    const found = repoReleases.get(key);
    if (!found || found.length === 0) return app;
    return {
      ...app,
      releases: [...found, ...(app.releases || [])],
    };
  });
}

/**
 * Enrich apps that have a GitLab sourceRepo with up to 5 latest releases.
 */
async function enrichWithGitLabReleases(apps, { fetchImpl = fetch } = {}) {
  const uniqueRepos = [];
  const seenRepos = new Set();

  for (const app of apps) {
    if (
      !app.refreshFailed &&
      app.sourceRepo?.type === "gitlab" &&
      app.sourceRepo.url &&
      app.sourceRepo.owner &&
      app.sourceRepo.repo
    ) {
      const key = app.sourceRepo.url.toLowerCase();
      if (!seenRepos.has(key)) {
        seenRepos.add(key);
        uniqueRepos.push({ key, repo: app.sourceRepo });
      }
    }
  }

  const repoReleases = new Map();
  const failedRepos = new Set();

  await mapWithConcurrency(
    uniqueRepos,
    async ({ key, repo }) => {
      let host = "gitlab.com";
      try {
        host = new URL(repo.url).host || "gitlab.com";
      } catch {
        // default to gitlab.com
      }
      const projectPath = encodeURIComponent(`${repo.owner}/${repo.repo}`);
      const url = `https://${host}/api/v4/projects/${projectPath}/releases?per_page=${MAX_RELEASES_PER_APP}`;
      try {
        const { status, data } = await fetchJson(url, { fetchImpl });
        if (status === 404 || !Array.isArray(data)) return;
        const baseUrl = repo.url.replace(/\.git$/i, "").replace(/\/+$/, "");
        const parsed = data
          .filter((gr) => gr && gr.tag_name)
          .map((gr) => ({
            version: String(gr.tag_name),
            title: String(gr.name || gr.tag_name),
            date: normalizeDate(gr.released_at) || normalizeDate(gr.created_at),
            description: plainTextToParagraphHtml(gr.description),
            url:
              gr?._links?.self ||
              `${baseUrl}/-/releases/${encodeURIComponent(gr.tag_name)}`,
            type: "gitlab-release",
          }));
        if (parsed.length > 0) repoReleases.set(key, parsed);
      } catch (err) {
        failedRepos.add(key);
        console.warn(
          `fetch-firehose: GitLab releases failed for ${repo.url}: ${err.message}`,
        );
      }
    },
    { concurrency: 6 },
  );

  return apps.map((app) => {
    if (
      app.refreshFailed ||
      app.sourceRepo?.type !== "gitlab" ||
      !app.sourceRepo.url
    ) {
      return app;
    }
    const key = app.sourceRepo.url.toLowerCase();
    if (failedRepos.has(key)) {
      return {
        ...app,
        releaseRefreshFailed: true,
        releaseRefreshReason: "GitLab release lookup failed",
      };
    }
    const found = repoReleases.get(key);
    if (!found || found.length === 0) return app;
    return {
      ...app,
      releases: [...found, ...(app.releases || [])],
    };
  });
}

/**
 * Enrich Firefox and Thunderbird with exact release dates from Mozilla
 * product-details JSON endpoints.
 */
async function enrichWithMozillaReleases(apps, { fetchImpl = fetch } = {}) {
  const needsFirefox = apps.some(
    (a) => !a.refreshFailed && a.id === "org.mozilla.firefox",
  );
  const needsThunderbird = apps.some(
    (a) => !a.refreshFailed && a.id === "org.mozilla.Thunderbird",
  );
  if (!needsFirefox && !needsThunderbird) return apps;

  const mozillaMap = new Map();
  const failedApps = new Set();

  async function fetchProduct(appId, product) {
    try {
      const [versions, major, stability] = await Promise.all([
        fetchJson(`${MOZILLA_PRODUCT_DETAILS_BASE}/${product}_versions.json`, {
          fetchImpl,
        }),
        fetchJson(
          `${MOZILLA_PRODUCT_DETAILS_BASE}/${product}_history_major_releases.json`,
          { fetchImpl },
        ),
        fetchJson(
          `${MOZILLA_PRODUCT_DETAILS_BASE}/${product}_history_stability_releases.json`,
          { fetchImpl },
        ),
      ]);
      const releases = buildMozillaReleases(
        versions.data,
        major.data,
        stability.data,
        product,
      );
      if (releases.length > 0) {
        mozillaMap.set(appId, releases);
      } else {
        failedApps.add(appId);
      }
    } catch (err) {
      failedApps.add(appId);
      console.warn(
        `fetch-firehose: Mozilla product-details failed for ${product}: ${err.message}`,
      );
    }
  }

  await Promise.all([
    needsFirefox ? fetchProduct("org.mozilla.firefox", "firefox") : null,
    needsThunderbird
      ? fetchProduct("org.mozilla.Thunderbird", "thunderbird")
      : null,
  ]);

  return apps.map((app) => {
    if (failedApps.has(app.id)) {
      return {
        ...app,
        releaseRefreshFailed: true,
        releaseRefreshReason: "Mozilla release lookup failed",
      };
    }
    const releases = mozillaMap.get(app.id);
    if (!releases) return app;
    return { ...app, releases };
  });
}

/**
 * Run the complete self-hosted non-OS catalog collection pipeline.
 * Returns `{ flatpakResult, homebrewResult }` where each section is either
 * `{ apps }` or `{ apps: [], error }`.
 */
async function collectCatalog({ fetchImpl = fetch, nowIso } = {}) {
  const collectedAt = nowIso || new Date().toISOString();

  const [flatpakResult, homebrewResult] = await Promise.all([
    fetchFlatpakApps({ fetchImpl, nowIso: collectedAt })
      .then((apps) => ({ apps, error: null }))
      .catch((err) => ({ apps: [], error: err.message })),
    fetchHomebrewApps({ fetchImpl, nowIso: collectedAt })
      .then((apps) => ({ apps, error: null }))
      .catch((err) => ({ apps: [], error: err.message })),
  ]);

  async function enrichSection(result) {
    if (result.error || result.apps.length === 0) return result;
    let enriched = await enrichWithGitHubReleases(result.apps, { fetchImpl });
    enriched = await enrichWithGitLabReleases(enriched, { fetchImpl });
    enriched = await enrichWithMozillaReleases(enriched, { fetchImpl });
    enriched = deduplicateReleases(enriched);
    enriched = normalizeReleaseDates(enriched);
    return { apps: enriched, error: null };
  }

  const [enrichedFlatpaks, enrichedHomebrew] = await Promise.all([
    enrichSection(flatpakResult),
    enrichSection(homebrewResult),
  ]);

  return {
    flatpakResult: enrichedFlatpaks,
    homebrewResult: enrichedHomebrew,
  };
}

module.exports = {
  COMMON_OWNER,
  COMMON_REPO,
  COMMON_BRANCH,
  FLATPAK_PREINSTALL_DIR,
  FLATPAK_FALLBACK_BREWFILE,
  HOMEBREW_BREWFILES,
  HOMEBREW_TAPS,
  FORMULA_ALIASES,
  SOURCE_OVERRIDES,
  parseFlatpakPreinstall,
  parseFlatpakBrewfile,
  parseHomebrewBrewfile,
  extractRepoFromUrl,
  extractSourceRepo,
  parseRubyFormula,
  isLinuxCompatibleFormula,
  normalizeDate,
  convertFlathubReleases,
  buildMozillaReleases,
  deduplicateReleases,
  releaseMatchesVersion,
  normalizeReleaseDates,
  computeCatalogStats,
  snapshotCollectedAt,
  nonOsAppsFrom,
  selectLastGoodSnapshot,
  reconcileCatalogSections,
  discoverFlatpakIds,
  fetchFlatpakApps,
  fetchHomebrewApps,
  enrichWithGitHubReleases,
  enrichWithGitLabReleases,
  enrichWithMozillaReleases,
  collectCatalog,
};
