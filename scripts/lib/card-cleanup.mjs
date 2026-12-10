/**
 * card-cleanup.mjs
 *
 * Removes card PNGs from the output directory whose slug the generator no
 * longer produces. The CI build restores static/img/cards from the Actions
 * cache (see .github/workflows/pages.yml), so files for removed cards — e.g.
 * bluefin-lts after its card was reverted — can come back and get republished
 * forever unless the generator deletes them after the restore.
 */

import { readdirSync, unlinkSync } from "fs";
import { join } from "path";

const CARD_FILE_RE = /^(.+)-(light|dark)\.png$/;

/**
 * Delete every *-light.png / *-dark.png file in outDir whose slug is not in
 * `slugs`. Returns the number of files removed.
 */
export function pruneStaleCards(outDir, slugs) {
  const keep = new Set(slugs);
  let removed = 0;

  let entries;
  try {
    entries = readdirSync(outDir);
  } catch {
    return 0; // no output dir yet — nothing to prune
  }

  for (const name of entries) {
    const match = CARD_FILE_RE.exec(name);
    if (!match || keep.has(match[1])) continue;
    unlinkSync(join(outDir, name));
    console.log(`  - removed ${name} (no longer generated)`);
    removed++;
  }

  return removed;
}
