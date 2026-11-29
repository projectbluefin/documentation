import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyIsoKey,
  buildTelemetryQueryPayload,
  parseTelemetryResponse,
  mergeDays,
  buildSummary,
  mergeHistory,
} from "./fetch-iso-downloads.js";

describe("classifyIsoKey", () => {
  it("classifies dakota-iso and dakota PR ISOs under dakota", () => {
    assert.equal(classifyIsoKey("dakota-live-latest.iso"), "dakota");
    assert.equal(classifyIsoKey("dakota-live-backup-1.iso"), "dakota");
    assert.equal(classifyIsoKey("dakota-live-alpha6.iso"), "dakota");
    assert.equal(classifyIsoKey("dakota-pr-1934.iso"), "dakota");
    assert.equal(classifyIsoKey("dakota-nvidia-pr-1934.iso"), "dakota");
  });

  it("classifies utah ISOs under utah", () => {
    assert.equal(classifyIsoKey("utah-live-latest.iso"), "utah");
    assert.equal(classifyIsoKey("utah-live-backup-2.iso"), "utah");
  });

  it("ignores checksums, signatures, and non-ISO keys", () => {
    assert.equal(classifyIsoKey("dakota-live-latest.iso-CHECKSUM"), null);
    assert.equal(
      classifyIsoKey("dakota-live-latest.iso-CHECKSUM.sigstore.json"),
      null,
    );
    assert.equal(classifyIsoKey(null), null);
  });
});

describe("buildTelemetryQueryPayload", () => {
  it("uses eq filters on the r2 dataset for Public GetObject 200", () => {
    const payload = buildTelemetryQueryPayload(1000, 2000, "testing");
    assert.deepEqual(payload.parameters.datasets, ["r2"]);
    assert.equal(payload.chart, true);
    assert.deepEqual(payload.parameters.filters, [
      {
        key: "$metadata.service",
        operation: "eq",
        type: "string",
        value: "testing",
      },
      { key: "interface", operation: "eq", type: "string", value: "Public" },
      { key: "action", operation: "eq", type: "string", value: "GetObject" },
      { key: "response.status", operation: "eq", type: "number", value: 200 },
    ]);
  });
});

describe("parseTelemetryResponse", () => {
  it("aggregates daily ISO downloads by track and excludes checksums", () => {
    const days = parseTelemetryResponse({
      success: true,
      result: {
        calculations: [
          {
            calculation: "count",
            series: [
              {
                time: "2026-11-28 00:00:00",
                data: [
                  {
                    groups: [
                      { key: "resource.key", value: "dakota-live-latest.iso" },
                    ],
                    count: 14,
                  },
                  {
                    groups: [
                      { key: "resource.key", value: "dakota-pr-1934.iso" },
                    ],
                    count: 3,
                  },
                  {
                    groups: [
                      {
                        key: "resource.key",
                        value: "dakota-live-latest.iso-CHECKSUM",
                      },
                    ],
                    count: 99,
                  },
                ],
              },
              {
                time: "2026-11-28 12:00:00",
                data: [
                  {
                    groups: [
                      { key: "resource.key", value: "utah-live-latest.iso" },
                    ],
                    count: 5,
                  },
                ],
              },
              {
                time: "2026-11-29 00:00:00",
                data: [],
              },
            ],
          },
        ],
      },
    });

    assert.deepEqual(days, [
      { date: "2026-11-28", dakota: 17, utah: 5, other: 0, total: 22 },
      { date: "2026-11-29", dakota: 0, utah: 0, other: 0, total: 0 },
    ]);
  });
});

describe("mergeDays and buildSummary", () => {
  it("preserves older history and overwrites overlapping dates", () => {
    const merged = mergeDays(
      [
        { date: "2026-11-20", dakota: 10, utah: 2, other: 0, total: 12 },
        { date: "2026-11-28", dakota: 1, utah: 0, other: 0, total: 1 },
      ],
      [{ date: "2026-11-28", dakota: 17, utah: 5, other: 0, total: 22 }],
    );

    assert.deepEqual(merged, [
      { date: "2026-11-20", dakota: 10, utah: 2, other: 0, total: 12 },
      { date: "2026-11-28", dakota: 17, utah: 5, other: 0, total: 22 },
    ]);
    assert.deepEqual(buildSummary(merged), {
      totalDownloads: 34,
      dakotaDownloads: 27,
      utahDownloads: 7,
      last7dTotal: 34,
    });
  });
});

describe("mergeHistory", () => {
  it("combines the committed seed with cached history, preferring recent readings", () => {
    const day = (date, total) => ({ date, dakota: total, total });
    const seed = { days: [day("2026-01-01", 1), day("2026-01-02", 2)] };
    const history = { days: [day("2026-01-02", 3), day("2026-01-03", 4)] };
    assert.deepEqual(
      mergeHistory(seed, history).days.map(({ date, total }) => ({
        date,
        total,
      })),
      [
        { date: "2026-01-01", total: 1 },
        { date: "2026-01-02", total: 3 },
        { date: "2026-01-03", total: 4 },
      ],
    );
    assert.equal(mergeHistory(seed, { unavailable: true, days: [] }), seed);
  });
});
