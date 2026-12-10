import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyIsoKey,
  parseWorkerResponse,
  mergeDays,
  buildSummary,
  mergeHistory,
  filterCompleteDays,
} from "./fetch-iso-downloads.js";

describe("classifyIsoKey", () => {
  it("counts only unified Bluefin ISOs", () => {
    assert.equal(classifyIsoKey("bluefin-stable-x86_64.iso"), "bluefin");
    assert.equal(
      classifyIsoKey("bluefin-nvidia-open-stable-x86_64.iso"),
      "bluefin",
    );
    assert.equal(classifyIsoKey("bluefin-testing-x86_64.iso"), "bluefin");
    assert.equal(classifyIsoKey("bluefin-classic-stable-x86_64.iso"), null);
    assert.equal(classifyIsoKey("bluefin-lts-x86_64.iso"), null);
    assert.equal(classifyIsoKey("bluefin-gdx-lts-x86_64.iso"), null);
    assert.equal(classifyIsoKey("dakota-live-latest.iso"), null);
    assert.equal(classifyIsoKey("utah-live-latest.iso"), null);
    assert.equal(classifyIsoKey("custom.iso"), null);
  });

  it("ignores checksums, signatures, and non-ISO keys", () => {
    assert.equal(classifyIsoKey("bluefin-stable-x86_64.iso-CHECKSUM"), null);
    assert.equal(
      classifyIsoKey("bluefin-stable-x86_64.iso-CHECKSUM.sigstore.json"),
      null,
    );
    assert.equal(classifyIsoKey(null), null);
  });
});

describe("parseWorkerResponse", () => {
  it("parses and sorts daily ISO downloads from Worker JSON", () => {
    const days = parseWorkerResponse({
      schemaVersion: 2,
      unavailable: false,
      days: [
        { date: "2026-11-29", total: 4 },
        { date: "2026-11-28", total: 22 },
      ],
    });

    assert.deepEqual(days, [
      { date: "2026-11-28", total: 22 },
      { date: "2026-11-29", total: 4 },
    ]);
  });

  it("folds retired per-track days into one total", () => {
    const days = parseWorkerResponse({
      unavailable: false,
      days: [{ date: "2026-11-28", dakota: 17, utah: 5, other: 0, total: 22 }],
    });

    assert.deepEqual(days, [{ date: "2026-11-28", total: 22 }]);
  });

  it("keeps a day without counts as a gap, not zero", () => {
    const days = parseWorkerResponse({
      unavailable: false,
      days: [
        { date: "2026-11-27", total: null },
        { date: "2026-11-28" },
        { date: "2026-11-29", total: 4 },
      ],
    });

    assert.deepEqual(days, [
      { date: "2026-11-27", total: null },
      { date: "2026-11-28", total: null },
      { date: "2026-11-29", total: 4 },
    ]);
  });

  it("returns empty array when Worker payload is unavailable", () => {
    assert.deepEqual(
      parseWorkerResponse({
        unavailable: true,
        days: [{ date: "2026-11-29" }],
      }),
      [],
    );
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
      { date: "2026-11-20", total: 12 },
      { date: "2026-11-28", total: 22 },
    ]);
    assert.deepEqual(buildSummary(merged), {
      totalDownloads: 34,
      last7dTotal: 34,
    });
    assert.deepEqual(
      buildSummary([
        { date: "2026-11-20", total: 12 },
        { date: "2026-11-21", total: null },
      ]),
      { totalDownloads: 12, last7dTotal: 12 },
    );
    assert.deepEqual(
      buildSummary([
        { date: "2026-11-20", total: null },
        { date: "2026-11-21", total: null },
      ]),
      { totalDownloads: null, last7dTotal: null },
    );
  });
});

describe("mergeHistory", () => {
  it("combines the committed seed with cached history, preferring recent readings", () => {
    const day = (date, total) => ({ date, total });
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

describe("filterCompleteDays", () => {
  it("keeps only days strictly before today and drops today/future days", () => {
    const days = [
      { date: "2026-12-08", total: 457 },
      { date: "2026-12-09", total: 400 },
      { date: "2026-12-10", total: 9 },
      { date: "2026-12-11", total: 1 },
    ];
    assert.deepEqual(filterCompleteDays(days, "2026-12-10"), [
      { date: "2026-12-08", total: 457 },
      { date: "2026-12-09", total: 400 },
    ]);
  });

  it("handles non-array inputs and invalid today strings safely", () => {
    const days = [{ date: "2026-12-09", total: 400 }];
    assert.deepEqual(filterCompleteDays(null, "2026-12-10"), []);
    assert.deepEqual(filterCompleteDays(days, "not-a-date"), days);
    assert.deepEqual(filterCompleteDays(days, null), days);
  });
});
