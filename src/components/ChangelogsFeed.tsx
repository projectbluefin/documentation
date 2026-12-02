import React, { useEffect, useMemo, useState } from "react";
import useBaseUrl from "@docusaurus/useBaseUrl";
import Heading from "@theme/Heading";
import rawRecentReleasesData from "@site/static/data/projectbluefin-releases-recent.json";
import type {
  GitHubReleaseItem,
  GitHubReleasesDataset,
} from "../types/github-releases";
import {
  WEEKLY_REPORTS,
  type WeeklyReportEntry,
} from "../generated/weeklyReports";
import { PINNED_OS_EVENTS } from "../utils/dakotaRelease";
import { formatRepoDisplayName } from "../utils/releaseTitles";
import OsReleaseCard from "./OsReleaseCard";
import GitHubReleaseCard from "./GitHubReleaseCard";
import WeeklyReportCard from "./WeeklyReportCard";
import styles from "./ChangelogsFeed.module.css";

const initialReleasesData = rawRecentReleasesData as GitHubReleasesDataset;
const PAGE_SIZE = 20;
const WEEKLY_FILTER = "__weekly__";

type ChangelogStreamItem =
  | { kind: "weekly"; report: WeeklyReportEntry; publishedMs: number }
  | { kind: "release"; release: GitHubReleaseItem; publishedMs: number };

const ChangelogsFeed: React.FC = () => {
  const fullArchiveUrl = useBaseUrl("/data/projectbluefin-releases.json");
  const rssFeedUrl = useBaseUrl("/feeds/changelogs.xml");
  const atomFeedUrl = useBaseUrl("/feeds/changelogs-atom.xml");
  const [releasesData, setReleasesData] =
    useState<GitHubReleasesDataset>(initialReleasesData);
  const [archiveLoading, setArchiveLoading] = useState<boolean>(false);
  const [selectedSource, setSelectedSource] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [showPrereleases, setShowPrereleases] = useState<boolean>(true);
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    if (
      initialReleasesData.unavailable ||
      initialReleasesData.releases.length >= initialReleasesData.totalReleases
    ) {
      return;
    }
    const controller = new AbortController();
    setArchiveLoading(true);
    fetch(fullArchiveUrl, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((full: GitHubReleasesDataset | null) => {
        if (full && !full.unavailable && Array.isArray(full.releases)) {
          setReleasesData(full);
        }
      })
      .catch(() => {
        // Keep the initial recent slice if the background archive fetch aborts or fails.
      })
      .finally(() => {
        if (!controller.signal.aborted) setArchiveLoading(false);
      });
    return () => controller.abort();
  }, [fullArchiveUrl]);

  const pinnedEvents = PINNED_OS_EVENTS;
  const totalItems =
    (releasesData.unavailable ? 0 : releasesData.totalReleases) +
    WEEKLY_REPORTS.length;

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const items: ChangelogStreamItem[] = [];

    if (selectedSource === "all" || selectedSource === WEEKLY_FILTER) {
      for (const report of WEEKLY_REPORTS) {
        if (query) {
          const haystack = [report.title, report.slug, report.description]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(query)) continue;
        }
        items.push({
          kind: "weekly",
          report,
          publishedMs: Date.parse(report.publishedAt) || 0,
        });
      }
    }

    if (!releasesData.unavailable && selectedSource !== WEEKLY_FILTER) {
      for (const release of releasesData.releases) {
        if (selectedSource !== "all" && release.repo !== selectedSource) {
          continue;
        }
        if (!showPrereleases && release.isPrerelease) {
          continue;
        }
        if (query) {
          const haystack = [
            release.repo,
            release.tagName,
            release.name,
            ...release.contributors.map((c) => c.login),
          ]
            .join(" ")
            .toLowerCase();
          if (!haystack.includes(query)) continue;
        }
        items.push({
          kind: "release",
          release,
          publishedMs: Date.parse(release.publishedAt) || 0,
        });
      }
    }

    items.sort((a, b) => b.publishedMs - a.publishedMs);
    return items;
  }, [releasesData, selectedSource, searchQuery, showPrereleases]);

  const visibleItems = filteredItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredItems.length - visibleCount);

  const handleSourceChange = (source: string) => {
    setSelectedSource(source);
    setVisibleCount(PAGE_SIZE);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setVisibleCount(PAGE_SIZE);
  };

  return (
    <div className={styles.container}>
      {/* ── Current Version — stylized Bluefin (Dakota) card ── */}
      {pinnedEvents.length > 0 && (
        <section className={styles.section}>
          <Heading as="h2" className={styles.sectionHeading}>
            Current Version
          </Heading>
          {pinnedEvents.map((event) => (
            <OsReleaseCard key={`pinned-${event.release.tag}`} event={event} />
          ))}
        </section>
      )}

      {/* ── Unified stream: This Week in Bluefin + GitHub Releases ── */}
      <section className={styles.section}>
        <div className={styles.sectionHeader}>
          <div>
            <Heading as="h2" className={styles.sectionHeading}>
              Release Announcements &amp; Weekly Reports
            </Heading>
            <p className={styles.sectionSubtitle}>
              Automated This Week in Bluefin reports and GitHub releases across{" "}
              <a
                href="https://github.com/projectbluefin"
                target="_blank"
                rel="noopener noreferrer"
              >
                projectbluefin
              </a>{" "}
              ·{" "}
              <a href={rssFeedUrl} target="_blank" rel="noopener noreferrer">
                RSS
              </a>{" "}
              ·{" "}
              <a href={atomFeedUrl} target="_blank" rel="noopener noreferrer">
                Atom
              </a>
            </p>
          </div>
          <span className={styles.countSummary}>
            {filteredItems.length} of {totalItems} updates
          </span>
        </div>

        {releasesData.unavailable && (
          <div className={styles.unavailableNotice} role="status">
            <strong>GitHub release announcements are unavailable.</strong>{" "}
            <span>
              {releasesData.stateReason ||
                "The GitHub releases dataset could not be fetched."}
            </span>
          </div>
        )}

        <div className={styles.controls}>
          <label className={styles.controlGroup}>
            <span className={styles.controlLabel}>Source</span>
            <select
              className={styles.select}
              value={selectedSource}
              onChange={(e) => handleSourceChange(e.target.value)}
              aria-label="Filter changelogs by source"
            >
              <option value="all">All updates ({totalItems})</option>
              <option value={WEEKLY_FILTER}>
                This Week in Bluefin ({WEEKLY_REPORTS.length})
              </option>
              {!releasesData.unavailable &&
                releasesData.repos.map((repo) => (
                  <option key={repo.name} value={repo.name}>
                    {formatRepoDisplayName(repo.name)} ({repo.count})
                    {repo.isArchived ? " [archived]" : ""}
                  </option>
                ))}
            </select>
          </label>

          <label className={styles.controlGroupSearch}>
            <span className={styles.controlLabel}>Search</span>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Filter by repo, tag, week, title, or @contributor..."
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              aria-label="Search changelogs"
            />
          </label>

          <label className={styles.checkboxLabel}>
            <input
              type="checkbox"
              checked={showPrereleases}
              onChange={(e) => {
                setShowPrereleases(e.target.checked);
                setVisibleCount(PAGE_SIZE);
              }}
            />
            <span>Include pre-releases</span>
          </label>
        </div>

        {filteredItems.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No updates match the current filters.</p>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => {
                setSelectedSource("all");
                setSearchQuery("");
                setShowPrereleases(true);
                setVisibleCount(PAGE_SIZE);
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className={styles.releasesList}>
              {visibleItems.map((item) =>
                item.kind === "weekly" ? (
                  <WeeklyReportCard key={item.report.id} report={item.report} />
                ) : (
                  <GitHubReleaseCard
                    key={item.release.id}
                    release={item.release}
                  />
                ),
              )}
            </div>

            {remainingCount > 0 && (
              <div className={styles.loadMoreRow}>
                <button
                  type="button"
                  className={styles.actionButton}
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  disabled={archiveLoading}
                >
                  {archiveLoading
                    ? "Loading full release archive..."
                    : `Show more updates (${remainingCount} remaining)`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};

export default ChangelogsFeed;
