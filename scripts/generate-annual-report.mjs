#!/usr/bin/env node
/**
 * Generate an immutable annual retrospective snapshot from monthly reports and static datasets.
 *
 * Usage:
 *   node scripts/generate-annual-report.mjs [--year=2026] [--offline] [--allow-missing] [--out=scripts/data/annual-report-2026.json]
 */

import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FIRST_PARTY,
  FIRST_PARTY_PENDING_REASON,
} from "./lib/countme-sources.mjs";
import {
  fetchClassicHistory,
  isValidClassicHistory,
} from "./fetch-classic-countme-history.mjs";
import {
  buildAnnualSnapshot,
  findDroppedSources,
  parseBlogFrontmatter,
  parseV1MonthlyReport,
} from "./lib/annual-report.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");

function parseArgs(argv) {
  let year = 2026;
  let offline = false;
  let allowMissing = false;
  let out = null;

  for (const arg of argv) {
    if (arg.startsWith("--year=")) {
      const parsed = Number(arg.slice("--year=".length));
      if (Number.isInteger(parsed) && parsed >= 2020 && parsed <= 2100) {
        year = parsed;
      } else {
        throw new Error(`Invalid --year value: ${arg}`);
      }
    } else if (arg === "--offline") {
      offline = true;
    } else if (arg === "--allow-missing") {
      allowMissing = true;
    } else if (arg.startsWith("--out=")) {
      out = arg.slice("--out=".length);
    }
  }

  return {
    year,
    offline,
    allowMissing,
    out: out
      ? resolve(REPO_ROOT, out)
      : join(REPO_ROOT, "scripts", "data", `annual-report-${year}.json`),
  };
}

async function readJsonFileOptional(filePath) {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readJsonOptional(relPath) {
  return readJsonFileOptional(join(REPO_ROOT, relPath));
}

async function readBlogPosts(year) {
  const blogDir = join(REPO_ROOT, "blog");
  const files = (await readdir(blogDir))
    .filter((f) => f.endsWith(".md") || f.endsWith(".mdx"))
    .sort();

  const posts = [];
  const v1Reports = [];
  const yearPrefix = `${year}-`;

  for (const file of files) {
    if (!file.startsWith(yearPrefix)) continue;
    const content = await readFile(join(blogDir, file), "utf8");
    const meta = parseBlogFrontmatter(content, file);
    posts.push(meta);

    if (
      meta.isMonthlyReport &&
      !content.includes("export const snapshot") &&
      meta.date
    ) {
      const parsed = parseV1MonthlyReport(content);
      v1Reports.push({
        month: meta.date.slice(0, 7),
        ...parsed,
      });
    }
  }

  return { posts, v1Reports };
}

async function loadClassicCountme(offline, now) {
  if (!offline) {
    try {
      const live = await fetchClassicHistory({ now });
      if (isValidClassicHistory(live)) {
        return live;
      }
    } catch {
      // Fall back to cached classic history below
    }
  }
  const cached = await readJsonOptional(
    "static/data/classic-countme-history.json",
  );
  if (isValidClassicHistory(cached)) {
    return cached;
  }
  return cached;
}

async function fetchFirstPartyCountme(offline) {
  if (offline) {
    return { unavailable: true, stateReason: FIRST_PARTY_PENDING_REASON };
  }
  try {
    const res = await fetch(`${FIRST_PARTY.origin}/v1/daily.json`, {
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      return { unavailable: true, stateReason: FIRST_PARTY_PENDING_REASON };
    }
    const json = await res.json();
    if (!json || !Array.isArray(json.days)) {
      return { unavailable: true, stateReason: FIRST_PARTY_PENDING_REASON };
    }
    return json;
  } catch {
    return { unavailable: true, stateReason: FIRST_PARTY_PENDING_REASON };
  }
}

async function main() {
  const { year, offline, allowMissing, out } = parseArgs(process.argv.slice(2));
  const now = new Date();

  const [
    { posts, v1Reports },
    reportHistory,
    contributorMetrics,
    releases,
    classicCountme,
    firstPartyCountme,
    homebrewTap,
    flathubStats,
    isoDownloads,
    artwork,
  ] = await Promise.all([
    readBlogPosts(year),
    readJsonOptional("scripts/data/report-history.json"),
    readJsonOptional("static/data/contributor-metrics.json"),
    readJsonOptional("static/data/projectbluefin-releases.json"),
    loadClassicCountme(offline, now),
    fetchFirstPartyCountme(offline),
    readJsonOptional("static/data/homebrew-tap-downloads.json"),
    readJsonOptional("static/data/flathub-stats.json"),
    readJsonOptional("static/data/iso-downloads.json"),
    readJsonOptional("static/data/artwork.json"),
  ]);

  const snapshot = buildAnnualSnapshot({
    year,
    generatedAt: now.toISOString(),
    reportHistory: reportHistory ?? { schemaVersion: 2, snapshots: [] },
    v1Reports,
    blogPosts: posts,
    contributorMetrics,
    releases,
    classicCountme,
    firstPartyCountme,
    homebrewTap,
    flathubStats,
    isoDownloads,
    artwork,
    now,
  });

  if (!allowMissing) {
    const existing = await readJsonFileOptional(out);
    const dropped = findDroppedSources(existing, snapshot);
    if (dropped.length > 0) {
      const names = dropped
        .map((s) => `${s.id} (was ${s.previousStatus}, now ${s.nextStatus})`)
        .join(", ");
      throw new Error(
        `Refusing to overwrite ${out}: source(s) dropped to unavailable: ${names}. ` +
          `Fetch the missing datasets first (e.g. npm run fetch-projectbluefin-releases, npm run fetch-flathub-stats); ` +
          `first-party-countme is only read live, so rerun without --offline, or later if the endpoint is down. ` +
          `Pass --allow-missing only to drop the source(s) on purpose.`,
      );
    }
  }

  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

  console.log(
    `[OK] Wrote ${out} (${snapshot.coverage.completedReportMonths}/12 monthly reports, ` +
      `${snapshot.headline.mergedPRs ?? "n/a"} merged PRs, ` +
      `${snapshot.headline.totalReleases ?? "n/a"} releases, ` +
      `first-party countme: ${snapshot.fleetAndEcosystem.firstPartyCountme.unavailable ? "unavailable" : "available"})`,
  );
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
