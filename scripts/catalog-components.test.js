const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const COMPONENTS_DIR = path.join(__dirname, "..", "src", "components");

function themeComponent(tag) {
  return ({ children, ...props }) => React.createElement(tag, props, children);
}

function loadComponent(tsxPath, overrides = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(tsxPath, "utf8"), {
    compilerOptions: {
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const mod = { exports: {} };
  new Function("require", "module", "exports", outputText)(
    (id) => {
      if (id.endsWith(".css")) return {};
      if (id in overrides) return overrides[id];
      if (id === "@docusaurus/Link") {
        return {
          __esModule: true,
          default: ({ to, children, ...props }) =>
            React.createElement("a", { href: to, ...props }, children),
        };
      }
      if (id === "@theme/Heading") {
        return { __esModule: true, default: themeComponent("h2") };
      }
      if (id === "@theme/CodeBlock") {
        return { __esModule: true, default: themeComponent("pre") };
      }
      if (id === "@theme/Tabs" || id === "@theme/TabItem") {
        return { __esModule: true, default: themeComponent("div") };
      }
      if (id === "@site/src/components/Sparkline") {
        return { __esModule: true, default: () => null };
      }
      if (id.startsWith("@site/")) {
        const target = path.join(__dirname, "..", id.replace(/^@site\//, ""));
        if (target.endsWith(".json")) {
          return fs.existsSync(target)
            ? JSON.parse(fs.readFileSync(target, "utf8"))
            : { unavailable: true };
        }
        return require(target);
      }
      if (id.startsWith("./") || id.startsWith("../")) {
        const resolvedPath = path.resolve(path.dirname(tsxPath), id);
        if (fs.existsSync(resolvedPath + ".tsx")) {
          return loadComponent(resolvedPath + ".tsx", overrides);
        }
        if (fs.existsSync(resolvedPath + ".ts")) {
          return loadComponent(resolvedPath + ".ts", overrides);
        }
        return require(resolvedPath);
      }
      return require(id);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
}

function render(component, props) {
  return renderToStaticMarkup(React.createElement(component, props));
}

const imagesModule = loadComponent(path.join(COMPONENTS_DIR, "ImageCards.tsx"));
const driverVersions = {
  unavailable: true,
  stateReason: "SBOM cache unavailable",
  streams: [],
};
const DriverVersionsCatalog = loadComponent(
  path.join(COMPONENTS_DIR, "DriverVersionsCatalog.tsx"),
  {
    "@site/static/data/driver-versions.json": driverVersions,
  },
).default;
const stableCatalog = {
  generatedAt: "2026-09-06T00:00:00.000Z",
  streams: [
    {
      id: "bluefin-stable",
      name: "Bluefin",
      subtitle: "Current stable stream from ublue-os/bluefin.",
      command:
        "sudo bootc switch ghcr.io/ublue-os/bluefin:stable --enforce-container-sigpolicy",
      source: "sbom",
      rowCount: 1,
      latest: {
        stream: "bluefin-stable",
        tag: "stable-20260906",
        title: "stable-20260906",
        releaseUrl: null,
        publishedAt: "2026-09-06T00:00:00.000Z",
        versions: {
          kernel: "6.18.13-200.fc43",
          mesa: "25.3.6",
          nvidia: "595.71.05",
          gnome: "50.0",
        },
      },
      history: [],
    },
  ],
};

test("ImageCards renders the unavailable reason", () => {
  const html = render(imagesModule.default, {
    group: "other",
    initialCatalog: {
      products: [],
      unavailable: true,
      stateReason: "SBOM cache contains no release data",
    },
  });

  assert.ok(html.includes("Image catalog unavailable"));
  assert.ok(html.includes("SBOM cache contains no release data"));
});

test("ImageCards renders awaiting initial release for unpublished images and hides commands", () => {
  const html = render(imagesModule.default, {
    group: "other",
    initialCatalog: {
      products: [
        {
          id: "projectbluefin-utah",
          name: "Project Bluefin Utah",
          org: "projectbluefin",
          package: "utah",
          artwork: "bluefin",
          streams: [
            {
              label: "TESTING",
              tag: "testing",
              command: null,
            },
          ],
          security: {
            cosignKeyUrl: null,
            verifyCommand: null,
            attestCommand: null,
            hasAttestation: false,
            sbomCommand: null,
          },
        },
      ],
      unavailable: false,
    },
  });

  assert.ok(
    html.includes(
      "Awaiting initial release: verification commands will be available once the image is published.",
    ),
  );
  assert.ok(
    html.includes(
      "Awaiting initial release: attestation verification will be available once the image is published.",
    ),
  );
  assert.ok(!html.includes("sudo bootc switch ghcr.io/projectbluefin/utah"));
  assert.ok(!html.includes("cosign verify"));
});

test("ImageCards does not call published images unreleased when security data is missing", () => {
  const html = render(imagesModule.default, {
    group: "other",
    initialCatalog: {
      products: [
        {
          id: "ublue-bluefin",
          name: "Bluefin",
          org: "ublue-os",
          summary: "Bluefin Classic",
          artwork: "bluefin",
          packagePageUrl:
            "https://github.com/orgs/ublue-os/packages/container/package/bluefin",
          streams: [
            {
              label: "Stable",
              tag: "stable",
              command: "sudo bootc switch ghcr.io/ublue-os/bluefin:stable",
              versions: null,
            },
          ],
          metadata: null,
          metadataSource: "unavailable",
          security: null,
        },
      ],
    },
  });
  assert.ok(html.includes("Verification command unavailable"));
  assert.ok(!html.includes("Awaiting initial release"));
});

test("DriverVersionsCatalog renders the unavailable reason", () => {
  const html = render(DriverVersionsCatalog, {
    streamId: "bluefin-stable",
    catalogOverride: driverVersions,
  });

  assert.ok(html.includes("Driver versions unavailable"));
  assert.ok(html.includes("SBOM cache unavailable"));
});

test("ImageCards marks the numerically newest component version across images", () => {
  const product = (id, kernel) => ({
    id,
    name: id,
    streams: [{ tag: "stable", versions: { kernel, gnome: "50.1" } }],
  });
  const html = render(imagesModule.default, {
    group: "other",
    initialCatalog: {
      products: [
        product("ublue-bluefin", "6.9.2"),
        product("projectbluefin-utah", "6.10.1"),
      ],
    },
  });
  const newest = [
    ...html.matchAll(
      /<li[^>]*title="Newest across Bluefin images"[^>]*>(.*?)<\/li>/g,
    ),
  ].map(([, inner]) => inner.replace(/<[^>]+>/g, ""));
  // 6.10 beats 6.9 (lexical compare would pick 6.9); a tie marks both cards.
  assert.ok(newest.includes("Linux6.10.1 (newest)"));
  assert.ok(!newest.some((pill) => pill.includes("6.9.2")));
  assert.equal(newest.filter((pill) => pill.startsWith("GNOME")).length, 2);
  // A component the image does not report renders as a gap, not a version.
  assert.ok(html.includes(">—<"));
});

test("DriverVersionsCatalog guards against empty releases and selects newest valid row", () => {
  const nullLatestCatalog = {
    generatedAt: "2026-09-06T00:00:00.000Z",
    streams: [
      {
        id: "bluefin-stable",
        name: "Bluefin",
        subtitle: "Current stable stream",
        command: "sudo bootc switch ghcr.io/ublue-os/bluefin:stable",
        source: "sbom",
        rowCount: 2,
        latest: {
          stream: "bluefin-stable",
          tag: "stable-20260606",
          title: "stable-20260606",
          releaseUrl: null,
          publishedAt: "2026-06-06T00:00:00.000Z",
          versions: {
            kernel: null,
            mesa: null,
            nvidia: null,
            gnome: null,
          },
        },
        history: [
          {
            stream: "bluefin-stable",
            tag: "stable-20260606",
            title: "stable-20260606",
            releaseUrl: null,
            publishedAt: "2026-06-06T00:00:00.000Z",
            versions: {
              kernel: null,
              mesa: null,
              nvidia: null,
              gnome: null,
            },
          },
          {
            stream: "bluefin-stable",
            tag: "stable-20260531",
            title: "stable-20260531",
            releaseUrl: null,
            publishedAt: "2026-05-31T00:00:00.000Z",
            versions: {
              kernel: "7.0.8-200.fc44",
              mesa: "26.0.8",
              nvidia: null,
              gnome: "50.1",
            },
          },
        ],
      },
    ],
  };

  const html = render(DriverVersionsCatalog, {
    streamId: "bluefin-stable",
    catalogOverride: nullLatestCatalog,
  });

  assert.ok(html.includes("stable-20260531"));
  assert.ok(html.includes("7.0.8"));
  assert.ok(!html.includes("stable-20260606"));
});

test("DriverVersionsCatalog renders empty card without archiveRail for empty streams", () => {
  const emptyCatalog = {
    generatedAt: "2026-09-06T00:00:00.000Z",
    streams: [
      {
        id: "dakota-stable",
        name: "Dakota",
        subtitle: "GNOME OS stream",
        command: "sudo bootc switch ghcr.io/projectbluefin/dakota:stable",
        source: "sbom",
        rowCount: 0,
        latest: null,
        history: [],
      },
    ],
  };

  const html = render(DriverVersionsCatalog, {
    streamId: "dakota-stable",
    catalogOverride: emptyCatalog,
  });

  assert.ok(
    html.includes("No driver version data is published for this stream yet."),
  );
  assert.ok(!html.includes("archiveRail"));

  // Also test when streamId is completely missing from catalog
  const missingHtml = render(DriverVersionsCatalog, {
    streamId: "utah-testing",
    catalogOverride: emptyCatalog,
  });
  assert.ok(
    missingHtml.includes(
      "No driver version data is published for this stream yet.",
    ),
  );
  assert.ok(!missingHtml.includes("archiveRail"));
});

test("DriverVersionsCatalog showRebootStep prop controls reboot banner", () => {
  const withReboot = render(DriverVersionsCatalog, {
    streamId: "bluefin-stable",
    catalogOverride: stableCatalog,
    showRebootStep: true,
  });
  assert.ok(withReboot.includes("Final Step: Reboot"));

  const withoutReboot = render(DriverVersionsCatalog, {
    streamId: "bluefin-stable",
    catalogOverride: stableCatalog,
    showRebootStep: false,
  });
  assert.ok(!withoutReboot.includes("Final Step: Reboot"));
});

test("DriverVersionsCatalog uses published image refs and never invents archival tags", () => {
  const catalog = {
    streams: [
      {
        id: "bluefin-stable",
        name: "Bluefin Classic",
        source: "sbom",
        rowCount: 1,
        imageRef: "ghcr.io/ublue-os/bluefin:stable",
        latest: {
          stream: "bluefin-stable",
          tag: "stable-20260906",
          imageRef: "ghcr.io/ublue-os/bluefin:stable-20260906",
          versions: { kernel: "6.18.13-200.fc43" },
        },
        history: [],
      },
      {
        id: "dakota-stable",
        name: "Dakota Stable",
        source: "sbom",
        rowCount: 2,
        imageRef: "ghcr.io/projectbluefin/dakota:stable",
        latest: {
          stream: "dakota-stable",
          tag: "dakota-stable-20260906",
          imageRef: null,
          versions: { kernel: "6.18.13" },
        },
        history: [
          {
            stream: "dakota-stable",
            tag: "dakota-stable-20260906",
            imageRef: null,
            versions: { kernel: "6.18.13" },
          },
          {
            stream: "dakota-stable",
            tag: "dakota-stable-20260905",
            imageRef: null,
            versions: { kernel: "6.18.12" },
          },
        ],
      },
    ],
  };
  const classic = render(DriverVersionsCatalog, {
    streamId: "bluefin-stable",
    catalogOverride: catalog,
  });
  assert.ok(classic.includes("ghcr.io/ublue-os/bluefin:stable-20260906"));
  assert.ok(
    !classic.includes("ghcr.io/projectbluefin/bluefin:stable-20260906"),
  );

  const dakota = render(DriverVersionsCatalog, {
    streamId: "dakota-stable",
    catalogOverride: catalog,
  });
  assert.ok(dakota.includes("ghcr.io/projectbluefin/dakota:stable"));
  assert.ok(
    !dakota.includes("ghcr.io/projectbluefin/dakota:dakota-stable-20260905"),
  );
  assert.ok(
    !dakota.includes("ghcr.io/projectbluefin/dakota:dakota-stable-20260906"),
  );
  assert.ok(
    dakota.includes("No published image for this historical SBOM snapshot"),
  );

  catalog.streams[1].latest = {
    stream: "dakota-stable",
    tag: "dakota-stable-20260907",
    imageRef: null,
    versions: { kernel: null },
  };
  const stale = render(DriverVersionsCatalog, {
    streamId: "dakota-stable",
    catalogOverride: catalog,
  });
  assert.ok(!stale.includes("ghcr.io/projectbluefin/dakota:stable"));
});

test("DriverVersionsCatalog renders older historical snapshots even when tag is identical", () => {
  const catalog = {
    streams: [
      {
        id: "dakota-stable",
        name: "Dakota",
        source: "sbom",
        rowCount: 2,
        imageRef: "ghcr.io/projectbluefin/dakota:stable",
        latest: {
          stream: "dakota-stable",
          tag: "stable",
          imageRef: null,
          publishedAt: "2026-10-08T00:00:00.000Z",
          versions: { kernel: "7.2.9", mesa: "26.2.2" },
        },
        history: [
          {
            stream: "dakota-stable",
            tag: "stable",
            imageRef: null,
            publishedAt: "2026-10-08T00:00:00.000Z",
            versions: { kernel: "7.2.9", mesa: "26.2.2" },
          },
          {
            stream: "dakota-stable",
            tag: "stable",
            imageRef: null,
            publishedAt: "2026-09-21T00:00:00.000Z",
            versions: { kernel: "7.2.6", mesa: "26.2.2" },
          },
        ],
      },
    ],
  };
  const html = render(DriverVersionsCatalog, {
    streamId: "dakota-stable",
    catalogOverride: catalog,
  });
  assert.ok(html.includes("7.2.9"), "latest kernel must be rendered");
  assert.ok(html.includes("7.2.6"), "older historical kernel must be rendered");
  assert.ok(
    html.includes("Sep 21, 2026"),
    "older historical date must be rendered",
  );
});

test("DriverVersionsCatalog renders bluefin-server with systemd, sysexts, and sysupdate message", () => {
  const catalog = {
    streams: [
      {
        id: "bluefin-server",
        name: "Bluefin Server",
        source: "sbom",
        rowCount: 1,
        latest: {
          stream: "bluefin-server",
          tag: "v26.10.1081",
          imageRef: null,
          publishedAt: "2026-10-10T02:49:23.000Z",
          versions: {
            kernel: "7.2.2",
            systemd: "261.2",
            nvidia: "595.104.02",
            zfs: "2.4.4",
            k0s: "1.36.4",
          },
        },
        history: [
          {
            stream: "bluefin-server",
            tag: "v26.10.1081",
            imageRef: null,
            publishedAt: "2026-10-10T02:49:23.000Z",
            versions: {
              kernel: "7.2.2",
              systemd: "261.2",
              nvidia: "595.104.02",
              zfs: "2.4.4",
              k0s: "1.36.4",
            },
          },
        ],
      },
    ],
  };
  const html = render(DriverVersionsCatalog, {
    streamId: "bluefin-server",
    catalogOverride: catalog,
  });
  assert.ok(html.includes("Bluefin Server"), "stream label rendered");
  assert.ok(html.includes("7.2.2"), "kernel rendered");
  assert.ok(html.includes("261.2"), "systemd rendered");
  assert.ok(html.includes("595.104.02"), "nvidia rendered");
  assert.ok(html.includes("2.4.4"), "zfs rendered");
  assert.ok(html.includes("1.36.4"), "k0s rendered");
  assert.ok(
    !html.includes(">Mesa<"),
    "mesa card should not be rendered for server",
  );
  assert.ok(
    !html.includes(">GNOME<"),
    "gnome card should not be rendered for server",
  );
  assert.ok(
    html.includes("systemd-sysupdate"),
    "sysupdate deployment note rendered instead of bootc switch",
  );
});
const mockServerReleases = Array.from({ length: 7 }, (_, i) => ({
  tag: `v26.10.${1282 - i * 10}`,
  url: `https://github.com/projectbluefin/server/releases/tag/v26.10.${1282 - i * 10}`,
  publishedAt: "2026-10-22T01:27:28Z",
  stream: null,
  source: { repository: "projectbluefin/server", kind: "image" },
  assets: [
    {
      name: `bluefin-server-installer_26.10.${1282 - i * 10}.raw`,
      url: `https://github.com/projectbluefin/server/releases/download/v26.10.${1282 - i * 10}/bluefin-server-installer_26.10.${1282 - i * 10}.raw`,
      size: 1254711808,
    },
    {
      name: `bluefin-server_26.10.${1282 - i * 10}.raw`,
      url: `https://github.com/projectbluefin/server/releases/download/v26.10.${1282 - i * 10}/bluefin-server_26.10.${1282 - i * 10}.raw`,
      size: 471425536,
    },
    {
      name: `bluefin-server-netboot_26.10.${1282 - i * 10}.efi`,
      url: `https://github.com/projectbluefin/server/releases/download/v26.10.${1282 - i * 10}/bluefin-server-netboot_26.10.${1282 - i * 10}.efi`,
      size: 75351984,
    },
    {
      name: "SHA256SUMS",
      url: `https://github.com/projectbluefin/server/releases/download/v26.10.${1282 - i * 10}/SHA256SUMS`,
      size: 3018,
    },
  ],
  versions: {
    kernel: "7.2.6",
    nvidia: "595.104.02",
    systemd: "261.2",
    fsdk: "26.08.2",
    zfs: "2.4.4",
    k0s: "1.36.4",
  },
}));

const mockImageReleasesData = {
  products: {
    server: {
      releases: mockServerReleases,
      downloads: [],
      unavailable: false,
    },
  },
};

const ImageProductSection = loadComponent(
  path.join(COMPONENTS_DIR, "ImageProductSection.tsx"),
  {
    "@site/static/data/image-releases.json": mockImageReleasesData,
  },
);
test("ProductDownloadsAndVersions and ProductReleaseAssets render server download card and 7-release timeline", () => {
  const { ProductDownloadsAndVersions, ProductReleaseAssets } =
    ImageProductSection;

  const downloadsHtml = render(ProductDownloadsAndVersions, {
    product: "server",
  });

  assert.ok(
    downloadsHtml.includes("BLUEFIN SERVER"),
    "server download card title rendered",
  );
  assert.ok(
    downloadsHtml.includes("Download Installer"),
    "installer action button rendered",
  );
  assert.ok(
    downloadsHtml.includes("Download DDI"),
    "ddi action button rendered",
  );
  assert.ok(
    downloadsHtml.includes("Download UKI"),
    "netboot UKI action button rendered",
  );

  const assetsHtml = render(ProductReleaseAssets, {
    product: "server",
  });

  // Verify left-rail timeline markers
  assert.ok(
    assetsHtml.includes("Now"),
    "archive rail Now label rendered for timeline",
  );
  assert.ok(
    assetsHtml.includes("Past"),
    "archive rail Past label rendered for timeline",
  );

  // Count rendered release cards for server (should be exactly 7)
  const serverTagMatches = assetsHtml.match(/v26\.10\.\d+/g) || [];
  const uniqueTags = [...new Set(serverTagMatches)];
  assert.equal(
    uniqueTags.length,
    7,
    "timeline displays exactly the last 7 releases",
  );
});

test("ProductDownloadsAndVersions offers Utah's disk image, the hybrid ISO once published, and the retired live ISO", () => {
  const BASE = "https://projectbluefin.dev";
  const download = (name, extra = {}) => ({
    name,
    url: `${BASE}/${name}`,
    stream: "testing",
    payloadStream: "stable",
    sourceUrl: "https://example.test/workflow",
    versions: null,
    unavailable: false,
    ...extra,
  });
  const section = (isoPublished) =>
    loadComponent(path.join(COMPONENTS_DIR, "ImageProductSection.tsx"), {
      "@site/static/data/image-releases.json": {
        products: {
          utah: {
            releases: [],
            downloads: [
              download("utah-installer-latest.raw.xz"),
              download("utah-installer-latest.raw.xz-CHECKSUM"),
              download("utah-installer-latest.raw.xz-CHECKSUM.sigstore.json"),
              ...[
                "utah-installer-latest.iso",
                "utah-installer-latest.iso-CHECKSUM",
                "utah-installer-latest.iso-CHECKSUM.sigstore.json",
              ].map((name) =>
                download(name, { optional: true, unavailable: !isoPublished }),
              ),
              download("utah-live-latest.iso", { retired: true }),
              download("utah-live-latest.iso-CHECKSUM", { retired: true }),
            ],
          },
          dakota: {
            releases: [],
            downloads: [
              download("bluefin-testing-x86_64.iso", {
                payloadStream: "testing",
              }),
              download("bluefin-testing-x86_64.iso-CHECKSUM", {
                payloadStream: "testing",
              }),
              download("bluefin-testing-x86_64.iso-CHECKSUM.sigstore.json", {
                payloadStream: "testing",
              }),
            ],
          },
        },
      },
    }).ProductDownloadsAndVersions;

  const before = render(section(false), { product: "utah" });
  assert.ok(before.includes("UTAH USB Installer"), before);
  assert.ok(!before.includes("Testing"), "the card names no stream");
  assert.ok(before.includes("Built from <code>:stable</code>"));
  assert.ok(before.includes("UEFI, Secure Boot off; write the disk image"));
  assert.ok(before.includes("Fedora Media Writer"));
  assert.ok(
    before.includes(
      'href="https://github.com/projectbluefin/utah#download-and-image-streams"',
    ),
  );
  assert.ok(before.includes("USB disk image (Fedora Media Writer)"));
  assert.ok(before.includes("Download Disk Image"));
  assert.ok(
    before.includes(`href="${BASE}/utah-installer-latest.raw.xz-CHECKSUM"`),
  );
  assert.ok(
    before.includes(
      `href="${BASE}/utah-installer-latest.raw.xz-CHECKSUM.sigstore.json"`,
    ),
  );
  assert.ok(
    !before.includes("utah-installer-latest.iso"),
    "an unpublished hybrid ISO is hidden",
  );
  const retiredAt = before.indexOf("Previous installer (retired)");
  assert.ok(retiredAt > before.indexOf("utah-installer-latest.raw.xz"));
  assert.ok(before.indexOf("utah-live-latest.iso") > retiredAt);

  const after = render(section(true), { product: "utah" });
  assert.ok(after.includes("ISO (USB writers, Ventoy, VMs)"));
  assert.ok(
    after.includes(`href="${BASE}/utah-installer-latest.iso-CHECKSUM"`),
  );
  assert.ok(
    after.includes(
      `href="${BASE}/utah-installer-latest.iso-CHECKSUM.sigstore.json"`,
    ),
  );
  const isoAt = after.indexOf(`href="${BASE}/utah-installer-latest.iso"`);
  assert.ok(isoAt > after.indexOf("utah-installer-latest.raw.xz"));
  assert.ok(after.indexOf("Previous installer (retired)") > isoAt);

  const dakota = render(section(true), { product: "dakota" });
  assert.ok(dakota.includes("DAKOTA Testing ISO"));
  assert.ok(dakota.includes("Current automated testing build"));
  assert.ok(dakota.includes("AMD"));
  assert.ok(dakota.includes("Download ISO"));
  assert.ok(dakota.includes("bluefin-testing-x86_64.iso"));
  assert.ok(dakota.includes("Signature"));
  assert.ok(!dakota.includes("retired"));
});

test("ProductDownloadsAndVersions hides installers and companions that return 404/410 but keeps timed-out or 5xx probes", () => {
  const download = (host, name, stream, extra = {}) => ({
    name,
    url: `${host}/${name}`,
    stream,
    payloadStream: null,
    sourceUrl: "https://example.test/source",
    versions: null,
    unavailable: false,
    ...extra,
  });
  const notFound = {
    unavailable: true,
    stateReason: "Download unavailable: HTTP 404",
  };
  const gone = {
    unavailable: true,
    stateReason: "Download unavailable: HTTP 410",
  };
  const timedOut = {
    unavailable: true,
    stateReason:
      "Download unavailable: The operation was aborted due to timeout",
  };
  const serverError = {
    unavailable: true,
    stateReason: "Download unavailable: HTTP 503",
  };
  const STABLE = "https://download.projectbluefin.io";
  const TESTING = "https://projectbluefin.dev";
  const { ProductDownloadsAndVersions } = loadComponent(
    path.join(COMPONENTS_DIR, "ImageProductSection.tsx"),
    {
      "@site/static/data/image-releases.json": {
        products: {
          lts: {
            releases: [],
            downloads: [
              download(STABLE, "bluefin-lts-x86_64.iso", "stable", notFound),
              download(
                STABLE,
                "bluefin-lts-x86_64.iso-CHECKSUM",
                "stable",
                notFound,
              ),
              download(
                STABLE,
                "bluefin-lts-x86_64.iso.torrent",
                "stable",
                notFound,
              ),
              download(STABLE, "bluefin-gdx-lts-x86_64.iso", "stable", gone),
              download(TESTING, "bluefin-lts-x86_64.iso", "testing", notFound),
            ],
          },
          classic: {
            releases: [],
            downloads: [
              download(
                STABLE,
                "bluefin-classic-stable-x86_64.iso",
                "stable",
                timedOut,
              ),
              download(
                STABLE,
                "bluefin-classic-stable-x86_64.iso-CHECKSUM",
                "stable",
              ),
              download(
                STABLE,
                "bluefin-classic-stable-x86_64.iso.torrent",
                "stable",
                notFound,
              ),
              download(
                STABLE,
                "bluefin-classic-nvidia-stable-x86_64.iso",
                "stable",
                notFound,
              ),
              download(
                TESTING,
                "bluefin-classic-stable-x86_64.iso",
                "testing",
                serverError,
              ),
              download(
                TESTING,
                "bluefin-classic-stable-x86_64.iso-CHECKSUM",
                "testing",
                notFound,
              ),
            ],
          },
          dakota: {
            releases: [],
            downloads: [
              download(TESTING, "bluefin-testing-x86_64.iso", "testing"),
              download(
                TESTING,
                "bluefin-testing-x86_64.iso-CHECKSUM",
                "testing",
              ),
              download(
                TESTING,
                "bluefin-testing-x86_64.iso-CHECKSUM.sigstore.json",
                "testing",
                notFound,
              ),
            ],
          },
        },
      },
    },
  );

  const lts = render(ProductDownloadsAndVersions, { product: "lts" });
  assert.equal(
    lts,
    render(ProductDownloadsAndVersions, { product: "lts" }),
    "LTS fallback output is deterministic",
  );
  assert.ok(!lts.includes("bluefin-lts-x86_64.iso"), "404 LTS ISO is hidden");
  assert.ok(
    !lts.includes("bluefin-gdx-lts-x86_64.iso"),
    "410 GDX ISO is hidden",
  );
  assert.ok(!lts.includes("Download ISO"), "no dead download button");
  assert.ok(!lts.includes("Torrent"), "no dead torrent button");
  assert.ok(!lts.includes("Verify"), "no dead verify button");
  assert.ok(
    lts.includes("No standalone ISO installers are published"),
    "the not-available note replaces the card",
  );

  const classic = render(ProductDownloadsAndVersions, { product: "classic" });
  assert.ok(
    classic.includes(`href="${STABLE}/bluefin-classic-stable-x86_64.iso"`),
    "a timed-out probe keeps the download",
  );
  assert.ok(
    classic.includes(`href="${TESTING}/bluefin-classic-stable-x86_64.iso"`),
    "a 5xx probe keeps the download",
  );
  assert.ok(
    !classic.includes("bluefin-classic-nvidia-stable-x86_64.iso"),
    "a 404 sibling is hidden",
  );
  assert.ok(
    !classic.includes(
      `href="${STABLE}/bluefin-classic-stable-x86_64.iso.torrent"`,
    ),
    "a 404 torrent does not render a dead link",
  );
  assert.ok(
    !classic.includes(
      `href="${TESTING}/bluefin-classic-stable-x86_64.iso-CHECKSUM"`,
    ),
    "a 404 checksum does not render a dead verify link",
  );
  assert.ok(
    classic.includes('role="link" aria-disabled="true">🧲 Torrent</span>'),
    "disabled torrent span carries role=link and aria-disabled",
  );
  assert.ok(
    classic.includes('role="link" aria-disabled="true">🔐 Verify</span>'),
    "disabled verify span carries role=link and aria-disabled",
  );

  const dakota = render(ProductDownloadsAndVersions, { product: "dakota" });
  assert.ok(
    dakota.includes(`href="${TESTING}/bluefin-testing-x86_64.iso"`),
    "available Dakota ISO renders",
  );
  assert.ok(
    !dakota.includes("sigstore.json"),
    "a 404 signature does not render a dead link",
  );
});
