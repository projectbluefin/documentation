/** Returns the `?source=` value when it is a known source, and "all" otherwise. */
export function resolveSourceParam(
  value: string | null,
  known: string[],
): string {
  return value !== null && known.includes(value) ? value : "all";
}
