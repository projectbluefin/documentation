const test = require("node:test");
const assert = require("node:assert/strict");

const {
  isSemverLike,
  BST_PACKAGE_MAP,
  extractBstPackageVersions,
  parseServerAddonVersions,
  parseFsdkJunctionSha,
  parseFsdkPodmanVersion,
} = require("./lib/sbom/bst.js");
const { buildSlimFrontendStreams } = require("./lib/sbom/slim.js");

/**
 * Dakota / BuildStream images have no RPM PURLs, so their release chips come
 * entirely from BST element paths. Name collisions are the hazard: a Rust crate
 * called `linux` must never be mistaken for the kernel.
 */

// ---------------------------------------------------------------------------
// isSemverLike
// ---------------------------------------------------------------------------

test("isSemverLike accepts digits.digits version strings", () => {
  for (const v of ["50.0", "6.19.11", "26.0.5", "1.6.1", "5.8.2"]) {
    assert.equal(isSemverLike(v), true, v);
  }
});

test("isSemverLike rejects SHAs, empties, and non-strings", () => {
  assert.equal(isSemverLike("c9372e733d75cf1a2b3c4d5e6f708192a3b4c5d6"), false);
  assert.equal(isSemverLike("abc123"), false);
  assert.equal(isSemverLike(""), false);
  assert.equal(isSemverLike(undefined), false);
  assert.equal(isSemverLike(null), false);
  assert.equal(isSemverLike(50.0), false, "numbers are not accepted");
});

test("isSemverLike rejects a single numeric segment", () => {
  assert.equal(isSemverLike("50"), false);
});

test("isSemverLike rejects strings longer than 40 characters", () => {
  assert.equal(isSemverLike(`1.0${"0".repeat(40)}`), false);
});

// ---------------------------------------------------------------------------
// BST_PACKAGE_MAP
// ---------------------------------------------------------------------------

test("BST_PACKAGE_MAP entries are well formed and map to distinct fields", () => {
  const fields = new Set();
  for (const entry of BST_PACKAGE_MAP) {
    assert.equal(typeof entry.name, "string");
    assert.ok(Array.isArray(entry.bstSuffixes) && entry.bstSuffixes.length > 0);
    for (const suffix of entry.bstSuffixes) {
      assert.ok(suffix.endsWith(".bst"), suffix);
    }
    assert.equal(
      fields.has(entry.field),
      false,
      `duplicate field ${entry.field}`,
    );
    fields.add(entry.field);
  }
});

// ---------------------------------------------------------------------------
// extractBstPackageVersions
// ---------------------------------------------------------------------------

/** Build a BST SPDX package entry. */
function bstPkg(name, versionInfo, locators) {
  return {
    name,
    versionInfo,
    externalRefs: (locators || []).map((referenceLocator) => ({
      referenceType: "bst-element",
      referenceLocator,
    })),
  };
}

test("extractBstPackageVersions maps every element in BST_PACKAGE_MAP", () => {
  const packages = BST_PACKAGE_MAP.map((entry, i) =>
    bstPkg(entry.name, `${i + 1}.0`, [
      `freedesktop-sdk.bst:${entry.bstSuffixes[0]}`,
    ]),
  );
  const got = extractBstPackageVersions({ spdxVersion: "SPDX-2.3", packages });
  BST_PACKAGE_MAP.forEach((entry, i) => {
    assert.equal(got[entry.field], `${i + 1}.0`, entry.field);
  });
});

test("extractBstPackageVersions matches suffixes across junction prefixes", () => {
  const got = extractBstPackageVersions({
    packages: [
      bstPkg("gnome-shell", "50.0", [
        "gnome-build-meta.bst:core/gnome-shell.bst",
      ]),
      bstPkg("mesa", "26.0.5", [
        "freedesktop-sdk.bst:extensions/mesa/mesa.bst",
      ]),
    ],
  });
  assert.equal(got.gnome, "50.0");
  assert.equal(got.mesa, "26.0.5");
});
test("extractBstPackageVersions matches mesa-extra.bst suffix for mesa", () => {
  const got = extractBstPackageVersions({
    packages: [
      bstPkg("mesa", "26.2.2", [
        "freedesktop-sdk.bst:extensions/mesa/mesa-extra.bst",
      ]),
    ],
  });
  assert.equal(got.mesa, "26.2.2");
});

test("extractBstPackageVersions does not mistake a same-named crate for the kernel", () => {
  const got = extractBstPackageVersions({
    packages: [
      // A Rust crate that happens to be called `linux`.
      bstPkg("linux", "0.2.1", ["freedesktop-sdk.bst:vendor/rust/linux.bst"]),
      // Build-only headers, explicitly not the running kernel.
      bstPkg("linux", "6.19.10", [
        "freedesktop-sdk.bst:components/linux-headers.bst",
      ]),
      bstPkg("linux", "6.19.11", ["freedesktop-sdk.bst:components/linux.bst"]),
    ],
  });
  assert.equal(got.kernel, "6.19.11");
});

test("extractBstPackageVersions keeps the first semver version per name in allPackages", () => {
  const got = extractBstPackageVersions({
    packages: [
      bstPkg("podman", "5.8.2", ["freedesktop-sdk.bst:components/podman.bst"]),
      bstPkg("podman", "9.9.9", [
        "freedesktop-sdk.bst:vendor/podman-alias.bst",
      ]),
    ],
  });
  assert.equal(got.allPackages.podman, "5.8.2");
});

test("extractBstPackageVersions skips packages with no bst-element ref", () => {
  const got = extractBstPackageVersions({
    packages: [
      {
        name: "mesa",
        versionInfo: "26.0.5",
        externalRefs: [
          {
            referenceType: "purl",
            referenceLocator: "pkg:generic/mesa@26.0.5",
          },
        ],
      },
      { name: "podman", versionInfo: "5.8.2" },
    ],
  });
  assert.equal(got.mesa, null);
  assert.deepEqual(got.allPackages, {});
});

test("extractBstPackageVersions skips packages whose version is a SHA or missing", () => {
  const got = extractBstPackageVersions({
    packages: [
      bstPkg("gnome-shell", "c9372e733d75cf1a2b3c4d5e6f708192a3b4c5d6", [
        "gnome-build-meta.bst:core/gnome-shell.bst",
      ]),
      bstPkg("mesa", "", ["freedesktop-sdk.bst:extensions/mesa/mesa.bst"]),
    ],
  });
  assert.equal(got.gnome, null);
  assert.equal(got.mesa, null);
});

test("extractBstPackageVersions returns the full chip shape with fedora null", () => {
  const got = extractBstPackageVersions({ packages: [] });
  assert.deepEqual(got, {
    kernel: null,
    gnome: null,
    mesa: null,
    podman: null,
    systemd: null,
    bootc: null,
    fedora: null,
    pipewire: null,
    flatpak: null,
    nvidia: null,
    zfs: null,
    k0s: null,
    kubeadm: null,
    containerToolkit: null,
    sysexts: {},
    allPackages: {},
  });
});

test("extractBstPackageVersions maps Server components by SPDXID", () => {
  const got = extractBstPackageVersions({
    spdxVersion: "SPDX-2.3",
    packages: [
      {
        SPDXID: "SPDXRef-freedesktop-sdk-components-linux-0",
        name: "linux",
        versionInfo: "7.2.2",
      },
      {
        SPDXID: "SPDXRef-freedesktop-sdk-components-_private-systemd-base-0",
        name: "systemd",
        versionInfo: "261.2",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-nvidia-nvidia-open-595-0",
        name: "NVIDIA-Linux-x86",
        versionInfo: "595.104.02",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-nvidia-nvidia-open-620-0",
        name: "NVIDIA-Linux-x86",
        versionInfo: "620.85.02",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-nvidia-nvidia-container-toolkit-0",
        name: "nvidia-container-toolkit",
        versionInfo: "1.20.3",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-zfs-openzfs-0",
        name: "zfs",
        versionInfo: "2.4.4",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-k0s-k0s-bin-0",
        name: "k0s-v1.36.4%2Bk0s.0-amd64",
        versionInfo: "1.36.4",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-kubeadm-kubeadm-bin-1",
        name: "kubeadm",
        versionInfo: "1.35.12",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-runtimes-docker-bin-0",
        name: "docker",
        versionInfo: "29.9.0",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-runtimes-tailscale-bin-0",
        name: "tailscale",
        versionInfo: "1.104.7",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-runtimes-netbird-bin-0",
        name: "netbird",
        versionInfo: "0.81.5",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-runtimes-nspawn-org-bin-0",
        name: "nspawn",
        versionInfo: "2.3.0",
      },
      // Non-semver *-sysext-0 packages record presence as null ("included").
      {
        SPDXID: "SPDXRef-bluefin-server-runtimes-podman-sysext-0",
        name: "podman",
        versionInfo: "4eef53d7134af6b746c2994cd5f480b5aed0fd50/1446",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-oci-homelab-sysext-0",
        name: "sysext",
        versionInfo: "74f4ece0ef572fd716f3585033464edd77a408a7/916",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-oci-argo-workflows-sysext-0",
        name: "addon-sysexts",
        versionInfo: "53c570c5c867e1ef19888c9430ef550f0ed80305/304",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-oci-mcp-sysext-0",
        name: "addon-sysexts",
        versionInfo: "53c570c5c867e1ef19888c9430ef550f0ed80305/304",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-oci-kubestellar-sysext-0",
        name: "addon-sysexts",
        versionInfo: "53c570c5c867e1ef19888c9430ef550f0ed80305/304",
      },
      {
        SPDXID: "SPDXRef-bluefin-server-oci-future-tool-sysext-0",
        name: "sysext",
        versionInfo: "0123456789abcdef0123456789abcdef01234567/100",
      },
    ],
  });
  assert.equal(got.kernel, "7.2.2");
  assert.equal(got.systemd, "261.2");
  assert.equal(got.nvidia, "595.104.02");
  assert.equal(got.zfs, "2.4.4");
  assert.equal(got.k0s, "1.36.4");
  assert.equal(got.kubeadm, "1.35.12");
  assert.deepEqual(got.sysexts, {
    "argo-workflows": null,
    docker: "29.9.0",
    "future-tool": null,
    homelab: null,
    k0s: "1.36.4",
    kubeadm: "1.35.12",
    kubestellar: null,
    mcp: null,
    netbird: "0.81.5",
    "nspawn-org": "2.3.0",
    "nvidia-container-toolkit": "1.20.3",
    "nvidia-open-595": "595.104.02",
    "nvidia-open-620": "620.85.02",
    podman: null,
    tailscale: "1.104.7",
    zfs: "2.4.4",
  });
});

test("extractBstPackageVersions reports Server's default LTS kernel over opt-in mainline", () => {
  const mainline = {
    SPDXID: "SPDXRef-freedesktop-sdk-components-linux-0",
    name: "linux",
    versionInfo: "7.4.1",
  };
  const lts = {
    SPDXID: "SPDXRef-bluefin-server-kernel-linux-lts-0",
    name: "linux",
    versionInfo: "7.3.11",
  };
  for (const packages of [
    [mainline, lts],
    [lts, mainline],
  ]) {
    const got = extractBstPackageVersions({
      spdxVersion: "SPDX-2.3",
      packages,
    });
    assert.equal(got.kernel, "7.3.11");
  }
});

test("extractBstPackageVersions tolerates an SBOM with no packages key", () => {
  assert.equal(extractBstPackageVersions({}).gnome, null);
});

// ---------------------------------------------------------------------------
// buildSlimFrontendStreams
// ---------------------------------------------------------------------------

test("buildSlimFrontendStreams drops allPackages but keeps the named versions", () => {
  const streams = {
    stable: {
      title: "Stable",
      releases: {
        "stable-20260331": {
          tag: "stable-20260331",
          packageVersions: {
            kernel: "6.18.2",
            gnome: "49.5",
            allPackages: { podman: "5.6.0", bash: "5.3.0" },
          },
        },
      },
    },
  };
  const slim = buildSlimFrontendStreams(streams);
  const entry = slim.stable.releases["stable-20260331"];
  assert.equal(entry.packageVersions.allPackages, undefined);
  assert.deepEqual(entry.packageVersions, { kernel: "6.18.2", gnome: "49.5" });
  assert.equal(entry.tag, "stable-20260331", "sibling fields survive");
  assert.equal(slim.stable.title, "Stable", "stream metadata survives");
});

test("buildSlimFrontendStreams does not mutate the source streams", () => {
  const streams = {
    stable: {
      releases: {
        a: {
          packageVersions: { kernel: "6.18.2", allPackages: { bash: "5.3.0" } },
        },
      },
    },
  };
  buildSlimFrontendStreams(streams);
  assert.deepEqual(streams.stable.releases.a.packageVersions.allPackages, {
    bash: "5.3.0",
  });
});

test("buildSlimFrontendStreams handles streams with missing releases or versions", () => {
  const slim = buildSlimFrontendStreams({
    empty: { title: "Empty" },
    partial: { releases: { a: { tag: "a" } } },
  });
  assert.deepEqual(slim.empty.releases, {});
  assert.deepEqual(slim.partial.releases.a, { tag: "a", packageVersions: {} });
});

test("buildSlimFrontendStreams returns an empty object for empty input", () => {
  assert.deepEqual(buildSlimFrontendStreams({}), {});
});

// ---------------------------------------------------------------------------
// Server addon & Freedesktop SDK Podman parsers
// ---------------------------------------------------------------------------

test("parseServerAddonVersions extracts argo-workflows, mcp, and kubestellar pins", () => {
  const script = `
    Manifest("https://github.com/argoproj/argo-workflows/releases/download/v4.1.4/namespace-install.yaml")
    Chart("oci://ghcr.io/containers/charts", "kubernetes-mcp-server", "0.1.0",
      {"image": {"registry": "quay.io", "repository": "containers/kubernetes_mcp_server", "version": "v0.0.67"}})
    Chart("oci://ghcr.io/kubestellar/charts", "kubestellar-console", "0.4.0",
      {"image": {"tag": "v0.4.0"}})
  `;
  assert.deepEqual(parseServerAddonVersions(script), {
    "argo-workflows": "4.1.4",
    mcp: "0.0.67",
    kubestellar: "0.4.0",
  });
  assert.deepEqual(parseServerAddonVersions(""), {});
  assert.deepEqual(parseServerAddonVersions(null), {});
});

test("parseFsdkJunctionSha and parseFsdkPodmanVersion extract pinned versions", () => {
  const fsdkBst = `
sources:
- kind: git_repo
  ref: freedesktop-sdk-26.08.6-122-gf3747f83c180f2b47447afe314bba936aa6fa144
`;
  const podmanBst = `
sources:
- kind: git_repo
  ref: v6.2.1-0-g3471162efb28760529d852706c493c29245def6d
`;
  assert.equal(
    parseFsdkJunctionSha(fsdkBst),
    "f3747f83c180f2b47447afe314bba936aa6fa144",
  );
  assert.equal(parseFsdkJunctionSha("no ref here"), null);
  assert.equal(parseFsdkPodmanVersion(podmanBst), "6.2.1");
  assert.equal(parseFsdkPodmanVersion("no ref here"), null);
});
