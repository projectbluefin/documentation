const REPO_DISPLAY_NAMES: Record<string, string> = {
  dakota: "Bluefin (Dakota)",
  server: "Bluefin Server",
  chairlift: "Chairlift",
  "bluefin-report": "Bluefin Report",
  finpilot: "Finpilot",
  "fsdk-containers": "Freedesktop SDK Containers",
  iso: "Bluefin ISOs",
  documentation: "Bluefin Documentation",
  uwelcome: "uWelcome",
  artwork: "Bluefin Artwork",
  umotd: "uMOTD",
  common: "Bluefin Common",
  bluefin: "Bluefin",
  contribute: "Bluefin Contribute",
  "bootc-installer": "Bootc Installer",
  knuckle: "Knuckle",
  bluefinctl: "bluefinctl",
  motd: "Bluefin MOTD",
  "bluefin-mcp": "Bluefin MCP",
  "media-writer": "Bluefin Media Writer",
  website: "Project Bluefin Website",
};

export function formatRepoDisplayName(repo: string): string {
  if (REPO_DISPLAY_NAMES[repo]) return REPO_DISPLAY_NAMES[repo];
  return repo
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Format a human-readable release title combining repository display name and
 * release name/tag without duplicating the repo name.
 */
export function formatReleaseTitle(
  repo: string,
  name: string,
  tagName: string,
): string {
  const displayName = formatRepoDisplayName(repo);
  const raw = (name || tagName || "").trim();
  if (!raw) return displayName;

  const lowerRaw = raw.toLowerCase();
  const lowerDisplay = displayName.toLowerCase();
  const lowerRepo = repo.toLowerCase();

  if (lowerRaw.startsWith(lowerDisplay)) {
    return raw;
  }

  if (lowerRaw.startsWith(`${lowerRepo} `)) {
    return `${displayName} ${raw.slice(lowerRepo.length).trimStart()}`;
  }

  if (lowerRepo === "documentation" && lowerRaw.startsWith("documentation ")) {
    return `Bluefin ${raw}`;
  }

  if (/^release\s+v?\d/i.test(raw)) {
    return `${displayName} ${raw.replace(/^release\s+/i, "")}`;
  }

  if (/^v?\d/.test(raw) && !/[:—–-]/.test(raw)) {
    return `${displayName} ${raw}`;
  }

  return `${displayName} — ${raw}`;
}
