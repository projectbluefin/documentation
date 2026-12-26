const KNOWN_BOT_LOGINS = new Set([
  "github-actions",
  "dependabot",
  "renovate",
  "mergify",
  "release-please",
]);

const GENERIC_LEADING_HEADINGS = new Set([
  "changelog",
  "what's changed",
  "whats changed",
  "release notes",
  "changes",
  "updates",
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeTag(tagName: string): string {
  return tagName
    .trim()
    .toLowerCase()
    .replace(/^v(?=\d)/, "");
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isBotAuthor(login: string): boolean {
  const normalized = login.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized.endsWith("[bot]")) return true;
  return KNOWN_BOT_LOGINS.has(normalized);
}

export function titleIncludesTag(title: string, tagName: string): boolean {
  const normalizedTitle = title.trim().toLowerCase();
  const normalizedTag = normalizeTag(tagName);
  if (!normalizedTitle || !normalizedTag) return false;
  const pattern = new RegExp(
    `(?:^|[\\s:v(—–-])${escapeRegExp(normalizedTag)}(?:$|[\\s).,;:\\]])`,
  );
  return pattern.test(normalizedTitle);
}

function stripOneLeadingRedundantHeading(
  html: string,
  normalizedTag: string,
): string {
  const match = html.match(
    /^\s*(<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>)(?:\s*<hr\s*\/?>)?/i,
  );
  if (!match) return html;
  const headingText = stripTags(match[2]).toLowerCase();
  const isGeneric = GENERIC_LEADING_HEADINGS.has(headingText);
  const containsTag =
    Boolean(normalizedTag) &&
    new RegExp(
      `(?:^|[\\s:v(—–-])${escapeRegExp(normalizedTag)}(?:$|[\\s).,;:\\]])`,
    ).test(headingText);

  if (!isGeneric && !containsTag) return html;
  return html.slice(match[0].length).trimStart();
}

function foldVerificationSection(html: string): string {
  const verifyHeadingRe = /<h([1-3])[^>]*>\s*Verifying this release\s*<\/h\1>/i;
  const match = verifyHeadingRe.exec(html);
  if (!match || match.index === undefined) return html;

  const afterHeadingIndex = match.index + match[0].length;
  const rest = html.slice(afterHeadingIndex);
  const nextHeadingMatch = rest.match(/<h[1-3]\b[^>]*>/i);
  const sectionEnd =
    nextHeadingMatch && nextHeadingMatch.index !== undefined
      ? afterHeadingIndex + nextHeadingMatch.index
      : html.length;

  const content = html.slice(afterHeadingIndex, sectionEnd).trim();
  if (!content) return html;

  const folded = `<details class="release-verify-details"><summary>Verifying this release (cosign &amp; checksums)</summary>${content}</details>`;
  return `${html.slice(0, match.index)}${folded}${html.slice(sectionEnd)}`;
}

function stripTrailingGoReleaser(html: string): string {
  return html.replace(
    /\s*<hr\s*\/?>\s*<p>\s*<em>\s*Released with\s*<a\b[^>]*>\s*GoReleaser\s*<\/a>!?\s*<\/em>\s*<\/p>\s*$/i,
    "",
  );
}

function shiftHeadingLevels(html: string): string {
  return html.replace(
    /<(\/?)h([1-6])\b([^>]*)>/gi,
    (_m, slash, level, rest) => {
      const n = Number(level);
      let next = 6;
      if (n <= 2) next = 4;
      else if (n === 3) next = 5;
      return `<${slash}h${next}${rest}>`;
    },
  );
}

export function cleanReleaseBodyHtml(
  bodyHtml: string,
  release: { name: string; tagName: string; repo: string },
): string {
  if (!bodyHtml) return "";
  const normalizedTag = normalizeTag(release.tagName);

  let cleaned = bodyHtml.trim();
  cleaned = stripOneLeadingRedundantHeading(cleaned, normalizedTag);
  cleaned = stripOneLeadingRedundantHeading(cleaned, normalizedTag);
  cleaned = foldVerificationSection(cleaned);
  cleaned = stripTrailingGoReleaser(cleaned);
  cleaned = shiftHeadingLevels(cleaned);

  return cleaned.trim();
}
