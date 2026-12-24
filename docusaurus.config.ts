import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";
import {
  SEARCH_LANGUAGES,
  dropStaticCopy,
  englishOnlyRoutes,
  remarkEnglishOnlyUrls,
  translatedLocales,
} from "./scripts/lib/translated-locales.mjs";

// Translation locales go live once they hold a translated docs page, and carry
// the core docs only; see docs/skills/translations.md. Docusaurus loads this
// config once per locale and sets DOCUSAURUS_CURRENT_LOCALE before each load.
const siteUrl = "https://docs.projectbluefin.io";
const liveLocales = translatedLocales(`${__dirname}/i18n`);
const currentLocale = process.env.DOCUSAURUS_CURRENT_LOCALE;
const isTranslation = Boolean(
  currentLocale && currentLocale !== "en" && currentLocale !== "undefined",
);

// Static images come from the English site in a translated build, which ships
// no copy of static/. English-only navbar links go there too.
const staticAsset = (path: string) =>
  isTranslation ? `${siteUrl}/${path}` : path;

// Rspack's realContentHash pass finds asset hashes by plain substring search,
// so any 8-hex-character run in a bundle that happens to equal another asset's
// hash (the docs embed large hex-heavy data: commit SHAs, digests) is treated
// as a reference: it gets rewritten, or the build panics with "circular hash
// dependency" (#1760). With the pass off, filenames keep Rspack's own content
// hash, which still changes whenever the chunk's modules change.
const noRealContentHash = () => ({
  name: "no-real-content-hash",
  configureWebpack: () => ({ optimization: { realContentHash: false } }),
});

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

const config: Config = {
  title: "Bluefin",
  tagline: "Documentation",
  favicon: staticAsset("img/favicon.svg"),

  url: siteUrl,
  baseUrl: "/",
  trailingSlash: true,

  future: {
    faster: true,
    v4: {
      removeLegacyPostBuildHeadAttribute: true,
      useCssCascadeLayers: true,
    },
  },

  // GitHub pages deployment config.
  organizationName: "projectbluefin",
  projectName: "documentation",

  onBrokenLinks: "throw",
  onBrokenMarkdownLinks: "throw",

  i18n: {
    defaultLocale: "en",
    locales: ["en", ...liveLocales],
    // Pinned rather than inferred: `docusaurus build --locale <l>` (one locale
    // per process, as scripts/build-site.mjs runs them in parallel) otherwise
    // drops the /<l>/ segment and publishes every link against the English
    // root. Same value Docusaurus infers for a multi-locale build.
    localeConfigs: Object.fromEntries(
      liveLocales.map((locale) => [locale, { baseUrl: `/${locale}/` }]),
    ),
  },

  markdown: {
    mermaid: true,
  },

  themes: ["@docusaurus/theme-mermaid"],

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          // Disables the landing page
          routeBasePath: "/",
          exclude: ["skills/**", "SKILL.md", "superpowers/**"],
          editUrl: "https://github.com/projectbluefin/documentation/tree/main",
          // Before the defaults, which turn root images into bundled imports.
          beforeDefaultRemarkPlugins: isTranslation
            ? [
                [
                  remarkEnglishOnlyUrls,
                  { siteUrl, routes: englishOnlyRoutes(__dirname) },
                ],
              ]
            : [],
        },
        pages: isTranslation ? false : undefined,
        blog: isTranslation
          ? false
          : {
              blogTitle: "Bluefin's Blog",
              blogDescription: "Official Blog and Announcements",
              blogSidebarCount: "ALL",
              blogSidebarTitle: "Raptor News",
              editUrl:
                "https://github.com/projectbluefin/documentation/edit/main/",
              authorsMapPath: "authors.yaml",
              truncateMarker: /(?!.*)/,
              feedOptions: {
                type: ["rss", "atom"],
                xslt: true,
                title: "Bluefin Blog",
                description: "Official Blog and Announcements",
              },
            },
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  plugins: [
    noRealContentHash,
    ...(isTranslation ? [dropStaticCopy] : []),
    [
      "@easyops-cn/docusaurus-search-local",
      {
        hashed: true,
        docsRouteBasePath: "/",
        // Main blog is searchable; blogDir also feeds the index hash.
        blogRouteBasePath: "/blog",
        blogDir: "blog",
        // Each locale builds in its own process (scripts/build-site.mjs), so
        // it only needs English (fallback for untranslated pages) plus its own
        // lunr language stemmer.
        language:
          isTranslation && currentLocale && SEARCH_LANGUAGES[currentLocale]
            ? ["en", SEARCH_LANGUAGES[currentLocale]]
            : ["en"],
      },
    ],
    // Legacy URL redirects are English-only; several target the blog.
    ...(isTranslation
      ? []
      : [
          [
            "@docusaurus/plugin-client-redirects",
            {
              redirects: [
                {
                  to: "/",
                  from: "/introduction",
                },
                {
                  to: "/troubleshooting",
                  from: ["/FAQ", "/faq"],
                },
                {
                  to: "/server",
                  from: "/knuckle",
                },
                {
                  to: "/server/boot-and-install",
                  from: "/server/ddi-installer",
                },
                {
                  to: "/server/network-boot",
                  from: "/server/booty-integration",
                },
                {
                  to: "/server/troubleshooting",
                  from: "/server/diskless-troubleshooting",
                },
                {
                  to: "/server/sysexts",
                  from: [
                    "/server/systemd-sysext-extensions",
                    "/server/enabling-extensions",
                  ],
                },
                {
                  to: "/server/sysexts/kubeadm",
                  from: "/server/kubeadm-sysext",
                },
                {
                  to: "/server/sysexts/k0s",
                  from: "/server/k0s-sysext-ops",
                },
                {
                  to: "/server/sysexts/homelab",
                  from: "/server/homelab-profile",
                },
                {
                  to: "/server/sysexts/nvidia",
                  from: "/server/nvidia-sysext",
                },
                {
                  to: "/server/updates",
                  from: "/server/systemd-sysupdate-verification",
                },
                {
                  to: "/server/secure-boot",
                  from: "/server/secure-boot-keys",
                },
                {
                  // People who guess docs.projectbluefin.io/mcp want the MCP
                  // endpoint itself; it shows a setup page to browsers.
                  to: "https://mcp.projectbluefin.io/mcp",
                  from: "/mcp",
                },
                {
                  to: "/command-line",
                  from: "/tips",
                },
                {
                  to: "/contributors",
                  from: "/donations/contributors",
                },
                {
                  to: "/blog/tags/monthly-report",
                  from: ["/reports", "/reports/about-monthly-reports"],
                },
                {
                  // Weekly reports were retired in favor of /changelogs.
                  to: "/changelogs",
                  from: [
                    "/weekly",
                    "/blog/weekly-report-49",
                    "/weekly/weekly-report-49",
                    "/weekly/weekly-report-2026-45",
                    "/weekly/weekly-report-2026-46",
                    "/weekly/weekly-report-2026-47",
                    "/weekly/weekly-report-2026-48",
                    "/weekly/weekly-report-2026-49",
                  ],
                },
                {
                  to: "/blog/nodosaurus-november-2025",
                  from: "/reports/2025/11",
                },
                {
                  to: "/blog/deinonychus-december-2025",
                  from: "/reports/2025/12",
                },
                {
                  to: "/blog/jurassic-january-2026",
                  from: "/reports/2026/01",
                },
                {
                  to: "/blog/fossil-february-2026",
                  from: "/reports/2026/02",
                },
                {
                  to: "/blog/mesozoic-march-2026",
                  from: "/reports/2026/03",
                },
                {
                  to: "/blog/allosaurus-april-2026",
                  from: "/reports/2026/04",
                },
                {
                  to: "/blog/megalosaurus-may-2026",
                  from: "/reports/2026/05",
                },
                {
                  to: "/blog/juravenator-june-2026",
                  from: "/reports/2026/06",
                },
                {
                  to: "/blog/jovial-july-2026",
                  from: "/reports/2026/07",
                },
                {
                  to: "/blog/archaeopteryx-august-2026",
                  from: "/reports/2026/08",
                },
              ],
            },
          ],
        ]),
  ],

  headTags: [
    {
      tagName: "link",
      attributes: {
        rel: "alternate",
        type: "application/rss+xml",
        title: "Bluefin Changelogs (RSS)",
        href: "https://docs.projectbluefin.io/feeds/changelogs.xml",
      },
    },
    {
      tagName: "link",
      attributes: {
        rel: "alternate",
        type: "application/atom+xml",
        title: "Bluefin Changelogs (Atom)",
        href: "https://docs.projectbluefin.io/feeds/changelogs-atom.xml",
      },
    },
    {
      tagName: "meta",
      attributes: {
        "http-equiv": "Content-Security-Policy",
        content: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: https:",
          "font-src 'self' data:",
          "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://giscus.app https://formulae.brew.sh https://projectbluefin.github.io https://hosted-projectbluefin-knuckle-gjvq.hive.hivecommons.dev https://hive.kubestellar.io https://countme.projectbluefin.io",
          "frame-src https://giscus.app https://www.youtube.com https://youtube.com https://insights.linuxfoundation.org",
        ].join("; "),
      },
    },
  ],

  themeConfig: {
    announcementBar: {
      id: "welcome_all_new_bluefin_dec_2026",
      content:
        'Check out the <a href="/blog/welcome-to-the-all-new-bluefin">latest news</a> on the future of Bluefin!',
      backgroundColor: "#2c4075",
      textColor: "#ffffff",
      isCloseable: true,
    },
    metadata: [
      {
        name: "keywords",
        content:
          "documentation, bluefin, universalblue, linux, gnome, podman, docker, cloudnative",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],

    // Monthly cache key: the CDN gives static images a one-year browser TTL.
    image: staticAsset(
      `img/meta.png?v=${new Date().toISOString().slice(0, 7)}`,
    ),
    navbar: {
      title: "",
      logo: {
        alt: "Bluefin",
        src: staticAsset("img/bluefin-wordmark-light.svg"),
        srcDark: staticAsset("img/bluefin-wordmark-dark.svg"),
        href: "https://projectbluefin.io",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "baseSidebar",
          position: "left",
          label: "Documentation",
        },
        {
          ...(isTranslation ? { href: `${siteUrl}/blog/` } : { to: "/blog/" }),
          label: "Blog",
          position: "right",
        },
        {
          href: "https://docs.projectbluefin.io/reports",
          label: "Reports",
          position: "right",
        },
        {
          ...(isTranslation
            ? { href: `${siteUrl}/changelogs/` }
            : { to: "/changelogs/" }),
          label: "Changelogs",
          position: "right",
        },
        {
          ...(isTranslation
            ? { href: `${siteUrl}/leaderboards/` }
            : { to: "/leaderboards/" }),
          label: "Leaderboards",
          position: "right",
        },
        {
          href: "https://hosted-projectbluefin-knuckle-gjvq.hive.hivecommons.dev",
          label: "Hive",
          position: "right",
        },
        {
          href: "https://github.com/projectbluefin/discussions/discussions",
          label: "Discussions",
          position: "right",
        },
        {
          to: "/analytics",
          label: "Analytics",
          position: "right",
        },
        {
          href: "https://store.projectbluefin.io",
          label: "Store",
          position: "right",
        },
        ...(liveLocales.length > 0
          ? [{ type: "localeDropdown" as const, position: "right" as const }]
          : []),
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Universal Blue",
          items: [
            {
              label: "Aurora",
              href: "https://getaurora.dev",
            },
            {
              label: "Bazzite",
              href: "https://bazzite.gg/",
            },
            {
              label: "Universal Blue",
              href: "https://universal-blue.org",
            },
          ],
        },
        {
          title: "Community",
          items: [
            {
              label: "Blog and Announcements",
              href: "https://blog.projectbluefin.io/",
            },
            {
              label: "Discussions",
              href: "https://github.com/projectbluefin/discussions/discussions",
            },
            {
              label: "Discord",
              href: "https://discord.gg/XUC8cANVHy",
            },
            {
              label: "Feedback",
              href: "https://feedback.projectbluefin.io/",
            },
            {
              label: "Changelogs",
              href: "https://changelogs.projectbluefin.io",
            },
          ],
        },
        {
          title: "RSS Feeds",
          items: [
            {
              label: "Blog and Announcements Feed",
              href: "https://docs.projectbluefin.io/blog/atom.xml",
            },
            {
              label: "Changelog Feed",
              href: "https://docs.projectbluefin.io/feeds/changelogs.xml",
            },
            {
              label: "Discussions Feed",
              href: "https://github.com/projectbluefin/discussions/discussions.atom",
            },
          ],
        },
        {
          title: "Contribute",
          items: [
            {
              label: "Open Issues",
              href: "https://issues.projectbluefin.io",
            },
            {
              label: "Contributor's Guide",
              href: "https://contribute.projectbluefin.io",
            },
          ],
        },
        {
          title: "Media & Lore",
          items: [
            {
              label: "Dinosaurs",
              to: "/dinosaurs",
            },
            {
              label: "Artwork",
              to: "/artwork",
            },
            {
              label: "Music",
              to: "/music",
            },
            {
              label: "Press Kit",
              to: "/press-kit",
            },
          ],
        },
        {
          title: "GitHub",
          items: [
            {
              label: "Main Bluefin Repository",
              href: "https://github.com/projectbluefin",
            },
            {
              label: "Bluefin",
              href: "https://github.com/projectbluefin/dakota",
            },
            {
              label: "Documentation",
              href: "https://github.com/projectbluefin/documentation",
            },
            {
              label: "Website",
              href: "https://github.com/projectbluefin/website",
            },
            {
              label: "Report Issue",
              href: "https://github.com/projectbluefin/bluefin/issues/new/choose",
            },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} Project Bluefin and Universal Blue`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
    },
    colorMode: {
      respectPrefersColorScheme: true,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
