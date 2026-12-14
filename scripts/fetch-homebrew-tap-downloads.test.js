import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseCount,
  pickTapItems,
  buildHomebrewWindow,
  parseCaskMetadata,
  classifyAssetArch,
  summarizeRepoReleases,
  buildPayload,
  keepPreviousData,
} from "./fetch-homebrew-tap-downloads.js";

describe("parseCount", () => {
  it("parses comma-formatted counts and returns null for missing values", () => {
    assert.equal(parseCount("12,119"), 12119);
    assert.equal(parseCount("0.27"), 0.27);
    assert.equal(parseCount(null), null);
    assert.equal(parseCount(undefined), null);
    assert.equal(parseCount("n/a"), null);
  });
});

describe("pickTapItems", () => {
  it("keeps only projectbluefin/tap/ items and excludes other taps", () => {
    const items = [
      {
        number: 65,
        cask: "projectbluefin/tap/chairlift",
        count: "12,119",
        percent: "0.27",
      },
      {
        number: 32,
        cask: "ublue-os/tap/visual-studio-code-linux",
        count: "23,895",
        percent: "0.54",
      },
      {
        number: 171,
        cask: "projectbluefin/tap/bluefin-report",
        count: "3,701",
        percent: "0.08",
      },
    ];
    const picked = pickTapItems(items, "cask");
    assert.equal(picked.length, 2);
    assert.equal(picked[0].name, "chairlift");
    assert.equal(picked[0].count, 12119);
    assert.equal(picked[0].rank, 65);
    assert.equal(picked[1].name, "bluefin-report");
  });

  it("ignores projectbluefin/bluefinctl/ when filtering formulae", () => {
    const items = [
      {
        number: 4507,
        formula: "projectbluefin/bluefinctl/bluefinctl",
        count: "655",
        percent: "0",
      },
      {
        number: 900,
        formula: "projectbluefin/tap/example-cli",
        count: "42",
        percent: "0",
      },
    ];
    const picked = pickTapItems(items, "formula");
    assert.equal(picked.length, 1);
    assert.equal(picked[0].name, "example-cli");
    assert.equal(picked[0].kind, "formula");
  });
});

describe("buildHomebrewWindow", () => {
  it("combines cask and formula counts into totalInstalls", () => {
    const win = buildHomebrewWindow(
      {
        start_date: "2026-11-11",
        end_date: "2026-12-11",
        items: [
          {
            number: 65,
            cask: "projectbluefin/tap/chairlift",
            count: "12,119",
            percent: "0.27",
          },
          {
            number: 171,
            cask: "projectbluefin/tap/bluefin-report",
            count: "3,701",
            percent: "0.08",
          },
        ],
      },
      { items: [] },
    );
    assert.equal(win.unavailable, false);
    assert.equal(win.totalInstalls, 15820);
    assert.equal(win.items.length, 2);
  });
});

describe("parseCaskMetadata", () => {
  it("parses chairlift.rb with v#{version} tag prefix", () => {
    const src = `
cask "chairlift" do
  arch arm: "arm64", intel: "amd64"
  version "26.12.6"
  url "https://github.com/projectbluefin/chairlift/releases/download/v#{version}/chairlift_#{version}_linux_#{arch}.tar.gz"
end
`;
    const meta = parseCaskMetadata(src, "chairlift.rb");
    assert.deepEqual(meta, {
      caskName: "chairlift",
      latestVersion: "26.12.6",
      upstreamRepo: "projectbluefin/chairlift",
      tagPrefix: "v",
      assetPrefix: "chairlift_",
      assetExtension: ".tar.gz",
    });
  });

  it("parses bluefin-report.rb with empty tag prefix", () => {
    const src = `
cask "bluefin-report" do
  version "26.12.3"
  url "https://github.com/projectbluefin/bluefin-report/releases/download/#{version}/bluefin-report_#{version}_linux_#{arch}.tar.gz"
end
`;
    const meta = parseCaskMetadata(src, "bluefin-report.rb");
    assert.equal(meta.upstreamRepo, "projectbluefin/bluefin-report");
    assert.equal(meta.tagPrefix, "");
    assert.equal(meta.assetPrefix, "bluefin-report_");
    assert.equal(meta.assetExtension, ".tar.gz");
  });

  it("parses bluefin-wallpapers-extra.rb with bluefin-extra-v tag prefix", () => {
    const src = `
cask "bluefin-wallpapers-extra" do
  on_linux do
    version "2026-11-04"
    url "https://github.com/projectbluefin/artwork/releases/download/bluefin-extra-v#{version}/bluefin-wallpapers-extra-gnome.tar.zstd"
  end
end
`;
    const meta = parseCaskMetadata(src, "bluefin-wallpapers-extra.rb");
    assert.equal(meta.upstreamRepo, "projectbluefin/artwork");
    assert.equal(meta.tagPrefix, "bluefin-extra-v");
    assert.equal(meta.assetPrefix, "bluefin-wallpapers-extra-gnome");
    assert.equal(meta.assetExtension, ".tar.zstd");
  });
});

describe("classifyAssetArch and summarizeRepoReleases", () => {
  it("excludes non-matching tags and non-archive assets", () => {
    const meta = {
      caskName: "bluefin-wallpapers-extra",
      latestVersion: "2026-11-04",
      upstreamRepo: "projectbluefin/artwork",
      tagPrefix: "bluefin-extra-v",
      assetPrefix: "bluefin-wallpapers-extra-gnome",
      assetExtension: ".tar.zstd",
    };
    const releases = [
      {
        tag_name: "bluefin-v2026-11-04",
        published_at: "2026-11-04T03:00:00Z",
        draft: false,
        assets: [
          { name: "bluefin-wallpapers-gnome.tar.zstd", download_count: 999 },
        ],
      },
      {
        tag_name: "bluefin-extra-v2026-11-04",
        published_at: "2026-11-04T02:00:00Z",
        draft: false,
        assets: [
          {
            name: "bluefin-wallpapers-extra-gnome.tar.zstd",
            download_count: 348,
          },
          { name: "checksums.txt", download_count: 50 },
        ],
      },
    ];
    const summary = summarizeRepoReleases(releases, meta);
    assert.equal(summary.releaseCount, 1);
    assert.equal(summary.totalDownloads, 348);
    assert.deepEqual(summary.byArch, { amd64: 0, arm64: 0, noarch: 348 });
    assert.equal(summary.latestRelease.tag, "bluefin-extra-v2026-11-04");
    assert.equal(summary.recentReleases.length, 1);
    assert.deepEqual(summary.recentReleases[0], {
      tag: "bluefin-extra-v2026-11-04",
      date: "2026-11-04",
      downloads: 348,
      byArch: { amd64: 0, arm64: 0, noarch: 348 },
    });
  });

  it("sorts recentReleases chronologically and caps at 12", () => {
    const meta = {
      caskName: "chairlift",
      latestVersion: "26.12.15",
      upstreamRepo: "projectbluefin/chairlift",
      tagPrefix: "v",
      assetPrefix: "chairlift_",
      assetExtension: ".tar.gz",
    };
    const releases = Array.from({ length: 15 }, (_, i) => {
      const day = String(15 - i).padStart(2, "0");
      return {
        tag_name: `v26.12.${15 - i}`,
        published_at: `2026-12-${day}T00:00:00Z`,
        draft: false,
        assets: [
          {
            name: `chairlift_26.12.${15 - i}_linux_amd64.tar.gz`,
            download_count: (15 - i) * 100,
          },
        ],
      };
    });
    const summary = summarizeRepoReleases(releases, meta);
    assert.equal(summary.recentReleases.length, 12);
    assert.equal(summary.recentReleases[0].tag, "v26.12.4");
    assert.equal(summary.recentReleases[11].tag, "v26.12.15");
  });

  it("classifies amd64, arm64, and noarch assets", () => {
    assert.equal(
      classifyAssetArch("chairlift_26.12.6_linux_amd64.tar.gz"),
      "amd64",
    );
    assert.equal(
      classifyAssetArch("chairlift_26.12.6_linux_arm64.tar.gz"),
      "arm64",
    );
    assert.equal(
      classifyAssetArch("bluefin-wallpapers-extra-gnome.tar.zstd"),
      "noarch",
    );
  });
});

describe("buildPayload degradation", () => {
  it("stays available when only one source is unavailable", () => {
    const payload = buildPayload({
      generatedAt: "2026-12-11T00:00:00.000Z",
      homebrew: { unavailable: false, stateReason: null, windows: {} },
      releases: {
        unavailable: true,
        stateReason: "rate limited",
        totalDownloads: null,
        byArch: { amd64: null, arm64: null, noarch: null },
        packages: [],
      },
    });
    assert.equal(payload.unavailable, false);
    assert.equal(payload.stateReason, null);
  });

  it("marks top-level unavailable when both sources fail", () => {
    const payload = buildPayload({
      generatedAt: "2026-12-11T00:00:00.000Z",
      homebrew: { unavailable: true, stateReason: "brew down", windows: {} },
      releases: {
        unavailable: true,
        stateReason: "gh down",
        totalDownloads: null,
        byArch: { amd64: null, arm64: null, noarch: null },
        packages: [],
      },
    });
    assert.equal(payload.unavailable, true);
    assert.match(payload.stateReason, /brew down/);
    assert.match(payload.stateReason, /gh down/);
  });
});

describe("keepPreviousData", () => {
  it("dates repeatedly kept data from when it was fetched, not the last run", () => {
    const down = (reason) => ({
      totalInstalls: null,
      items: [],
      unavailable: true,
      stateReason: reason,
    });
    const releasesDown = {
      unavailable: true,
      stateReason: "gh down",
      totalDownloads: null,
      byArch: { amd64: null, arm64: null, noarch: null },
      packages: [],
    };
    const previous = buildPayload({
      generatedAt: "2026-12-12T00:00:00.000Z",
      homebrew: {
        unavailable: false,
        stateReason: null,
        windows: {
          "30d": {
            totalInstalls: 5,
            items: [],
            unavailable: false,
            stateReason: null,
          },
          "90d": {
            totalInstalls: 7,
            items: [],
            unavailable: false,
            keptFrom: "2026-12-01T00:00:00.000Z",
            stateReason:
              "kept previous data from 2026-12-01T00:00:00.000Z: old",
          },
          "365d": down("never fetched"),
        },
      },
      releases: releasesDown,
    });
    const fresh = buildPayload({
      generatedAt: "2026-12-13T00:00:00.000Z",
      homebrew: {
        unavailable: false,
        stateReason: null,
        windows: {
          "30d": {
            totalInstalls: 6,
            items: [],
            unavailable: false,
            stateReason: null,
          },
          "90d": down("brew 90d down"),
          "365d": down("brew 365d down"),
        },
      },
      releases: releasesDown,
    });

    const out = keepPreviousData(fresh, previous);
    const { windows } = out.homebrew;
    assert.equal(windows["30d"].totalInstalls, 6);
    assert.equal(windows["90d"].totalInstalls, 7);
    assert.equal(windows["90d"].keptFrom, "2026-12-01T00:00:00.000Z");
    assert.equal(
      windows["90d"].stateReason,
      "kept previous data from 2026-12-01T00:00:00.000Z: brew 90d down",
    );
    assert.equal(windows["365d"].stateReason, "brew 365d down");
    assert.equal(out.releases.stateReason, "gh down");
    assert.equal(out.generatedAt, "2026-12-13T00:00:00.000Z");
  });
});
