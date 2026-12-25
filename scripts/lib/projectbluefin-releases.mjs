/**
 * Pure normalization and HTML sanitization helpers for projectbluefin GitHub releases.
 *
 * Exported here so unit tests can exercise them offline without network calls.
 */

import sanitizeHtml from "sanitize-html";

const ALLOWED_TAGS = [
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "br",
  "hr",
  "div",
  "span",
  "a",
  "strong",
  "b",
  "em",
  "i",
  "del",
  "s",
  "sub",
  "sup",
  "code",
  "pre",
  "tt",
  "kbd",
  "blockquote",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "details",
  "summary",
  "img",
  "picture",
  "source",
  "input",
  "mark",
  "ins",
];

const ALLOWED_ATTRIBUTES = {
  "*": ["class", "title", "dir"],
  a: ["href", "name", "target", "rel", "class", "title"],
  img: ["src", "alt", "width", "height", "title", "loading", "class"],
  source: ["srcset", "media", "type"],
  details: ["open"],
  th: ["colspan", "rowspan", "align"],
  td: ["colspan", "rowspan", "align"],
  ol: ["start", "type"],
  input: ["type", "checked", "disabled"],
};

/**
 * Sanitize GitHub's pre-rendered `descriptionHTML` while preserving exact
 * formatting, tables, `<details>`, code blocks, images, and links.
 * Strips GitHub-internal hovercard/JS attributes, scripts, and empty anchor icons.
 */
export function sanitizeReleaseHtml(html) {
  if (!html || typeof html !== "string") return "";
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: {
      img: ["http", "https", "data"],
    },
    disallowedTagsMode: "discard",
    nonTextTags: [
      "style",
      "script",
      "textarea",
      "option",
      "noscript",
      "iframe",
      "svg",
    ],
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ?? "";
        const isExternal = /^https?:\/\//i.test(href);
        return {
          tagName,
          attribs: {
            ...attribs,
            ...(isExternal
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {}),
          },
        };
      },
      img: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          loading: attribs.loading ?? "lazy",
        },
      }),
    },
    exclusiveFilter: (frame) => {
      // GitHub inserts `<a class="anchor" ...><svg ...></svg></a>` inside headings.
      // Once `<svg>` is discarded, drop the empty anchor wrapper.
      if (
        frame.tag === "a" &&
        typeof frame.attribs?.class === "string" &&
        frame.attribs.class.split(/\s+/).includes("anchor") &&
        !frame.text.trim()
      ) {
        return true;
      }
      return false;
    },
  }).trim();
}

/**
 * Bluefin Server switched from publishing every CI build as a non-prerelease
 * to publishing `testing` builds as pre-releases and promoting `stable` weekly
 * (promote-stable.yml). `v26.12.4951` is the latest non-prerelease at the
 * cutover; truncate older pre-cutover `server` releases from the site so they
 * do not flood changelogs, feeds, or /server.
 */
export const SERVER_STABLE_CUTOFF_PUBLISHED_AT = "2026-12-23T23:34:44Z";
const SERVER_STABLE_CUTOFF_MS = Date.parse(SERVER_STABLE_CUTOFF_PUBLISHED_AT);

/**
 * Return whether a normalized release should be included on the site.
 * Excludes drafts, prereleases, and pre-cutover `projectbluefin/server` builds.
 */
export function isIncludedRelease(release) {
  if (!release || release.isDraft || release.isPrerelease) return false;
  if (release.repo === "server") {
    const publishedMs = Date.parse(release.publishedAt);
    if (
      !Number.isFinite(publishedMs) ||
      publishedMs < SERVER_STABLE_CUTOFF_MS
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Normalize one GraphQL repository + release node into the site payload shape.
 * Returns `null` for draft, prerelease, unpublished, or pre-cutover server releases.
 */
export function normalizeRelease(repoNode, releaseNode) {
  if (!repoNode || !releaseNode) return null;
  if (
    !releaseNode.publishedAt ||
    !isIncludedRelease({
      repo: repoNode.name,
      isDraft: releaseNode.isDraft,
      isPrerelease: releaseNode.isPrerelease,
      publishedAt: releaseNode.publishedAt,
    })
  ) {
    return null;
  }

  const repo = repoNode.name;
  const tagName = releaseNode.tagName;
  const name =
    typeof releaseNode.name === "string" && releaseNode.name.trim()
      ? releaseNode.name.trim()
      : tagName;

  const seenContributors = new Set();
  const contributors = [];
  for (const node of releaseNode.mentions?.nodes ?? []) {
    if (!node?.login || !node?.avatarUrl) continue;
    const key = node.login.toLowerCase();
    if (seenContributors.has(key)) continue;
    seenContributors.add(key);
    contributors.push({
      login: node.login,
      name: node.name || null,
      avatarUrl: node.avatarUrl,
      url: node.url || `https://github.com/${node.login}`,
    });
  }

  const author =
    releaseNode.author?.login && releaseNode.author?.avatarUrl
      ? {
          login: releaseNode.author.login,
          avatarUrl: releaseNode.author.avatarUrl,
          url:
            releaseNode.author.url ||
            `https://github.com/${releaseNode.author.login}`,
        }
      : null;

  return {
    id: `${repo}:${tagName}`,
    repo,
    repoUrl: repoNode.url || `https://github.com/projectbluefin/${repo}`,
    repoDescription: repoNode.description || null,
    isArchived: Boolean(repoNode.isArchived),
    name,
    tagName,
    url:
      releaseNode.url ||
      `https://github.com/projectbluefin/${repo}/releases/tag/${encodeURIComponent(tagName)}`,
    publishedAt: releaseNode.publishedAt,
    isPrerelease: Boolean(releaseNode.isPrerelease),
    bodyHtml: sanitizeReleaseHtml(releaseNode.descriptionHTML || ""),
    author,
    contributors,
  };
}

/**
 * Build the complete dataset sorted reverse-chronologically by `publishedAt`.
 */
export function buildReleasesDataset(
  releases,
  { generatedAt = new Date().toISOString(), org = "projectbluefin" } = {},
) {
  const sorted = releases
    .filter((r) => isIncludedRelease(r))
    .sort((a, b) => {
      const diff = Date.parse(b.publishedAt) - Date.parse(a.publishedAt);
      if (diff !== 0) return diff;
      const repoCmp = a.repo.localeCompare(b.repo);
      if (repoCmp !== 0) return repoCmp;
      return a.tagName.localeCompare(b.tagName);
    });

  const repoMap = new Map();
  for (const r of sorted) {
    const entry = repoMap.get(r.repo);
    if (entry) {
      entry.count += 1;
    } else {
      repoMap.set(r.repo, {
        name: r.repo,
        count: 1,
        isArchived: Boolean(r.isArchived),
        latestPublishedAt: r.publishedAt,
      });
    }
  }

  const repos = Array.from(repoMap.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );

  return {
    generatedAt,
    org,
    unavailable: false,
    totalReleases: sorted.length,
    repos,
    releases: sorted,
  };
}

/**
 * Build an explicit unavailable payload so UI panels can report missing data.
 */
export function unavailableDataset(
  stateReason,
  generatedAt = new Date().toISOString(),
) {
  return {
    generatedAt,
    org: "projectbluefin",
    unavailable: true,
    stateReason,
    totalReleases: 0,
    repos: [],
    releases: [],
  };
}

export const RECENT_RELEASES_LIMIT = 20;
export const ACTIVE_REPO_WINDOW_DAYS = 90;
export const ALWAYS_INCLUDED_CHANGELOG_REPOS = new Set(["website"]);

/**
 * Return whether a repository summary should appear in the changelogs Source
 * combo box: unarchived, and either explicitly pinned or with a release inside
 * the rolling activity window. If `latestPublishedAt` is absent (older cached
 * payloads), keep the repo so active repositories are not accidentally hidden
 * before the next fetch.
 */
export function isActiveChangelogRepo(
  repo,
  { nowMs = Date.now(), maxAgeDays = ACTIVE_REPO_WINDOW_DAYS } = {},
) {
  if (!repo || repo.isArchived) return false;
  if (ALWAYS_INCLUDED_CHANGELOG_REPOS.has(repo.name)) return true;
  if (!repo.latestPublishedAt) return true;
  const publishedMs = Date.parse(repo.latestPublishedAt);
  if (!Number.isFinite(publishedMs)) return false;
  return publishedMs >= nowMs - maxAgeDays * 24 * 60 * 60 * 1000;
}

export const REPO_DISPLAY_NAMES = {
  dakota: "Bluefin (Dakota)",
  server: "Bluefin Server",
  chairlift: "Chairlift",
  "bluefin-report": "Bluefin Report",
  finpilot: "Finpilot",
  "fsdk-containers": "Freedesktop SDK Containers",
  iso: "Bluefin ISOs",
  documentation: "Bluefin Documentation",
  uwelcome: "uWelcome",
  artwork: "Bluefin Artwork",
  umotd: "uMOTD",
  common: "Bluefin Common",
  bluefin: "Bluefin",
  contribute: "Bluefin Contribute",
  "bootc-installer": "Bootc Installer",
  knuckle: "Knuckle",
  bluefinctl: "bluefinctl",
  motd: "Bluefin MOTD",
  "bluefin-mcp": "Bluefin MCP",
  "media-writer": "Bluefin Media Writer",
  website: "Project Bluefin Website",
};

export function formatRepoDisplayName(repo) {
  if (REPO_DISPLAY_NAMES[repo]) return REPO_DISPLAY_NAMES[repo];
  return repo
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatReleaseTitle(repo, name, tagName) {
  const displayName = formatRepoDisplayName(repo);
  const raw = (name || tagName || "").trim();
  if (!raw) return displayName;

  const lowerRaw = raw.toLowerCase();
  const lowerDisplay = displayName.toLowerCase();
  const lowerRepo = repo.toLowerCase();

  if (lowerRaw.startsWith(lowerDisplay)) {
    return raw;
  }

  if (lowerRaw.startsWith(`${lowerRepo} `)) {
    return `${displayName} ${raw.slice(lowerRepo.length).trimStart()}`;
  }

  if (lowerRepo === "documentation" && lowerRaw.startsWith("documentation ")) {
    return `Bluefin ${raw}`;
  }

  if (/^release\s+v?\d/i.test(raw)) {
    return `${displayName} ${raw.replace(/^release\s+/i, "")}`;
  }

  if (/^v?\d/.test(raw) && !/[:—–-]/.test(raw)) {
    return `${displayName} ${raw}`;
  }

  return `${displayName} — ${raw}`;
}

/**
 * Slice a full releases dataset down to the newest `limit` releases for
 * lightweight SSR bundling while keeping `totalReleases` and `repos` intact.
 */
export function buildRecentReleasesDataset(
  fullDataset,
  limit = RECENT_RELEASES_LIMIT,
) {
  if (!fullDataset || fullDataset.unavailable) {
    return fullDataset;
  }
  return {
    ...fullDataset,
    releases: (fullDataset.releases ?? []).slice(0, limit),
  };
}
