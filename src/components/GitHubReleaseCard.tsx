import React from "react";
import Heading from "@theme/Heading";
import type { GitHubReleaseItem } from "../types/github-releases";
import {
  cleanReleaseBodyHtml,
  isBotAuthor,
  titleIncludesTag,
} from "../utils/cleanReleaseBody";
import { formatReleaseTitle } from "../utils/releaseTitles";
import styles from "./GitHubReleaseCard.module.css";

function formatPublishedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function avatarWithSize(url: string, size = 64): string {
  return `${url}${url.includes("?") ? "&" : "?"}s=${size}`;
}

export interface GitHubReleaseCardProps {
  release: GitHubReleaseItem;
}

const GitHubReleaseCard: React.FC<GitHubReleaseCardProps> = ({ release }) => {
  const publishedLabel = formatPublishedDate(release.publishedAt);
  const title = formatReleaseTitle(release.repo, release.name, release.tagName);
  const showTagChip = !titleIncludesTag(title, release.tagName);
  const showAuthor =
    Boolean(release.author) && !isBotAuthor(release.author!.login);
  const cleanedBodyHtml = cleanReleaseBodyHtml(release.bodyHtml, release);
  const anchorId = `${release.repo}-${release.tagName}`.replace(
    /[^a-zA-Z0-9_-]/g,
    "-",
  );

  return (
    <article
      id={anchorId}
      className={styles.card}
      aria-label={`${release.repo} release ${release.tagName}`}
    >
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <div className={styles.titleGroup}>
            <Heading as="h3" className={styles.title}>
              <a href={release.url} target="_blank" rel="noopener noreferrer">
                {title}
              </a>
            </Heading>
            {release.isPrerelease && (
              <span className={styles.prereleaseBadge}>Pre-release</span>
            )}
            {release.isArchived && (
              <span className={styles.archivedBadge}>Archived</span>
            )}
          </div>

          <div className={styles.headerAside}>
            {publishedLabel && (
              <time dateTime={release.publishedAt} className={styles.date}>
                {publishedLabel}
              </time>
            )}
            <a
              href={release.url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.githubLink}
              aria-label={`View ${title} on GitHub`}
            >
              GitHub <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>

        <div className={styles.metaRow}>
          <a
            href={release.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.repoMetaLink}
          >
            projectbluefin/{release.repo}
          </a>
          {showTagChip && (
            <code className={styles.tagChip}>{release.tagName}</code>
          )}
          {showAuthor && release.author && (
            <a
              href={release.author.url}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.authorLink}
            >
              <img
                src={avatarWithSize(release.author.avatarUrl, 40)}
                alt=""
                className={styles.authorAvatar}
                width={20}
                height={20}
                loading="lazy"
              />
              <span>@{release.author.login}</span>
            </a>
          )}
        </div>
      </header>

      {cleanedBodyHtml ? (
        <div
          className={styles.releaseBody}
          dangerouslySetInnerHTML={{ __html: cleanedBodyHtml }}
        />
      ) : (
        <p className={styles.emptyBody}>No release notes provided.</p>
      )}

      {release.contributors.length > 0 && (
        <section
          className={styles.contributorsSection}
          aria-label="Contributors"
        >
          <div className={styles.contributorsHeader}>
            <span className={styles.contributorsTitle}>Contributors</span>
            <span className={styles.contributorsCount}>
              {release.contributors.length}
            </span>
          </div>
          <div className={styles.contributorsList}>
            {release.contributors.map((contributor) => (
              <a
                key={contributor.login}
                href={contributor.url}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.contributorChip}
                title={
                  contributor.name
                    ? `${contributor.name} (@${contributor.login})`
                    : `@${contributor.login}`
                }
              >
                <img
                  src={avatarWithSize(contributor.avatarUrl, 64)}
                  alt=""
                  className={styles.contributorAvatar}
                  width={32}
                  height={32}
                  loading="lazy"
                />
                <span className={styles.contributorLogin}>
                  @{contributor.login}
                </span>
              </a>
            ))}
          </div>
        </section>
      )}
    </article>
  );
};

export default GitHubReleaseCard;
