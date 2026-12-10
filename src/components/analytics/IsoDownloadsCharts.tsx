import React from "react";
import staticIsoDownloads from "@site/static/data/iso-downloads.json";
import EChart from "../factory/EChart";
import Unavailable from "../factory/Unavailable";
import { useFactoryTheme } from "../factory/useFactoryTheme";
import { gapSafe } from "../factory/chartTheme";
import "../factory/tokens.css";
import styles from "./ContributorMetricsCharts.module.css";

type Count = number | null;

export interface IsoDownloadDay {
  date: string;
  total: Count;
}

export interface IsoDownloadsDataset {
  schemaVersion: number;
  bucket: string;
  generatedAt: string | null;
  unavailable: boolean;
  stateReason: string | null;
  summary: {
    totalDownloads: Count;
    last7dTotal: Count;
  };
  days: IsoDownloadDay[];
}

function validDataset(value: unknown): value is IsoDownloadsDataset {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    v.schemaVersion === 2 &&
    typeof v.bucket === "string" &&
    typeof v.unavailable === "boolean" &&
    typeof v.summary === "object" &&
    v.summary !== null &&
    Array.isArray(v.days)
  );
}

const display = (value: Count) =>
  value === null ? "—" : value.toLocaleString("en-US");

/**
 * Exclude the in-progress UTC day (determined by `generatedAt`) so partial
 * days never appear as sudden drops on the chart or in summary cards.
 */
export function completeIsoDays(
  days: IsoDownloadDay[],
  generatedAt: string | null,
): IsoDownloadDay[] {
  if (
    typeof generatedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}/.test(generatedAt)
  ) {
    const snapshotDate = generatedAt.slice(0, 10);
    return days.filter((d) => d.date < snapshotDate);
  }
  return days;
}

function sumNumericDays(days: IsoDownloadDay[]): Count {
  const counted = days.filter(
    (d) => typeof d.total === "number" && Number.isFinite(d.total),
  );
  if (counted.length === 0) return null;
  return counted.reduce((sum, d) => sum + (d.total as number), 0);
}

export default function IsoDownloadsCharts({
  data = staticIsoDownloads,
}: { data?: unknown } = {}): React.JSX.Element {
  const [themeRef, theme] = useFactoryTheme();

  if (!validDataset(data)) {
    return (
      <div ref={themeRef} className={`fxRoot ${styles.container}`}>
        <Unavailable
          what="Bluefin Downloads"
          reason="The ISO download dataset is missing"
        />
      </div>
    );
  }

  const { summary, days } = data;
  if (data.unavailable && days.length === 0) {
    return (
      <div ref={themeRef} className={`fxRoot ${styles.container}`}>
        <Unavailable
          what="Bluefin Downloads"
          reason={data.stateReason || "ISO download data is not yet available."}
        />
      </div>
    );
  }

  const completedDays = completeIsoDays(days, data.generatedAt);
  const dates = completedDays.map((d) => d.date);
  const series = completedDays.map((d) => d.total);
  const latest = completedDays.at(-1);
  const nonNullPoints = series.filter(
    (v) => typeof v === "number" && Number.isFinite(v),
  ).length;
  const totalDownloads =
    completedDays.length === days.length
      ? summary.totalDownloads
      : sumNumericDays(completedDays);
  const last7d = sumNumericDays(completedDays.slice(-7));

  const cards = [
    ["Bluefin Downloads", totalDownloads, "All recorded Bluefin ISO downloads"],
    ["Last 7 days", last7d, "Last 7 completed UTC days"],
    [
      "Latest complete day",
      latest?.total ?? null,
      latest?.date ?? "No completed days yet",
    ],
  ] as const;

  const barColor = theme.categorical[0];

  return (
    <div ref={themeRef} className={`fxRoot ${styles.container}`}>
      {data.unavailable && (
        <Unavailable
          what="Current Bluefin Downloads"
          reason={`${data.stateReason || "Latest refresh failed."} Values below are the retained snapshot.`}
        />
      )}
      <div className={styles.summaryCardsGrid}>
        {cards.map(([label, value, subtitle]) => (
          <div key={label} className={styles.metricCard}>
            <span className={styles.metricTitle}>{label}</span>
            <strong className={styles.metricValue}>{display(value)}</strong>
            <span className={styles.metricSubtitle}>
              {subtitle}
              {value === null ? " · Count unavailable" : ""}
            </span>
          </div>
        ))}
      </div>
      <p className={styles.scope} role="status">
        {data.unavailable ? "Retained snapshot" : "Snapshot refreshed"}:{" "}
        {data.generatedAt ? (
          <time dateTime={data.generatedAt}>
            {data.generatedAt.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}
          </time>
        ) : (
          "refresh date unavailable"
        )}
        . Completed UTC days only.
      </p>
      <section className={styles.chartSection}>
        <EChart
          title="Daily Bluefin Downloads"
          summary={`Bluefin: ${display(latest?.total ?? null)} (${latest?.date ?? "no recorded days"}).`}
          points={nonNullPoints}
          minPoints={2}
          height={280}
          tableCaption="Daily Bluefin ISO downloads by UTC date"
          option={{
            animation: false,
            legend: { show: false },
            tooltip: { trigger: "axis" },
            grid: {
              left: 16,
              right: 16,
              top: 20,
              bottom: 24,
              containLabel: true,
            },
            xAxis: {
              type: "category",
              data: dates,
              boundaryGap: true,
            },
            yAxis: { type: "value", min: 0, minInterval: 1 },
            series: [
              {
                name: "Bluefin",
                type: "bar",
                barMaxWidth: 40,
                itemStyle: { color: barColor, borderRadius: [4, 4, 0, 0] },
                data: gapSafe(series),
              },
            ],
          }}
        />
      </section>
    </div>
  );
}
