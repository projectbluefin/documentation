import React from "react";
import staticTapDownloads from "@site/static/data/homebrew-tap-downloads.json";
import Unavailable from "../factory/Unavailable";
import Sparkline from "../Sparkline";
import "../factory/tokens.css";
import styles from "./HomebrewTapDownloadsCharts.module.css";

type Count = number | null;

export interface TapInstallItem {
  id: string;
  fullName: string;
  name: string;
  kind: "cask" | "formula";
  rank: Count;
  count: Count;
  percent: Count;
}

export interface TapWindow {
  startDate: string | null;
  endDate: string | null;
  totalInstalls: Count;
  items: TapInstallItem[];
  unavailable: boolean;
  stateReason: string | null;
  /** Set when the last refresh failed and these numbers are from an earlier run. */
  keptFrom?: string | null;
}

export interface RecentReleasePoint {
  tag: string | null;
  date: string | null;
  downloads: number;
  byArch: {
    amd64: number;
    arm64: number;
    noarch: number;
  };
}

export interface TapReleasePackage {
  cask: string;
  repo: string;
  latestVersion: string | null;
  releaseCount: number;
  totalDownloads: number;
  byArch: {
    amd64: number;
    arm64: number;
    noarch: number;
  };
  latestRelease: {
    tag: string | null;
    publishedAt: string | null;
    downloads: number;
  } | null;
  recentReleases?: RecentReleasePoint[];
}

export interface HomebrewTapDownloadsDataset {
  schemaVersion: number;
  tap: string;
  generatedAt: string | null;
  unavailable: boolean;
  stateReason: string | null;
  homebrew: {
    source: string;
    unavailable: boolean;
    stateReason: string | null;
    windows: Record<string, TapWindow>;
  };
  releases: {
    source: string;
    unavailable: boolean;
    stateReason: string | null;
    keptFrom?: string | null;
    totalDownloads: Count;
    byArch: {
      amd64: Count;
      arm64: Count;
      noarch: Count;
    };
    packages: TapReleasePackage[];
  };
}

interface PackageRow {
  name: string;
  latestVersion: string | null;
  latestTag: string | null;
  latestDownloads: Count;
  archSummary: string;
  rank30d: Count;
  brew30d: Count;
  brew90d: Count;
  brew365d: Count;
  recentReleases: RecentReleasePoint[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDataset(value: unknown): value is HomebrewTapDownloadsDataset {
  if (!isObject(value)) return false;
  return (
    value.schemaVersion === 1 &&
    typeof value.tap === "string" &&
    typeof value.unavailable === "boolean" &&
    isObject(value.homebrew) &&
    isObject(value.homebrew.windows) &&
    isObject(value.releases) &&
    Array.isArray(value.releases.packages)
  );
}

const display = (value: Count) =>
  value === null ? "—" : value.toLocaleString("en-US");

const formatTimestamp = (iso: string) =>
  iso.replace("T", " ").replace(/\.\d{3}Z$/, " UTC");

interface KeptPart {
  label: string;
  keptFrom: string;
}

/** Available parts whose numbers were carried over from an earlier run. */
function keptParts(dataset: HomebrewTapDownloadsDataset): KeptPart[] {
  const parts: KeptPart[] = [];
  for (const key of ["30d", "90d", "365d"]) {
    const win = dataset.homebrew.windows[key];
    if (win && !win.unavailable && win.keptFrom) {
      parts.push({ label: `Homebrew ${key}`, keptFrom: win.keptFrom });
    }
  }
  const { releases } = dataset;
  if (!releases.unavailable && releases.keptFrom) {
    parts.push({
      label: "GitHub release downloads",
      keptFrom: releases.keptFrom,
    });
  }
  return parts;
}

function findBrewItem(
  win: TapWindow | undefined,
  name: string,
): TapInstallItem | undefined {
  if (!win || win.unavailable) return undefined;
  return (win.items ?? []).find((item) => item.name === name);
}

function formatArchSummary(pkg: TapReleasePackage | undefined): string {
  if (!pkg) return "—";
  const parts: string[] = [];
  if (pkg.byArch.amd64 > 0) parts.push(`${display(pkg.byArch.amd64)} amd64`);
  if (pkg.byArch.arm64 > 0) parts.push(`${display(pkg.byArch.arm64)} arm64`);
  if (pkg.byArch.noarch > 0) parts.push(`${display(pkg.byArch.noarch)} noarch`);
  return parts.length > 0 ? parts.join(" · ") : "0";
}

function buildPackageRows(dataset: HomebrewTapDownloadsDataset): PackageRow[] {
  const { homebrew, releases } = dataset;
  const w30 = homebrew.windows["30d"];
  const w90 = homebrew.windows["90d"];
  const w365 = homebrew.windows["365d"];

  const names = new Set<string>();
  if (!releases.unavailable) {
    for (const pkg of releases.packages ?? []) names.add(pkg.cask);
  }
  if (!homebrew.unavailable) {
    for (const key of ["30d", "90d", "365d"]) {
      const win = homebrew.windows[key];
      if (!win || win.unavailable) continue;
      for (const item of win.items ?? []) names.add(item.name);
    }
  }

  const rows: PackageRow[] = [];
  for (const name of names) {
    const pkg = !releases.unavailable
      ? releases.packages.find((p) => p.cask === name)
      : undefined;
    const b30 = findBrewItem(w30, name);
    const b90 = findBrewItem(w90, name);
    const b365 = findBrewItem(w365, name);

    rows.push({
      name,
      latestVersion: pkg?.latestVersion ?? null,
      latestTag: pkg?.latestRelease?.tag ?? null,
      latestDownloads: pkg?.latestRelease?.downloads ?? null,
      archSummary: formatArchSummary(pkg),
      rank30d: b30?.rank ?? null,
      brew30d: b30?.count ?? null,
      brew90d: b90?.count ?? null,
      brew365d: b365?.count ?? null,
      recentReleases: pkg?.recentReleases ?? [],
    });
  }

  return rows.sort(
    (a, b) =>
      (b.latestDownloads ?? b.brew30d ?? -1) -
      (a.latestDownloads ?? a.brew30d ?? -1),
  );
}

export default function HomebrewTapDownloadsCharts({
  data = staticTapDownloads,
}: { data?: unknown } = {}): React.JSX.Element {
  if (!validDataset(data)) {
    return (
      <div className={`fxRoot ${styles.container}`}>
        <Unavailable
          what="Homebrew Tap Downloads"
          reason="The Homebrew tap downloads dataset is missing or malformed."
        />
      </div>
    );
  }

  if (data.unavailable) {
    return (
      <div className={`fxRoot ${styles.container}`}>
        <Unavailable
          what="Homebrew Tap Downloads"
          reason={
            data.stateReason ||
            "Homebrew tap download data is not yet available."
          }
        />
      </div>
    );
  }

  const { homebrew, releases } = data;
  const rows = buildPackageRows(data);
  const kept = keptParts(data);

  // Shared domain across all sparklines (Presentation Rule #2)
  const allRecentCounts = rows.flatMap((r) =>
    r.recentReleases.map((rel) => rel.downloads),
  );
  const sharedSparkMax =
    allRecentCounts.length > 0 ? Math.max(1, ...allRecentCounts) : 1;

  return (
    <div className={`fxRoot ${styles.container}`}>
      {homebrew.unavailable && (
        <Unavailable
          what="Homebrew Tap Install Analytics"
          reason={
            homebrew.stateReason ||
            "Homebrew rolling analytics are currently unavailable."
          }
        />
      )}

      {releases.unavailable && (
        <Unavailable
          what="GitHub Release Archive Downloads"
          reason={
            releases.stateReason ||
            "GitHub release archive download counts are currently unavailable."
          }
        />
      )}

      <div className={styles.packageCardsGrid}>
        {rows.map((row) => {
          const sparkData = row.recentReleases.map((r) => r.downloads);
          return (
            <div key={row.name} className={styles.packageCard}>
              <div className={styles.packageHeader}>
                <span className={styles.packageName}>{row.name}</span>
                <span className={styles.packageVersion}>
                  {row.latestTag ??
                    (row.latestVersion ? `v${row.latestVersion}` : "—")}
                </span>
              </div>

              <div className={styles.headlineBlock}>
                <strong className={styles.metricValue}>
                  {display(row.latestDownloads)}
                </strong>
                <span className={styles.metricLabel}>
                  Latest release downloads
                  {row.latestDownloads === null ? " · Unavailable" : ""}
                </span>
              </div>

              <div className={styles.sparklineRow}>
                <span className={styles.metricLabel}>
                  Recent {sparkData.length} releases
                </span>
                {sparkData.length >= 2 ? (
                  <Sparkline
                    data={sparkData}
                    domain={[0, sharedSparkMax]}
                    width={160}
                    height={36}
                    color="var(--fx-accent)"
                    areaColor="currentColor"
                    areaOpacity={0.14}
                    showEnd
                    label={`${row.name} per-release downloads`}
                  />
                ) : (
                  <span className={styles.metricLabel}>
                    {sparkData.length === 1
                      ? "1 release recorded"
                      : "accumulating data"}
                  </span>
                )}
              </div>

              <div className={styles.cardMeta}>
                <div className={styles.cardMetaRow}>
                  <span>Arch split</span>
                  <span>{row.archSummary}</span>
                </div>
                <div className={styles.cardMetaRow}>
                  <span>Homebrew rank (30d)</span>
                  <span>
                    {row.rank30d !== null ? `#${display(row.rank30d)}` : "—"}
                  </span>
                </div>
                <div className={styles.cardMetaRow}>
                  <span>Brew events (30d / 90d / 365d)</span>
                  <span>
                    {display(row.brew30d)} / {display(row.brew90d)} /{" "}
                    {display(row.brew365d)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className={styles.note}>
        Homebrew counts every <code>brew upgrade</code> as an install event, so
        packages with frequent releases show higher 30d/90d/365d event totals
        than unique installations.
      </p>

      <p className={styles.scope} role="status">
        Tap: <code>{data.tap}</code> · Snapshot refreshed:{" "}
        {data.generatedAt ? (
          <time dateTime={data.generatedAt}>
            {formatTimestamp(data.generatedAt)}
          </time>
        ) : (
          "refresh date unavailable"
        )}
        .
        {kept.length > 0 && (
          <>
            {" "}
            The latest refresh could not update some numbers, so these show
            earlier data:{" "}
            {kept.map((part, i) => (
              <React.Fragment key={part.label}>
                {i > 0 && "; "}
                {part.label} from{" "}
                <time dateTime={part.keptFrom}>
                  {formatTimestamp(part.keptFrom)}
                </time>
              </React.Fragment>
            ))}
            .
          </>
        )}
      </p>
    </div>
  );
}
