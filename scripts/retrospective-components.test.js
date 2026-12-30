const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadTsxModule } = require("./lib/load-tsx");

const repoRoot = path.join(__dirname, "..");

function stubFactory(id) {
  if (id.endsWith(".css")) {
    return new Proxy(
      {},
      {
        get: (_target, key) =>
          key === "__esModule"
            ? true
            : typeof key === "string"
              ? key
              : undefined,
      },
    );
  }
  if (id === "@docusaurus/Link") {
    return {
      __esModule: true,
      default: ({ to, href, children, ...rest }) =>
        React.createElement("a", { href: to ?? href, ...rest }, children),
    };
  }
  if (id === "@theme/Heading") {
    return {
      __esModule: true,
      default: ({ as = "h2", children, ...rest }) =>
        React.createElement(as, rest, children),
    };
  }
  if (id.includes("EChart")) {
    return {
      __esModule: true,
      default: ({ title, summary, points, minPoints = 2 }) =>
        React.createElement(
          "figure",
          { "data-chart": title, "data-points": points },
          React.createElement("figcaption", null, `${title}: ${summary}`),
          points < minPoints
            ? React.createElement("div", null, "accumulating data")
            : React.createElement("div", { role: "img", "aria-label": title }),
        ),
    };
  }
  if (id.includes("Unavailable")) {
    return {
      __esModule: true,
      default: ({ what, reason }) =>
        React.createElement(
          "div",
          { "data-unavailable": what },
          `${what} unavailable: ${reason}`,
        ),
    };
  }
  return undefined;
}

const { default: AnnualRetrospective } = loadTsxModule(
  path.join(repoRoot, "src/components/retrospective/AnnualRetrospective.tsx"),
  stubFactory,
);

const snapshot2026 = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, "scripts/data/annual-report-2026.json"),
    "utf8",
  ),
);

test("AnnualRetrospective renders deterministically with all 12 dinosaur months", () => {
  const htmlA = renderToStaticMarkup(
    React.createElement(AnnualRetrospective, { snapshot: snapshot2026 }),
  );
  const htmlB = renderToStaticMarkup(
    React.createElement(AnnualRetrospective, { snapshot: snapshot2026 }),
  );
  assert.equal(htmlA, htmlB);

  for (const month of snapshot2026.months) {
    assert.ok(
      htmlA.includes(month.dinosaurTitle),
      `missing dinosaur month title: ${month.dinosaurTitle}`,
    );
  }
  assert.ok(htmlA.includes("Year in Review"));
  assert.ok(htmlA.includes("Active Bluefin systems"));
  if (typeof snapshot2026.headline.combinedBluefinSystems === "number") {
    assert.ok(
      htmlA.includes(
        snapshot2026.headline.combinedBluefinSystems.toLocaleString("en-US"),
      ),
    );
  }
  assert.ok(htmlA.includes("Bluefin Classic"));
  assert.ok(!htmlA.includes("median 4,000"));
  assert.ok(htmlA.includes("Closes Dec 31"));
  assert.ok(htmlA.includes("#25"));
  assert.ok(htmlA.includes("more contributors"));
  assert.doesNotMatch(htmlA, /\bdakota\b/i);
  assert.doesNotMatch(htmlA, /\blts\b/i);
});

test("AnnualRetrospective surfaces Unavailable states instead of vanishing", () => {
  const degraded = {
    ...snapshot2026,
    community: { ...snapshot2026.community, topHeroes: [] },
    fleetAndEcosystem: {
      classicCountme: {
        ...snapshot2026.fleetAndEcosystem.classicCountme,
        unavailable: true,
        stateReason: "Classic observations missing.",
        observations: [],
      },
      firstPartyCountme: {
        unavailable: true,
        stateReason: "Daily active systems are not published yet.",
        source: "https://countme.projectbluefin.io/v1/daily.json",
        window: null,
        bluefin: null,
        server: null,
        printerApps: null,
      },
      homebrew: {
        unavailable: true,
        stateReason: "Homebrew unavailable.",
        window365d: null,
        totalInstalls365d: null,
        totalReleaseDownloads: null,
        packages: [],
      },
      flathub: {
        unavailable: true,
        stateReason: "Flathub unavailable.",
        bluefinDownloads: null,
        platformDownloads: null,
        platformApps: null,
        verifiedApps: null,
        byVersion: null,
      },
      isoDownloads: {
        unavailable: true,
        stateReason: "Awaiting first collection.",
        totalDownloads: null,
      },
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(AnnualRetrospective, { snapshot: degraded }),
  );
  assert.ok(html.includes('data-unavailable="Contributor spotlight"'));
  assert.ok(html.includes('data-unavailable="Bluefin Classic active systems"'));
  assert.ok(
    html.includes('data-unavailable="First-party daily active systems"'),
  );
  assert.ok(html.includes('data-unavailable="Homebrew tap downloads"'));
  assert.ok(html.includes('data-unavailable="Flathub downloads"'));
  assert.ok(html.includes('data-unavailable="ISO downloads"'));
});

test("retrospective source files contain no hardcoded hex colors and never say telemetry", () => {
  const files = [
    "src/components/retrospective/AnnualRetrospective.tsx",
    "src/components/retrospective/AnnualRetrospective.module.css",
    "src/components/retrospective/types.ts",
    "src/pages/2026.tsx",
    "scripts/lib/annual-report.mjs",
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.doesNotMatch(
      content,
      /telemetry/i,
      `${rel} must say countme, not telemetry`,
    );
    if (rel.startsWith("src/components/retrospective/")) {
      assert.doesNotMatch(
        content,
        /#[0-9a-fA-F]{6}\b/,
        `${rel} must use --fx-* tokens, not hardcoded 6-digit hex colors`,
      );
    }
  }
});

test("AnnualRetrospective credits every monthly artwork author", () => {
  const html = renderToStaticMarkup(
    React.createElement(AnnualRetrospective, { snapshot: snapshot2026 }),
  );
  const authors = [
    ...new Set(
      snapshot2026.months.map((m) => m.artwork.author).filter(Boolean),
    ),
  ];
  assert.ok(authors.length > 1);
  for (const author of authors) {
    assert.ok(html.includes(author), `missing artwork credit: ${author}`);
  }
});

test("AnnualRetrospective says when publishing-lane data is missing", () => {
  const html = renderToStaticMarkup(
    React.createElement(AnnualRetrospective, {
      snapshot: {
        ...snapshot2026,
        shipping: { ...snapshot2026.shipping, lanes: [] },
      },
    }),
  );
  assert.ok(html.includes('data-unavailable="Publishing-lane outcomes"'));
});

test("AnnualRetrospective names the source of each pull request count", () => {
  const html = renderToStaticMarkup(
    React.createElement(AnnualRetrospective, { snapshot: snapshot2026 }),
  );
  assert.ok(html.includes("Source: monthly reports"));
  assert.ok(html.includes("Source: weekly contributor metrics"));
});
