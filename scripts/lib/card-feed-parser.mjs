import sbomVersions from "./sbom-versions.js";

const { companionReleaseKeys } = sbomVersions;

export function stripMd(text) {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]*)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

export function splitMdRow(line) {
  return line
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((s) => s.trim());
}

export function isMdSeparatorRow(cells) {
  return cells.every((c) => /^:?-+:?$/.test(c));
}

export function extractSectionsMd(content) {
  const sections = new Map();
  const lines = content.split(/\r?\n/);
  let heading = null;
  let rows = [];

  for (const line of lines) {
    const hm = line.match(/^#{2,3}\s+(.*)/);
    const sm = line.match(/^<summary>([^<]+)<\/summary>/i);
    if (hm || sm) {
      if (heading !== null && rows.length > 0) sections.set(heading, rows);
      heading = stripMd(hm ? hm[1] : sm[1]);
      rows = [];
      continue;
    }
    if (heading !== null && line.startsWith("|")) {
      const cells = splitMdRow(line);
      if (!isMdSeparatorRow(cells)) rows.push(cells);
    }
  }
  if (heading !== null && rows.length > 0) sections.set(heading, rows);
  return sections;
}

export function stripHtml(html) {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .trim();
}

export function parseHtmlTableRows(tableHtml) {
  const rows = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;
  while ((rowMatch = rowRe.exec(tableHtml)) !== null) {
    const rowInner = rowMatch[1];
    const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    const cells = [];
    let cellMatch;
    while ((cellMatch = cellRe.exec(rowInner)) !== null) {
      cells.push(stripHtml(cellMatch[1]));
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  return rows;
}

export function extractSectionsHtml(content) {
  const sections = new Map();
  const sectionRe =
    /<h[23][^>]*>([\s\S]*?)<\/h[23]>\s*(<table[\s\S]*?<\/table>)/gi;
  let m;
  while ((m = sectionRe.exec(content)) !== null) {
    const heading = stripHtml(m[1]);
    sections.set(heading, parseHtmlTableRows(m[2]));
  }
  const detailsRe =
    /<details[^>]*>[\s\S]*?<summary[^>]*>([\s\S]*?)<\/summary>[\s\S]*?(<table[\s\S]*?<\/table>)[\s\S]*?<\/details>/gi;
  while ((m = detailsRe.exec(content)) !== null) {
    const summary = stripHtml(m[1]);
    sections.set(summary, parseHtmlTableRows(m[2]));
  }
  return sections;
}

export function parseTwoColTableMd(rows) {
  const results = [];
  for (const cells of rows) {
    if (cells.length < 2) continue;
    const name = stripMd(cells[0]);
    if (!name || name === "Name" || name === "Component") continue;
    const raw = stripMd(cells[1]);
    if (raw === "Version") continue;
    const parts = raw.split(/\s*➡️?\s*/u).map((s) => s.trim());
    let prevVersion = null;
    let version = raw;
    if (parts.length >= 2 && parts[0] && parts[parts.length - 1]) {
      version = parts[parts.length - 1];
      prevVersion = parts[0];
    } else if (cells.length >= 3) {
      const changeRaw = stripMd(cells[2]);
      const changeParts = changeRaw
        .split(/\s*(?:→|➡️)\s*/u)
        .map((s) => s.trim());
      if (changeParts.length >= 2 && changeParts[0]) {
        prevVersion = changeParts[0];
      }
    }
    results.push({ name, version, prevVersion });
  }
  return results;
}

export const parseTwoColTable = parseTwoColTableMd;

export function parseDiffRows(rows) {
  let added = 0;
  let changed = 0;
  let removed = 0;
  for (const cells of rows) {
    if (cells.length < 2) continue;
    const indicator = cells[0].trim();
    if (indicator.includes("✨") || indicator === "+") added++;
    else if (indicator.includes("🔄") || indicator === "~") changed++;
    else if (indicator.includes("❌") || indicator === "-") removed++;
  }
  return { added, changed, removed };
}

export function parseCommitRows(rows) {
  return rows.filter(
    (cells) => cells.length >= 2 && cells[0] && cells[0] !== "Hash",
  ).length;
}

export function parseFeedItem(item, streamHint) {
  const content = item.content ?? "";
  const isMarkdown = /^\|[\s|:-]*---[\s|:-]*\|/m.test(content);
  const isHtml = /<table/i.test(content);
  if (!isMarkdown && !isHtml) return null;

  const sections = isMarkdown
    ? extractSectionsMd(content)
    : extractSectionsHtml(content);

  const majorPackages = parseTwoColTableMd(
    sections.get("Major packages") ?? sections.get("Key components") ?? [],
  );
  const dxPackages = parseTwoColTableMd(
    sections.get("Major DX packages") ?? [],
  );
  if (majorPackages.length === 0) return null;

  let diffStats = parseDiffRows(sections.get("All Images") ?? []);
  if (
    diffStats.added === 0 &&
    diffStats.changed === 0 &&
    diffStats.removed === 0
  ) {
    for (const [heading, rows] of sections.entries()) {
      if (/updated/i.test(heading)) {
        diffStats.changed += rows.filter(
          (r) => r.length >= 3 && r[0] !== "Package",
        ).length;
      } else if (/added/i.test(heading)) {
        diffStats.added += rows.filter(
          (r) => r.length >= 2 && r[0] !== "Package",
        ).length;
      } else if (/removed/i.test(heading)) {
        diffStats.removed += rows.filter(
          (r) => r.length >= 2 && r[0] !== "Package",
        ).length;
      }
    }
  }
  const commitCount = parseCommitRows(sections.get("Commits") ?? []);

  const fedoraMatch = item.title.match(/\(F(\d+)\./);
  const fedoraVersion = fedoraMatch ? fedoraMatch[1] : null;

  const prefixMatch = item.title.match(/^([a-z]+[-.][\d.]+)/i);
  let tag = prefixMatch ? prefixMatch[1].toLowerCase() : streamHint;
  tag = tag.replace(/^latest-(\d{8})$/, "stable-daily-$1");

  const dateMs = new Date(item.pubDate).getTime();

  return {
    stream: streamHint,
    tag,
    fedoraVersion,
    majorPackages,
    dxPackages,
    diffStats,
    commitCount,
    dateMs: Number.isNaN(dateMs) ? 0 : dateMs,
    link: item.link,
  };
}

export function extractFullDiffFromSections(sections) {
  const fullDiff = [];
  for (const heading of [
    "All Images",
    "Base Images",
    "Dev Experience Images",
  ]) {
    const rows = sections.get(heading);
    if (rows) {
      for (const row of rows) {
        if (row.length < 4 || row[1] === "Name") continue;
        const emoji = row[0].trim();
        let indicator = "changed";
        if (emoji.includes("✨") || emoji === "+") indicator = "added";
        else if (emoji.includes("❌") || emoji === "-") indicator = "removed";
        fullDiff.push({
          indicator,
          name: stripMd(row[1]),
          prevVersion: stripMd(row[2]) || null,
          newVersion: stripMd(row[3]) || null,
        });
      }
    }
  }
  for (const [heading, rows] of sections.entries()) {
    if (/updated/i.test(heading)) {
      for (const row of rows) {
        if (row.length < 3 || row[0] === "Package") continue;
        fullDiff.push({
          indicator: "changed",
          name: stripMd(row[0]),
          prevVersion: stripMd(row[1]) || null,
          newVersion: stripMd(row[2]) || null,
        });
      }
    } else if (/added/i.test(heading)) {
      for (const row of rows) {
        if (row.length < 2 || row[0] === "Package") continue;
        fullDiff.push({
          indicator: "added",
          name: stripMd(row[0]),
          prevVersion: null,
          newVersion: stripMd(row[1]) || null,
        });
      }
    } else if (/removed/i.test(heading)) {
      for (const row of rows) {
        if (row.length < 2 || row[0] === "Package") continue;
        fullDiff.push({
          indicator: "removed",
          name: stripMd(row[0]),
          prevVersion: stripMd(row[1]) || null,
          newVersion: null,
        });
      }
    }
  }
  return fullDiff;
}

export const CHIP_TO_SBOM = [
  { chipName: "kernel", displayName: "Kernel", field: "kernel" },
  { chipName: "gnome", displayName: "Gnome", field: "gnome" },
  { chipName: "mesa", displayName: "Mesa", field: "mesa" },
  { chipName: "podman", displayName: "Podman", field: "podman" },
  { chipName: "bootc", displayName: "bootc", field: "bootc" },
  { chipName: "systemd", displayName: "systemd", field: "systemd" },
  { chipName: "pipewire", displayName: "pipewire", field: "pipewire" },
  { chipName: "flatpak", displayName: "flatpak", field: "flatpak" },
];

export function sbomKeyForRelease(tag, stream) {
  const dateMatch = tag.match(/(\d{8})/);
  if (!dateMatch) return null;
  const date = dateMatch[1];
  if (stream === "stable-daily")
    return {
      streamId: "bluefin-stable-daily",
      cacheKey: `stable-daily-${date}`,
    };
  if (stream === "stable")
    return { streamId: "bluefin-stable", cacheKey: `stable-${date}` };
  if (stream === "dakota")
    return { streamId: "dakota-stable", cacheKey: `stable-${date}` };
  if (stream === "lts")
    return { streamId: "bluefin-lts", cacheKey: `lts-${date}` };
  return null;
}

export const DAKOTA_LINK = "https://github.com/projectbluefin/dakota";

/**
 * Build the Dakota release card data from release notes feed or SBOM cache.
 *
 * Mirrors getDakotaOsEvent() in src/components/FirehoseFeed.tsx.
 */
export function buildDakotaRelease(sbomCache, feedItem = null) {
  if (feedItem) {
    const parsed = parseFeedItem(feedItem, "dakota");
    if (parsed) {
      const content = feedItem.content ?? "";
      const isMarkdown = /^\|[\s|:-]*---[\s|:-]*\|/m.test(content);
      const sections = isMarkdown
        ? extractSectionsMd(content)
        : extractSectionsHtml(content);
      const fullDiff = extractFullDiffFromSections(sections);
      const enriched = enrichFromSbom(
        { ...parsed, fullDiff },
        "dakota",
        sbomCache,
      );
      const nvidiaReleases =
        sbomCache?.streams?.["dakota-nvidia-stable"]?.releases ?? {};
      const dateMatch = enriched.tag.match(/(\d{8})/);
      const date = dateMatch ? dateMatch[1] : null;
      const nvidiaVersion =
        (date && nvidiaReleases[`stable-${date}`]?.packageVersions?.nvidia) ||
        null;
      const hasNvidia = enriched.majorPackages.some(
        (p) => p.name.toLowerCase() === "nvidia",
      );
      if (nvidiaVersion && !hasNvidia) {
        enriched.majorPackages.push({
          name: "Nvidia",
          version: nvidiaVersion,
          prevVersion: null,
        });
      }
      return enriched;
    }
  }

  const releases = sbomCache?.streams?.["dakota-stable"]?.releases;
  if (!releases) return null;

  let latest = null;
  for (const [cacheKey, releaseData] of Object.entries(releases)) {
    const packages = releaseData?.packageVersions;
    if (!packages) continue;
    const dateMatch = cacheKey.match(/(\d{8})/);
    if (!dateMatch) continue;
    const date = dateMatch[1];
    const dateMs = Date.parse(
      `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00Z`,
    );
    if (Number.isNaN(dateMs)) continue;

    const majorPackages = [];
    for (const { displayName, field } of CHIP_TO_SBOM) {
      const version = packages[field];
      if (!version) continue;
      majorPackages.push({ name: displayName, version, prevVersion: null });
    }
    if (majorPackages.length === 0) continue;

    if (!latest || dateMs > latest.dateMs) {
      latest = {
        cacheKey,
        date,
        dateMs,
        majorPackages,
        packages,
        releaseUrl: releaseData.releaseUrl ?? null,
      };
    }
  }

  if (!latest) return null;

  // Overlay Nvidia strictly from the companion image of the same release
  const nvidiaReleases =
    sbomCache?.streams?.["dakota-nvidia-stable"]?.releases ?? {};
  const nvidiaVersion =
    companionReleaseKeys(`stable-${latest.date}`, latest.releaseUrl)
      .map((key) => nvidiaReleases[key]?.packageVersions?.nvidia)
      .find(Boolean) ?? null;

  const majorPackages = nvidiaVersion
    ? [
        ...latest.majorPackages,
        { name: "Nvidia", version: nvidiaVersion, prevVersion: null },
      ]
    : latest.majorPackages;

  return {
    stream: "dakota",
    tag: latest.cacheKey,
    fedoraVersion: latest.packages.fedora
      ? String(latest.packages.fedora).replace(/^F/, "")
      : null,
    majorPackages,
    dxPackages: [],
    diffStats: { added: 0, changed: 0, removed: 0 },
    commitCount: 0,
    dateMs: latest.dateMs,
    link: DAKOTA_LINK,
  };
}

export function enrichFromSbom(release, stream, sbomCache) {
  if (!sbomCache) return release;
  const key = sbomKeyForRelease(release.tag, stream);
  if (!key) return release;

  const packages =
    sbomCache?.streams?.[key.streamId]?.releases?.[key.cacheKey]
      ?.packageVersions;
  if (!packages) return release;

  const sbomChipNames = new Set(CHIP_TO_SBOM.map(({ chipName }) => chipName));
  const nonSbomPackages = release.majorPackages.filter(
    (p) => !sbomChipNames.has(p.name.toLowerCase()),
  );
  const sbomPackages = [];

  for (const { chipName, displayName, field } of CHIP_TO_SBOM) {
    const sbomVersion = packages[field];
    const fromNotes = release.majorPackages.find(
      (p) => p.name.toLowerCase() === chipName,
    );
    const version = sbomVersion ?? fromNotes?.version ?? null;
    if (!version) continue;
    sbomPackages.push({
      name: displayName,
      version,
      prevVersion: fromNotes?.prevVersion ?? null,
    });
  }

  if (sbomPackages.length === 0) return release;
  return { ...release, majorPackages: [...sbomPackages, ...nonSbomPackages] };
}

// ── Bluefin LTS ─────────────────────────────────────────────────────────────
//
// ublue-os/bluefin-lts release notes carry no "Major packages" table. Each
// image gets a "## 📦 <image> Packages" section holding optional
// "### ✨ Added", "### ❌ Removed" and "### 🔄 Changed" tables, and only
// packages that changed are listed: an unchanged kernel or GNOME is absent, and
// the kernel (swapped in from akmods) can stay absent for months. The notes
// therefore supply the release's diff only; every header chip version comes
// from the same release's SBOM (the `bluefin-lts` stream).

/** The LTS image the card describes; `bluefin-dx` and others are variants. */
export const LTS_BASE_IMAGE = "bluefin";

/**
 * RPM name in the LTS notes → CHIP_TO_SBOM field. These are the RPMs
 * extractPackageVersions() in scripts/lib/sbom/parser.js reads each chip from,
 * so a changed row marks the same package the SBOM version describes.
 */
export const LTS_CHIP_RPMS = {
  kernel: "kernel",
  "gnome-shell": "gnome",
  "mesa-filesystem": "mesa",
  podman: "podman",
  bootc: "bootc",
  systemd: "systemd",
  pipewire: "pipewire",
  flatpak: "flatpak",
};

function classifyLtsChangeHeading(heading) {
  if (/added/i.test(heading)) return "added";
  if (/removed/i.test(heading)) return "removed";
  if (/changed|updated/i.test(heading)) return "changed";
  return null;
}

function pushLtsPackageRow(image, kind, cells) {
  if (cells.length < 2 || isMdSeparatorRow(cells)) return;
  const name = stripMd(cells[0]);
  if (!name || name === "Package") return;
  const raw = stripMd(cells[1]);

  if (kind === "changed") {
    const parts = raw.split(/\s*(?:➡️|➡|→)\s*/u).filter(Boolean);
    if (parts.length < 2) return;
    image.changed.push({
      name,
      prevVersion: parts[0],
      version: parts[parts.length - 1],
    });
  } else {
    image[kind].push({ name, version: raw });
  }
}

/**
 * Split an LTS release body (Markdown from the Releases API or HTML from the
 * Atom fallback feed) into per-image package tables.
 *
 * @param {string} content  Release body (Markdown or HTML).
 * @returns {Map<string, {added: object[], changed: object[], removed: object[]}>}
 *   Keyed by image name ("bluefin", "bluefin-dx", ...). Changed rows are
 *   `{name, prevVersion, version}`; added and removed rows are `{name, version}`.
 */
export function parseLtsPackageSections(content) {
  const text = content ?? "";
  const images = new Map();
  let image = null;
  let kind = null;

  if (/^##\s+/m.test(text)) {
    for (const line of text.split(/\r?\n/)) {
      const imageHeading = line.match(
        /^##\s+.*?([A-Za-z0-9._-]+)\s+Packages\s*$/u,
      );
      if (imageHeading) {
        image = { added: [], changed: [], removed: [] };
        images.set(imageHeading[1], image);
        kind = null;
        continue;
      }
      if (/^#{1,2}\s/.test(line)) {
        image = null;
        kind = null;
        continue;
      }
      const subHeading = line.match(/^###\s+(.*)$/);
      if (subHeading) {
        kind = classifyLtsChangeHeading(subHeading[1]);
        continue;
      }
      if (!image || !kind || !line.startsWith("|")) continue;
      pushLtsPackageRow(image, kind, splitMdRow(line));
    }
    return images;
  }

  if (/<h2\b/i.test(text)) {
    const tokenRe = /<(h[123]|table)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let match;
    while ((match = tokenRe.exec(text)) !== null) {
      const tag = match[1].toLowerCase();
      if (tag === "h2") {
        const headingText = stripHtml(match[2]);
        const imageHeading = headingText.match(
          /([A-Za-z0-9._-]+)\s+Packages\s*$/u,
        );
        if (imageHeading) {
          image = { added: [], changed: [], removed: [] };
          images.set(imageHeading[1], image);
        } else {
          image = null;
        }
        kind = null;
      } else if (tag === "h1") {
        image = null;
        kind = null;
      } else if (tag === "h3") {
        kind = classifyLtsChangeHeading(stripHtml(match[2]));
      } else if (tag === "table" && image && kind) {
        for (const cells of parseHtmlTableRows(match[0])) {
          pushLtsPackageRow(image, kind, cells);
        }
      }
    }
  }

  return images;
}

/**
 * Parse one ublue-os/bluefin-lts release feed item into card data.
 *
 * majorPackages holds only chip packages that changed in this release (with
 * prevVersion, so the card marks them); enrichFromSbom() supplies every chip's
 * current version. diffStats counts the base image's own tables.
 *
 * @returns {object|null} null when the item is not an `lts.YYYYMMDD` release
 *   or has no base-image section.
 */
export function parseLtsFeedItem(item) {
  const tag = (item?.title ?? "").match(/^lts[.-]\d{8}/i)?.[0]?.toLowerCase();
  if (!tag) return null;

  const base = parseLtsPackageSections(item.content).get(LTS_BASE_IMAGE);
  if (!base) return null;

  const majorPackages = [];
  for (const { name, prevVersion, version } of base.changed) {
    const field = LTS_CHIP_RPMS[name];
    if (!field) continue;
    const chip = CHIP_TO_SBOM.find((c) => c.field === field);
    majorPackages.push({ name: chip.displayName, version, prevVersion });
  }

  const dateMs = new Date(item.pubDate).getTime();
  return {
    stream: "lts",
    tag,
    fedoraVersion: null,
    majorPackages,
    dxPackages: [],
    diffStats: {
      added: base.added.length,
      changed: base.changed.length,
      removed: base.removed.length,
    },
    commitCount: 0,
    dateMs: Number.isNaN(dateMs) ? 0 : dateMs,
    link: item.link,
  };
}

/**
 * Build the Bluefin LTS card from the release feed and the SBOM cache.
 *
 * Walks the feed newest first and returns the first LTS release whose own
 * SBOM entry carries chip versions. A release without SBOM data is skipped,
 * never filled from another release; no such release at all returns null so
 * the generator skips the slug.
 */
export function buildLtsRelease(feedItems, sbomCache) {
  const releases = sbomCache?.streams?.["bluefin-lts"]?.releases;
  if (!releases) return null;

  for (const item of feedItems ?? []) {
    const parsed = parseLtsFeedItem(item);
    if (!parsed) continue;
    const key = sbomKeyForRelease(parsed.tag, "lts");
    const packages = key ? releases[key.cacheKey]?.packageVersions : null;
    if (!packages || !CHIP_TO_SBOM.some(({ field }) => packages[field]))
      continue;
    return enrichFromSbom(parsed, "lts", sbomCache);
  }
  return null;
}
