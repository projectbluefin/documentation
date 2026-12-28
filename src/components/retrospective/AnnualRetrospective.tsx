import React, { useMemo, useState } from "react";
import Link from "@docusaurus/Link";
import Heading from "@theme/Heading";
import EChart from "../factory/EChart";
import Unavailable from "../factory/Unavailable";
import { gapSafe, seriesDash, withAlpha } from "../factory/chartTheme";
import { useFactoryTheme } from "../factory/useFactoryTheme";
import "../factory/tokens.css";
import type { AnnualSnapshot, AnnualSource } from "./types";
import styles from "./AnnualRetrospective.module.css";

export interface AnnualRetrospectiveProps {
  snapshot: AnnualSnapshot;
}

function fmt(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US");
}

function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
}

function statusMeta(status: AnnualSource["status"]) {
  if (status === "available") {
    return { glyph: "●", label: "Available", className: styles.glyphOk };
  }
  if (status === "partial") {
    return { glyph: "▲", label: "Partial", className: styles.glyphWatch };
  }
  return { glyph: "○", label: "Unavailable", className: styles.glyphUnknown };
}

export default function AnnualRetrospective({
  snapshot,
}: AnnualRetrospectiveProps): React.JSX.Element {
  const [themeRef, fxTheme] = useFactoryTheme();
  const [copied, setCopied] = useState(false);
  const cat = fxTheme.categorical;

  const {
    year,
    coverage,
    headline,
    velocity,
    community,
    shipping,
    fleetAndEcosystem,
    months,
    sources,
  } = snapshot;

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const artworkAuthors = [
    ...new Set(months.map((m) => m.artwork.author).filter(Boolean)),
  ].join(" and ");
  const humanPct =
    headline.mergedPRs && headline.humanPRs !== null
      ? Math.round((headline.humanPRs / headline.mergedPRs) * 100)
      : null;
  const autoPct = humanPct !== null ? 100 - humanPct : null;

  // ── Velocity: Monthly Merged PRs (stacked bar) ──────────────────────────
  const monthlyPrMeasured = velocity.monthlyPRs.filter(
    (m) => m.total !== null,
  ).length;
  const monthlyPrOption = useMemo(
    () => ({
      grid: { left: 48, right: 16, top: 44, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { top: 4, right: 8, textStyle: { fontSize: 12 } },
      xAxis: {
        type: "category",
        data: velocity.monthlyPRs.map((m) => m.shortLabel),
      },
      yAxis: { type: "value", min: 0 },
      series: [
        {
          name: "Human PRs",
          type: "bar",
          stack: "prs",
          data: gapSafe(velocity.monthlyPRs.map((m) => m.human)),
          itemStyle: { color: cat[0] },
        },
        {
          name: "Automation PRs",
          type: "bar",
          stack: "prs",
          data: gapSafe(velocity.monthlyPRs.map((m) => m.automation)),
          itemStyle: { color: cat[4] },
        },
      ],
    }),
    [velocity.monthlyPRs, cat],
  );

  // ── Velocity: Top Repositories (horizontal bar, largest first) ──────────
  const reversedRepos = useMemo(
    () => [...velocity.topRepositories].reverse(),
    [velocity.topRepositories],
  );
  const topReposOption = useMemo(
    () => ({
      grid: { left: 16, right: 68, top: 16, bottom: 24, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: { type: "value", min: 0 },
      yAxis: {
        type: "category",
        data: reversedRepos.map((r) => r.repo),
        axisLabel: { color: fxTheme.palette.text, fontSize: 13 },
      },
      series: [
        {
          name: "Merged PRs",
          type: "bar",
          barMaxWidth: 20,
          data: reversedRepos.map((r) => r.mergedPRs),
          itemStyle: { color: cat[0], borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: "right",
            distance: 8,
            color: fxTheme.palette.text,
            fontSize: 13,
            fontWeight: 600,
            textBorderWidth: 0,
            formatter: ({ value }: { value: number }) => fmt(value),
          },
        },
      ],
    }),
    [reversedRepos, cat, fxTheme.palette.text],
  );

  // ── Community: Monthly Active & Cumulative Contributors ─────────────────
  const contribMeasured = community.monthlyContributors.filter(
    (m) => m.active !== null,
  ).length;
  const contribOption = useMemo(
    () => ({
      grid: { left: 48, right: 48, top: 44, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis" },
      legend: { top: 4, right: 8, textStyle: { fontSize: 12 } },
      xAxis: {
        type: "category",
        data: community.monthlyContributors.map((m) => m.shortLabel),
      },
      yAxis: [
        { type: "value", name: "Active / month", min: 0 },
        {
          type: "value",
          name: "Cumulative",
          min: 0,
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Monthly active",
          type: "bar",
          yAxisIndex: 0,
          data: gapSafe(community.monthlyContributors.map((m) => m.active)),
          itemStyle: { color: cat[0] },
        },
        {
          name: "Cumulative total",
          type: "line",
          yAxisIndex: 1,
          connectNulls: false,
          symbol: "circle",
          symbolSize: 6,
          data: gapSafe(community.monthlyContributors.map((m) => m.cumulative)),
          itemStyle: { color: cat[3] },
          lineStyle: { width: 2.2, color: cat[3], type: seriesDash(1) },
        },
      ],
    }),
    [community.monthlyContributors, cat],
  );

  // ── Shipping: Releases by Month ─────────────────────────────────────────
  const releasesMonthMeasured = shipping.releasesByMonth.filter(
    (m) => m.count !== null,
  ).length;
  const releasesMonthOption = useMemo(
    () => ({
      grid: { left: 40, right: 16, top: 28, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: {
        type: "category",
        data: shipping.releasesByMonth.map((m) => m.shortLabel),
      },
      yAxis: { type: "value", min: 0, minInterval: 1 },
      series: [
        {
          name: "Releases",
          type: "bar",
          data: gapSafe(shipping.releasesByMonth.map((m) => m.count)),
          itemStyle: { color: cat[2] },
          label: {
            show: true,
            position: "top",
            distance: 6,
            color: fxTheme.palette.text,
            fontSize: 12,
            fontWeight: 600,
            textBorderWidth: 0,
            formatter: ({ value }: { value: number | null }) =>
              value === null ? "" : fmt(value),
          },
        },
      ],
    }),
    [shipping.releasesByMonth, cat, fxTheme.palette.text],
  );

  // ── Shipping: Releases by Repository (horizontal bar) ───────────────────
  const reversedReleaseRepos = useMemo(
    () => [...shipping.releasesByRepo].reverse(),
    [shipping.releasesByRepo],
  );
  const releasesRepoOption = useMemo(
    () => ({
      grid: { left: 16, right: 56, top: 16, bottom: 24, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      xAxis: { type: "value", min: 0, minInterval: 1 },
      yAxis: {
        type: "category",
        data: reversedReleaseRepos.map((r) => r.repo),
        axisLabel: { color: fxTheme.palette.text, fontSize: 13 },
      },
      series: [
        {
          name: "Releases",
          type: "bar",
          barMaxWidth: 18,
          data: reversedReleaseRepos.map((r) => r.count),
          itemStyle: { color: cat[0], borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: "right",
            distance: 8,
            color: fxTheme.palette.text,
            fontSize: 13,
            fontWeight: 600,
            textBorderWidth: 0,
            formatter: ({ value }: { value: number }) => fmt(value),
          },
        },
      ],
    }),
    [reversedReleaseRepos, cat, fxTheme.palette.text],
  );

  // ── Fleet: Classic countme step chart ───────────────────────────────────
  const classic = fleetAndEcosystem.classicCountme;
  const classicMeasured = classic.observations.filter(
    (o) => typeof o.count === "number",
  ).length;
  const classicOption = useMemo(
    () => ({
      grid: { left: 48, right: 16, top: 28, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis" },
      xAxis: {
        type: "category",
        data: classic.observations.map((o) => o.date),
        axisLabel: {
          hideOverlap: true,
          formatter: (value: string) => shortDate(value),
        },
      },
      yAxis: { type: "value", min: 0 },
      series: [
        {
          name: "Bluefin Classic",
          type: "line",
          step: "end",
          connectNulls: false,
          symbol: "diamond",
          symbolSize: 6,
          data: gapSafe(classic.observations.map((o) => o.count)),
          itemStyle: { color: cat[0] },
          lineStyle: { width: 2.2, color: cat[0] },
          areaStyle: { color: withAlpha(cat[0], 0.12) },
        },
      ],
    }),
    [classic.observations, cat],
  );

  // ── Fleet: First-party daily countme chart ──────────────────────────────
  const fp = fleetAndEcosystem.firstPartyCountme;
  const fpDays = useMemo(() => {
    const all = new Set<string>();
    for (const d of fp.bluefin?.days ?? []) all.add(d);
    for (const d of fp.server?.days ?? []) all.add(d);
    return [...all].sort();
  }, [fp.bluefin, fp.server]);

  const fpOption = useMemo(() => {
    const bluefinMap = new Map(
      (fp.bluefin?.days ?? []).map((d, i) => [
        d,
        fp.bluefin?.values[i] ?? null,
      ]),
    );
    const serverMap = new Map(
      (fp.server?.days ?? []).map((d, i) => [d, fp.server?.values[i] ?? null]),
    );
    return {
      grid: { left: 48, right: 16, top: 44, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis" },
      legend: { top: 4, right: 8, textStyle: { fontSize: 12 } },
      xAxis: {
        type: "category",
        data: fpDays,
        boundaryGap: false,
        axisLabel: {
          hideOverlap: true,
          formatter: (value: string) => shortDate(value),
        },
      },
      yAxis: { type: "value", min: 0 },
      series: [
        {
          name: "Bluefin",
          type: "line",
          connectNulls: false,
          symbol: "circle",
          symbolSize: 5,
          data: gapSafe(fpDays.map((d) => bluefinMap.get(d) ?? null)),
          itemStyle: { color: cat[0] },
          lineStyle: { width: 2.2, color: cat[0], type: seriesDash(0) },
        },
        {
          name: "Bluefin Server",
          type: "line",
          connectNulls: false,
          symbol: "triangle",
          symbolSize: 6,
          data: gapSafe(fpDays.map((d) => serverMap.get(d) ?? null)),
          itemStyle: { color: cat[3] },
          lineStyle: { width: 2.2, color: cat[3], type: seriesDash(1) },
        },
      ],
    };
  }, [fpDays, fp.bluefin, fp.server, cat]);

  const fpMeasured = fpDays.length;
  const maxPkgDownloads = useMemo(() => {
    const vals = fleetAndEcosystem.homebrew.packages.map(
      (p) => p.totalDownloads ?? 0,
    );
    return Math.max(1, ...vals);
  }, [fleetAndEcosystem.homebrew.packages]);

  const podium = community.topHeroes.slice(0, 3);
  const roster = community.topHeroes.slice(3, 25);
  const remainingRanked = community.topHeroes.slice(25);
  const otherContributors = community.otherContributors ?? [];
  const restCount = remainingRanked.length + otherContributors.length;

  return (
    <div ref={themeRef} className={`fxRoot ${styles.page}`}>
      {/* Sticky chapter navigation */}
      <nav className={styles.jumpBar} aria-label="Year in Review chapters">
        <div className={styles.jumpInner}>
          <div className={styles.jumpLinks}>
            <Link to="#overview" className={styles.jumpLink}>
              Overview
            </Link>
            <Link to="#velocity" className={styles.jumpLink}>
              Velocity
            </Link>
            <Link to="#community" className={styles.jumpLink}>
              Community
            </Link>
            <Link to="#shipping" className={styles.jumpLink}>
              Shipping
            </Link>
            <Link to="#ecosystem" className={styles.jumpLink}>
              Fleet &amp; Ecosystem
            </Link>
            <Link to="#months" className={styles.jumpLink}>
              12 Months
            </Link>
            <Link to="#sources" className={styles.jumpLink}>
              Sources
            </Link>
          </div>
          <button
            type="button"
            className={styles.copyButton}
            onClick={() => void handleCopyLink()}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
      </nav>

      {/* Hero */}
      <header id="overview" className={styles.hero}>
        <div className={styles.heroCopy}>
          <div className={styles.heroWordmark}>
            <img
              src="/img/bluefin-wordmark-light.svg"
              alt="Bluefin"
              className={styles.wordmarkLight}
            />
            <img
              src="/img/bluefin-wordmark-dark.svg"
              alt="Bluefin"
              className={styles.wordmarkDark}
            />
          </div>
          <div className={styles.heroYear} aria-hidden="true">
            {year}
          </div>
          <Heading as="h1" className={styles.heroTitle}>
            Year in Review
          </Heading>
          <span className={styles.coveragePill}>
            {coverage.isFullYear
              ? `Full Year ${year}`
              : `${year} Year-to-Date · ${coverage.completedReportMonths} of ${coverage.totalMonths} monthly reports published`}
          </span>
          <p className={styles.heroScope}>
            Public activity, releases, contributors, and countme across Project
            Bluefin from {coverage.startDate} through {coverage.endDate}.
          </p>
        </div>

        <div className={styles.bentoGrid}>
          <div className={`${styles.bentoCard} ${styles.bentoCardFeatured}`}>
            <span className={styles.bentoValue}>
              {headline.classicLatestCount !== null
                ? `~${fmt(headline.combinedBluefinSystems ?? headline.classicLatestCount)}`
                : fmt(headline.bluefinLatestCount)}
            </span>
            <span className={styles.bentoLabel}>Active Bluefin systems</span>
            <ul className={styles.bentoBreakdown}>
              <li className={styles.bentoBreakdownRow}>
                <div className={styles.bentoBreakdownTop}>
                  <span className={styles.bentoBreakdownName}>Bluefin</span>
                  <span className={styles.bentoBreakdownVal}>
                    {fmt(headline.bluefinLatestCount)}
                  </span>
                </div>
                <span className={styles.bentoBreakdownMeta}>
                  {headline.bluefinLatestCount !== null &&
                  headline.bluefinLatestDay
                    ? `${shortDate(headline.bluefinLatestDay)}${
                        headline.bluefinPeakCount !== null
                          ? ` · peak ${fmt(headline.bluefinPeakCount)}`
                          : ""
                      }`
                    : "unavailable"}
                </span>
              </li>
              <li className={styles.bentoBreakdownRow}>
                <div className={styles.bentoBreakdownTop}>
                  <span className={styles.bentoBreakdownName}>
                    Bluefin Classic
                  </span>
                  <span className={styles.bentoBreakdownVal}>
                    {headline.classicLatestCount !== null
                      ? `~${fmt(headline.classicLatestCount)}`
                      : "—"}
                  </span>
                </div>
                <span className={styles.bentoBreakdownMeta}>
                  {(() => {
                    if (headline.classicLatestCount === null) {
                      return "unavailable";
                    }
                    const startLabel = fleetAndEcosystem.classicCountme
                      .startDate
                      ? shortDate(fleetAndEcosystem.classicCountme.startDate)
                      : null;
                    if (headline.classicGrowthPct !== null && startLabel) {
                      return `${headline.classicGrowthPct >= 0 ? "+" : ""}${headline.classicGrowthPct}% vs ${startLabel} · rounded badge (ublue-os/countme)`;
                    }
                    return "rounded badge (ublue-os/countme)";
                  })()}
                </span>
              </li>
            </ul>
          </div>
          <div className={styles.bentoCard}>
            <span className={styles.bentoValue}>{fmt(headline.mergedPRs)}</span>
            <span className={styles.bentoLabel}>Merged pull requests</span>
            <span className={styles.bentoMeta}>
              {headline.prReportMonthsCount} published monthly reports
            </span>
          </div>
          <div className={styles.bentoCard}>
            <span className={styles.bentoValue}>
              {fmt(headline.activeContributors)}
            </span>
            <span className={styles.bentoLabel}>Human contributors</span>
            <span className={styles.bentoMeta}>
              {fmt(headline.newContributors)} first-time in {year}
            </span>
          </div>
          <div className={styles.bentoCard}>
            <span className={styles.bentoValue}>
              {fmt(headline.totalReleases)}
            </span>
            <span className={styles.bentoLabel}>Public releases</span>
            <span className={styles.bentoMeta}>
              Across {fmt(headline.releaseReposCount)} repositories
            </span>
          </div>
        </div>
      </header>

      {/* Velocity */}
      <section id="velocity" className={styles.section}>
        <div className={styles.sectionHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            Velocity
          </Heading>
          <p className={styles.sectionLead}>
            Monthly pull requests merged across Project Bluefin reports,
            separated into human and automation activity.
          </p>
        </div>

        <div className={styles.statRow}>
          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {velocity.peakMonth ? fmt(velocity.peakMonth.total) : "—"}
            </span>
            <span className={styles.statLabel}>
              {velocity.peakMonth
                ? `Peak month (${velocity.peakMonth.label})`
                : "Peak month"}
            </span>
            <span className={styles.statMeta}>
              {velocity.firstToPeakMultiplier !== null
                ? `${velocity.firstToPeakMultiplier}× January volume`
                : "No comparison available"}
            </span>
          </div>

          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {humanPct !== null ? `${humanPct}% / ${autoPct}%` : "—"}
            </span>
            <span className={styles.statLabel}>Human vs automation split</span>
            <div className={styles.splitBar} aria-hidden="true">
              <div
                className={styles.splitHuman}
                style={{ width: `${humanPct ?? 0}%` }}
              />
              <div
                className={styles.splitAuto}
                style={{ width: `${autoPct ?? 0}%` }}
              />
            </div>
            <div className={styles.splitLegend}>
              <span>Human: {fmt(headline.humanPRs)}</span>
              <span>Automation: {fmt(headline.automationPRs)}</span>
            </div>
            <span className={styles.statMeta}>Source: monthly reports</span>
          </div>

          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {velocity.weeklyNonBotPRs.medianCycleHours !== null
                ? `${velocity.weeklyNonBotPRs.medianCycleHours}h`
                : "—"}
            </span>
            <span className={styles.statLabel}>Median PR cycle time</span>
            <span className={styles.statMeta}>
              {fmt(velocity.weeklyNonBotPRs.totalMergedPRs)} non-bot PRs across{" "}
              {velocity.weeklyNonBotPRs.weeks} weeks. Source: weekly contributor
              metrics
            </span>
          </div>
        </div>

        <div className={styles.chartStack}>
          <div className={styles.chartCard}>
            {monthlyPrMeasured > 0 ? (
              <EChart
                option={monthlyPrOption}
                title="Monthly merged pull requests"
                summary={`${fmt(headline.mergedPRs)} merged PRs across ${headline.prReportMonthsCount} published reports. Unpublished months remain blank gaps.`}
                points={monthlyPrMeasured}
                minPoints={2}
                height={320}
                tableCaption={`Monthly merged pull requests for ${year}`}
              />
            ) : (
              <Unavailable
                what="Monthly merged pull requests"
                reason="No monthly report pull request counts are available yet."
              />
            )}
          </div>

          <div className={styles.chartCard}>
            {velocity.topRepositories.length > 0 ? (
              <EChart
                option={topReposOption}
                title="Top repositories by merged pull requests"
                summary={`Top ${velocity.topRepositories.length} repositories from ${velocity.repositoriesWindow}.`}
                points={velocity.topRepositories.length}
                minPoints={1}
                height={380}
                tableCaption={`Top repositories (${velocity.repositoriesWindow})`}
              />
            ) : (
              <Unavailable
                what="Top repositories by merged pull requests"
                reason="No structured repository breakdowns are available yet."
              />
            )}
          </div>
        </div>
      </section>

      {/* Community */}
      <section id="community" className={styles.section}>
        <div className={styles.sectionHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            Community
          </Heading>
          <p className={styles.sectionLead}>
            Unique public GitHub accounts (excluding bots) contributing across
            Project Bluefin repositories.
          </p>
        </div>

        <div className={styles.statRow}>
          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {fmt(community.activeInYear)}
            </span>
            <span className={styles.statLabel}>Active contributors</span>
            <span className={styles.statMeta}>
              Unique non-bot accounts in {year}
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue}>{fmt(community.newInYear)}</span>
            <span className={styles.statLabel}>First-time contributors</span>
            <span className={styles.statMeta}>
              First recorded contribution in {year}
            </span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {community.cumulativeStart !== null &&
              community.cumulativeEnd !== null
                ? `${fmt(community.cumulativeStart)} → ${fmt(community.cumulativeEnd)}`
                : "—"}
            </span>
            <span className={styles.statLabel}>Cumulative org total</span>
            <span className={styles.statMeta}>
              All-time contributors across public repositories
            </span>
          </div>
        </div>

        <div className={styles.chartCard}>
          {contribMeasured > 0 ? (
            <EChart
              option={contribOption}
              title="Monthly active and cumulative contributors"
              summary={`${fmt(community.activeInYear)} active human contributors in ${year}, reaching ${fmt(community.cumulativeEnd)} cumulative.`}
              points={contribMeasured}
              minPoints={2}
              height={320}
              tableCaption={`Monthly active and cumulative contributors for ${year}`}
            />
          ) : (
            <Unavailable
              what="Monthly active and cumulative contributors"
              reason="Contributor metrics dataset is unavailable."
            />
          )}
        </div>

        <div className={styles.spotlightWrap}>
          <div className={styles.spotlightHeader}>
            <Heading as="h3" className={styles.panelHeading}>
              Contributor spotlight
            </Heading>
            <span className={styles.bentoMeta}>{community.heroesWindow}</span>
          </div>

          {community.topHeroes.length > 0 ? (
            <>
              <div className={styles.podiumGrid}>
                {podium.map((hero, idx) => (
                  <Link
                    key={hero.login}
                    to={`https://github.com/${hero.login}`}
                    className={`${styles.podiumCard} ${idx === 0 ? styles.podiumFirst : ""}`}
                  >
                    <span className={styles.podiumRank}>#{idx + 1}</span>
                    <img
                      src={hero.avatarUrl}
                      alt={hero.login}
                      className={styles.avatar}
                      loading="lazy"
                      width={44}
                      height={44}
                    />
                    <span className={styles.heroInfo}>
                      <span className={styles.heroLogin}>@{hero.login}</span>
                      <span className={styles.heroStat}>
                        {fmt(hero.contributions)} contributions ·{" "}
                        {hero.repoCount} repos
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
              {roster.length > 0 && (
                <div className={styles.rosterGrid}>
                  {roster.map((hero, idx) => (
                    <Link
                      key={hero.login}
                      to={`https://github.com/${hero.login}`}
                      className={styles.rosterCard}
                    >
                      <span className={styles.podiumRank}>#{idx + 4}</span>
                      <img
                        src={hero.avatarUrl}
                        alt={hero.login}
                        className={styles.rosterAvatar}
                        loading="lazy"
                        width={32}
                        height={32}
                      />
                      <span className={styles.heroInfo}>
                        <span className={styles.heroLogin}>@{hero.login}</span>
                        <span className={styles.heroStat}>
                          {fmt(hero.contributions)} contributions
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
              {restCount > 0 && (
                <details className={styles.moreContributors}>
                  <summary className={styles.moreSummary}>
                    Show {fmt(restCount)} more contributors
                  </summary>
                  <div className={styles.moreContent}>
                    {remainingRanked.length > 0 && (
                      <>
                        <p className={styles.moreSubheading}>
                          Ranked contributors (#26–#{community.topHeroes.length}
                          )
                        </p>
                        <div className={styles.rosterGrid}>
                          {remainingRanked.map((hero, idx) => (
                            <Link
                              key={hero.login}
                              to={`https://github.com/${hero.login}`}
                              className={styles.rosterCard}
                            >
                              <span className={styles.podiumRank}>
                                #{idx + 26}
                              </span>
                              <img
                                src={hero.avatarUrl}
                                alt={hero.login}
                                className={styles.rosterAvatar}
                                loading="lazy"
                                width={32}
                                height={32}
                              />
                              <span className={styles.heroInfo}>
                                <span className={styles.heroLogin}>
                                  @{hero.login}
                                </span>
                                <span className={styles.heroStat}>
                                  {fmt(hero.contributions)} contributions
                                </span>
                              </span>
                            </Link>
                          ))}
                        </div>
                      </>
                    )}
                    {otherContributors.length > 0 && (
                      <>
                        <p className={styles.moreSubheading}>
                          Additional {year} contributors (issues, reviews,
                          comments &amp; discussions)
                        </p>
                        <div className={styles.contributorPills}>
                          {otherContributors.map((person) => (
                            <Link
                              key={person.login}
                              to={`https://github.com/${person.login}`}
                              className={styles.contributorPill}
                            >
                              @{person.login}
                              {person.isNew && (
                                <span className={styles.newTag}>new</span>
                              )}
                            </Link>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </details>
              )}
            </>
          ) : (
            <Unavailable
              what="Contributor spotlight"
              reason="No structured contributor leaderboard snapshots are available yet."
            />
          )}
        </div>
      </section>

      {/* Shipping */}
      <section id="shipping" className={styles.section}>
        <div className={styles.sectionHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            Shipping
          </Heading>
          <p className={styles.sectionLead}>
            Non-prerelease GitHub Releases published in {year} and
            publishing-lane outcomes from structured monthly reports. Pending
            runs are excluded from pass rates.
          </p>
        </div>

        {shipping.lanes.length > 0 ? (
          <div className={styles.laneGrid}>
            {shipping.lanes.map((lane) => (
              <div key={lane.id} className={styles.laneCard}>
                <div className={styles.laneTop}>
                  <span className={styles.laneName}>{lane.label}</span>
                  <span className={styles.laneRate}>
                    {lane.successRate !== null ? `${lane.successRate}%` : "—"}
                  </span>
                </div>
                <div className={styles.laneCounts}>
                  <span className={styles.glyphOk}>
                    ● {fmt(lane.passed)} passed
                  </span>
                  <span className={styles.glyphWatch}>
                    ▲ {fmt(lane.failed)} failed
                  </span>
                  <span className={styles.glyphUnknown}>
                    ○ {fmt(lane.pending)} pending
                  </span>
                </div>
                <span className={styles.bentoMeta}>
                  {fmt(lane.total)} runs
                  {lane.medianDurationMin !== null
                    ? ` · ${lane.medianDurationMin}m median`
                    : ""}{" "}
                  · {lane.window}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <Unavailable
            what="Publishing-lane outcomes"
            reason="Structured monthly reports have no lane data."
          />
        )}

        <div className={styles.chartGridTwo}>
          <div className={styles.chartCard}>
            {releasesMonthMeasured > 0 ? (
              <EChart
                option={releasesMonthOption}
                title="Public releases by month"
                summary={`${fmt(shipping.totalReleases)} public releases across ${fmt(shipping.reposCount)} repositories in ${year}.`}
                points={releasesMonthMeasured}
                minPoints={2}
                height={320}
                tableCaption={`Public releases by month for ${year}`}
              />
            ) : (
              <Unavailable
                what="Public releases by month"
                reason="GitHub Releases dataset is unavailable."
              />
            )}
          </div>

          <div className={styles.chartCard}>
            {shipping.releasesByRepo.length > 0 ? (
              <EChart
                option={releasesRepoOption}
                title="Public releases by repository"
                summary={`Top ${shipping.releasesByRepo.length} repositories by non-prerelease GitHub Releases in ${year}.`}
                points={shipping.releasesByRepo.length}
                minPoints={1}
                height={320}
                tableCaption={`Public releases by repository for ${year}`}
              />
            ) : (
              <Unavailable
                what="Public releases by repository"
                reason="GitHub Releases dataset is unavailable."
              />
            )}
          </div>
        </div>
      </section>

      {/* Fleet & Ecosystem */}
      <section id="ecosystem" className={styles.section}>
        <div className={styles.sectionHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            Fleet &amp; Ecosystem
          </Heading>
          <p className={styles.sectionLead}>
            Active system counts from Bluefin Classic and first-party countme,
            alongside Homebrew tap, Flathub, and ISO download datasets.
          </p>
        </div>

        <div className={styles.chartGridTwo}>
          <div className={styles.chartCard}>
            {!classic.unavailable && classicMeasured > 0 ? (
              <EChart
                option={classicOption}
                title="Bluefin Classic active systems"
                summary={`About ${fmt(classic.latestCount)} active systems on ${classic.endDate ?? "latest observation"} (up from ~${fmt(classic.startCount)} on ${classic.startDate ?? "first observation"}; rounded to nearest 100 by ublue-os/countme).${
                  classic.outliers.length > 0
                    ? ` Single-week upstream spikes on ${classic.outliers.map((o) => o.date).join(" and ")}.`
                    : ""
                }`}
                points={classicMeasured}
                minPoints={2}
                height={300}
                tableCaption="Bluefin Classic countme observations"
              />
            ) : (
              <Unavailable
                what="Bluefin Classic active systems"
                reason={
                  classic.stateReason ??
                  "Classic countme observations are unavailable."
                }
              />
            )}
          </div>

          <div className={styles.chartCard}>
            {!fp.unavailable && fpMeasured > 0 ? (
              <EChart
                option={fpOption}
                title="First-party daily active systems"
                summary={`Bluefin: ${fmt(fp.bluefin?.latest?.value)} (${fp.bluefin?.latest?.day ?? "n/a"}); Server: ${fmt(fp.server?.latest?.value)} (${fp.server?.latest?.day ?? "n/a"}).`}
                points={fpMeasured}
                minPoints={2}
                height={300}
                tableCaption="First-party daily active systems"
              />
            ) : (
              <Unavailable
                what="First-party daily active systems"
                reason={
                  fp.stateReason ??
                  "Daily active systems are not published yet."
                }
              />
            )}
          </div>
        </div>

        <div className={styles.ecosystemGrid}>
          <div className={styles.ecoCard}>
            <Heading as="h3" className={styles.panelHeading}>
              Homebrew (projectbluefin/tap)
            </Heading>
            {fleetAndEcosystem.homebrew.unavailable ? (
              <Unavailable
                what="Homebrew tap downloads"
                reason={
                  fleetAndEcosystem.homebrew.stateReason ??
                  "Homebrew tap analytics are unavailable."
                }
              />
            ) : (
              <>
                <span className={styles.statValue}>
                  {fmt(fleetAndEcosystem.homebrew.totalInstalls365d)}
                </span>
                <span className={styles.statMeta}>
                  365-day cask installs (
                  {fleetAndEcosystem.homebrew.window365d ?? "rolling 365d"}) ·{" "}
                  {fmt(fleetAndEcosystem.homebrew.totalReleaseDownloads)}{" "}
                  release downloads
                </span>
                <ul className={styles.pkgList}>
                  {fleetAndEcosystem.homebrew.packages.map((pkg) => {
                    const widthPct = Math.round(
                      ((pkg.totalDownloads ?? 0) / maxPkgDownloads) * 100,
                    );
                    return (
                      <li key={pkg.cask} className={styles.pkgRow}>
                        <div className={styles.pkgMeta}>
                          <span className={styles.pkgName}>{pkg.cask}</span>
                          <span className={styles.pkgCount}>
                            {fmt(pkg.totalDownloads)}
                          </span>
                        </div>
                        <div className={styles.pkgTrack} aria-hidden="true">
                          <div
                            className={styles.pkgFill}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>

          <div className={styles.ecoCard}>
            <Heading as="h3" className={styles.panelHeading}>
              Flathub
            </Heading>
            {fleetAndEcosystem.flathub.unavailable ? (
              <Unavailable
                what="Flathub downloads"
                reason={
                  fleetAndEcosystem.flathub.stateReason ??
                  "Flathub stats are unavailable."
                }
              />
            ) : (
              <>
                <span className={styles.statValue}>
                  {fmt(fleetAndEcosystem.flathub.bluefinDownloads)}
                </span>
                <span className={styles.statLabel}>Bluefin downloads</span>
                <span className={styles.statMeta}>
                  Platform total:{" "}
                  {fmt(fleetAndEcosystem.flathub.platformDownloads)} downloads
                  across {fmt(fleetAndEcosystem.flathub.platformApps)} apps (
                  {fmt(fleetAndEcosystem.flathub.verifiedApps)} verified)
                </span>
              </>
            )}
          </div>

          <div className={styles.ecoCard}>
            <Heading as="h3" className={styles.panelHeading}>
              ISO downloads
            </Heading>
            {fleetAndEcosystem.isoDownloads.unavailable ? (
              <Unavailable
                what="ISO downloads"
                reason={
                  fleetAndEcosystem.isoDownloads.stateReason ??
                  "ISO download counts are not available yet."
                }
              />
            ) : (
              <>
                <span className={styles.statValue}>
                  {fmt(fleetAndEcosystem.isoDownloads.totalDownloads)}
                </span>
                <span className={styles.statLabel}>
                  Total bluefin-*.iso downloads
                </span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 12 Months of Dinosaurs */}
      <section id="months" className={styles.section}>
        <div className={styles.sectionHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            12 Months of Dinosaurs
          </Heading>
          <p className={styles.sectionLead}>
            Monthly reports, artwork by {artworkAuthors}, and published blog
            milestones across {year}.
          </p>
        </div>

        <div className={styles.monthsGrid}>
          {months.map((m) => (
            <article key={m.month} className={styles.monthCard}>
              <div className={styles.monthArtWrap}>
                {m.artwork.dayUrl && (
                  <img
                    src={m.artwork.dayUrl}
                    alt={`${m.dinosaurTitle} day wallpaper`}
                    className={styles.monthArtDay}
                    loading="lazy"
                  />
                )}
                {m.artwork.nightUrl && (
                  <img
                    src={m.artwork.nightUrl}
                    alt={`${m.dinosaurTitle} night wallpaper`}
                    className={styles.monthArtNight}
                    loading="lazy"
                  />
                )}
                <span className={styles.monthBadge}>{m.shortName}</span>
              </div>

              <div className={styles.monthBody}>
                <div className={styles.monthHeader}>
                  <Heading as="h3" className={styles.monthTitle}>
                    {m.dinosaurTitle}
                  </Heading>
                  {!m.reportPublished && (
                    <span className={styles.pendingPill}>
                      Closes {m.shortName} 31
                    </span>
                  )}
                </div>

                <div className={styles.monthStats}>
                  <div className={styles.monthStat}>
                    <span className={styles.monthStatValue}>
                      {fmt(m.mergedPRs)}
                    </span>
                    <span className={styles.monthStatLabel}>PRs</span>
                  </div>
                  <div className={styles.monthStat}>
                    <span className={styles.monthStatValue}>
                      {fmt(m.activeContributors)}
                    </span>
                    <span className={styles.monthStatLabel}>Contributors</span>
                  </div>
                  <div className={styles.monthStat}>
                    <span className={styles.monthStatValue}>
                      {fmt(m.releases)}
                    </span>
                    <span className={styles.monthStatLabel}>Releases</span>
                  </div>
                </div>

                {m.milestones.length > 0 && (
                  <ul className={styles.milestoneList}>
                    {m.milestones.map((item) => (
                      <li key={item.url}>
                        <Link to={item.url} className={styles.milestoneLink}>
                          {item.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                {m.reportPublished && m.reportUrl && (
                  <div className={styles.monthFooter}>
                    <Link to={m.reportUrl} className={styles.monthReportLink}>
                      Read {m.monthName} report
                    </Link>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Sources & Methodology */}
      <section id="sources" className={styles.section}>
        <div className={styles.sectionHeader}>
          <Heading as="h2" className={styles.sectionTitle}>
            Sources &amp; Methodology
          </Heading>
          <p className={styles.sectionLead}>
            Snapshot generated on {snapshot.generatedAt.slice(0, 10)} from
            public repositories and published datasets. Missing values stay
            gaps.
          </p>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.sourcesTable}>
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Window</th>
                <th scope="col">Status</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((src) => {
                const st = statusMeta(src.status);
                return (
                  <tr key={src.id}>
                    <td>
                      <Link to={src.url}>{src.label}</Link>
                    </td>
                    <td>{src.window}</td>
                    <td className={`${styles.statusCell} ${st.className}`}>
                      {st.glyph} {st.label}
                    </td>
                    <td>{src.stateReason ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className={styles.footerLinks}>
          <Link to="/analytics">Live Analytics</Link>
          <Link to="/blog/tags/monthly-report">Monthly Reports Archive</Link>
          <Link to="/changelogs">Changelogs</Link>
        </div>
      </section>
    </div>
  );
}
