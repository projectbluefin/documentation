import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyIsoTrack,
  aggregateAnalyticsRows,
  syncDailyDownloads,
  handleIsoRequest,
  handleCountsRequest,
} from "../workers/iso-downloads/handler.mjs";

function makeMemoryDb() {
  const counts = new Map();
  return {
    counts,
    prepare(sql) {
      let args = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async run() {
          if (sql.includes("INSERT INTO iso_downloads")) {
            const [day, track, n] = args;
            counts.set(`${day}|${track}`, n);
          }
          return { success: true };
        },
        async all() {
          const results = [...counts.entries()]
            .map(([k, n]) => {
              const [day, track] = k.split("|");
              return { day, track, n };
            })
            .sort((a, b) =>
              a.day === b.day
                ? a.track.localeCompare(b.track)
                : a.day.localeCompare(b.day),
            );
          return { success: true, results };
        },
      };
    },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      return results;
    },
  };
}

describe("classifyIsoTrack", () => {
  it("counts only unified Bluefin ISOs", () => {
    assert.equal(classifyIsoTrack("bluefin-stable-x86_64.iso"), "bluefin");
    assert.equal(
      classifyIsoTrack("/bluefin-nvidia-open-stable-x86_64.iso"),
      "bluefin",
    );
    assert.equal(classifyIsoTrack("/bluefin-testing-x86_64.iso"), "bluefin");
    assert.equal(classifyIsoTrack("/bluefin-classic-stable-x86_64.iso"), null);
    assert.equal(classifyIsoTrack("/bluefin-lts-x86_64.iso"), null);
    assert.equal(classifyIsoTrack("/bluefin-gdx-lts-x86_64.iso"), null);
    assert.equal(classifyIsoTrack("/dakota-live-latest.iso"), null);
    assert.equal(classifyIsoTrack("/utah-live-latest.iso"), null);
    assert.equal(classifyIsoTrack("/bluefin-stable-x86_64.iso-CHECKSUM"), null);
  });
});

describe("aggregateAnalyticsRows", () => {
  it("sums only unified bluefin ISOs per day", () => {
    const totals = aggregateAnalyticsRows([
      {
        count: 123,
        dimensions: {
          date: "2026-12-18",
          clientRequestPath: "/bluefin-stable-x86_64.iso",
        },
      },
      {
        count: 12,
        dimensions: {
          date: "2026-12-18",
          clientRequestPath: "/bluefin-testing-x86_64.iso",
        },
      },
      {
        count: 5,
        dimensions: {
          date: "2026-12-18",
          clientRequestPath: "/bluefin-classic-stable-x86_64.iso",
        },
      },
      {
        count: 1,
        dimensions: {
          date: "2026-12-18",
          clientRequestPath: "/bluefin-lts-hwe-testing-x86_64.iso",
        },
      },
    ]);
    assert.deepEqual([...totals.entries()], [["2026-12-18", 135]]);
  });
});

describe("syncDailyDownloads", () => {
  it("skips when CF_ANALYTICS_TOKEN is missing", async () => {
    const res = await syncDailyDownloads({
      DB: makeMemoryDb(),
      CLOUDFLARE_ZONE_ID: "zone-id",
    });
    assert.deepEqual(res, { skipped: true, updated: [] });
  });

  it("writes daily GET 200 totals from GraphQL analytics into D1", async () => {
    const db = makeMemoryDb();
    const env = {
      DB: db,
      CLOUDFLARE_ZONE_ID: "zone-id",
      CF_ANALYTICS_TOKEN: "token",
    };
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              zones: [
                {
                  httpRequestsAdaptiveGroups: [
                    {
                      count: 123,
                      dimensions: {
                        date: "2026-12-17",
                        clientRequestPath: "/bluefin-stable-x86_64.iso",
                      },
                    },
                    {
                      count: 7,
                      dimensions: {
                        date: "2026-12-17",
                        clientRequestPath: "/bluefin-testing-x86_64.iso",
                      },
                    },
                    {
                      count: 135,
                      dimensions: {
                        date: "2026-12-18",
                        clientRequestPath: "/bluefin-stable-x86_64.iso",
                      },
                    },
                  ],
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const res = await syncDailyDownloads(
      env,
      new Date("2026-12-19T01:15:00Z"),
      { fetchImpl },
    );
    assert.deepEqual(res, {
      skipped: false,
      updated: [
        { date: "2026-12-17", total: 130 },
        { date: "2026-12-18", total: 135 },
      ],
    });

    const countsRes = await handleCountsRequest(
      env,
      new Date("2026-12-19T01:16:00Z"),
    );
    const payload = await countsRes.json();
    assert.equal(payload.unavailable, false);
    assert.deepEqual(payload.summary, { totalDownloads: 265, last7dTotal: 265 });
    assert.deepEqual(payload.days, [
      { date: "2026-12-17", total: 130 },
      { date: "2026-12-18", total: 135 },
    ]);
  });
});

describe("handleIsoRequest", () => {
  it("serves /iso-downloads.json and returns 404 for other paths", async () => {
    const db = makeMemoryDb();
    db.counts.set("2026-12-18|bluefin", 135);
    const env = { DB: db };
    const now = new Date("2026-12-19T14:00:00Z");

    const okRes = await handleIsoRequest(
      new Request("https://projectbluefin.dev/iso-downloads.json"),
      env,
      now,
    );
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.deepEqual(body.days, [{ date: "2026-12-18", total: 135 }]);

    const missRes = await handleIsoRequest(
      new Request("https://projectbluefin.dev/bluefin-stable-x86_64.iso"),
      env,
      now,
    );
    assert.equal(missRes.status, 404);

    const methodRes = await handleIsoRequest(
      new Request("https://projectbluefin.dev/iso-downloads.json", {
        method: "POST",
      }),
      env,
      now,
    );
    assert.equal(methodRes.status, 405);
  });

  it("returns unavailable: true on /iso-downloads.json when D1 binding is missing", async () => {
    const res = await handleCountsRequest({}, new Date("2026-12-19T14:00:00Z"));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.unavailable, true);
    assert.deepEqual(body.days, []);
  });
});
