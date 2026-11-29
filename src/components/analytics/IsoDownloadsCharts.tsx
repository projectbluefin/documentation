import React from "react";
import staticIsoDownloads from "@site/static/data/iso-downloads.json";
import EChart from "../factory/EChart";
import Unavailable from "../factory/Unavailable";
import { useFactoryTheme } from "../factory/useFactoryTheme";
import { gapSafe, seriesDash, withAlpha } from "../factory/chartTheme";
import "../factory/tokens.css";
import styles from "./ContributorMetricsCharts.module.css";

type Count = number | null;

export interface IsoDownloadDay {
  date: string;
  dakota: Count;
  utah: Count;
  other: Count;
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
    dakotaDownloads: Count;
    utahDownloads: Count;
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
    v.schemaVersion === 1 &&
    typeof v.bucket === "string" &&
    typeof v.unavailable === "boolean" &&
    typeof v.summary === "object" &&
    v.summary !== null &&
    Array.isArray(v.days)
  );
}

const display = (value: Count) =>
  value === null ? "—" : value.toLocaleString("en-US");

export default function IsoDownloadsCharts({
  data = staticIsoDownloads,
}: { data?: unknown } = {}): React.JSX.Element {
  const [themeRef, theme] = useFactoryTheme();

  if (!validDataset(data)) {
    return (
      <div ref={themeRef} className={`fxRoot ${styles.container}`}>
        <Unavailable
          what="ISO downloads"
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
          what="ISO downloads"
          reason={
            data.stateReason ||
            "Cloudflare R2 Data Access Logs are not yet available."
          }
        />
      </div>
    );
  }

  const dates = days.map((d) => d.date);
  const dakotaSeries = days.map((d) => d.dakota);
  const utahSeries = days.map((d) => d.utah);
  const latest = days.at(-1);
  const nonNullPoints = dakotaSeries.filter(
    (v) => typeof v === "number" && Number.isFinite(v),
  ).length;

  const cards = [
    ["Last 7 days", summary.last7dTotal, "Public HTTP 200 ISO downloads"],
    ["Dakota ISOs", summary.dakotaDownloads, "dakota-iso & dakota PR builds"],
    ["Utah ISOs", summary.utahDownloads, "utah-live-*.iso downloads"],
  ] as const;

  const dakotaColor = theme.categorical[0];
  const utahColor = theme.categorical[2] ?? theme.categorical[1];

  return (
    <div ref={themeRef} className={`fxRoot ${styles.container}`}>
      {data.unavailable && (
        <Unavailable
          what="Current ISO downloads"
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
        . Counts public HTTP 200 <code>GetObject</code> requests for{" "}
        <code>.iso</code> files in the <code>{data.bucket}</code> R2 bucket.
      </p>
      <section className={styles.chartSection}>
        <EChart
          title="Daily ISO downloads"
          summary={`Dakota: ${display(latest?.dakota ?? null)} · Utah: ${display(latest?.utah ?? null)} (${latest?.date ?? "no recorded days"}).`}
          points={nonNullPoints}
          minPoints={2}
          height={280}
          tableCaption="Daily public HTTP 200 ISO downloads by UTC date"
          option={{
            animation: false,
            legend: { show: true, top: 0 },
            tooltip: { trigger: "axis" },
            grid: {
              left: 16,
              right: 16,
              top: 32,
              bottom: 24,
              containLabel: true,
            },
            xAxis: {
              type: "category",
              data: dates,
              boundaryGap: false,
            },
            yAxis: { type: "value", min: 0, minInterval: 1 },
            series: [
              {
                name: "Dakota",
                type: "line",
                smooth: false,
                connectNulls: false,
                symbol: "circle",
                showSymbol: nonNullPoints === 1,
                lineStyle: {
                  color: dakotaColor,
                  width: 2,
                  type: seriesDash(0),
                },
                itemStyle: { color: dakotaColor },
                areaStyle: { color: withAlpha(dakotaColor, 0.18) },
                data: gapSafe(dakotaSeries),
              },
              {
                name: "Utah",
                type: "line",
                smooth: false,
                connectNulls: false,
                symbol: "triangle",
                showSymbol: nonNullPoints === 1,
                lineStyle: { color: utahColor, width: 2, type: seriesDash(1) },
                itemStyle: { color: utahColor },
                data: gapSafe(utahSeries),
              },
            ],
          }}
        />
      </section>
    </div>
  );
}
