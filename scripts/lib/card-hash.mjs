import { createHash } from "node:crypto";

/**
 * Hash the inputs that determine a release card's rendered output.
 * Renderer versions are passed in so this behavior can be tested directly.
 */
export function computeCardHash(
  release,
  stream,
  rendererVersions,
  templateSource,
) {
  const hash = createHash("sha256");
  hash.update(JSON.stringify(release));
  hash.update(stream);

  for (const [name, version] of Object.entries(rendererVersions)) {
    hash.update(`${name}@${version}`);
  }

  hash.update(templateSource);
  return hash.digest("hex");
}
