#!/usr/bin/env node

/**
 * Fetches metadata and screenshots for GNOME extensions listed in docs/tips.mdx.
 * Run with: node scripts/fetch-gnome-extensions.js
 * Output: static/data/gnome-extensions.json, static/img/extensions/<id>.<ext>
 *
 * The JSON is a tracked seed shaped `{ generatedAt, extensions: [...] }`. A
 * request that fails keeps that extension's record from the seed, marked with
 * `keptFrom` (when it was fetched, or null if the seed carried no date). When
 * every request fails the seed is left untouched, so its `generatedAt` stays
 * old and the next build tries again. The `unavailable` payload is written only
 * when there is no usable seed.
 *
 * Cache TTL: 24 hours (override with GNOME_EXT_CACHE_HOURS), bypassed with
 * --force. A seed with a kept or missing record is never fresh.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const EXTENSION_IDS = [
  5724, // Battery Health Charging
  6670, // Bluetooth Battery Meter
  6325, // Control monitor brightness and volume with ddcutil
  8834, // Copyous
  3843, // Just Perfection
  2236, // Night Theme Switcher
  5964, // Quick Settings Audio Devices Hider
  6000, // Quick Settings Audio Devices Renamer
  7065, // Tiling Shell
];

const OUTPUT_JSON = path.join(
  __dirname,
  "../static/data/gnome-extensions.json",
);
const OUTPUT_IMG_DIR = path.join(__dirname, "../static/img/extensions");
const CACHE_HOURS = parseInt(process.env.GNOME_EXT_CACHE_HOURS ?? "24", 10); // 24h repo policy default

/**
 * The seed's date and its records by extension id. Accepts the bare array this
 * file used to be. A missing, unreadable or unavailable seed has no records.
 */
function readSeed(filePath) {
  let parsed = null;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    // Missing or corrupt: same as having no seed.
  }
  const list = Array.isArray(parsed) ? parsed : parsed?.extensions;
  const records = (Array.isArray(list) ? list : []).filter((r) =>
    EXTENSION_IDS.includes(r?.id),
  );
  return {
    generatedAt: parsed?.generatedAt ?? null,
    records: new Map(records.map((r) => [r.id, r])),
  };
}

// Freshness comes from the payload's own generatedAt, not file mtime: git
// checkout stamps every tracked file with the current time, so an mtime TTL
// never expires in CI. See scripts/lib/seed-cache.js.
async function isStale(filePath) {
  if (process.argv.includes("--force")) return true;
  const { seedIsFresh, seedAgeMs } = await import("./lib/seed-cache.js");
  if (!seedIsFresh(filePath, CACHE_HOURS)) return true;
  const { records } = readSeed(filePath);
  const complete = EXTENSION_IDS.every(
    (pk) => records.has(pk) && !("keptFrom" in records.get(pk)),
  );
  if (!complete) return true;
  const ageHours = seedAgeMs(filePath) / 3_600_000;
  console.log(
    `Cache is ${ageHours.toFixed(1)}h old (max ${CACHE_HOURS}h). Skipping fetch.`,
  );
  return false;
}

function fetchJSON(url) {
  return new Promise((resolve, reject) => {
    const req = https
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} for ${url}`));
          return;
        }
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error(`JSON parse error for ${url}: ${e.message}`));
          }
        });
      })
      .on("error", reject);
    const timer = setTimeout(() => {
      req.destroy(new Error(`Timeout fetching ${url}`));
    }, 15_000);
    req.on("close", () => clearTimeout(timer));
  });
}

function downloadImage(url, destPath, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) {
      reject(new Error(`Too many redirects for ${url}`));
      return;
    }
    const req = https
      .get(url, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          res.resume();
          downloadImage(res.headers.location, destPath, redirectCount + 1)
            .then(resolve)
            .catch(reject);
          return;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }
        const file = fs.createWriteStream(destPath);
        res.pipe(file);
        file.on("finish", () => {
          file.close();
          resolve(destPath);
        });
        file.on("error", (e) => {
          fs.unlink(destPath, () => {});
          reject(e);
        });
      })
      .on("error", reject);
    const timer = setTimeout(() => {
      req.destroy(new Error(`Timeout downloading ${url}`));
    }, 30_000);
    req.on("close", () => clearTimeout(timer));
  });
}

function buildExtensionRecord(pk, data, localScreenshot = null) {
  return {
    id: pk,
    uuid: data.uuid,
    name: data.name,
    creator: data.creator,
    creatorUrl: data.creator_url
      ? `https://extensions.gnome.org${data.creator_url}`
      : null,
    description: data.description,
    url: `https://extensions.gnome.org/extension/${pk}/`,
    screenshot: localScreenshot,
    remoteScreenshot: data.screenshot
      ? `https://extensions.gnome.org${data.screenshot}`
      : null,
    icon: data.icon ? `https://extensions.gnome.org${data.icon}` : null,
    donateUrl: data.donate_url || null,
  };
}
function buildUnavailableOutput(reason = "GNOME extensions API unavailable") {
  return {
    generatedAt: new Date().toISOString(),
    unavailable: true,
    stateReason: reason,
    extensions: [],
  };
}

async function fetchExtensionData(pk, trackedScreenshot = null) {
  const url = `https://extensions.gnome.org/extension-info/?pk=${pk}`;
  console.log(`Fetching extension ${pk}...`);
  const data = await fetchJSON(url);

  let localScreenshot = data.screenshot ? trackedScreenshot : null;
  if (data.screenshot && !localScreenshot) {
    const screenshotUrl = `https://extensions.gnome.org${data.screenshot}`;
    const ext = path.extname(data.screenshot) || ".png";
    const localPath = path.join(OUTPUT_IMG_DIR, `${pk}${ext}`);
    // Skip download if image already exists (tracked in git)
    if (fs.existsSync(localPath)) {
      localScreenshot = `/img/extensions/${pk}${ext}`;
      console.log(`  Screenshot already exists: ${localPath}`);
    } else {
      try {
        await downloadImage(screenshotUrl, localPath);
        localScreenshot = `/img/extensions/${pk}${ext}`;
        console.log(`  Screenshot saved: ${localPath}`);
      } catch (e) {
        console.warn(`  Screenshot download failed: ${e.message}`);
      }
    }
  }

  return buildExtensionRecord(pk, data, localScreenshot);
}

async function main() {
  if (!(await isStale(OUTPUT_JSON))) return;

  const seed = readSeed(OUTPUT_JSON);
  // The CI data job checks out without static/img and publishes only the JSON,
  // so an image downloaded there never reaches the site. Without the image
  // directory, keep the path the seed names: that file is tracked beside it.
  const imagesCheckedOut = fs.existsSync(OUTPUT_IMG_DIR);
  fs.mkdirSync(OUTPUT_IMG_DIR, { recursive: true });

  const extensions = [];
  let fetched = 0;
  for (const pk of EXTENSION_IDS) {
    const prior = seed.records.get(pk);
    try {
      const trackedScreenshot = imagesCheckedOut ? null : prior?.screenshot;
      extensions.push(await fetchExtensionData(pk, trackedScreenshot));
      fetched += 1;
    } catch (e) {
      console.error(`  Failed to fetch extension ${pk}: ${e.message}`);
      if (prior) {
        extensions.push({
          ...prior,
          keptFrom: prior.keptFrom ?? seed.generatedAt,
        });
        console.warn(`  Keeping the previous record for extension ${pk}.`);
      }
    }
  }

  if (fetched === 0 && extensions.length > 0) {
    console.warn(
      "All extension fetches failed — keeping the existing data unchanged.",
    );
    return;
  }
  if (extensions.length === 0) {
    const unavailableReason = "GNOME extensions API unavailable";
    console.warn(
      `All extension fetches failed — writing unavailable payload (${unavailableReason}).`,
    );
    const unavailablePayload = buildUnavailableOutput(unavailableReason);
    fs.writeFileSync(
      OUTPUT_JSON,
      JSON.stringify(unavailablePayload, null, 2) + "\n",
    );
    return;
  }
  if (fetched < EXTENSION_IDS.length) {
    console.warn(
      `Warning: only ${fetched}/${EXTENSION_IDS.length} extensions fetched.`,
    );
  }

  const payload = { generatedAt: new Date().toISOString(), extensions };
  fs.writeFileSync(OUTPUT_JSON, JSON.stringify(payload, null, 2) + "\n");
  console.log(`\nWrote ${extensions.length} extensions to ${OUTPUT_JSON}`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = {
  buildExtensionRecord,
  buildUnavailableOutput,
  isStale,
};
