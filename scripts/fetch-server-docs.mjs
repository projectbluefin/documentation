import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import {
  httpError,
  isSafeUrl,
  sanitizeHtmlFragment,
  warnFetchFailure,
} from "./fetch-readmes.mjs";

const SERVER_REPO = "projectbluefin/server";
const SERVER_REF = "main";
const DOCS_OUT_ROOT = fileURLToPath(new URL("../docs/server", import.meta.url));

export const SERVER_DOCS = [
  {
    src: "boot-and-install.md",
    title: "Boot and Install",
    slug: "/server/boot-and-install",
    description:
      "Architecture, diskless boot, install-to-disk, and base-OS storage clients.",
  },
  {
    src: "usb-installer.md",
    title: "Offline USB Installer",
    slug: "/server/usb-installer",
    description:
      "Write the USB installer, pick a profile, and run interactive or unattended installs.",
  },
  {
    src: "network-boot.md",
    title: "Network Boot",
    slug: "/server/network-boot",
    description:
      "Serve Bluefin Server releases and per-node Ignition configs with Booty.",
  },
  {
    src: "provisioning.md",
    title: "Provisioning and Node Access",
    slug: "/server/provisioning",
    description:
      "Ignition, SSH access, hostnames, mDNS, and TPM2 credential sealing.",
  },
  {
    src: "updates.md",
    title: "Updates and Verification",
    slug: "/server/updates",
    description:
      "A/B systemd-sysupdate, release channels, rollback, reboot coordination, and signature verification.",
  },
  {
    src: "switching-kernels.md",
    title: "Switching Kernels",
    slug: "/server/switching-kernels",
    description:
      "Switch between the default Linux LTS kernel and the opt-in mainline kernel on installed and diskless nodes.",
  },
  {
    src: "secure-boot.md",
    title: "Secure Boot",
    slug: "/server/secure-boot",
    description:
      "Key inventory, enrollment, shim status, and key rotation for Bluefin Server.",
  },
  {
    src: "system-containers.md",
    title: "System Containers and Homebrew",
    slug: "/server/system-containers",
    description:
      "Manage systemd-nspawn containers with machinectl and inspect base-image Homebrew.",
  },
  {
    src: "troubleshooting.md",
    title: "Troubleshooting",
    slug: "/server/troubleshooting",
    description:
      "Minimum RAM for diskless boot, failure symptoms, log capture, and recovery.",
  },
  {
    src: "sysexts/index.md",
    title: "System Extensions",
    slug: "/server/sysexts",
    description:
      "Overview, full 14-extension matrix, and management commands for Bluefin Server sysexts.",
  },
  {
    src: "sysexts/zfs.md",
    title: "OpenZFS",
    slug: "/server/sysexts/zfs",
    description:
      "Enable, load, and operate OpenZFS kernel modules and pools on Bluefin Server.",
  },
  {
    src: "sysexts/nvidia.md",
    title: "NVIDIA",
    slug: "/server/sysexts/nvidia",
    description:
      "Enable NVIDIA open kernel modules and the independent Container Toolkit (CDI) sysext.",
  },
  {
    src: "sysexts/kubeadm.md",
    title: "kubeadm",
    slug: "/server/sysexts/kubeadm",
    description:
      "Run Bluefin Server as a kubeadm worker or single-node control plane.",
  },
  {
    src: "sysexts/k0s.md",
    title: "k0s",
    slug: "/server/sysexts/k0s",
    description:
      "Install, update, and operate the independent k0s Kubernetes sysext.",
  },
  {
    src: "sysexts/homelab.md",
    title: "Homelab",
    slug: "/server/sysexts/homelab",
    description:
      "Homelab Ignition templates, mDNS cluster join, Argo Workflows, MCP, and KubeStellar.",
  },
  {
    src: "sysexts/containers.md",
    title: "Containers",
    slug: "/server/sysexts/containers",
    description:
      "Rootless Podman, rootless Docker, and nspawn.org CLI system extensions.",
  },
  {
    src: "sysexts/vpn.md",
    title: "VPN",
    slug: "/server/sysexts/vpn",
    description:
      "Enable and configure Tailscale and NetBird system extensions.",
  },
];

const SRC_TO_SLUG = new Map(
  SERVER_DOCS.map((entry) => [entry.src, entry.slug]),
);

function buildFrontmatter(entry) {
  const editUrl = `https://github.com/${SERVER_REPO}/edit/${SERVER_REF}/docs/${entry.src}`;
  return [
    "---",
    "mdx:",
    "  format: md",
    `title: ${JSON.stringify(entry.title)}`,
    `slug: ${entry.slug}`,
    `description: ${JSON.stringify(entry.description)}`,
    `custom_edit_url: ${editUrl}`,
    "---",
    "",
  ].join("\n");
}

function resolveDocLink(rawUrl, src) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(rawUrl)) return rawUrl;
  const [pathPart, hashPart] = rawUrl.split("#", 2);
  if (!pathPart) return rawUrl;

  const baseDir = posix.dirname(`docs/${src}`);
  const resolved = pathPart.startsWith("/")
    ? posix.normalize(pathPart.slice(1))
    : posix.normalize(posix.join(baseDir, pathPart));

  if (resolved.startsWith("docs/")) {
    const rel = resolved.slice("docs/".length);
    const slug = SRC_TO_SLUG.get(rel);
    if (slug) {
      return hashPart ? `${slug}/#${hashPart}` : `${slug}/`;
    }
  }

  const upstream = `https://github.com/${SERVER_REPO}/blob/${SERVER_REF}/${resolved}`;
  return hashPart ? `${upstream}#${hashPart}` : upstream;
}

export async function prepareServerDoc(markdown, entry) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkStringify);
  const tree = processor.parse(markdown);

  const walk = (node, visit) => {
    visit(node);
    node.children?.forEach((child) => walk(child, visit));
  };

  walk(tree, (node) => {
    if (node.url) {
      node.url = isSafeUrl(node.url)
        ? resolveDocLink(node.url, entry.src)
        : "#";
    }
    if (node.type === "html") {
      node.value = sanitizeHtmlFragment(node.value);
    }
  });

  walk(tree, (node) => {
    if (node.children) {
      node.children = node.children.filter(
        (child) => child.type !== "html" || child.value.trim(),
      );
    }
  });

  return `${buildFrontmatter(entry)}\n${processor.stringify(tree)}`;
}

export async function fetchServerDoc(
  entry,
  {
    fetchImpl = fetch,
    localDir = process.env.SERVER_DOCS_DIR || "",
    outRoot = DOCS_OUT_ROOT,
  } = {},
) {
  const output = join(outRoot, entry.src);
  try {
    let markdown;
    if (localDir) {
      markdown = await readFile(join(localDir, entry.src), "utf8");
    } else {
      const url = `https://raw.githubusercontent.com/${SERVER_REPO}/${SERVER_REF}/docs/${entry.src}`;
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw httpError(response.status);
      markdown = await response.text();
    }
    if (!markdown.trim()) throw new Error("empty document");
    const content = await prepareServerDoc(markdown, entry);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, content);
    console.log(
      `Server doc refreshed: ${entry.src} (${localDir ? "local" : `${SERVER_REPO}@${SERVER_REF}`})`,
    );
  } catch (error) {
    warnFetchFailure(error, {
      repo: SERVER_REPO,
      path: `docs/${entry.src}`,
      message: `Server doc unavailable: ${entry.src}: ${error.message}; preserving the existing seed`,
    });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await Promise.all(SERVER_DOCS.map((entry) => fetchServerDoc(entry)));
}
