import React from "react";
import Heading from "@theme/Heading";
import type { WeeklyReportEntry } from "../generated/weeklyReports";
import styles from "./WeeklyReportCard.module.css";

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

export interface WeeklyReportCardProps {
  report: WeeklyReportEntry;
}

const WeeklyReportCard: React.FC<WeeklyReportCardProps> = ({ report }) => {
  const publishedLabel = formatPublishedDate(report.publishedAt);
  const ReportContent = report.Component;

  return (
    <article id={report.slug} className={styles.card} aria-label={report.title}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <Heading as="h3" className={styles.title}>
            <a href={`#${report.slug}`}>{report.title}</a>
          </Heading>
        </div>

        <div className={styles.metaRow}>
          {publishedLabel && (
            <time dateTime={report.publishedAt} className={styles.date}>
              {publishedLabel}
            </time>
          )}
          {report.description && (
            <span className={styles.description}>{report.description}</span>
          )}
        </div>
      </header>

      <div className={styles.weeklyBody}>
        <ReportContent />
      </div>
    </article>
  );
};

export default WeeklyReportCard;
