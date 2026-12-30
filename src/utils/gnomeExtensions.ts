import type { GnomeExtension } from "../types/data";

const DEFAULT_REASON = "Extension data unavailable.";

/**
 * Read static/data/gnome-extensions.json, written by
 * scripts/fetch-gnome-extensions.js. The file is `{ generatedAt, extensions }`;
 * the bare array it used to be is still accepted. `reason` is set when the
 * payload holds no usable list.
 */
export function readGnomeExtensions(data: unknown): {
  extensions: GnomeExtension[];
  reason: string | null;
} {
  if (Array.isArray(data)) return { extensions: data, reason: null };

  const payload = data as {
    extensions?: unknown;
    unavailable?: unknown;
    stateReason?: unknown;
  } | null;
  if (!payload?.unavailable && Array.isArray(payload?.extensions)) {
    return { extensions: payload.extensions, reason: null };
  }
  const reason = payload?.stateReason;
  return {
    extensions: [],
    reason: typeof reason === "string" ? reason : DEFAULT_REASON,
  };
}
