const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadTsxModule } = require("./lib/load-tsx");

const root = path.join(__dirname, "..", "src", "components");
const css = (id) => (id.endsWith(".css") ? {} : undefined);
const EChart = loadTsxModule(
  path.join(root, "factory", "EChart.tsx"),
  css,
).default;

const charts = [];
const isoDownloadsMod = loadTsxModule(
  path.join(root, "analytics", "IsoDownloadsCharts.tsx"),
  (id) => {
    if (id.endsWith(".css")) return {};
    if (id === "@site/static/data/iso-downloads.json")
      return {
        schemaVersion: 2,
        bucket: "testing",
        generatedAt: null,
        unavailable: true,
        stateReason: "missing",
        summary: { totalDownloads: null, last7dTotal: null },
        days: [],
      };
    if (id === "../factory/EChart")
      return {
        __esModule: true,
        default: (props) => {
          charts.push(props);
          return React.createElement(EChart, props);
        },
      };
    return undefined;
  },
);
const IsoDownloadsCharts = isoDownloadsMod.default;
const { completeIsoDays } = isoDownloadsMod;

test("completeIsoDays omits days on or after generatedAt UTC date", () => {
  const days = [
    { date: "2026-12-08", total: 457 },
    { date: "2026-12-09", total: 400 },
    { date: "2026-12-10", total: 9 },
  ];
  assert.deepEqual(completeIsoDays(days, "2026-12-10T01:56:30.229Z"), [
    { date: "2026-12-08", total: 457 },
    { date: "2026-12-09", total: 400 },
  ]);
  assert.deepEqual(completeIsoDays(days, null), days);
});

test("IsoDownloadsCharts excludes the in-progress UTC day from chart and cards", () => {
  charts.length = 0;
  const html = renderToStaticMarkup(
    React.createElement(IsoDownloadsCharts, {
      data: {
        schemaVersion: 2,
        bucket: "testing",
        generatedAt: "2026-12-10T01:56:30.229Z",
        unavailable: false,
        stateReason: null,
        summary: { totalDownloads: 866, last7dTotal: 866 },
        days: [
          { date: "2026-12-08", total: 457 },
          { date: "2026-12-09", total: 400 },
          { date: "2026-12-10", total: 9 },
        ],
      },
    }),
  );

  assert.equal(charts.length, 1);
  assert.deepEqual(charts[0].option.xAxis.data, ["2026-12-08", "2026-12-09"]);
  assert.deepEqual(charts[0].option.series[0].data, [457, 400]);
  assert.match(html, /857/);
  assert.match(html, /400/);
  assert.match(html, /Latest complete day/);
  assert.match(html, /Completed UTC days only/);
  assert.doesNotMatch(html, /2026-12-10<\/span>/);
});

test("IsoDownloadsCharts renders Unavailable when unavailable with no days", () => {
  charts.length = 0;
  const html = renderToStaticMarkup(
    React.createElement(IsoDownloadsCharts, {
      data: {
        schemaVersion: 2,
        bucket: "testing",
        generatedAt: null,
        unavailable: true,
        stateReason: "Awaiting first Cloudflare R2 Data Access Logs collection",
        summary: { totalDownloads: null, last7dTotal: null },
        days: [],
      },
    }),
  );

  assert.equal(charts.length, 0);
  assert.match(
    html,
    /Awaiting first Cloudflare R2 Data Access Logs collection/,
  );
});
