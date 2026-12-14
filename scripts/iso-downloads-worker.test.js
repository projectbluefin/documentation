import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyIsoTrack,
  shouldCountRequest,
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
            const [day, track] = args;
            const key = `${day}|${track}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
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

function makeMemoryBucket(objects) {
  return {
    async head(key) {
      const obj = objects.get(key);
      if (!obj) return null;
      return {
        size: obj.body.length,
        httpEtag: `"${key}-etag"`,
        writeHttpMetadata(headers) {
          headers.set("content-type", "application/octet-stream");
        },
      };
    },
    async get(key, options) {
      const obj = objects.get(key);
      if (!obj) return null;
      const rangeHeader = options?.range?.get?.("range");
      if (rangeHeader) {
        return {
          body: obj.body.slice(0, 4),
          size: obj.body.length,
          range: { offset: 0, length: 4 },
          httpEtag: `"${key}-etag"`,
          writeHttpMetadata(headers) {
            headers.set("content-type", "application/octet-stream");
          },
        };
      }
      return {
        body: obj.body,
        size: obj.body.length,
        httpEtag: `"${key}-etag"`,
        writeHttpMetadata(headers) {
          headers.set("content-type", "application/octet-stream");
        },
      };
    },
  };
}

describe("classifyIsoTrack", () => {
  it("classifies dakota, utah, and other ISO keys", () => {
    assert.equal(classifyIsoTrack("dakota-live-latest.iso"), "dakota");
    assert.equal(classifyIsoTrack("dakota-pr-1934.iso"), "dakota");
    assert.equal(classifyIsoTrack("utah-live-latest.iso"), "utah");
    assert.equal(classifyIsoTrack("custom.iso"), "other");
    assert.equal(classifyIsoTrack("dakota-live-latest.iso-CHECKSUM"), null);
  });
});

describe("shouldCountRequest", () => {
  it("counts GET without Range or with bytes=0- and skips HEAD or non-zero Range", () => {
    assert.equal(
      shouldCountRequest(new Request("https://projectbluefin.dev/a.iso")),
      true,
    );
    assert.equal(
      shouldCountRequest(
        new Request("https://projectbluefin.dev/a.iso", {
          headers: { Range: "bytes=0-1023" },
        }),
      ),
      true,
    );
    assert.equal(
      shouldCountRequest(
        new Request("https://projectbluefin.dev/a.iso", {
          headers: { Range: "bytes=1024-2047" },
        }),
      ),
      false,
    );
    assert.equal(
      shouldCountRequest(
        new Request("https://projectbluefin.dev/a.iso", { method: "HEAD" }),
      ),
      false,
    );
  });
});

describe("handleIsoRequest", () => {
  it("reports the real byte range for suffix Range requests", async () => {
    const body = "iso-bytes-here";
    const suffix = 5;
    const bucket = {
      async get() {
        return {
          body: body.slice(-suffix),
          size: body.length,
          range: { suffix },
          httpEtag: '"etag"',
          writeHttpMetadata(headers) {
            headers.set("content-type", "application/octet-stream");
          },
        };
      },
    };
    const res = await handleIsoRequest(
      new Request("https://projectbluefin.dev/bluefin-stable-x86_64.iso", {
        headers: { Range: `bytes=-${suffix}` },
      }),
      { BUCKET: bucket },
      undefined,
      new Date("2026-11-29T14:00:00Z"),
    );
    assert.equal(res.status, 206);
    assert.equal(
      res.headers.get("content-range"),
      `bytes ${body.length - suffix}-${body.length - 1}/${body.length}`,
    );
    assert.equal(res.headers.get("content-length"), String(suffix));
    assert.equal(await res.text(), body.slice(-suffix));
  });

  it("clamps a suffix larger than the file to the whole file", async () => {
    const body = "iso-bytes-here";
    const suffix = body.length + 100;
    const bucket = {
      async get() {
        return {
          body,
          size: body.length,
          range: { suffix },
          httpEtag: '"etag"',
          writeHttpMetadata(headers) {
            headers.set("content-type", "application/octet-stream");
          },
        };
      },
    };
    const res = await handleIsoRequest(
      new Request("https://projectbluefin.dev/bluefin-stable-x86_64.iso", {
        headers: { Range: `bytes=-${suffix}` },
      }),
      { BUCKET: bucket },
      undefined,
      new Date("2026-11-29T14:00:00Z"),
    );
    assert.equal(res.status, 206);
    assert.equal(
      res.headers.get("content-range"),
      `bytes 0-${body.length - 1}/${body.length}`,
    );
    assert.equal(res.headers.get("content-length"), String(body.length));
    assert.equal(await res.text(), body);
  });

  it("counts initial GETs, skips HEAD and continuation ranges, and reports exact totals", async () => {
    const db = makeMemoryDb();
    const bucket = makeMemoryBucket(
      new Map([
        ["dakota-live-latest.iso", { body: "iso-bytes-here" }],
        ["utah-live-latest.iso", { body: "utah-bytes" }],
      ]),
    );
    const env = { DB: db, BUCKET: bucket };
    const now = new Date("2026-11-29T14:00:00Z");

    const pending = [];
    const ctx = {
      waitUntil(promise) {
        pending.push(promise);
      },
    };

    const res1 = await handleIsoRequest(
      new Request("https://projectbluefin.dev/dakota-live-latest.iso"),
      env,
      ctx,
      now,
    );
    assert.equal(res1.status, 200);
    assert.equal(await res1.text(), "iso-bytes-here");

    const res2 = await handleIsoRequest(
      new Request("https://projectbluefin.dev/dakota-live-latest.iso", {
        headers: { Range: "bytes=0-3" },
      }),
      env,
      ctx,
      now,
    );
    assert.equal(res2.status, 206);

    // Continuation range should not increment.
    await handleIsoRequest(
      new Request("https://projectbluefin.dev/dakota-live-latest.iso", {
        headers: { Range: "bytes=4-7" },
      }),
      env,
      ctx,
      now,
    );

    // HEAD should not increment.
    const headRes = await handleIsoRequest(
      new Request("https://projectbluefin.dev/dakota-live-latest.iso", {
        method: "HEAD",
      }),
      env,
      ctx,
      now,
    );
    assert.equal(headRes.status, 200);

    // Missing file returns 404 and does not increment.
    const missingRes = await handleIsoRequest(
      new Request("https://projectbluefin.dev/missing.iso"),
      env,
      ctx,
      now,
    );
    assert.equal(missingRes.status, 404);

    // One Utah download.
    await handleIsoRequest(
      new Request("https://projectbluefin.dev/utah-live-latest.iso"),
      env,
      ctx,
      now,
    );

    await Promise.all(pending);

    const countsRes = await handleIsoRequest(
      new Request("https://projectbluefin.dev/iso-downloads.json"),
      env,
      ctx,
      now,
    );
    assert.equal(countsRes.status, 200);
    const payload = await countsRes.json();
    assert.equal(payload.unavailable, false);
    assert.deepEqual(payload.summary, {
      totalDownloads: 3,
      dakotaDownloads: 2,
      utahDownloads: 1,
      last7dTotal: 3,
    });
    assert.deepEqual(payload.days, [
      { date: "2026-11-29", dakota: 2, utah: 1, other: 0, total: 3 },
    ]);
  });

  it("returns unavailable: true on /iso-downloads.json when D1 binding is missing", async () => {
    const res = await handleCountsRequest({}, new Date("2026-11-29T14:00:00Z"));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.unavailable, true);
    assert.deepEqual(body.days, []);
  });
});
