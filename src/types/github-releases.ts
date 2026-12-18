export interface GitHubReleaseContributor {
  login: string;
  name: string | null;
  avatarUrl: string;
  url: string;
}

export interface GitHubReleaseAuthor {
  login: string;
  avatarUrl: string;
  url: string;
}

export interface GitHubReleaseItem {
  id: string;
  repo: string;
  repoUrl: string;
  repoDescription: string | null;
  isArchived: boolean;
  name: string;
  tagName: string;
  url: string;
  publishedAt: string;
  isPrerelease: boolean;
  bodyHtml: string;
  author: GitHubReleaseAuthor | null;
  contributors: GitHubReleaseContributor[];
}

export interface GitHubReleasesRepoSummary {
  name: string;
  count: number;
  isArchived: boolean;
  latestPublishedAt?: string;
}

export interface GitHubReleasesDataset {
  generatedAt: string;
  org: string;
  unavailable: boolean;
  stateReason?: string;
  totalReleases: number;
  repos: GitHubReleasesRepoSummary[];
  releases: GitHubReleaseItem[];
}
