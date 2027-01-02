/**
 * Type declaration for the firehose apps data file.
 *
 * static/data/firehose-apps.json is built at fetch time by
 * scripts/fetch-firehose.js from Bluefin's Flatpak/Homebrew sources, Flathub,
 * Homebrew APIs, upstream GitHub/GitLab/Mozilla releases, and SBOM attestations.
 *
 * The ambient declaration allows static import of this JSON file from
 * React components without TypeScript errors.
 */

declare module "@site/static/data/firehose-apps.json" {
  import type { FirehoseData } from "@site/src/types/firehose";
  const data: FirehoseData;
  export default data;
}
