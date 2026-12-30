export interface AnnualSource {
  id: string;
  label: string;
  url: string;
  window: string;
  status: "available" | "partial" | "unavailable";
  stateReason: string | null;
}

export interface MonthlyPREntry {
  month: string;
  shortLabel: string;
  total: number | null;
  human: number | null;
  automation: number | null;
  source: string | null;
}

export interface WeeklyPRPoint {
  weekStart: string;
  mergedPRs: number | null;
  medianDurationHours: number | null;
}

export interface RepoCountEntry {
  repo: string;
  mergedPRs: number;
}

export interface MonthlyContributorEntry {
  month: string;
  shortLabel: string;
  active: number | null;
  cumulative: number | null;
}

export interface AnnualHero {
  login: string;
  avatarUrl: string;
  contributions: number;
  monthsFeatured: number;
  repoCount: number;
}

export interface ReleaseMonthEntry {
  month: string;
  shortLabel: string;
  count: number | null;
}

export interface ReleaseRepoEntry {
  repo: string;
  count: number;
}

export interface AnnualLane {
  id: string;
  label: string;
  repo: string | null;
  total: number;
  passed: number;
  failed: number;
  pending: number;
  successRate: number | null;
  medianDurationMin: number | null;
  window: string;
}

export interface DailyFamilySummary {
  days: string[];
  values: Array<number | null>;
  latest: { day: string; value: number } | null;
  peak: { day: string; value: number } | null;
}

export interface AnnualMilestone {
  date: string;
  title: string;
  url: string;
}

export interface AnnualMonthCard {
  month: string;
  monthNumber: string;
  monthName: string;
  shortName: string;
  dinosaurTitle: string;
  reportPublished: boolean;
  reportUrl: string | null;
  mergedPRs: number | null;
  activeContributors: number | null;
  releases: number | null;
  artwork: {
    dayUrl: string | null;
    nightUrl: string | null;
    author: string | null;
  };
  milestones: AnnualMilestone[];
}

export interface AnnualSnapshot {
  schemaVersion: number;
  year: number;
  generatedAt: string;
  coverage: {
    startDate: string;
    endDate: string;
    completedReportMonths: number;
    totalMonths: number;
    isFullYear: boolean;
  };
  sources: AnnualSource[];
  headline: {
    mergedPRs: number | null;
    humanPRs: number | null;
    automationPRs: number | null;
    prReportMonthsCount: number;
    activeContributors: number | null;
    newContributors: number | null;
    cumulativeContributorsStart: number | null;
    cumulativeContributorsEnd: number | null;
    totalReleases: number | null;
    releaseReposCount: number | null;
    classicLatestCount: number | null;
    classicMedianCount: number | null;
    classicGrowthPct: number | null;
    bluefinLatestCount: number | null;
    bluefinLatestDay: string | null;
    bluefinPeakCount: number | null;
    combinedBluefinSystems: number | null;
    blogPostsCount: number;
    monthlyReportsCount: number;
  };
  velocity: {
    monthlyPRs: MonthlyPREntry[];
    peakMonth: { month: string; label: string; total: number } | null;
    firstToPeakMultiplier: number | null;
    weeklyNonBotPRs: {
      weeks: number;
      totalMergedPRs: number;
      medianCycleHours: number | null;
      series: WeeklyPRPoint[];
    };
    topRepositories: RepoCountEntry[];
    repositoriesWindow: string;
  };
  community: {
    monthlyContributors: MonthlyContributorEntry[];
    activeInYear: number | null;
    newInYear: number | null;
    cumulativeStart: number | null;
    cumulativeEnd: number | null;
    byType90d: Record<string, number> | null;
    topHeroes: AnnualHero[];
    otherContributors: Array<{ login: string; isNew: boolean }>;
    heroesWindow: string;
  };
  shipping: {
    totalReleases: number | null;
    reposCount: number | null;
    releasesByMonth: ReleaseMonthEntry[];
    releasesByRepo: ReleaseRepoEntry[];
    lanes: AnnualLane[];
  };
  fleetAndEcosystem: {
    classicCountme: {
      unavailable: boolean;
      stateReason: string | null;
      source: string;
      startDate: string | null;
      endDate: string | null;
      startCount: number | null;
      latestCount: number | null;
      medianCount: number | null;
      outliers: Array<{ date: string; count: number }>;
      growthPct: number | null;
      observations: Array<{ date: string; count: number | null }>;
    };
    firstPartyCountme: {
      unavailable: boolean;
      stateReason: string | null;
      source: string;
      window: { start: string; end: string } | null;
      bluefin: DailyFamilySummary | null;
      server: DailyFamilySummary | null;
      printerApps: DailyFamilySummary | null;
    };
    homebrew: {
      unavailable: boolean;
      stateReason: string | null;
      window365d: string | null;
      totalInstalls365d: number | null;
      totalReleaseDownloads: number | null;
      packages: Array<{
        cask: string;
        repo: string;
        latestVersion: string | null;
        totalDownloads: number | null;
        installs365d: number | null;
      }>;
    };
    flathub: {
      unavailable: boolean;
      stateReason: string | null;
      bluefinDownloads: number | null;
      platformDownloads: number | null;
      platformApps: number | null;
      verifiedApps: number | null;
      byVersion: Record<string, number> | null;
    };
    isoDownloads: {
      unavailable: boolean;
      stateReason: string | null;
      totalDownloads: number | null;
    };
  };
  months: AnnualMonthCard[];
}
