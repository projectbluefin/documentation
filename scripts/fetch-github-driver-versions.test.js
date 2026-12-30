const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  lookupSbomVersionsForTag,
  rowFromSbomRelease,
  buildStreamFromSbom,
  buildNvidiaMapFromSbomStream,
  resolveCompanionNvidia,
  handleUnavailableCache,
  cacheAgeHours,
  isValidCachedOutput,
} = require("./fetch-github-driver-versions.js");

test("lookupSbomVersionsForTag returns packageVersions by stream and key", () => {
  const cache = {
    streams: {
      "bluefin-stable": {
        releases: {
          "stable-20260331": {
            packageVersions: { kernel: "6.18.13-200", mesa: "25.3.6-6" },
          },
        },
      },
    },
  };

  const result = lookupSbomVersionsForTag(
    cache,
    "bluefin-stable",
    "stable-20260331",
  );
  assert.deepEqual(result, { kernel: "6.18.13-200", mesa: "25.3.6-6" });
});

test("rowFromSbomRelease builds kernel/mesa/gnome from SBOM only", () => {
  const row = rowFromSbomRelease(
    "bluefin-stable",
    "stable-20260331",
    {
      tag: "stable-20260331",
      packageVersions: {
        kernel: "6.18.13-200",
        mesa: "25.3.6-6",
        gnome: "49.5-1",
      },
    },
    "595.58.03-1",
  );

  assert.equal(row.versions.kernel, "6.18.13-200");
  assert.equal(row.versions.mesa, "25.3.6-6");
  assert.equal(row.versions.gnome, "49.5-1");
  assert.equal(row.versions.nvidia, "595.58.03-1");
  assert.equal(
    row.releaseUrl,
    "https://github.com/ublue-os/bluefin/releases/tag/stable-20260331",
  );
});

test("rowFromSbomRelease preserves releaseUrl when provided on releaseEntry", () => {
  const row = rowFromSbomRelease(
    "dakota-stable",
    "stable-20260921",
    {
      tag: "stable",
      releaseUrl:
        "https://github.com/projectbluefin/dakota/releases/tag/stable-20260921",
      packageVersions: { kernel: "7.2.6" },
    },
    null,
  );
  assert.equal(
    row.releaseUrl,
    "https://github.com/projectbluefin/dakota/releases/tag/stable-20260921",
  );
});

test("rowFromSbomRelease includes systemd, bootc, and pipewire when present", () => {
  const row = rowFromSbomRelease(
    "dakota-latest",
    "latest-20260608",
    {
      tag: "latest-20260608",
      packageVersions: {
        kernel: "7.0.7",
        systemd: "260.2",
        bootc: "1.15.2",
        mesa: "26.0.6",
        gnome: "50.2",
        pipewire: "1.6.1",
      },
    },
    "595.71.05",
  );

  assert.equal(row.versions.kernel, "7.0.7");
  assert.equal(row.versions.systemd, "260.2");
  assert.equal(row.versions.bootc, "1.15.2");
  assert.equal(row.versions.mesa, "26.0.6");
  assert.equal(row.versions.nvidia, "595.71.05");
  assert.equal(row.versions.gnome, "50.2");
  assert.equal(row.versions.pipewire, "1.6.1");
});

test("buildStreamFromSbom sorts newest-first and marks source sbom", () => {
  const cache = {
    streams: {
      "bluefin-stable": {
        releases: {
          "stable-20260324": {
            tag: "stable-20260324",
            packageVersions: {
              kernel: "6.18.12-200",
              mesa: "25.3.6-4",
              gnome: "49.5-1",
            },
          },
          "stable-20260331": {
            tag: "stable-20260331",
            packageVersions: {
              kernel: "6.18.13-200",
              mesa: "25.3.6-6",
              gnome: "49.5-1",
            },
          },
        },
      },
    },
  };

  const stream = buildStreamFromSbom(
    "bluefin-stable",
    "Bluefin",
    "Current stable stream.",
    "sudo bootc switch ghcr.io/projectbluefin/bluefin:stable --enforce-container-sigpolicy",
    cache,
    {
      "stable-20260331": "595.58.03-1",
      "stable-20260324": "595.45.04-4",
    },
    9999, // Use huge lookback historyDays to prevent age filtering in test
  );

  assert.equal(stream.source, "sbom");
  assert.equal(stream.latest?.tag, "stable-20260331");
  assert.equal(stream.latest?.versions.kernel, "6.18.13-200");
});

test("buildStreamFromSbom builds Utah testing stream", () => {
  const cache = {
    streams: {
      "utah-testing": {
        releases: {
          "testing-20260906": {
            tag: "testing-20260906",
            packageVersions: {
              kernel: "6.18.13-200.fc43",
              mesa: "25.3.6",
              gnome: "50.0",
            },
          },
        },
      },
    },
  };

  const stream = buildStreamFromSbom(
    "utah-testing",
    "Utah",
    "Project Hummingbird-based image from projectbluefin/utah.",
    "sudo bootc switch --enforce-container-sigpolicy ghcr.io/projectbluefin/utah:testing",
    cache,
    { "testing-20260906": "595.71.05" },
    9999,
  );

  assert.equal(stream.id, "utah-testing");
  assert.equal(stream.name, "Utah");
  assert.equal(
    stream.latest?.releaseUrl,
    "https://github.com/projectbluefin/utah/releases/tag/testing-20260906",
  );
  assert.equal(stream.latest?.versions.kernel, "6.18.13-200.fc43");
  assert.equal(stream.latest?.versions.nvidia, "595.71.05");
});

test("handleUnavailableCache writes an explicit fallback", () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "driver-versions-test-"),
  );
  const outputFile = path.join(directory, "driver-versions.json");

  try {
    const output = handleUnavailableCache("SBOM cache unavailable", outputFile);
    assert.equal(output.unavailable, true);
    assert.equal(output.stateReason, "SBOM cache unavailable");
    assert.deepEqual(JSON.parse(fs.readFileSync(outputFile, "utf-8")), output);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("buildNvidiaMapFromSbomStream builds nvidia map from bluefin-nvidia-open-stable", () => {
  const cache = {
    streams: {
      "bluefin-nvidia-open-stable": {
        org: "ublue-os",
        package: "bluefin-nvidia-open",
        releases: {
          "stable-20260501": {
            tag: "stable-20260501",
            packageVersions: { kernel: "6.14.4-300", nvidia: "595.71.05" },
          },
          "stable-20260425": {
            tag: "stable-20260425",
            packageVersions: { kernel: "6.14.3-300", nvidia: "570.144.03" },
          },
          "stable-20260418": {
            tag: "stable-20260418",
            packageVersions: { kernel: "6.14.2-300" },
          },
        },
      },
    },
  };

  const map = buildNvidiaMapFromSbomStream(cache, "bluefin-nvidia-open-stable");
  assert.equal(map["stable-20260501"], "595.71.05");
  assert.equal(map["stable-20260425"], "570.144.03");
  assert.equal(
    map["stable-20260418"],
    undefined,
    "no nvidia entry when packageVersions.nvidia is absent",
  );
});

test("cacheAgeHours uses generatedAt instead of the file mtime", () => {
  const generatedAt = new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString();

  assert.ok(cacheAgeHours({ generatedAt }) >= 9.9);
});

test("isValidCachedOutput rejects a cache missing an SBOM-backed stream", () => {
  const sbomCache = {
    streams: {
      "bluefin-stable": { releases: { "stable-20260906": {} } },
      "utah-testing": { releases: { "testing-20260906": {} } },
    },
  };
  const cachedOutput = {
    generatedAt: new Date().toISOString(),
    streams: [{ id: "bluefin-stable", source: "sbom" }],
  };

  assert.equal(isValidCachedOutput(cachedOutput, sbomCache), false);
});

test("isValidCachedOutput rejects a cache containing a non-SBOM stream", () => {
  const sbomCache = {
    streams: {
      "bluefin-stable": { releases: { "stable-20260906": {} } },
    },
  };
  const cachedOutput = {
    generatedAt: new Date().toISOString(),
    streams: [
      { id: "bluefin-stable", source: "sbom" },
      { id: "utah-testing", source: "github" },
    ],
  };

  assert.equal(isValidCachedOutput(cachedOutput, sbomCache), false);
});

test("buildNvidiaMapFromSbomStream looks up Utah testing NVIDIA versions", () => {
  const cache = {
    streams: {
      "utah-nvidia-testing": {
        org: "projectbluefin",
        package: "utah-nvidia",
        releases: {
          "testing-20260906": {
            tag: "testing-20260906",
            packageVersions: { nvidia: "595.71.05" },
          },
        },
      },
    },
  };

  const map = buildNvidiaMapFromSbomStream(cache, "utah-nvidia-testing");

  assert.equal(map["testing-20260906"], "595.71.05");
});

test("buildStreamFromSbom filters out release entries where all versions are null", () => {
  const cache = {
    streams: {
      "bluefin-stable": {
        releases: {
          "stable-20260606": {
            tag: "stable-20260606",
            packageVersions: null,
          },
          "stable-20260605": {
            tag: "stable-20260605",
            packageVersions: {
              kernel: null,
              mesa: null,
              gnome: null,
              nvidia: null,
            },
          },
          "stable-20260531": {
            tag: "stable-20260531",
            packageVersions: {
              kernel: "7.0.8-200.fc44",
              mesa: "26.0.8",
              gnome: "50.1",
            },
          },
        },
      },
    },
  };

  const stream = buildStreamFromSbom(
    "bluefin-stable",
    "Bluefin",
    "Current stable stream.",
    "sudo bootc switch ghcr.io/projectbluefin/bluefin:stable --enforce-container-sigpolicy",
    cache,
    {},
    9999,
  );

  assert.equal(stream.rowCount, 1);
  assert.equal(stream.latest?.tag, "stable-20260531");
  assert.equal(stream.latest?.versions.kernel, "7.0.8-200.fc44");
  assert.equal(stream.history.length, 1);
});

test("driver rows never borrow NVIDIA from another release date or family", () => {
  const cache = {
    streams: {
      "bluefin-stable": {
        releases: {
          "stable-20260922": {
            tag: "stable-44.20260922",
            packageVersions: { kernel: "6.18.1" },
          },
        },
      },
      "bluefin-nvidia-open-stable": {
        org: "ublue-os",
        package: "bluefin-nvidia-open",
        releases: {
          "stable-20260921": { packageVersions: { nvidia: "595.1" } },
        },
      },
    },
  };
  const companion = buildNvidiaMapFromSbomStream(
    cache,
    "bluefin-nvidia-open-stable",
  );
  assert.equal(
    buildStreamFromSbom("bluefin-stable", "Bluefin", "", "", cache, companion)
      .latest.versions.nvidia,
    null,
  );
  assert.equal(
    rowFromSbomRelease(
      "bluefin-stable",
      "stable-20260922",
      cache.streams["bluefin-stable"].releases["stable-20260922"],
      null,
    ).releaseUrl,
    "https://github.com/ublue-os/bluefin/releases/tag/stable-44.20260922",
  );
});

test("driver rows pair NVIDIA with the release the base entry links to", () => {
  // Shape of the live cache: dakota base image cached a day before its
  // release, the NVIDIA image cached under the release date.
  const cache = {
    streams: {
      "dakota-stable": {
        releases: {
          "stable-20261022": {
            tag: "stable",
            releaseUrl:
              "https://github.com/projectbluefin/dakota/releases/tag/stable-20261023",
            packageVersions: { kernel: "7.2.11" },
          },
        },
      },
      "dakota-nvidia-stable": {
        org: "projectbluefin",
        package: "dakota-nvidia",
        releases: {
          "stable-20261021": { packageVersions: { nvidia: "600.1" } },
          "stable-20261023": { packageVersions: { nvidia: "615.71.09" } },
        },
      },
    },
  };
  const companion = buildNvidiaMapFromSbomStream(cache, "dakota-nvidia-stable");
  const row = buildStreamFromSbom(
    "dakota-stable",
    "Dakota",
    "",
    "",
    cache,
    companion,
    9999,
  ).latest;

  assert.equal(row.versions.nvidia, "615.71.09");
  assert.equal(
    resolveCompanionNvidia(companion, "stable-20261022"),
    null,
    "without a release link, a neighbouring date is never borrowed",
  );
});

test("NVIDIA map rejects a retired package with a matching date", () => {
  const cache = {
    streams: {
      "bluefin-nvidia-open-stable": {
        org: "projectbluefin",
        package: "bluefin-nvidia",
        releases: { "stable-20260922": { packageVersions: { nvidia: "595" } } },
      },
    },
  };
  assert.deepEqual(
    buildNvidiaMapFromSbomStream(cache, "bluefin-nvidia-open-stable"),
    {},
  );
});

test("driver cache rejects retired Dakota mapping", () => {
  assert.equal(
    isValidCachedOutput(
      {
        streams: [
          { id: "bluefin-stable", source: "sbom" },
          { id: "dakota-latest", source: "sbom" },
        ],
      },
      {
        streams: {
          "dakota-stable": {
            releases: {
              "stable-20260922": { packageVersions: { kernel: "7" } },
            },
          },
        },
      },
    ),
    false,
  );
});

test("driver cache preserves only mapped SBOM-derived streams", () => {
  const cache = {
    streams: {
      "dakota-stable": {
        releases: { "stable-20260922": { packageVersions: { kernel: "7" } } },
      },
    },
  };
  const output = {
    streams: [
      {
        id: "bluefin-stable",
        source: "sbom",
        imageRef: "ghcr.io/ublue-os/bluefin:stable",
      },
      {
        id: "dakota-stable",
        source: "sbom",
        imageRef: "ghcr.io/projectbluefin/dakota:stable",
      },
      {
        id: "utah-testing",
        source: "sbom",
        imageRef: null,
        latest: null,
        history: [],
      },
    ],
  };
  assert.equal(isValidCachedOutput(output, cache), true);
});

test("buildStreamFromSbom retains at least 5 newest valid rows when withinCutoff.length < 5", () => {
  const releases = {};
  for (let i = 1; i <= 8; i++) {
    const month = String(i).padStart(2, "0");
    const key = `stable-2025${month}15`;
    releases[key] = {
      tag: key,
      packageVersions: { kernel: `6.18.${i}-200` },
    };
  }
  const cache = {
    streams: {
      "bluefin-stable": { releases },
    },
  };

  // With a small historyDays (e.g. 1 day), withinCutoff has 0 rows (< 5).
  // It must retain at least the 5 newest valid rows.
  const stream = buildStreamFromSbom(
    "bluefin-stable",
    "Bluefin",
    "Current stable stream.",
    "command",
    cache,
    {},
    1,
  );

  assert.equal(stream.rowCount, 5);
  assert.equal(stream.history.length, 5);
  assert.equal(stream.latest?.tag, "stable-20250815");
  assert.equal(stream.history[4]?.tag, "stable-20250415");
});

test("buildStreamFromSbom retains all rows within cutoff when withinCutoff.length >= 5", () => {
  const releases = {};
  for (let i = 1; i <= 7; i++) {
    const month = String(i).padStart(2, "0");
    const key = `stable-2026${month}15`;
    releases[key] = {
      tag: key,
      packageVersions: { kernel: `6.18.${i}-200` },
    };
  }
  const cache = {
    streams: {
      "bluefin-stable": { releases },
    },
  };

  const stream = buildStreamFromSbom(
    "bluefin-stable",
    "Bluefin",
    "Current stable stream.",
    "command",
    cache,
    {},
    9999, // All 7 releases are within cutoff
  );

  assert.equal(stream.rowCount, 7);
  assert.equal(stream.history.length, 7);
  assert.equal(stream.latest?.tag, "stable-20260715");
});

test("buildStreamFromSbom handles utah-testing with 0 releases gracefully", () => {
  const cache = {
    streams: {
      "utah-testing": {
        releases: {},
      },
    },
  };

  const stream = buildStreamFromSbom(
    "utah-testing",
    "Utah",
    "Project Hummingbird-based image from projectbluefin/utah.",
    "sudo bootc switch --enforce-container-sigpolicy ghcr.io/projectbluefin/utah:testing",
    cache,
    {},
  );

  assert.equal(stream.id, "utah-testing");
  assert.equal(stream.rowCount, 0);
  assert.equal(stream.latest, null);
  assert.deepEqual(stream.history, []);
});

test("buildStreamFromSbom handles utah-testing where all releases have null versions", () => {
  const cache = {
    streams: {
      "utah-testing": {
        releases: {
          "testing-20260906": {
            tag: "testing-20260906",
            packageVersions: null,
          },
        },
      },
    },
  };

  const stream = buildStreamFromSbom(
    "utah-testing",
    "Utah",
    "Project Hummingbird-based image from projectbluefin/utah.",
    "sudo bootc switch --enforce-container-sigpolicy ghcr.io/projectbluefin/utah:testing",
    cache,
    {},
  );

  assert.equal(stream.id, "utah-testing");
  assert.equal(stream.rowCount, 0);
  assert.equal(stream.latest, null);
  assert.deepEqual(stream.history, []);
});

test("buildStreamFromSbom builds bluefin-server stream with systemd, kubeadm, and sysexts", () => {
  const cache = {
    streams: {
      "bluefin-server": {
        releases: {
          "26.12.4951": {
            tag: "v26.12.4951",
            checkedAt: "2026-12-23T23:34:44Z",
            releaseUrl:
              "https://github.com/projectbluefin/server/releases/tag/v26.12.4951",
            packageVersions: {
              kernel: "7.3.9",
              systemd: "261.5",
              nvidia: "595.112.13",
              zfs: "2.4.5",
              k0s: "1.36.8",
              kubeadm: "1.35.12",
              sysexts: {
                docker: "29.9.0",
                homelab: null,
                k0s: "1.36.8",
                kubeadm: "1.35.12",
                "nvidia-open-595": "595.112.13",
                podman: null,
                zfs: "2.4.5",
              },
            },
          },
          "26.12.4935": {
            tag: "v26.12.4935",
            checkedAt: "2026-12-23T23:11:21Z",
            releaseUrl:
              "https://github.com/projectbluefin/server/releases/tag/v26.12.4935",
            packageVersions: {
              kernel: "7.3.9",
              systemd: "261.5",
            },
          },
        },
      },
    },
  };

  const stream = buildStreamFromSbom(
    "bluefin-server",
    "Bluefin Server",
    "FSDK-based DDI server image from projectbluefin/server.",
    null,
    cache,
    {},
  );

  assert.equal(stream.id, "bluefin-server");
  assert.equal(stream.command, null);
  assert.equal(stream.imageRef, null);
  assert.equal(stream.rowCount, 1);
  assert.equal(stream.latest?.tag, "v26.12.4951");
  assert.equal(stream.latest?.versions?.kernel, "7.3.9");
  assert.equal(stream.latest?.versions?.systemd, "261.5");
  assert.equal(stream.latest?.versions?.zfs, "2.4.5");
  assert.equal(stream.latest?.versions?.k0s, "1.36.8");
  assert.equal(stream.latest?.versions?.kubeadm, "1.35.12");
  assert.equal(stream.latest?.versions?.nvidia, "595.112.13");
  assert.deepEqual(stream.latest?.sysexts, {
    docker: "29.9.0",
    homelab: null,
    k0s: "1.36.8",
    kubeadm: "1.35.12",
    "nvidia-open-595": "595.112.13",
    podman: null,
    zfs: "2.4.5",
  });
  assert.equal(stream.latest?.publishedAt, "2026-12-23T23:34:44Z");
});

test("buildStreamFromSbom caps bluefin-server to 7 newest post-cutover releases", () => {
  const releases = {};
  for (let i = 0; i < 9; i++) {
    const day = String(24 + (i % 7)).padStart(2, "0");
    const hour = String(10 + i).padStart(2, "0");
    const key = `26.12.${5000 + i}`;
    releases[key] = {
      tag: `v${key}`,
      checkedAt: `2026-12-${day}T${hour}:00:00Z`,
      packageVersions: { kernel: "7.3.9", kubeadm: `1.35.${i}` },
    };
  }
  const stream = buildStreamFromSbom(
    "bluefin-server",
    "Bluefin Server",
    "FSDK-based DDI server image from projectbluefin/server.",
    null,
    { streams: { "bluefin-server": { releases } } },
    {},
  );
  assert.equal(stream.rowCount, 7);
  assert.equal(stream.history.length, 7);
});

test("isValidCachedOutput rejects bluefin-server cache exceeding 7 rows", () => {
  const output = {
    streams: [
      {
        id: "bluefin-stable",
        source: "sbom",
        imageRef: "ghcr.io/ublue-os/bluefin:stable",
      },
      {
        id: "utah-testing",
        source: "sbom",
        imageRef: null,
      },
      {
        id: "bluefin-server",
        source: "sbom",
        command: null,
        imageRef: null,
        rowCount: 8,
        latest: { sysexts: { docker: "29.9.0" } },
      },
    ],
  };
  assert.equal(isValidCachedOutput(output, null), false);
});

test("rowFromSbomRelease emits digest-pinned imageRef for floating streams with full sha256 digest", () => {
  const fullDigest =
    "sha256:9092cb12ef8e134bb29b7a185dd4eb4f61299f5568d75d9c26457a9860a7d8d4";
  const dakotaRow = rowFromSbomRelease(
    "dakota-stable",
    "stable-20261210",
    {
      tag: "stable",
      digest: fullDigest.toUpperCase(),
      packageVersions: { kernel: "7.3.8" },
    },
    null,
  );
  assert.equal(
    dakotaRow.imageRef,
    `ghcr.io/projectbluefin/dakota@${fullDigest}`,
  );

  const utahRow = rowFromSbomRelease(
    "utah-testing",
    "testing-20261210",
    {
      tag: "testing",
      digest: fullDigest,
      packageVersions: { kernel: "7.3.8" },
    },
    null,
  );
  assert.equal(utahRow.imageRef, `ghcr.io/projectbluefin/utah@${fullDigest}`);

  const truncatedRow = rowFromSbomRelease(
    "dakota-stable",
    "stable-20261208",
    {
      tag: "stable",
      digest: "sha256:5ff420cfd97c",
      packageVersions: { kernel: "7.3.8" },
    },
    null,
  );
  assert.equal(truncatedRow.imageRef, null);

  const serverRow = rowFromSbomRelease(
    "bluefin-server",
    "26.10.1081",
    {
      tag: "v26.10.1081",
      digest: fullDigest,
      packageVersions: { kernel: "7.2.2" },
    },
    null,
  );
  assert.equal(serverRow.imageRef, null);
});

test("buildStreamFromSbom deduplicates backfilled truncated-digest rows against full-digest rows", () => {
  const fullDigest =
    "sha256:5ff420cfd97c398f03665087e90dd6b66d9e6d271a31c1668c8dac1a7699456c";
  const cache = {
    streams: {
      "dakota-stable": {
        releases: {
          "stable-20261208": {
            tag: "stable",
            releaseUrl:
              "https://github.com/projectbluefin/dakota/releases/tag/stable-20261208",
            digest: "sha256:5ff420cfd97c",
            packageVersions: { kernel: "7.3.8" },
          },
          "stable-20261207": {
            tag: "stable",
            releaseUrl:
              "https://github.com/projectbluefin/dakota/releases/tag/stable-20261208",
            digest: fullDigest,
            packageVersions: { kernel: "7.3.8" },
          },
        },
      },
    },
  };

  const stream = buildStreamFromSbom(
    "dakota-stable",
    "Dakota",
    "GNOME OS-based image.",
    "sudo bootc switch --enforce-container-sigpolicy ghcr.io/projectbluefin/dakota:stable",
    cache,
    {},
    9999,
  );

  assert.equal(stream.rowCount, 1);
  assert.equal(stream.history.length, 1);
  assert.equal(
    stream.history[0].imageRef,
    `ghcr.io/projectbluefin/dakota@${fullDigest}`,
  );
});
