import React from "react";
import styles from "./WeeklyDonuts.module.css";

/**
 * Two matching donut charts for the top of a weekly report: who merged the
 * week's pull requests and who wrote them, each split the same three ways
 * (the hive, people, other automation) in the same colors.
 *
 * Plain SVG, so it renders during the static build with no chart library and
 * reads the same with JavaScript off. Colors are categorical slots validated
 * for color-vision deficiency and contrast in both themes
 * (WeeklyDonuts.module.css); each slice also has a text legend with its
 * count, and the post's tables carry every number.
 */

export interface WeeklySplit {
  hive: number;
  people: number;
  automation: number;
}

export interface WeeklyDonutsProps {
  merged: WeeklySplit;
  wrote: WeeklySplit;
}

type SliceKey = keyof WeeklySplit;

interface Slice {
  key: SliceKey;
  label: string;
  value: number;
}

const SIZE = 168;
const CENTER = SIZE / 2;
const RADIUS = 64;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
/** Surface gap between slices, in px along the ring. */
const GAP = 2.5;

const SLICE_CLASS: Record<SliceKey, string> = {
  hive: styles.hive,
  people: styles.people,
  automation: styles.automation,
};

function slices(split: WeeklySplit, labels: Record<SliceKey, string>): Slice[] {
  return (["hive", "people", "automation"] as const).map((key) => ({
    key,
    label: labels[key],
    value: Math.max(0, Number(split[key]) || 0),
  }));
}

function percent(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

function Donut({
  title,
  subtitle,
  centerLabel,
  data,
}: {
  title: string;
  subtitle: (total: string) => string;
  centerLabel: string;
  data: Slice[];
}): React.JSX.Element {
  const total = data.reduce((sum, slice) => sum + slice.value, 0);
  const hiveValue = data.find((slice) => slice.key === "hive")?.value ?? 0;
  const shown = data.filter((slice) => slice.value > 0);
  let offset = 0;

  return (
    <figure className={styles.card}>
      <figcaption className={styles.caption}>
        <span className={styles.title}>{title}</span>
        <span className={styles.subtitle}>
          {subtitle(total.toLocaleString("en-US"))}
        </span>
      </figcaption>
      <div className={styles.chart}>
        <svg
          className={styles.donut}
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="img"
          aria-label={`${title}: ${data
            .map((slice) => `${slice.label} ${slice.value.toLocaleString("en-US")}`)
            .join(", ")}.`}
        >
          <circle
            className={styles.track}
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            strokeWidth={22}
          />
          <g transform={`rotate(-90 ${CENTER} ${CENTER})`}>
            {shown.map((slice) => {
              const length = (slice.value / total) * CIRCUMFERENCE;
              const visible =
                shown.length > 1 ? Math.max(length - GAP, 0.5) : CIRCUMFERENCE;
              const dashOffset = -offset;
              offset += length;
              return (
                <circle
                  key={slice.key}
                  className={`${styles.slice} ${SLICE_CLASS[slice.key]}`}
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  fill="none"
                  strokeWidth={22}
                  strokeDasharray={`${visible} ${CIRCUMFERENCE - visible}`}
                  strokeDashoffset={dashOffset}
                >
                  <title>
                    {`${slice.label}: ${slice.value.toLocaleString("en-US")} (${percent(slice.value, total)}%)`}
                  </title>
                </circle>
              );
            })}
          </g>
          <text
            className={styles.centerValue}
            x={CENTER}
            y={CENTER + 2}
            textAnchor="middle"
          >
            {percent(hiveValue, total)}%
          </text>
          <text
            className={styles.centerLabel}
            x={CENTER}
            y={CENTER + 20}
            textAnchor="middle"
          >
            {centerLabel}
          </text>
        </svg>
        <ul className={styles.legend}>
          {data.map((slice) => (
            <li key={slice.key} className={styles.legendRow}>
              <span
                className={`${styles.swatch} ${SLICE_CLASS[slice.key]}`}
                aria-hidden="true"
              />
              <span className={styles.legendLabel}>{slice.label}</span>
              <span className={styles.legendValue}>
                {slice.value.toLocaleString("en-US")}
              </span>
              <span className={styles.legendPercent}>
                {percent(slice.value, total)}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

/** The same three short names in both charts; the note below defines them. */
const LABELS: Record<SliceKey, string> = {
  hive: "The hive",
  people: "People",
  automation: "Automation",
};

export default function WeeklyDonuts({
  merged,
  wrote,
}: WeeklyDonutsProps): React.JSX.Element {
  return (
    <div className={styles.wrap}>
      <div className={styles.row}>
        <Donut
          title="Who merged it"
          subtitle={(total) => `${total} pull requests merged this week`}
          centerLabel="by the hive"
          data={slices(merged, LABELS)}
        />
        <Donut
          title="Who wrote it"
          subtitle={(total) => `The same ${total} pull requests, by author`}
          centerLabel="by the hive"
          data={slices(wrote, LABELS)}
        />
      </div>
      <p className={styles.note}>
        <strong>People</strong> includes work done with their AI agents.{" "}
        <strong>Automation</strong> is bots other than the hive, such as
        Renovate writing dependency updates and merging them automatically.
      </p>
    </div>
  );
}
