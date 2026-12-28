#!/usr/bin/env node
/**
 * generate-card-images.mjs
 *
 * Generates embeddable PNG cards matching the "Current Versions" section on
 * docs.projectbluefin.io/changelogs (OsReleaseCard).
 *
 * Output: static/img/cards/{slug}-{light|dark}.png
 * These are gitignored; generated during the CI build before docusaurus build.
 *
 * Usage: node scripts/generate-card-images.mjs
 */

import { readFileSync, mkdirSync, writeFileSync, existsSync } from "fs";
import { createHash } from "crypto";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { renderCard, W, H } from "./lib/card-template.mjs";
import {
  enrichFromSbom,
  parseFeedItem,
  buildDakotaRelease,
} from "./lib/card-feed-parser.mjs";
import { pruneStaleCards } from "./lib/card-cleanup.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

// ── Font loading ────────────────────────────────────────────────────────────
const FONTSOURCE = join(ROOT, "node_modules/@fontsource/inter/files");
const fontRegular = readFileSync(
  join(FONTSOURCE, "inter-latin-400-normal.woff2"),
);
const fontBold = readFileSync(join(FONTSOURCE, "inter-latin-700-normal.woff2"));

const fonts = [
  { name: "Inter", data: fontRegular, weight: 400, style: "normal" },
  { name: "Inter", data: fontBold, weight: 700, style: "normal" },
];

// ── Mascot loading ──────────────────────────────────────────────────────────
function loadMascotDataUri(name) {
  const buf = readFileSync(join(ROOT, "static/img/characters", `${name}.png`));
  return `data:image/png;base64,${buf.toString("base64")}`;
}

const MASCOTS = {
  stable: loadMascotDataUri("bluefin-small"),
  dakota: loadMascotDataUri("dakotaraptor"),
};

// ── SBOM enrichment (mirrors FirehoseFeed.tsx enrichFromSbom) ───────────────

let SBOM_CACHE = null;
try {
  SBOM_CACHE = JSON.parse(
    readFileSync(
      join(ROOT, "static/data/sbom-attestations-frontend.json"),
      "utf8",
    ),
  );
} catch {
  // SBOM file absent or empty — enrichment silently skipped
}

// ── Load release data ────────────────────────────────────────────────────────

function loadLatestRelease(feedPath, streamHint) {
  let feed;
  try {
    feed = JSON.parse(readFileSync(feedPath, "utf8"));
  } catch {
    console.error(
      `ERROR: ${feedPath} not found. Run \`npm run fetch-feeds\` first.`,
    );
    process.exit(1);
  }
  for (const item of feed.items ?? []) {
    const parsed = parseFeedItem(item, streamHint);
    if (parsed) return parsed;
  }
  return null;
}

// Dakota has no release-notes feed; its versions come from the SBOM
// attestation cache — the same source the site's pinned Dakota card uses.
// See buildDakotaRelease() in lib/card-feed-parser.mjs.

// ── Content hashing ──────────────────────────────────────────────────────────

const HASH_MANIFEST_PATH = join(ROOT, "static/data/card-hashes.json");

/**
 * Installed renderer version. Part of the card hash so an upgrade redraws
 * cached cards instead of keeping output from the old version.
 */
function getRendererVersion(packageName) {
  try {
    const require = createRequire(import.meta.url);
    return (
      readFileSync(
        require.resolve(`${packageName}/package.json`),
        "utf8",
      ).match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? "unknown"
    );
  } catch {
    return "unknown";
  }
}

const SATORI_VERSION = getRendererVersion("satori");
const RESVG_VERSION = getRendererVersion("@resvg/resvg-js");

/**
 * Compute a SHA-256 hash of the release data, card-template source and
 * renderer versions that determine the visual output of a card.
 * If this hash hasn't changed, the cached PNG is expected to match what a
 * fresh render would produce, so regeneration is skipped.
 */
function computeCardHash(release, stream) {
  const h = createHash("sha256");
  // Include the enriched release data (determines card content)
  h.update(JSON.stringify(release));
  // Include stream (affects theme colors / mascot selection)
  h.update(stream);
  // Include both rendering stages (an upgrade can change the PNG output)
  h.update(`satori@${SATORI_VERSION}`);
  h.update(`resvg@${RESVG_VERSION}`);
  // Include the card-template source (layout/style changes invalidate cache)
  try {
    h.update(readFileSync(join(__dirname, "lib/card-template.mjs"), "utf8"));
  } catch {
    // If template can't be read, always regenerate
    h.update(Date.now().toString());
  }
  return h.digest("hex");
}

function loadHashManifest() {
  try {
    return JSON.parse(readFileSync(HASH_MANIFEST_PATH, "utf8"));
  } catch {
    return {};
  }
}

function saveHashManifest(manifest) {
  mkdirSync(dirname(HASH_MANIFEST_PATH), { recursive: true });
  writeFileSync(HASH_MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
}

/**
 * Check whether all expected output files for a card slug exist on disk.
 */
function cardFilesExist(outDir, slug) {
  return ["light", "dark"].every((theme) =>
    existsSync(join(outDir, `${slug}-${theme}.png`)),
  );
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const stableRaw = loadLatestRelease(
    join(ROOT, "static/feeds/bluefin-releases.json"),
    "stable",
  );

  const stableRelease = stableRaw
    ? enrichFromSbom(stableRaw, "stable", SBOM_CACHE)
    : null;
  let dakotaRaw = null;
  const dakotaFeedPath = join(ROOT, "static/feeds/dakota-releases.json");
  if (existsSync(dakotaFeedPath)) {
    try {
      const feed = JSON.parse(readFileSync(dakotaFeedPath, "utf8"));
      for (const item of feed.items ?? []) {
        dakotaRaw = item;
        break;
      }
    } catch {
      dakotaRaw = null;
    }
  }

  const dakotaRelease = buildDakotaRelease(SBOM_CACHE, dakotaRaw);
  if (!dakotaRelease) {
    console.warn(
      "WARN: no Dakota data in feed or SBOM cache — dakota card not regenerated",
    );
  }

  const cards = [
    { release: stableRelease, stream: "stable", slug: "bluefin" },
    { release: dakotaRelease, stream: "dakota", slug: "dakota" },
  ];

  const outDir = join(ROOT, "static/img/cards");
  mkdirSync(outDir, { recursive: true });

  const prevManifest = loadHashManifest();
  const nextManifest = {};

  let generated = 0;
  let skipped = 0;

  for (const { release, stream, slug } of cards) {
    if (!release) {
      console.warn(`WARN: no release found for ${slug} — skipping`);
      continue;
    }

    const contentHash = computeCardHash(release, stream);
    nextManifest[slug] = contentHash;

    // Cache hit: hash matches AND output files already exist on disk
    if (prevManifest[slug] === contentHash && cardFilesExist(outDir, slug)) {
      console.log(`  ⊘ ${slug} — unchanged (cache hit)`);
      skipped++;
      continue;
    }

    const mascotDataUri = MASCOTS[stream] ?? MASCOTS.stable;

    for (const theme of ["light", "dark"]) {
      const element = renderCard(
        release,
        stream,
        release.dateMs,
        theme,
        mascotDataUri,
      );

      const svg = await satori(element, { width: W, height: H, fonts });

      const resvg = new Resvg(svg, { fitTo: { mode: "width", value: W * 2 } });
      const pngData = resvg.render();
      const pngBuffer = pngData.asPng();

      const outPath = join(outDir, `${slug}-${theme}.png`);
      writeFileSync(outPath, pngBuffer);
      console.log(
        `  ✓ ${slug}-${theme}.png (${Math.round(pngBuffer.length / 1024)}KB)`,
      );
      generated++;
    }
  }

  // The CI build restores static/img/cards from the Actions cache, so PNGs
  // for cards that no longer exist (e.g. bluefin-lts) can come back and get
  // republished. Delete anything the generator no longer makes.
  const removed = pruneStaleCards(
    outDir,
    cards.map((c) => c.slug),
  );

  // Persist the manifest for the next run
  saveHashManifest(nextManifest);

  const parts = [`Generated ${generated} card image(s)`];
  if (skipped > 0) parts.push(`skipped ${skipped} (cached)`);
  if (removed > 0) parts.push(`removed ${removed} stale`);
  console.log(`\n${parts.join(", ")} → static/img/cards/`);
}

main().catch((err) => {
  console.error("ERROR:", err);
  process.exit(1);
});
