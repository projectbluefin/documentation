import type {
  OsReleaseEvent,
  ParsedMajorPackage,
  OsFeedItem,
  OsStream,
} from "../types/os-feed";
import type { SbomAttestationsData } from "../types/sbom";
import { parseOsRelease } from "./parseOsRelease";
import {
  ROLLING_WINDOW_MS,
  CHIP_TO_SBOM,
  sbomKeyForRelease,
  sbomStreamToEvents,
} from "./firehoseHelpers";

const DAKOTA_GITHUB_URL = "https://github.com/projectbluefin/dakota";

let _dakotaReleasesData: { items?: OsFeedItem[] } | null = null;
function getDakotaReleasesData(): { items?: OsFeedItem[] } {
  if (!_dakotaReleasesData) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      _dakotaReleasesData = require("@site/static/feeds/dakota-releases.json");
    } catch {
      _dakotaReleasesData = { items: [] };
    }
  }
  return _dakotaReleasesData!;
}

let _sbomCache: SbomAttestationsData | null = null;
function getSbomCache(): SbomAttestationsData {
  if (!_sbomCache) {
    _sbomCache =
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("@site/static/data/sbom-attestations-frontend.json") as SbomAttestationsData;
  }
  return _sbomCache;
}

function loadOsEvents(
  feedData: { items?: OsFeedItem[] },
  streamHint?: OsStream,
): OsReleaseEvent[] {
  const events: OsReleaseEvent[] = [];
  for (const item of feedData.items ?? []) {
    const release = parseOsRelease(item, streamHint);
    if (!release) continue;
    const dateMs = new Date(item.pubDate).getTime();
    if (isNaN(dateMs)) continue;
    events.push({ kind: "os", stream: release.stream, dateMs, release });
  }
  return events;
}

function enrichFromSbom(events: OsReleaseEvent[]): OsReleaseEvent[] {
  return events.map((event) => {
    const key = sbomKeyForRelease(event.release.tag, event.stream);
    if (!key) return event;

    const packages =
      getSbomCache()?.streams?.[key.streamId]?.releases?.[key.cacheKey]
        ?.packageVersions;
    if (!packages) return event;

    const sbomChipNames = new Set(CHIP_TO_SBOM.map(({ chipName }) => chipName));
    const nonSbomPackages = event.release.majorPackages.filter(
      (p) => !sbomChipNames.has(p.name.toLowerCase()),
    );

    const sbomPackages: ParsedMajorPackage[] = [];
    for (const { chipName, displayName, field } of CHIP_TO_SBOM) {
      const sbomVersion = packages[field] as string | null | undefined;
      const fromNotes = event.release.majorPackages.find(
        (p) => p.name.toLowerCase() === chipName,
      );
      const fromDiff = event.release.fullDiff.find(
        (d) => d.name.toLowerCase() === chipName,
      );
      const version = sbomVersion ?? fromNotes?.version ?? null;
      if (!version) continue;
      const prevVersion =
        fromNotes?.prevVersion ?? fromDiff?.prevVersion ?? null;
      sbomPackages.push({ name: displayName, version, prevVersion });
    }

    if (sbomPackages.length === 0) return event;
    return {
      ...event,
      release: {
        ...event.release,
        majorPackages: [...sbomPackages, ...nonSbomPackages],
      },
    };
  });
}

let _dakotaStreamEvents: OsReleaseEvent[] | null = null;
export function getDakotaStreamEvents(): OsReleaseEvent[] {
  if (!_dakotaStreamEvents) {
    const cutoff = Date.now() - ROLLING_WINDOW_MS;
    const feedEvents = enrichFromSbom(
      loadOsEvents(getDakotaReleasesData(), "dakota"),
    );
    const sbomEvents = sbomStreamToEvents(
      getSbomCache(),
      "dakota-stable",
      "dakota",
      DAKOTA_GITHUB_URL,
    );
    const byTag = new Map<string, OsReleaseEvent>();
    for (const event of sbomEvents) {
      byTag.set(event.release.tag, event);
    }
    for (const event of feedEvents) {
      const existing = byTag.get(event.release.tag);
      if (existing) {
        byTag.set(event.release.tag, {
          ...event,
          release: {
            ...event.release,
            majorPackages:
              event.release.majorPackages.length > 0
                ? event.release.majorPackages
                : existing.release.majorPackages,
          },
        });
      } else {
        byTag.set(event.release.tag, event);
      }
    }
    _dakotaStreamEvents = Array.from(byTag.values()).filter(
      (e) => e.dateMs > cutoff,
    );
  }
  return _dakotaStreamEvents;
}

let _dakotaOsEvent: OsReleaseEvent | null | undefined = undefined;
export function getDakotaOsEvent(): OsReleaseEvent | undefined {
  if (_dakotaOsEvent !== undefined) return _dakotaOsEvent ?? undefined;

  const events = getDakotaStreamEvents();
  if (events.length === 0) {
    _dakotaOsEvent = null;
    return undefined;
  }

  const latest = events.slice().sort((a, b) => b.dateMs - a.dateMs)[0];

  let nvidiaVersion: string | null = null;
  const nvidiaReleases =
    getSbomCache()?.streams?.["dakota-nvidia-stable"]?.releases;
  if (nvidiaReleases) {
    const dateMatch = latest.release.tag.match(/(\d{8})/);
    const stableKey = dateMatch ? `stable-${dateMatch[1]}` : null;
    nvidiaVersion =
      (stableKey && nvidiaReleases[stableKey]?.packageVersions?.nvidia) || null;
  }
  const hasNvidia = latest.release.majorPackages.some(
    (p) => p.name.toLowerCase() === "nvidia",
  );
  const nvidiaPackage: ParsedMajorPackage | null =
    nvidiaVersion && !hasNvidia
      ? { name: "Nvidia", version: nvidiaVersion, prevVersion: null }
      : null;

  _dakotaOsEvent = {
    ...latest,
    release: {
      ...latest.release,
      majorPackages: nvidiaPackage
        ? [...latest.release.majorPackages, nvidiaPackage]
        : latest.release.majorPackages,
    },
  };
  return _dakotaOsEvent;
}

let _pinnedOsEvents: OsReleaseEvent[] | null = null;
function computePinnedOsEvents(): OsReleaseEvent[] {
  if (!_pinnedOsEvents) {
    _pinnedOsEvents = [getDakotaOsEvent()].filter(
      (e): e is OsReleaseEvent => e !== undefined,
    );
  }
  return _pinnedOsEvents;
}

export const PINNED_OS_EVENTS: OsReleaseEvent[] = new Proxy(
  [] as OsReleaseEvent[],
  {
    get(_, prop, receiver) {
      const target = computePinnedOsEvents();
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
    has(_, prop) {
      return prop in computePinnedOsEvents();
    },
    ownKeys() {
      return Reflect.ownKeys(computePinnedOsEvents());
    },
    getOwnPropertyDescriptor(_, prop) {
      return Object.getOwnPropertyDescriptor(computePinnedOsEvents(), prop);
    },
  },
);
