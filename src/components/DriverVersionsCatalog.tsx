import React from "react";
import Link from "@docusaurus/Link";
import Heading from "@theme/Heading";
import CodeBlock from "@theme/CodeBlock";
import driverVersionsData from "@site/static/data/driver-versions.json";
import Sparkline from "@site/src/components/Sparkline";
import styles from "./DriverVersionsCatalog.module.css";

interface VersionSet {
  kernel: string | null;
  mesa: string | null;
  nvidia: string | null;
  gnome: string | null;
  systemd?: string | null;
  zfs?: string | null;
  k0s?: string | null;
  kubeadm?: string | null;
  containerToolkit?: string | null;
}

interface DriverRow {
  stream: string;
  tag: string;
  title: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  imageRef?: string | null;
  versions: VersionSet;
  sysexts?: Record<string, string | null>;
}

interface DriverStream {
  id: string;
  name: string;
  subtitle: string;
  imageRef?: string | null;
  command: string;
  source: "sbom" | "cache" | "live" | "unavailable";
  rowCount: number;
  latest: DriverRow | null;
  history: DriverRow[];
}

interface DriverCatalog {
  generatedAt?: string;
  streams?: DriverStream[];
  unavailable?: boolean;
  stateReason?: string;
}

const catalog = driverVersionsData as unknown as DriverCatalog;

function formatDate(value: string | null | undefined) {
  if (!value) return "Unknown";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unknown";
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function valueOrFallback(value: string | null | undefined, fallback = "N/A") {
  return value || fallback;
}

/**
 * Strips RPM dist/release noise from a package version string for display.
 * Kernels and apps both strip the entire -N.distTag release suffix.
 *   "6.19.12-200.fc43" → "6.19.12"   (Fedora version shown via userspace marker)
 *   "6.12.0-224.el10"  → "6.12.0"
 *   "49.5-100.el10gnomeqr.el10" → "49.5"
 *   "595.71.05-1"      → "595.71.05"
 */
function cleanVersion(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/-\d+.*$/, "");
}

function VersionValue({ value }: { value: string | null | undefined }) {
  if (!value) {
    return (
      <span className={`${styles.majorVersionValue} ${styles.versionMissing}`}>
        N/A
      </span>
    );
  }
  return (
    <span className={styles.majorVersionValue}>{cleanVersion(value)}</span>
  );
}

function majorNumber(value: string | null | undefined) {
  if (!value) return null;
  const match = value.match(/(\d+)/);
  return match ? Number.parseInt(match[1], 10) : null;
}

function majorMinor(value: string | null | undefined) {
  if (!value)
    return { major: null as number | null, minor: null as number | null };
  const match = value.match(/(\d+)\.(\d+)/);
  if (!match) return { major: null, minor: null };
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
  };
}

/** Extracts a sortable version number (major*1000+minor) for each history row,
 *  oldest-first, suitable for feeding into a Sparkline. */
function versionSparkData(
  history: DriverRow[],
  field: keyof VersionSet,
): number[] {
  return [...history]
    .reverse()
    .map((r) => {
      const { major, minor } = majorMinor(r.versions[field] as string | null);
      return major !== null && minor !== null ? major * 1000 + minor : null;
    })
    .filter((v): v is number => v !== null);
}

interface UserspaceInfo {
  label: string; // e.g. "Fedora 43 Userspace"
  key: string; // e.g. "fc43" — used for transition detection
}

/** Reads the BASE kernel to determine the userspace OS and version. */
function extractUserspace(row: DriverRow): UserspaceInfo | null {
  const base = row.versions.kernel ?? "";
  const fc = base.match(/\.fc(\d+)/);
  if (fc) return { label: `Fedora ${fc[1]} Userspace`, key: `fc${fc[1]}` };
  return null;
}

/** Banner shown at the transition point where the userspace version changed. */
function UserspaceMarker({
  toLabel,
  fromLabel,
}: {
  toLabel: string;
  fromLabel: string;
}) {
  return (
    <div className={styles.userspaceMarker}>
      <span className={styles.userspaceMarkerLabel}>↑ {toLabel}</span>
      <div className={styles.userspaceMarkerLine} />
      <span className={styles.userspaceMarkerCenter}>
        {toLabel.replace("Userspace", "Release")}
      </span>
      <div className={styles.userspaceMarkerLine} />
      <span
        className={`${styles.userspaceMarkerLabel} ${styles.userspaceMarkerLabelOld}`}
      >
        ↓ {fromLabel}
      </span>
    </div>
  );
}

function ReleaseNode({
  stream,
  row,
  previousRow,
  emphasize,
}: {
  stream: DriverStream;
  row: DriverRow;
  previousRow?: DriverRow;
  emphasize: boolean;
}) {
  const kernel = valueOrFallback(row.versions.kernel);
  const nvidia = valueOrFallback(row.versions.nvidia);
  const mesa = valueOrFallback(row.versions.mesa);
  const gnome = valueOrFallback(row.versions.gnome);

  const kernelMajor = majorNumber(row.versions.kernel);
  const previousKernelMajor = majorNumber(previousRow?.versions.kernel);
  const kernelMajorBump =
    kernelMajor !== null &&
    previousKernelMajor !== null &&
    previousKernelMajor !== kernelMajor;
  const kernelMinorBump =
    !kernelMajorBump &&
    kernelMajor !== null &&
    previousKernelMajor !== null &&
    kernelMajor === previousKernelMajor &&
    !!row.versions.kernel &&
    !!previousRow?.versions.kernel &&
    row.versions.kernel !== previousRow.versions.kernel;

  const nvidiaMajor = majorNumber(row.versions.nvidia);
  const previousNvidiaMajor = majorNumber(previousRow?.versions.nvidia);
  const nvidiaMajorBump =
    nvidiaMajor !== null &&
    previousNvidiaMajor !== null &&
    previousNvidiaMajor !== nvidiaMajor;
  const nvidiaParts = majorMinor(row.versions.nvidia);
  const previousNvidiaParts = majorMinor(previousRow?.versions.nvidia);
  const nvidiaMinorBump =
    !nvidiaMajorBump &&
    nvidiaParts.major !== null &&
    previousNvidiaParts.major !== null &&
    nvidiaParts.minor !== null &&
    previousNvidiaParts.minor !== null &&
    nvidiaParts.major === previousNvidiaParts.major &&
    nvidiaParts.minor !== previousNvidiaParts.minor;

  const mesaMajor = majorNumber(row.versions.mesa);
  const previousMesaMajor = majorNumber(previousRow?.versions.mesa);
  const mesaMajorBump =
    mesaMajor !== null &&
    previousMesaMajor !== null &&
    previousMesaMajor !== mesaMajor;
  const mesaMinorBump =
    !mesaMajorBump &&
    mesaMajor !== null &&
    previousMesaMajor !== null &&
    mesaMajor === previousMesaMajor &&
    !!row.versions.mesa &&
    !!previousRow?.versions.mesa &&
    row.versions.mesa !== previousRow.versions.mesa;

  const gnomeMajor = majorNumber(row.versions.gnome);
  const previousGnomeMajor = majorNumber(previousRow?.versions.gnome);
  const gnomeMajorBump =
    gnomeMajor !== null &&
    previousGnomeMajor !== null &&
    previousGnomeMajor !== gnomeMajor;
  const gnomeParts = majorMinor(row.versions.gnome);
  const previousGnomeParts = majorMinor(previousRow?.versions.gnome);
  const gnomeMinorBump =
    !gnomeMajorBump &&
    gnomeParts.major !== null &&
    previousGnomeParts.major !== null &&
    gnomeParts.minor !== null &&
    previousGnomeParts.minor !== null &&
    gnomeParts.major === previousGnomeParts.major &&
    gnomeParts.minor !== previousGnomeParts.minor;

  return (
    <article className={styles.timelineNode}>
      <div
        className={
          emphasize
            ? `${styles.nodeBody} ${styles.nodeBodyLatest}`
            : styles.nodeBody
        }
      >
        <header className={styles.nodeHeader}>
          {row.releaseUrl ? (
            <Link
              to={row.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.releaseTagLink}
            >
              <strong className={styles.releaseTag}>{row.tag}</strong>
            </Link>
          ) : (
            <strong className={styles.releaseTag}>{row.tag}</strong>
          )}
          <span className={styles.releaseDate}>
            {formatDate(row.publishedAt)}
          </span>
        </header>

        <div className={styles.majorVersions}>
          <div
            className={
              kernelMajorBump
                ? `${styles.majorVersionCard} ${styles.majorBump}`
                : kernelMinorBump
                  ? `${styles.majorVersionCard} ${styles.minorBump}`
                  : styles.majorVersionCard
            }
          >
            <span className={styles.majorVersionLabel}>Kernel</span>
            <VersionValue value={kernel} />
            {kernelMajorBump && (
              <span className={styles.bumpTag}>Major bump</span>
            )}
            {kernelMinorBump && (
              <span className={styles.minorTag}>Minor bump</span>
            )}
          </div>
          <div
            className={
              nvidiaMajorBump
                ? `${styles.majorVersionCard} ${styles.nvidiaCard} ${styles.nvidiaMajorBump}`
                : nvidiaMinorBump
                  ? `${styles.majorVersionCard} ${styles.nvidiaCard} ${styles.nvidiaMinorBump}`
                  : `${styles.majorVersionCard} ${styles.nvidiaCard}`
            }
          >
            <span className={styles.majorVersionLabel}>NVIDIA</span>
            <VersionValue value={nvidia} />
            {nvidiaMajorBump && (
              <span className={styles.nvidiaBumpTag}>Major bump</span>
            )}
            {nvidiaMinorBump && (
              <span className={styles.nvidiaMinorTag}>Minor bump</span>
            )}
          </div>
          {stream.id !== "bluefin-server" && (
            <>
              <div
                className={
                  mesaMajorBump
                    ? `${styles.majorVersionCard} ${styles.mesaCard} ${styles.mesaMajorBump}`
                    : mesaMinorBump
                      ? `${styles.majorVersionCard} ${styles.mesaCard} ${styles.mesaMinorBump}`
                      : `${styles.majorVersionCard} ${styles.mesaCard}`
                }
              >
                <span className={styles.majorVersionLabel}>Mesa</span>
                <VersionValue value={mesa} />
                {mesaMajorBump && (
                  <span className={styles.mesaBumpTag}>Major bump</span>
                )}
                {mesaMinorBump && (
                  <span className={styles.mesaMinorTag}>Minor bump</span>
                )}
              </div>
              <div
                className={
                  gnomeMajorBump
                    ? `${styles.majorVersionCard} ${styles.gnomeCard} ${styles.gnomeMajorBump}`
                    : gnomeMinorBump
                      ? `${styles.majorVersionCard} ${styles.gnomeCard} ${styles.gnomeMinorBump}`
                      : `${styles.majorVersionCard} ${styles.gnomeCard}`
                }
              >
                <span className={styles.majorVersionLabel}>GNOME</span>
                <VersionValue value={gnome} />
                {gnomeMajorBump && (
                  <span className={styles.gnomeBumpTag}>Major bump</span>
                )}
                {gnomeMinorBump && (
                  <span className={styles.gnomeMinorTag}>Minor bump</span>
                )}
              </div>
            </>
          )}
          {row.versions.systemd && (
            <div className={styles.majorVersionCard}>
              <span className={styles.majorVersionLabel}>systemd</span>
              <VersionValue value={row.versions.systemd} />
            </div>
          )}
          {row.versions.zfs && (
            <div className={styles.majorVersionCard}>
              <span className={styles.majorVersionLabel}>ZFS</span>
              <VersionValue value={row.versions.zfs} />
            </div>
          )}
          {row.versions.k0s && (
            <div className={styles.majorVersionCard}>
              <span className={styles.majorVersionLabel}>k0s</span>
              <VersionValue value={row.versions.k0s} />
            </div>
          )}
        </div>

        {(() => {
          const isDigestRef = Boolean(
            row.imageRef && row.imageRef.includes("@sha256:"),
          );
          const useFloatingLatest = Boolean(
            emphasize &&
            row === stream.latest &&
            stream.imageRef &&
            (!row.imageRef || isDigestRef),
          );
          const switchRef = useFloatingLatest ? stream.imageRef : row.imageRef;
          if (switchRef) {
            const label = useFloatingLatest
              ? "Switch to current stream"
              : isDigestRef
                ? "Pin to this release"
                : "Rebase to this release";
            return (
              <div className={styles.rebaseInline}>
                <span className={styles.rebaseInlineLabel}>{label}</span>
                <div className={styles.commandBlock}>
                  <CodeBlock language="bash">
                    {`sudo bootc switch --enforce-container-sigpolicy ${switchRef}`}
                  </CodeBlock>
                </div>
              </div>
            );
          }
          if (stream.id === "bluefin-server") {
            return (
              <p className={styles.rebaseInline}>
                Bluefin Server deploys and updates as an OS DDI via{" "}
                <code>systemd-sysupdate</code>.
              </p>
            );
          }
          return (
            <p className={styles.rebaseInline}>
              Image digest not recorded for this snapshot.
            </p>
          );
        })()}
      </div>
    </article>
  );
}

const SERVER_SYSEXT_LABELS: Record<string, string> = {
  kubeadm: "kubeadm",
  k0s: "k0s",
  zfs: "OpenZFS",
  "nvidia-open-620": "NVIDIA 620",
  "nvidia-open-595": "NVIDIA 595",
  "nvidia-container-toolkit": "NVIDIA CTK",
  docker: "Docker",
  podman: "Podman",
  "nspawn-org": "nspawn.org",
  tailscale: "Tailscale",
  netbird: "NetBird",
  homelab: "Homelab",
  "argo-workflows": "Argo Workflows",
  mcp: "Kubernetes MCP",
  kubestellar: "KubeStellar",
};

const SERVER_SYSEXT_ORDER = [
  "kubeadm",
  "k0s",
  "zfs",
  "docker",
  "podman",
  "nspawn-org",
  "tailscale",
  "netbird",
  "homelab",
  "argo-workflows",
  "mcp",
  "kubestellar",
];

function formatSysextLabel(id: string): string {
  return SERVER_SYSEXT_LABELS[id] || id;
}

function isGpuExtension(id: string): boolean {
  return id === "nvidia" || id.startsWith("nvidia-");
}

function serverSysextRank(id: string): number {
  if (/^nvidia-open-\d+$/.test(id)) return 0;
  if (id === "nvidia-container-toolkit") return 1;
  const idx = SERVER_SYSEXT_ORDER.indexOf(id);
  return idx === -1 ? SERVER_SYSEXT_ORDER.length + 1 : idx + 1;
}

interface ServerExtension {
  id: string;
  label: string;
  version: string | null;
}

function getAllServerExtensions(row: DriverRow): ServerExtension[] {
  const map: Record<string, string | null> = {};
  if (row.sysexts && Object.keys(row.sysexts).length > 0) {
    for (const [id, version] of Object.entries(row.sysexts)) {
      map[id] = version ?? null;
    }
  } else {
    // Fallback for older cached rows without a sysexts map.
    if (row.versions.kubeadm) map.kubeadm = row.versions.kubeadm;
    if (row.versions.k0s) map.k0s = row.versions.k0s;
    if (row.versions.zfs) map.zfs = row.versions.zfs;
    if (row.versions.nvidia) map.nvidia = row.versions.nvidia;
    if (row.versions.containerToolkit) {
      map["nvidia-container-toolkit"] = row.versions.containerToolkit;
    }
  }

  return Object.entries(map)
    .sort(([aId, aVer], [bId, bVer]) => {
      const aHasVer = aVer !== null;
      const bHasVer = bVer !== null;
      if (aHasVer !== bHasVer) return aHasVer ? -1 : 1;
      const aRank = serverSysextRank(aId);
      const bRank = serverSysextRank(bId);
      if (aRank !== bRank) return aRank - bRank;
      if (aRank === 0 && bRank === 0) return bId.localeCompare(aId);
      return aId.localeCompare(bId);
    })
    .map(([id, version]) => ({
      id,
      label: formatSysextLabel(id),
      version,
    }));
}

function splitServerExtensions(extensions: ServerExtension[]): {
  systemExts: ServerExtension[];
  gpuExts: ServerExtension[];
} {
  const systemExts: ServerExtension[] = [];
  const gpuExts: ServerExtension[] = [];
  for (const ext of extensions) {
    if (isGpuExtension(ext.id)) {
      gpuExts.push(ext);
    } else {
      systemExts.push(ext);
    }
  }
  return { systemExts, gpuExts };
}

function detectVersionBump(
  current: string | null | undefined,
  previous: string | null | undefined,
): "major" | "minor" | null {
  const curMajor = majorNumber(current);
  const prevMajor = majorNumber(previous);
  if (curMajor === null || prevMajor === null) return null;
  if (curMajor !== prevMajor) return "major";
  if (current && previous && cleanVersion(current) !== cleanVersion(previous)) {
    return "minor";
  }
  return null;
}

function getChangedExtensions(
  current: ServerExtension[],
  previousRow?: DriverRow,
): ServerExtension[] {
  if (!previousRow) return [];
  const prevMap = new Map(
    getAllServerExtensions(previousRow).map((ext) => [ext.id, ext.version]),
  );
  return current.filter((ext) => {
    if (!prevMap.has(ext.id)) return true;
    const prevVer = prevMap.get(ext.id) ?? null;
    return (
      ext.version !== null &&
      (prevVer === null || cleanVersion(ext.version) !== cleanVersion(prevVer))
    );
  });
}

function ExtensionChips({
  extensions,
  changedIds,
  variant = "default",
  featuredId,
}: {
  extensions: ServerExtension[];
  changedIds: Set<string>;
  variant?: "default" | "gpu";
  featuredId?: string;
}) {
  return (
    <div className={styles.extGrid}>
      {extensions.map((ext) => {
        const bumped = changedIds.has(ext.id);
        const chipClasses = [styles.extChip];
        if (variant === "gpu") chipClasses.push(styles.extChipGpu);
        if (ext.id === featuredId) chipClasses.push(styles.extChipPrimary);
        if (bumped) chipClasses.push(styles.extChipBumped);
        return (
          <span key={ext.id} className={chipClasses.join(" ")}>
            <span className={styles.extName}>{ext.label}</span>
            {ext.version ? (
              <span className={styles.extVer}>
                {bumped ? "↑ " : ""}
                {cleanVersion(ext.version)}
              </span>
            ) : (
              <span className={styles.extMissing}>N/A</span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function ServerReleaseNode({
  row,
  previousRow,
  emphasize,
}: {
  row: DriverRow;
  previousRow?: DriverRow;
  emphasize: boolean;
}) {
  const allExts = getAllServerExtensions(row);
  const { systemExts, gpuExts } = splitServerExtensions(allExts);
  const changed = getChangedExtensions(allExts, previousRow);
  const changedIds = new Set(changed.map((ext) => ext.id));

  const mainItems: Array<{
    key: string;
    label: string;
    value: string | null | undefined;
    bump: "major" | "minor" | null;
  }> = [
    {
      key: "kernel",
      label: "Kernel",
      value: row.versions.kernel,
      bump: detectVersionBump(
        row.versions.kernel,
        previousRow?.versions.kernel,
      ),
    },
    {
      key: "systemd",
      label: "systemd",
      value: row.versions.systemd,
      bump: detectVersionBump(
        row.versions.systemd,
        previousRow?.versions.systemd,
      ),
    },
  ];

  const kubeadmBump = detectVersionBump(
    row.versions.kubeadm,
    previousRow?.versions.kubeadm,
  );

  const header = (
    <header className={styles.nodeHeader}>
      {row.releaseUrl ? (
        <Link
          to={row.releaseUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.releaseTagLink}
        >
          <strong className={styles.releaseTag}>{row.tag}</strong>
        </Link>
      ) : (
        <strong className={styles.releaseTag}>{row.tag}</strong>
      )}
      <span className={styles.releaseDate}>{formatDate(row.publishedAt)}</span>
      {emphasize && <span className={styles.latestBadge}>Latest stable</span>}
    </header>
  );

  if (emphasize) {
    return (
      <article className={styles.timelineNode}>
        <div className={`${styles.nodeBody} ${styles.nodeBodyLatest}`}>
          {header}

          <div className={styles.majorVersions}>
            {mainItems.map((item) => {
              const cardClasses = [styles.majorVersionCard];
              if (item.bump === "major") cardClasses.push(styles.majorBump);
              if (item.bump === "minor") cardClasses.push(styles.minorBump);
              return (
                <div key={item.key} className={cardClasses.join(" ")}>
                  <span className={styles.majorVersionLabel}>{item.label}</span>
                  <VersionValue value={item.value} />
                  {item.bump === "major" && (
                    <span className={styles.bumpTag}>↑ Major bump</span>
                  )}
                  {item.bump === "minor" && (
                    <span className={styles.minorTag}>↑ Minor bump</span>
                  )}
                </div>
              );
            })}
          </div>

          {systemExts.length > 0 && (
            <div className={styles.serverExtSection}>
              <div className={styles.serverExtHeader}>
                System Extensions ({systemExts.length})
              </div>
              <ExtensionChips
                extensions={systemExts}
                changedIds={changedIds}
                featuredId="kubeadm"
              />
            </div>
          )}

          {gpuExts.length > 0 && (
            <div className={styles.serverGpuSection}>
              <div className={styles.serverGpuHeader}>
                GPU Extensions ({gpuExts.length})
              </div>
              <ExtensionChips
                extensions={gpuExts}
                changedIds={changedIds}
                variant="gpu"
              />
            </div>
          )}

          <p className={styles.rebaseInline}>
            Bluefin Server deploys and updates as an OS DDI via{" "}
            <code>systemd-sysupdate</code>.
          </p>
        </div>
      </article>
    );
  }

  return (
    <article className={styles.timelineNode}>
      <div className={`${styles.nodeBody} ${styles.serverCompactNode}`}>
        {header}

        <div className={styles.serverCompactMain}>
          {mainItems.map((item) => {
            const pillClasses = [styles.serverCompactPill];
            if (item.bump) pillClasses.push(styles.serverCompactPillBumped);
            return (
              <span key={item.key} className={pillClasses.join(" ")}>
                <span className={styles.serverCompactLabel}>{item.label}</span>
                <span className={styles.serverCompactVal}>
                  {item.bump ? "↑ " : ""}
                  {item.value ? cleanVersion(item.value) : "N/A"}
                </span>
              </span>
            );
          })}
          {row.versions.kubeadm && (
            <span
              className={[
                styles.serverCompactPill,
                styles.serverCompactPillPrimary,
                kubeadmBump ? styles.serverCompactPillBumped : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <span className={styles.serverCompactLabel}>kubeadm</span>
              <span className={styles.serverCompactVal}>
                {kubeadmBump ? "↑ " : ""}
                {cleanVersion(row.versions.kubeadm)}
              </span>
            </span>
          )}
        </div>

        {allExts.length > 0 && (
          <div className={styles.serverExtBar}>
            {changed.length > 0 ? (
              <span className={styles.serverExtChanged}>
                Changed:{" "}
                {changed
                  .map((ext) =>
                    ext.version
                      ? `↑ ${ext.label} ${cleanVersion(ext.version)}`
                      : `↑ ${ext.label}`,
                  )
                  .join(" · ")}
              </span>
            ) : (
              <span className={styles.serverExtUnchanged}>
                {previousRow ? "No extension changes" : "Extensions"}
              </span>
            )}
            <details className={styles.serverExtDetails}>
              <summary className={styles.serverExtSummary}>
                All {allExts.length} extensions
              </summary>
              <div className={styles.serverExtDrawer}>
                {systemExts.length > 0 && (
                  <div className={styles.serverExtSubSection}>
                    <div className={styles.serverExtHeader}>
                      System Extensions ({systemExts.length})
                    </div>
                    <ExtensionChips
                      extensions={systemExts}
                      changedIds={changedIds}
                      featuredId="kubeadm"
                    />
                  </div>
                )}
                {gpuExts.length > 0 && (
                  <div
                    className={`${styles.serverGpuSection} ${styles.serverExtSubSection}`}
                  >
                    <div className={styles.serverGpuHeader}>
                      GPU Extensions ({gpuExts.length})
                    </div>
                    <ExtensionChips
                      extensions={gpuExts}
                      changedIds={changedIds}
                      variant="gpu"
                    />
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </article>
  );
}

function hasValidVersions(row: DriverRow | null | undefined): boolean {
  if (!row?.versions) return false;
  return Boolean(
    row.versions.kernel ||
    row.versions.nvidia ||
    row.versions.mesa ||
    row.versions.gnome ||
    row.versions.kubeadm ||
    row.versions.systemd ||
    row.versions.zfs,
  );
}

interface DriverVersionsCatalogProps {
  streamId:
    "bluefin-stable" | "dakota-stable" | "utah-testing" | "bluefin-server";
  catalogOverride?: DriverCatalog;
  showRebootStep?: boolean;
}

export default function DriverVersionsCatalog({
  streamId,
  catalogOverride,
  showRebootStep = true,
}: DriverVersionsCatalogProps): React.JSX.Element {
  const activeCatalog = catalogOverride ?? catalog;

  if (activeCatalog.unavailable) {
    return (
      <div className={styles.timelinePage}>
        <section className={styles.streamSection}>
          <div className="alert alert--warning" role="status">
            <Heading as="h2">Driver versions unavailable</Heading>
            <p>
              {activeCatalog.stateReason ||
                "Driver version data is currently unavailable."}
            </p>
          </div>
        </section>
      </div>
    );
  }

  const allStreams = Array.isArray(activeCatalog.streams)
    ? activeCatalog.streams
    : [];
  const stream = allStreams.find((entry) => entry.id === streamId);
  const streamLabel =
    streamId === "dakota-stable"
      ? "Bluefin"
      : streamId === "utah-testing"
        ? "Utah"
        : streamId === "bluefin-server"
          ? "Bluefin Server"
          : "Bluefin Classic";

  if (!stream) {
    return (
      <div className={styles.emptyCard} role="status">
        <p className={styles.emptyText}>
          No driver version data is published for this stream yet.
        </p>
      </div>
    );
  }

  const validHistory = Array.isArray(stream.history)
    ? stream.history.filter(hasValidVersions)
    : [];

  const latest = hasValidVersions(stream.latest)
    ? stream.latest!
    : (validHistory[0] ?? null);

  if (!latest) {
    return (
      <div className={styles.emptyCard} role="status">
        <p className={styles.emptyText}>
          No driver version data is published for this stream yet.
        </p>
      </div>
    );
  }

  const older = validHistory.filter(
    (row) =>
      row !== latest &&
      !(row.tag === latest.tag && row.publishedAt === latest.publishedAt),
  );

  const isServer = streamId === "bluefin-server";
  const currentUserspace = isServer ? null : extractUserspace(latest);
  const kubeadmSpark = isServer
    ? versionSparkData(validHistory, "kubeadm")
    : [];
  const kernelSpark = versionSparkData(stream.history, "kernel");
  const mesaSpark = isServer ? [] : versionSparkData(stream.history, "mesa");
  const gnomeSpark = isServer ? [] : versionSparkData(stream.history, "gnome");
  const showTrends =
    kubeadmSpark.length >= 2 ||
    kernelSpark.length >= 2 ||
    mesaSpark.length >= 2 ||
    gnomeSpark.length >= 2;

  return (
    <div className={styles.timelinePage}>
      <aside className={styles.archiveRail} aria-hidden="true">
        <span className={styles.archiveNow}>Now</span>
        <span className={styles.archivePast}>Past</span>
      </aside>

      <section key={stream.id} className={styles.streamSection}>
        <header className={styles.streamHeader}>
          <span className={styles.streamMeta}>
            SBOM{stream.source !== "sbom" ? ` (${stream.source})` : ""} ·{" "}
            {isServer
              ? `${stream.rowCount} stable ${stream.rowCount === 1 ? "release" : "releases"} in ${streamLabel}`
              : `${stream.rowCount} snapshots in ${streamLabel}`}{" "}
            · updated {formatDate(activeCatalog.generatedAt)}
          </span>
          {currentUserspace && (
            <span className={styles.fedoraPill}>{currentUserspace.label}</span>
          )}
          {showTrends && (
            <div className={styles.versionTrends}>
              {kubeadmSpark.length >= 2 && (
                <span
                  className={styles.trendChip}
                  title="kubeadm version trend across last releases"
                >
                  <span className={styles.trendLabel}>kubeadm</span>
                  <Sparkline
                    data={kubeadmSpark}
                    width={72}
                    height={20}
                    color="#3584e4"
                    areaColor="rgba(53,132,228,0.10)"
                  />
                </span>
              )}
              {kernelSpark.length >= 2 && (
                <span
                  className={styles.trendChip}
                  title="Kernel version trend across last releases"
                >
                  <span className={styles.trendLabel}>Kernel</span>
                  <Sparkline
                    data={kernelSpark}
                    width={72}
                    height={20}
                    color="#3fb950"
                    areaColor="rgba(63,185,80,0.10)"
                  />
                </span>
              )}
              {mesaSpark.length >= 2 && (
                <span
                  className={styles.trendChip}
                  title="Mesa version trend across last releases"
                >
                  <span className={styles.trendLabel}>Mesa</span>
                  <Sparkline
                    data={mesaSpark}
                    width={72}
                    height={20}
                    color="#58a6ff"
                    areaColor="rgba(88,166,255,0.10)"
                  />
                </span>
              )}
              {gnomeSpark.length >= 2 && (
                <span
                  className={styles.trendChip}
                  title="GNOME version trend across last releases"
                >
                  <span className={styles.trendLabel}>GNOME</span>
                  <Sparkline
                    data={gnomeSpark}
                    width={72}
                    height={20}
                    color="#d97706"
                    areaColor="rgba(217,119,6,0.10)"
                  />
                </span>
              )}
            </div>
          )}
        </header>

        <div className={styles.timeline}>
          {isServer ? (
            <ServerReleaseNode row={latest} previousRow={older[0]} emphasize />
          ) : (
            <ReleaseNode
              stream={stream}
              row={latest}
              previousRow={older[0]}
              emphasize
            />
          )}
        </div>

        {older.length > 0 && (
          <div className={styles.archiveTimeline}>
            {older.map((row, index) => {
              const prevRow = index === 0 ? latest : older[index - 1];
              const prevUs =
                !isServer && prevRow ? extractUserspace(prevRow) : null;
              const rowUs = isServer ? null : extractUserspace(row);
              const showMarker =
                prevUs !== null && rowUs !== null && prevUs.key !== rowUs.key;
              return (
                <React.Fragment
                  key={`${stream.id}-${row.tag}-${row.publishedAt || "na"}`}
                >
                  {showMarker ? (
                    <UserspaceMarker
                      toLabel={prevUs!.label}
                      fromLabel={rowUs!.label}
                    />
                  ) : (
                    <div className={styles.releaseDivider} />
                  )}
                  {isServer ? (
                    <ServerReleaseNode
                      row={row}
                      previousRow={older[index + 1]}
                      emphasize={false}
                    />
                  ) : (
                    <ReleaseNode
                      stream={stream}
                      row={row}
                      previousRow={older[index + 1]}
                      emphasize={false}
                    />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {showRebootStep && (
          <section className={styles.rebaseSection}>
            <Heading as="h3" className={styles.rebaseTitle}>
              Final Step: Reboot
            </Heading>
            <ol className={styles.rebaseList}>
              <li>
                After running an available image switch command above, reboot to
                activate the deployment:
                <div className={styles.commandBlock}>
                  <CodeBlock language="bash">sudo systemctl reboot</CodeBlock>
                </div>
              </li>
            </ol>
          </section>
        )}
      </section>
    </div>
  );
}
