#!/usr/bin/env node
/**
 * Generate complete RSS 2.0 (`static/feeds/changelogs.xml`) and Atom 1.0
 * (`static/feeds/changelogs-atom.xml`) feeds for `/changelogs/`, combining
 * all `projectbluefin` GitHub releases and "This Week in Bluefin" weekly reports.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseWeeklyFrontmatter } from "./build-weekly-index.mjs";
import {
  formatReleaseTitle,
  formatRepoDisplayName,
  isHiddenFromDefaultChangelogs,
} from "./lib/projectbluefin-releases.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

const SITE_URL = "https://docs.projectbluefin.io";
const PAGE_URL = `${SITE_URL}/changelogs/`;
const RSS_FEED_URL = `${SITE_URL}/feeds/changelogs.xml`;
const ATOM_FEED_URL = `${SITE_URL}/feeds/changelogs-atom.xml`;
const CHANNEL_TITLE = "Bluefin Changelogs";
const CHANNEL_DESCRIPTION =
  "Track updates from Bluefin and the rest of the cloud native ecosystem: This Week in Bluefin reports and GitHub releases across Project Bluefin.";

const RELEASES_FILE = join(
  ROOT,
  "static",
  "data",
  "projectbluefin-releases.json",
);
const RECENT_RELEASES_FILE = join(
  ROOT,
  "static",
  "data",
  "projectbluefin-releases-recent.json",
);
const WEEKLY_DIR = join(ROOT, "weekly");
const RSS_OUT = join(ROOT, "static", "feeds", "changelogs.xml");
const ATOM_OUT = join(ROOT, "static", "feeds", "changelogs-atom.xml");

export function escapeXml(value) {
  // Strip XML 1.0 illegal control characters before escaping entities.
  // eslint-disable-next-line no-control-regex
  const clean = String(value ?? "").replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,
    "",
  );
  return clean
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeCdata(value) {
  // eslint-disable-next-line no-control-regex
  const clean = String(value ?? "").replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,
    "",
  );
  return clean.replace(/\]\]>/g, "]]]]><![CDATA[>");
}

function stripHtmlSummary(html, maxLen = 280) {
  const text = String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

function renderReleaseHtmlWithContributors(release) {
  const parts = [];
  if (release.bodyHtml) parts.push(release.bodyHtml);
  if (Array.isArray(release.contributors) && release.contributors.length > 0) {
    const links = release.contributors
      .map((c) => `<a href="${escapeXml(c.url)}">@${escapeXml(c.login)}</a>`)
      .join(", ");
    parts.push(`<p><strong>Contributors:</strong> ${links}</p>`);
  }
  return parts.join("\n") || "<p>No release notes provided.</p>";
}

/**
 * Combine GitHub releases and weekly reports into a single newest-first array.
 */
export function collectFeedItems({
  releasesDataset = null,
  weeklyEntries = [],
} = {}) {
  const items = [];

  for (const w of weeklyEntries) {
    if (!w?.slug || !w?.publishedAt) continue;
    const url = `${PAGE_URL}#${encodeURIComponent(w.slug)}`;
    const summary =
      w.description ||
      "Automated weekly summary of pull requests merged across Project Bluefin.";
    const contentHtml = `<p>${escapeXml(summary)}</p><p><a href="${escapeXml(url)}">View the full weekly report and charts on Bluefin Changelogs</a>.</p>`;
    items.push({
      id: `weekly:${w.slug}`,
      title: w.title || w.slug,
      url,
      publishedAt: w.publishedAt,
      category: "This Week in Bluefin",
      authorName: "Project Bluefin",
      summary,
      contentHtml,
    });
  }

  if (releasesDataset && !releasesDataset.unavailable) {
    for (const r of releasesDataset.releases ?? []) {
      if (!r?.id || !r?.publishedAt) continue;
      if (isHiddenFromDefaultChangelogs(r.repo)) continue;
      const title = formatReleaseTitle(r.repo, r.name, r.tagName);
      const contentHtml = renderReleaseHtmlWithContributors(r);
      const summary = stripHtmlSummary(r.bodyHtml) || `${title} (${r.tagName})`;
      items.push({
        id: r.url || `release:${r.id}`,
        title,
        url: r.url,
        publishedAt: r.publishedAt,
        category: formatRepoDisplayName(r.repo),
        authorName: r.author?.login || "Project Bluefin",
        summary,
        contentHtml,
      });
    }
  }

  return items.sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );
}

export function buildRssFeed(items = [], now = new Date()) {
  const lastBuildDate = now.toUTCString();
  const itemXml = items.map((item) => {
    const pubMs = Date.parse(item.publishedAt);
    const pubDate = Number.isFinite(pubMs)
      ? new Date(pubMs).toUTCString()
      : null;
    const lines = [
      "    <item>",
      `      <title>${escapeXml(item.title)}</title>`,
      `      <link>${escapeXml(item.url)}</link>`,
      `      <guid isPermaLink="false">${escapeXml(item.id)}</guid>`,
    ];
    if (pubDate) lines.push(`      <pubDate>${pubDate}</pubDate>`);
    lines.push(
      `      <category>${escapeXml(item.category)}</category>`,
      `      <description>${escapeXml(item.summary)}</description>`,
      `      <content:encoded><![CDATA[${escapeCdata(item.contentHtml)}]]></content:encoded>`,
      "    </item>",
    );
    return lines.join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
    "  <channel>",
    `    <title>${escapeXml(CHANNEL_TITLE)}</title>`,
    `    <link>${PAGE_URL}</link>`,
    `    <atom:link href="${RSS_FEED_URL}" rel="self" type="application/rss+xml"/>`,
    `    <description>${escapeXml(CHANNEL_DESCRIPTION)}</description>`,
    "    <language>en-us</language>",
    `    <lastBuildDate>${lastBuildDate}</lastBuildDate>`,
    ...itemXml,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

export function buildAtomFeed(items = [], now = new Date()) {
  const newestMs = items.reduce((max, item) => {
    const ms = Date.parse(item.publishedAt);
    return Number.isFinite(ms) && ms > max ? ms : max;
  }, 0);
  const updated = new Date(newestMs || now.getTime()).toISOString();

  const entries = items.map((item) => {
    const ms = Date.parse(item.publishedAt);
    const iso = Number.isFinite(ms) ? new Date(ms).toISOString() : updated;
    return [
      "  <entry>",
      `    <title>${escapeXml(item.title)}</title>`,
      `    <link href="${escapeXml(item.url)}" rel="alternate" type="text/html"/>`,
      `    <id>${escapeXml(item.id)}</id>`,
      `    <published>${iso}</published>`,
      `    <updated>${iso}</updated>`,
      `    <author><name>${escapeXml(item.authorName)}</name></author>`,
      `    <category term="${escapeXml(item.category)}"/>`,
      `    <summary>${escapeXml(item.summary)}</summary>`,
      `    <content type="html">${escapeXml(item.contentHtml)}</content>`,
      "  </entry>",
    ].join("\n");
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${escapeXml(CHANNEL_TITLE)}</title>`,
    `  <subtitle>${escapeXml(CHANNEL_DESCRIPTION)}</subtitle>`,
    `  <link href="${ATOM_FEED_URL}" rel="self" type="application/atom+xml"/>`,
    `  <link href="${PAGE_URL}" rel="alternate" type="text/html"/>`,
    `  <id>${PAGE_URL}</id>`,
    `  <updated>${updated}</updated>`,
    ...entries,
    "</feed>",
    "",
  ].join("\n");
}

function readWeeklyEntries() {
  try {
    return readdirSync(WEEKLY_DIR)
      .filter((name) => name.endsWith(".mdx"))
      .map((fileName) => {
        const source = readFileSync(join(WEEKLY_DIR, fileName), "utf8");
        const fm = parseWeeklyFrontmatter(source);
        const dateStr = fm.date || fileName.slice(0, 10);
        const publishedAt = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
          ? `${dateStr}T00:00:00Z`
          : dateStr;
        const slug = fm.slug || fileName.replace(/\.mdx$/, "");
        return {
          slug,
          title: fm.title || slug,
          publishedAt,
          description: fm.description || "",
        };
      });
  } catch {
    return [];
  }
}

export function readReleasesDataset(
  files = [RELEASES_FILE, RECENT_RELEASES_FILE],
) {
  for (const file of files) {
    try {
      const dataset = JSON.parse(readFileSync(file, "utf8"));
      if (dataset && !dataset.unavailable) return dataset;
    } catch {
      // Try the fallback file.
    }
  }
  return null;
}

export function writeChangelogsFeeds() {
  const items = collectFeedItems({
    releasesDataset: readReleasesDataset(),
    weeklyEntries: readWeeklyEntries(),
  });
  const now = new Date();
  mkdirSync(dirname(RSS_OUT), { recursive: true });
  writeFileSync(RSS_OUT, buildRssFeed(items, now), "utf8");
  writeFileSync(ATOM_OUT, buildAtomFeed(items, now), "utf8");
  console.log(
    `generate-changelogs-feed: wrote ${items.length} item(s) to changelogs.xml and changelogs-atom.xml`,
  );
  return items.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  writeChangelogsFeeds();
}
