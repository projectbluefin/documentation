/**
 * Satori card template matching the OsReleaseCard on docs.projectbluefin.io/changelogs.
 * Returns a plain element tree (no JSX needed — Satori accepts plain objects).
 */

export const W = 800;
export const H = 300;

const THEMES = {
  light: {
    bg: "#ffffff",
    border: "#e5e7eb",
    text: "#374151",
    textMuted: "#6b7280",
    textStrong: "#111827",
    primaryStable: "#2f74b5",
    primaryDakota: "#7c3aed",
    chipBg: "#f3f4f6",
    chipBorder: "#e5e7eb",
    chipLabel: "#4b5563",
    chipValue: "#111827",
    tagColor: "#6b7280",
    baseBg: "#f3f4f6",
    baseBorder: "#e5e7eb",
    baseText: "#6b7280",
    dxLabelColor: "#9ca3af",
    footerText: "#9ca3af",
    footerBorder: "#e5e7eb",
  },
  dark: {
    bg: "#1e2235",
    border: "#374151",
    text: "#d1d5db",
    textMuted: "#9ca3af",
    textStrong: "#f1f5f9",
    primaryStable: "#5b9bd5",
    primaryDakota: "#a78bfa",
    chipBg: "#2d3348",
    chipBorder: "#4b5563",
    chipLabel: "#9ca3af",
    chipValue: "#f1f5f9",
    tagColor: "#9ca3af",
    baseBg: "#2d3348",
    baseBorder: "#4b5563",
    baseText: "#9ca3af",
    dxLabelColor: "#6b7280",
    footerText: "#6b7280",
    footerBorder: "#374151",
  },
};

// Card titles follow the image family names on docs/images.md. Dakota is the
// flagship and is titled plain "Bluefin", like the pinned card on /changelogs.
const TITLES = {
  dakota: "Bluefin",
  stable: "Bluefin Classic",
  lts: "Bluefin LTS",
};

function primary(stream, colors) {
  if (stream === "dakota") return colors.primaryDakota;
  return colors.primaryStable;
}

function h(type, props, ...children) {
  const flat = children.flat(Infinity).filter(Boolean);
  return {
    type,
    props: {
      ...props,
      children:
        flat.length === 0 ? undefined : flat.length === 1 ? flat[0] : flat,
    },
  };
}

function versionChip(name, version, colors, prevVersion) {
  const changed = Boolean(prevVersion);
  return h(
    "div",
    {
      style: {
        display: "flex",
        alignItems: "center",
        gap: "5px",
        background: changed ? "rgba(234,179,8,0.10)" : colors.chipBg,
        border: `1px solid ${changed ? "rgba(234,179,8,0.40)" : colors.chipBorder}`,
        borderRadius: "6px",
        padding: "3px 9px",
        fontSize: "13px",
      },
    },
    h(
      "span",
      { style: { fontWeight: 700, color: colors.chipLabel, fontSize: "12px" } },
      name,
    ),
    h(
      "span",
      {
        style: {
          color: colors.chipValue,
          fontFamily: "Inter",
          fontSize: "12px",
        },
      },
      version,
    ),
    changed
      ? h(
          "span",
          {
            style: {
              color: "#d97706",
              fontSize: "10px",
              fontWeight: 700,
              lineHeight: "1",
            },
          },
          "↑",
        )
      : null,
  );
}

/**
 * @param {object} release  – ParsedOsRelease-shaped object
 * @param {string} stream   – "stable" | "dakota" | "lts"
 * @param {number} dateMs   – epoch ms (0 = no date)
 * @param {"light"|"dark"} theme
 * @param {string} mascotDataUri – PNG as data URI
 * @param {string} [titleOverride] – release-specific title
 * @param {string[]} [headerPackageNames] – package names to display as header chips
 * @returns Satori element tree
 */
export function renderCard(
  release,
  stream,
  dateMs,
  theme,
  mascotDataUri,
  titleOverride,
  headerPackageNames,
) {
  const colors = THEMES[theme];
  const accentColor = primary(stream, colors);

  const title = titleOverride || TITLES[stream] || "Bluefin";

  const dateStr =
    dateMs > 0
      ? new Date(dateMs).toLocaleDateString("en-US", {
          year: "numeric",
          month: "long",
          day: "numeric",
          timeZone: "UTC",
        })
      : null;

  // Which packages to show as header chips (matching HEADER_CHIP_NAMES in OsReleaseCard)
  const HEADER_NAMES = [
    "Kernel",
    "Gnome",
    "Mesa",
    "Podman",
    "Nvidia",
    "bootc",
    "systemd",
    "pipewire",
    "flatpak",
    "composefs",
    "coreutils",
    "nspawn",
    "tailscale",
    "sudo-rs",
    "uutils-coreutils",
  ];

  const CHIP_ALIASES = {
    gnome: ["gnome shell"],
    composefs: ["composefs-ctl", "composefs-boot", "composefs-fuse"],
  };
  const chipMatches = (candidate, target) => {
    const lower = candidate.toLowerCase();
    const targetLower = target.toLowerCase();
    return (
      lower === targetLower ||
      (CHIP_ALIASES[targetLower]?.includes(lower) ?? false)
    );
  };

  const headerChips = (headerPackageNames ?? HEADER_NAMES).flatMap((name) => {
    const pkg = (release.majorPackages ?? []).find((p) =>
      chipMatches(p.name, name),
    );
    if (pkg) {
      const label =
        pkg.name.toLowerCase() === name.toLowerCase() ? pkg.name : name;
      return [
        { name: label, version: pkg.version, prevVersion: pkg.prevVersion },
      ];
    }
    const diff = (release.fullDiff ?? []).find((d) =>
      chipMatches(d.name, name),
    );
    if (diff && diff.newVersion) {
      return [
        {
          name,
          version: diff.newVersion,
          prevVersion: diff.prevVersion,
        },
      ];
    }
    return [];
  });

  const dxChips = (release.dxPackages ?? []).slice(0, 6);

  return h(
    "div",
    {
      style: {
        display: "flex",
        flexDirection: "column",
        width: `${W}px`,
        height: `${H}px`,
        background: colors.bg,
        border: `1px solid ${colors.border}`,
        borderLeft: `3px solid ${accentColor}`,
        borderRadius: "12px",
        overflow: "hidden",
        fontFamily: "Inter",
        position: "relative",
      },
    },

    // Mascot (top-right)
    mascotDataUri
      ? h("img", {
          src: mascotDataUri,
          width: 120,
          height: 120,
          style: {
            position: "absolute",
            right: "14px",
            top: "12px",
            width: "120px",
            height: "120px",
            objectFit: "contain",
            objectPosition: "right top",
            opacity: "0.9",
          },
        })
      : null,

    // Content
    h(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          flex: "1",
          padding: "18px 22px 14px 26px",
          gap: "0",
        },
      },

      // ── Title
      h(
        "div",
        {
          style: {
            fontSize: "24px",
            fontWeight: 700,
            color: accentColor,
            lineHeight: "1.2",
            marginBottom: "5px",
            paddingRight: "135px",
          },
        },
        title,
      ),

      // ── Meta row: tag + date + Fedora chip
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: "10px",
            marginBottom: "12px",
            paddingRight: "135px",
          },
        },
        h(
          "span",
          {
            style: {
              fontFamily: "Inter",
              fontSize: "13px",
              color: colors.tagColor,
            },
          },
          release.tag,
        ),
        dateStr
          ? h(
              "span",
              {
                style: { fontSize: "12px", color: colors.textMuted },
              },
              dateStr,
            )
          : null,
        release.fedoraVersion
          ? h(
              "span",
              {
                style: {
                  fontSize: "11px",
                  color: colors.baseText,
                  background: colors.baseBg,
                  border: `1px solid ${colors.baseBorder}`,
                  borderRadius: "4px",
                  padding: "1px 7px",
                },
              },
              `Fedora ${release.fedoraVersion}`,
            )
          : null,
      ),

      // ── Header chips
      headerChips.length > 0
        ? h(
            "div",
            {
              style: {
                display: "flex",
                flexDirection: "row",
                flexWrap: "wrap",
                gap: "6px",
                marginBottom: dxChips.length > 0 ? "8px" : "0",
                paddingRight: "135px",
              },
            },
            ...headerChips.map((p) =>
              versionChip(p.name, p.version, colors, p.prevVersion),
            ),
          )
        : null,

      // ── DX row
      dxChips.length > 0
        ? h(
            "div",
            {
              style: {
                display: "flex",
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "6px",
                paddingRight: "135px",
              },
            },
            h(
              "span",
              {
                style: {
                  fontSize: "10px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: colors.dxLabelColor,
                  flexShrink: 0,
                },
              },
              "DX",
            ),
            ...dxChips.map((p) =>
              versionChip(p.name, p.version, colors, p.prevVersion),
            ),
          )
        : null,

      // ── Package changes + commits summary
      (() => {
        const { diffStats, commitCount } = release;
        const hasDiff =
          diffStats &&
          (diffStats.changed > 0 ||
            diffStats.added > 0 ||
            diffStats.removed > 0);
        const hasCommits = commitCount > 0;
        if (!hasDiff && !hasCommits) return null;

        const diffParts = [];
        if (diffStats?.changed > 0)
          diffParts.push(`${diffStats.changed} updated`);
        if (diffStats?.added > 0) diffParts.push(`${diffStats.added} added`);
        if (diffStats?.removed > 0)
          diffParts.push(`${diffStats.removed} removed`);

        return h(
          "div",
          {
            style: {
              display: "flex",
              flexDirection: "row",
              gap: "14px",
              marginBottom: "6px",
            },
          },
          hasDiff
            ? h(
                "span",
                {
                  style: { fontSize: "11px", color: colors.textMuted },
                },
                `Package changes — ${diffParts.join(" · ")}`,
              )
            : null,
          hasCommits
            ? h(
                "span",
                {
                  style: { fontSize: "11px", color: colors.textMuted },
                },
                `Commits (${commitCount})`,
              )
            : null,
        );
      })(),

      // ── Footer
      h(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "row",
            justifyContent: "flex-end",
            marginTop: "auto",
            paddingTop: "10px",
            borderTop: `1px solid ${colors.footerBorder}`,
          },
        },
        h(
          "span",
          {
            style: { fontSize: "12px", color: colors.footerText },
          },
          "docs.projectbluefin.io/changelogs",
        ),
      ),
    ),
  );
}
