import React, { useEffect, useMemo, useRef, useState } from "react";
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
import { resolveSourceParam } from "../utils/changelogSource";
import { formatRepoDisplayName } from "../utils/releaseTitles";
import OsReleaseCard from "./OsReleaseCard";
import GitHubReleaseCard from "./GitHubReleaseCard";
import WeeklyReportCard from "./WeeklyReportCard";
import styles from "./ChangelogsFeed.module.css";

const initialReleasesData = rawRecentReleasesData as GitHubReleasesDataset;
const PAGE_SIZE = 20;
const WEEKLY_FILTER = "__weekly__";
const ACTIVE_REPO_WINDOW_DAYS = 90;
const ACTIVE_REPO_WINDOW_MS = ACTIVE_REPO_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const ALWAYS_INCLUDED_CHANGELOG_REPOS = new Set(["website"]);
// Mirrors SERVER_STABLE_CUTOFF_PUBLISHED_AT in scripts/lib/projectbluefin-releases.mjs:
// latest pre-cutover Bluefin Server release (v26.12.4951).
const SERVER_STABLE_CUTOFF_MS = Date.parse("2026-12-23T23:34:44Z");

function isIncludedRelease(release: GitHubReleaseItem): boolean {
  if (release.isPrerelease) return false;
  if (release.repo === "server") {
    const publishedMs = Date.parse(release.publishedAt);
    if (
      !Number.isFinite(publishedMs) ||
      publishedMs < SERVER_STABLE_CUTOFF_MS
    ) {
      return false;
    }
  }
  return true;
}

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
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [showShortcuts, setShowShortcuts] = useState<boolean>(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLDivElement | null>>(new Map());
  const lastKeyRef = useRef<{ key: string; time: number } | null>(null);
  const urlSyncedRef = useRef<boolean>(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sourceParam = params.get("source");
    const queryParam = params.get("q");
    setSelectedSource(
      resolveSourceParam(sourceParam, [
        WEEKLY_FILTER,
        ...initialReleasesData.repos.map((repo) => repo.name),
      ]),
    );
    if (queryParam) {
      setSearchQuery(queryParam);
    }
    urlSyncedRef.current = true;
  }, []);

  useEffect(() => {
    if (!urlSyncedRef.current) return;
    const url = new URL(window.location.href);
    if (selectedSource && selectedSource !== "all") {
      url.searchParams.set("source", selectedSource);
    } else {
      url.searchParams.delete("source");
    }
    if (searchQuery.trim()) {
      url.searchParams.set("q", searchQuery.trim());
    } else {
      url.searchParams.delete("q");
    }
    const next = `${url.pathname}${url.search}${url.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) {
      window.history.replaceState(null, "", next);
    }
  }, [selectedSource, searchQuery]);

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
  const visibleReleases = useMemo(
    () =>
      releasesData.unavailable
        ? []
        : releasesData.releases.filter(isIncludedRelease),
    [releasesData],
  );
  const droppedServerReleases = releasesData.unavailable
    ? 0
    : releasesData.releases.length - visibleReleases.length;
  const totalItems =
    (releasesData.unavailable
      ? 0
      : Math.max(
          visibleReleases.length,
          releasesData.totalReleases - droppedServerReleases,
        )) + WEEKLY_REPORTS.length;

  const sourceRepos = useMemo(() => {
    if (releasesData.unavailable) return [];
    const latestByRepo = new Map<string, string>();
    const visibleCountByRepo = new Map<string, number>();
    for (const release of visibleReleases) {
      visibleCountByRepo.set(
        release.repo,
        (visibleCountByRepo.get(release.repo) ?? 0) + 1,
      );
      const existing = latestByRepo.get(release.repo);
      if (!existing || Date.parse(release.publishedAt) > Date.parse(existing)) {
        latestByRepo.set(release.repo, release.publishedAt);
      }
    }
    const referenceMs = Date.parse(releasesData.generatedAt) || Date.now();
    const cutoffMs = referenceMs - ACTIVE_REPO_WINDOW_MS;
    return releasesData.repos
      .filter((repo) => {
        if (repo.isArchived) return false;
        if (repo.name === "server" && !visibleCountByRepo.has("server")) {
          return false;
        }
        if (ALWAYS_INCLUDED_CHANGELOG_REPOS.has(repo.name)) return true;
        const latestPublishedAt =
          repo.latestPublishedAt ?? latestByRepo.get(repo.name);
        if (!latestPublishedAt) return true;
        const publishedMs = Date.parse(latestPublishedAt);
        return Number.isFinite(publishedMs) && publishedMs >= cutoffMs;
      })
      .map((repo) =>
        repo.name === "server"
          ? {
              ...repo,
              count: visibleCountByRepo.get("server") ?? 0,
            }
          : repo,
      );
  }, [releasesData, visibleReleases]);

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
      for (const release of visibleReleases) {
        if (selectedSource !== "all" && release.repo !== selectedSource) {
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
  }, [releasesData.unavailable, visibleReleases, selectedSource, searchQuery]);

  const visibleItems = filteredItems.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredItems.length - visibleCount);

  useEffect(() => {
    if (focusedIndex < 0) return;
    const el = itemRefs.current.get(focusedIndex);
    if (el) {
      const reduced = window.matchMedia?.(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      el.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "nearest",
      });
    }
  }, [focusedIndex, visibleItems.length]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      if (isEditing) {
        if (e.key === "Escape") {
          target?.blur();
        }
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts((prev) => !prev);
        return;
      }

      if (e.key === "Escape") {
        setShowShortcuts(false);
        setFocusedIndex(-1);
        return;
      }

      if (filteredItems.length === 0) return;

      if (e.key === "j") {
        e.preventDefault();
        setFocusedIndex((prev) => {
          const next = Math.min(filteredItems.length - 1, prev + 1);
          if (next >= visibleCount) {
            setVisibleCount((c) => c + PAGE_SIZE);
          }
          return next;
        });
        return;
      }

      if (e.key === "k") {
        e.preventDefault();
        setFocusedIndex((prev) => (prev <= 0 ? 0 : prev - 1));
        return;
      }

      if (e.key === "g") {
        const now = Date.now();
        if (
          lastKeyRef.current?.key === "g" &&
          now - lastKeyRef.current.time < 600
        ) {
          e.preventDefault();
          lastKeyRef.current = null;
          setFocusedIndex(0);
        } else {
          lastKeyRef.current = { key: "g", time: now };
        }
        return;
      }

      if (e.key === "G") {
        e.preventDefault();
        const lastVisible = Math.max(0, visibleItems.length - 1);
        setFocusedIndex(lastVisible);
        return;
      }

      if ((e.key === "o" || e.key === "Enter") && focusedIndex >= 0) {
        const item = visibleItems[focusedIndex];
        if (!item) return;
        e.preventDefault();
        if (item.kind === "release") {
          window.open(item.release.url, "_blank", "noopener,noreferrer");
        } else {
          window.location.hash = item.report.slug;
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [filteredItems.length, visibleItems, visibleCount, focusedIndex]);

  const handleSourceChange = (source: string) => {
    setSelectedSource(source);
    setVisibleCount(PAGE_SIZE);
    setFocusedIndex(-1);
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setVisibleCount(PAGE_SIZE);
    setFocusedIndex(-1);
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
            <OsReleaseCard
              key={`pinned-${event.release.tag}`}
              event={event}
              headingAs="h3"
            />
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
          <span
            className={styles.countSummary}
            aria-live="polite"
            aria-atomic="true"
          >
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
              {sourceRepos.map((repo) => (
                <option key={repo.name} value={repo.name}>
                  {formatRepoDisplayName(repo.name)} ({repo.count})
                </option>
              ))}
            </select>
          </label>

          <label className={styles.controlGroupSearch}>
            <span className={styles.controlLabel}>Search</span>
            <input
              ref={searchInputRef}
              type="search"
              name="q"
              autoComplete="off"
              spellCheck={false}
              className={styles.searchInput}
              placeholder="Filter by repo, tag, week, title, or @contributor… (/)"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              aria-label="Search changelogs"
            />
          </label>

          <button
            type="button"
            className={styles.shortcutsToggle}
            onClick={() => setShowShortcuts((prev) => !prev)}
            aria-expanded={showShortcuts}
            title="Toggle Vim keyboard shortcuts (?)"
          >
            <kbd>?</kbd> Shortcuts
          </button>
        </div>

        {showShortcuts && (
          <div
            className={styles.shortcutsBar}
            role="region"
            aria-label="Keyboard shortcuts"
          >
            <span>
              <kbd>j</kbd>/<kbd>k</kbd> next/prev
            </span>
            <span>
              <kbd>gg</kbd>/<kbd>G</kbd> top/bottom
            </span>
            <span>
              <kbd>/</kbd> search
            </span>
            <span>
              <kbd>o</kbd> or <kbd>Enter</kbd> open
            </span>
            <span>
              <kbd>Esc</kbd> clear
            </span>
            <span>
              <kbd>?</kbd> help
            </span>
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className={styles.emptyState}>
            <p>No updates match the current filters.</p>
            <button
              type="button"
              className={styles.actionButton}
              onClick={() => {
                setSelectedSource("all");
                setSearchQuery("");
                setVisibleCount(PAGE_SIZE);
              }}
            >
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className={styles.releasesList}>
              {visibleItems.map((item, index) => {
                const key =
                  item.kind === "weekly" ? item.report.id : item.release.id;
                const isFocused = index === focusedIndex;
                return (
                  <div
                    key={key}
                    ref={(el) => {
                      if (el) itemRefs.current.set(index, el);
                      else itemRefs.current.delete(index);
                    }}
                    className={isFocused ? styles.focusedItem : undefined}
                  >
                    {item.kind === "weekly" ? (
                      <WeeklyReportCard report={item.report} />
                    ) : (
                      <GitHubReleaseCard release={item.release} />
                    )}
                  </div>
                );
              })}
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
                    ? "Loading full release archive…"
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
