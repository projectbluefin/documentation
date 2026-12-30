/**
 * BST SPDX extraction — Dakota / BuildStream images.
 *
 * BuildStream SBOMs use `bst-element` externalRefs instead of pkg:rpm/ PURLs.
 * Packages represent BST elements, not RPM packages.
 */

"use strict";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Check whether a version string looks like a semantic version
 * (starts with digits.digits, not a bare git SHA or empty).
 * Used to filter BST SPDX packages: many packages have SHA or empty versionInfo.
 *
 * Examples that pass:  "50.0", "6.19.11", "26.0.5", "1.6.1", "5.8.2"
 * Examples that fail:  "c9372e733d75cf...", "", undefined, "abc123"
 */
function isSemverLike(version) {
  if (!version || typeof version !== "string") return false;
  if (version.length > 40) return false; // likely a full git SHA
  return /^\d+\.\d+/.test(version);
}

// ---------------------------------------------------------------------------
// BST package mapping
// ---------------------------------------------------------------------------

/**
 * Maps a BST package name + BST element path suffix to a PackageVersions field.
 * The suffix match uses endsWith() so it works across both freedesktop-sdk.bst:
 * and gnome-build-meta.bst: junction prefixes.
 *
 * Order matters: the first matching entry wins.
 */
const BST_PACKAGE_MAP = [
  {
    name: "gnome-shell",
    bstSuffixes: ["core/gnome-shell.bst"],
    field: "gnome",
  },
  // core/linux-fdsdk.bst and core/linux-ogc.bst are Dakota's running kernels; components/linux.bst is upstream.
  {
    name: "linux",
    bstSuffixes: [
      "core/linux-fdsdk.bst",
      "core/linux-ogc.bst",
      "components/linux.bst",
    ],
    field: "kernel",
  },
  {
    name: "mesa",
    bstSuffixes: ["extensions/mesa/mesa.bst", "extensions/mesa/mesa-extra.bst"],
    field: "mesa",
  },
  {
    name: "pipewire",
    bstSuffixes: [
      "components/_private/pipewire-base.bst",
      "components/pipewire-base.bst",
    ],
    field: "pipewire",
  },
  { name: "podman", bstSuffixes: ["components/podman.bst"], field: "podman" },
  {
    name: "flatpak",
    bstSuffixes: ["components/flatpak.bst"],
    field: "flatpak",
  },
  { name: "bootc", bstSuffixes: ["gnomeos-deps/bootc.bst"], field: "bootc" },
  {
    name: "systemd",
    bstSuffixes: ["core-deps/systemd-base.bst"],
    field: "systemd",
  },
  // Dakota nvidia variant: upstream tarball is named NVIDIA-Linux-x86
  {
    name: "NVIDIA-Linux-x86",
    bstSuffixes: ["bluefin-nvidia/nvidia-drivers.bst"],
    field: "nvidia",
  },
];

/**
 * Maps SPDXID regex patterns to a PackageVersions field.
 * Used for BuildStream collect_manifest SBOMs (like Bluefin Server) that lack
 * externalRefs[referenceType="bst-element"] and encode element paths into SPDXIDs.
 */
const SERVER_SPDXID_MAP = [
  {
    field: "kernel",
    pattern: /^SPDXRef-freedesktop-sdk-components-linux-0$/,
  },
  {
    field: "systemd",
    pattern: /^SPDXRef-freedesktop-sdk-components-.*systemd-base-0$/,
  },
  {
    field: "nvidia",
    pattern: /^SPDXRef-bluefin-server-nvidia-nvidia-open-\d+-0$/,
  },
  {
    field: "zfs",
    pattern: /^SPDXRef-bluefin-server-zfs-openzfs-0$/,
  },
  {
    field: "k0s",
    pattern: /^SPDXRef-bluefin-server-k0s-k0s-bin-0$/,
  },
  {
    field: "kubeadm",
    pattern: /^SPDXRef-bluefin-server-kubeadm-kubeadm-bin-1$/,
  },
  {
    field: "containerToolkit",
    pattern: /^SPDXRef-bluefin-server-nvidia-nvidia-container-toolkit-0$/,
  },
];

// Server boots its own LTS kernel by default and also ships the freedesktop-sdk
// kernel as the opt-in mainline one, so the SBOM lists both. Releases from
// before the LTS kernel list only the freedesktop-sdk entry.
const SERVER_DEFAULT_KERNEL_RE = /^SPDXRef-bluefin-server-kernel-linux-lts-0$/;

// Matches every *-sysext-0 element (which carry content hashes, not semver).
const SERVER_SYSEXT_PRESENCE_RE =
  /^SPDXRef-bluefin-server-(?:oci|runtimes)-([a-z0-9-]+)-sysext-0$/;

const SERVER_NVIDIA_OPEN_RE =
  /^SPDXRef-bluefin-server-nvidia-(nvidia-open-\d+)-0$/;

const SERVER_SYSEXT_VERSION_MAP = [
  {
    id: "kubeadm",
    pattern: /^SPDXRef-bluefin-server-kubeadm-kubeadm-bin-1$/,
  },
  {
    id: "k0s",
    pattern: /^SPDXRef-bluefin-server-k0s-k0s-bin-0$/,
  },
  {
    id: "zfs",
    pattern: /^SPDXRef-bluefin-server-zfs-openzfs-0$/,
  },
  {
    id: "nvidia-container-toolkit",
    pattern: /^SPDXRef-bluefin-server-nvidia-nvidia-container-toolkit-0$/,
  },
  {
    id: "docker",
    pattern: /^SPDXRef-bluefin-server-runtimes-docker-bin-0$/,
  },
  {
    id: "tailscale",
    pattern: /^SPDXRef-bluefin-server-runtimes-tailscale-bin-0$/,
  },
  {
    id: "netbird",
    pattern: /^SPDXRef-bluefin-server-runtimes-netbird-bin-0$/,
  },
  {
    id: "nspawn-org",
    pattern: /^SPDXRef-bluefin-server-runtimes-nspawn-org-bin-0$/,
  },
  {
    id: "podman",
    pattern: /^SPDXRef-freedesktop-sdk-components-podman-0$/,
  },
];

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

/**
 * Extract package versions from a BuildStream SPDX (BST SPDX) object.
 *
 * BST SPDX differences from RPM SPDX:
 *  - externalRefs use referenceType="bst-element" instead of pkg:rpm/ PURLs
 *  - Multiple SPDX packages may share the same name (one per BST element that
 *    produces that component, plus Rust crates with identical names)
 *  - Disambiguation uses the bst-element referenceLocator path suffix
 *  - No fedora-release package: fedora stays null (GNOME OS base, not Fedora)
 *  - No epoch prefixes to strip
 *
 * @param {object} sbom  Parsed SPDX JSON object
 * @returns {object}     PackageVersions with the same shape as RPM extraction
 */
function extractBstPackageVersions(sbom) {
  const pkgs = sbom.packages || [];

  const result = {
    kernel: null,
    gnome: null,
    mesa: null,
    podman: null,
    systemd: null,
    bootc: null,
    fedora: null, // always null — Dakota/Server are non-Fedora bases
    pipewire: null,
    flatpak: null,
    nvidia: null,
    zfs: null,
    k0s: null,
    kubeadm: null,
    containerToolkit: null,
    sysexts: /** @type {Record<string, string | null>} */ ({}),
    /** Flat name→version map for all BST components with semver versions. */
    allPackages: /** @type {Record<string, string>} */ ({}),
  };

  let serverDefaultKernel = null;
  for (const pkg of pkgs) {
    const spdxId = pkg?.SPDXID || "";
    const presenceMatch = spdxId.match(SERVER_SYSEXT_PRESENCE_RE);
    if (presenceMatch && !(presenceMatch[1] in result.sysexts)) {
      result.sysexts[presenceMatch[1]] = null;
    }

    const name = pkg?.name;
    const ver = pkg?.versionInfo;
    if (!name || !isSemverLike(ver)) continue;

    const bstRefs = (pkg?.externalRefs || []).filter(
      (r) => r?.referenceType === "bst-element",
    );
    const isServerSpdx = spdxId.startsWith("SPDXRef-");

    if (bstRefs.length === 0 && !isServerSpdx) continue;

    // Populate allPackages for every BST component with a semver version.
    // Use the first semver version found per name (later entries may be aliases).
    if (!result.allPackages[name]) {
      result.allPackages[name] = ver;
    }

    // Map to named version fields using BST element path suffix when externalRefs present.
    if (bstRefs.length > 0) {
      for (const { name: mapName, bstSuffixes, field } of BST_PACKAGE_MAP) {
        if (name !== mapName) continue;
        if (result[field]) continue; // already populated
        const matchingRef = bstRefs.find((r) =>
          bstSuffixes.some((suffix) => r?.referenceLocator?.endsWith(suffix)),
        );
        if (matchingRef) {
          result[field] = ver;
        }
      }
    }

    // Map to named version fields using SPDXID pattern when externalRefs absent.
    if (isServerSpdx) {
      if (SERVER_DEFAULT_KERNEL_RE.test(spdxId)) serverDefaultKernel = ver;
      for (const { pattern, field } of SERVER_SPDXID_MAP) {
        if (result[field]) continue;
        if (pattern.test(spdxId)) {
          result[field] = ver;
        }
      }
      const nvidiaMatch = spdxId.match(SERVER_NVIDIA_OPEN_RE);
      if (nvidiaMatch && !result.sysexts[nvidiaMatch[1]]) {
        result.sysexts[nvidiaMatch[1]] = ver;
      }
      for (const { id, pattern } of SERVER_SYSEXT_VERSION_MAP) {
        if (result.sysexts[id]) continue;
        if (pattern.test(spdxId)) {
          result.sysexts[id] = ver;
        }
      }
    }
  }
  if (serverDefaultKernel) result.kernel = serverDefaultKernel;
  const sortedSysexts = /** @type {Record<string, string | null>} */ ({});
  for (const key of Object.keys(result.sysexts).sort()) {
    sortedSysexts[key] = result.sysexts[key];
  }
  result.sysexts = sortedSysexts;

  const populated = Object.keys(result.allPackages).length;
  console.log(
    `    extractPackageVersions: BST SPDX format (${sbom.spdxVersion}), ` +
      `${populated} BST components with semver versions. ` +
      `gnome=${result.gnome} kernel=${result.kernel} mesa=${result.mesa}`,
  );

  return result;
}

/**
 * Parse pinned upstream versions for Bluefin Server homelab add-on sysexts
 * from scripts/render-homelab-manifests.py at a release tag.
 */
function parseServerAddonVersions(scriptText) {
  if (typeof scriptText !== "string" || !scriptText) return {};
  const versions = {};
  const argo = scriptText.match(
    /argoproj\/argo-workflows\/releases\/download\/v?(\d+\.\d+[^/"']*)/,
  );
  if (argo) versions["argo-workflows"] = argo[1];
  const mcp = scriptText.match(
    /"repository"\s*:\s*"containers\/kubernetes_mcp_server"[^}]*"version"\s*:\s*"v?(\d+\.\d+[^"]*)"/,
  );
  if (mcp) versions.mcp = mcp[1];
  const kubestellar = scriptText.match(
    /Chart\([^)]*"kubestellar-console"\s*,\s*"v?(\d+\.\d+[^"]*)"/,
  );
  if (kubestellar) versions.kubestellar = kubestellar[1];
  return versions;
}

/**
 * Extract the pinned Freedesktop SDK commit SHA from elements/freedesktop-sdk.bst.
 */
function parseFsdkJunctionSha(bstText) {
  if (typeof bstText !== "string" || !bstText) return null;
  const match = bstText.match(/^\s*ref:\s*[^\s]+-g([a-f0-9]{40})\s*$/m);
  return match ? match[1] : null;
}

/**
 * Extract the pinned Podman version from Freedesktop SDK's elements/components/podman.bst.
 */
function parseFsdkPodmanVersion(bstText) {
  if (typeof bstText !== "string" || !bstText) return null;
  const match = bstText.match(/^\s*ref:\s*v?(\d+\.\d+[^-\s]*)-/m);
  return match ? match[1] : null;
}

module.exports = {
  isSemverLike,
  BST_PACKAGE_MAP,
  SERVER_SPDXID_MAP,
  SERVER_SYSEXT_PRESENCE_RE,
  SERVER_SYSEXT_VERSION_MAP,
  extractBstPackageVersions,
  parseServerAddonVersions,
  parseFsdkJunctionSha,
  parseFsdkPodmanVersion,
};
