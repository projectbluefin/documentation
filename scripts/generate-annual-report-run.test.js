import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FIRST_PARTY,
  FIRST_PARTY_PENDING_REASON,
  UPSTREAM_ALLOWED,
} from "./lib/countme-sources.mjs";

// generate-annual-report.mjs exports nothing, so main() (the flags, which blog
// posts count as reports, and the countme fallbacks) runs here as a black box.
// It resolves every path from its own location, so it is copied into a
// throwaway tree and a run never touches the committed snapshot. A preload
// module replaces globalThis.fetch: no test reaches the network.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");

const PRELOAD = `
import fs from "node:fs";
const routes = JSON.parse(process.env.STUB_ROUTES || "{}");
globalThis.fetch = async (url) => {
  fs.appendFileSync(process.env.STUB_LOG, String(url) + "\\n");
  const route = routes[String(url)];
  if (!route) throw new Error("no route");
  return new Response(JSON.stringify(route.body ?? null), { status: route.status ?? 200 });
};
`;

const DAILY_URL = `${FIRST_PARTY.origin}/v1/daily.json`;
const CLASSIC = {
  generatedAt: "2026-12-01T00:00:00.000Z",
  source: UPSTREAM_ALLOWED.source,
  method: "badge-endpoints/bluefin.json",
  observations: [
    { date: "2026-01-08", count: 3000 },
    { date: "2026-11-26", count: 4500 },
  ],
  unavailable: false,
};

const trees = [];
test.after(() => {
  for (const root of trees) fs.rmSync(root, { recursive: true, force: true });
});

const report = (date, body) =>
  `---\ntitle: Report\ndate: ${date}\ntags: [monthly-report]\n---\n${body}\n`;
const V1_BODY = "| **Automation** | 40% (4 bot PRs out of 10 total PRs) |";

function makeTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "annual-report-"));
  trees.push(root);
  const write = (rel, content) => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof content === "string" ? content : JSON.stringify(content),
    );
  };
  fs.mkdirSync(path.join(root, "scripts"));
  for (const f of [
    "generate-annual-report.mjs",
    "fetch-classic-countme-history.mjs",
    "fetch-factory-stats.js",
  ]) {
    fs.copyFileSync(path.join(HERE, f), path.join(root, "scripts", f));
  }
  fs.cpSync(path.join(HERE, "lib"), path.join(root, "scripts", "lib"), {
    recursive: true,
  });
  fs.symlinkSync(
    path.join(REPO_ROOT, "node_modules"),
    path.join(root, "node_modules"),
    "dir",
  );
  write("stub-fetch.mjs", PRELOAD);
  write("requests.log", "");

  // Every dataset the generator reads, so no test depends on what it does
  // when one is missing.
  write("blog/2026-01-31-january.mdx", report("2026-01-31", V1_BODY));
  write("scripts/data/report-history.json", {
    schemaVersion: 2,
    snapshots: [],
  });
  write("static/data/contributor-metrics.json", {
    contributors: [],
    months: [],
  });
  write("static/data/projectbluefin-releases.json", {
    releases: [
      { repo: "projectbluefin/common", publishedAt: "2026-03-01T00:00:00Z" },
      { repo: "projectbluefin/common", publishedAt: "2025-03-01T00:00:00Z" },
    ],
  });
  write("static/data/classic-countme-history.json", CLASSIC);
  write("static/data/homebrew-tap-downloads.json", { releases: {} });
  write("static/data/flathub-stats.json", {
    byOs: [{ id: "bluefin", downloads: 7 }],
  });
  write("static/data/iso-downloads.json", { summary: { totalDownloads: 9 } });
  write("static/data/artwork.json", {});

  return {
    root,
    write,
    requests: () =>
      fs.readFileSync(path.join(root, "requests.log"), "utf8").trim(),
    read: (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8")),
    run(args, routes = {}) {
      const res = spawnSync(
        process.execPath,
        [
          "--import",
          path.join(root, "stub-fetch.mjs"),
          path.join(root, "scripts", "generate-annual-report.mjs"),
          ...args,
        ],
        {
          cwd: root,
          encoding: "utf8",
          env: {
            ...process.env,
            STUB_ROUTES: JSON.stringify(routes),
            STUB_LOG: path.join(root, "requests.log"),
          },
        },
      );
      return res;
    },
  };
}

const OUT_2026 = "scripts/data/annual-report-2026.json";

test("an offline run writes the year's snapshot without any request", () => {
  const tree = makeTree();
  const res = tree.run(["--year=2026", "--offline"]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(tree.requests(), "");

  const snap = tree.read(OUT_2026);
  assert.equal(snap.year, 2026);
  assert.equal(snap.headline.mergedPRs, 10);
  assert.equal(snap.headline.humanPRs, 6);
  assert.equal(snap.headline.totalReleases, 1);
  assert.equal(snap.headline.classicLatestCount, 4500);
  assert.equal(snap.fleetAndEcosystem.flathub.bluefinDownloads, 7);
  assert.equal(snap.fleetAndEcosystem.isoDownloads.totalDownloads, 9);
  assert.equal(
    snap.fleetAndEcosystem.firstPartyCountme.stateReason,
    FIRST_PARTY_PENDING_REASON,
  );
});

test("the December report completes the year and posts from other years are ignored", () => {
  const tree = makeTree();
  for (let m = 2; m <= 11; m += 1) {
    const mm = String(m).padStart(2, "0");
    tree.write(`blog/2026-${mm}-28-r.mdx`, report(`2026-${mm}-28`, V1_BODY));
  }
  tree.write("blog/2025-12-31-r.mdx", report("2025-12-31", V1_BODY));
  tree.write("blog/2027-01-31-r.mdx", report("2027-01-31", V1_BODY));
  assert.equal(tree.run(["--offline"]).status, 0);
  let snap = tree.read(OUT_2026);
  assert.equal(snap.coverage.completedReportMonths, 11);
  assert.equal(snap.coverage.isFullYear, false);

  tree.write("blog/2026-12-31-r.mdx", report("2026-12-31", V1_BODY));
  assert.equal(tree.run(["--offline"]).status, 0);
  snap = tree.read(OUT_2026);
  assert.equal(snap.coverage.isFullYear, true);
  assert.equal(snap.coverage.endDate, "2026-12-31");
  assert.equal(snap.headline.mergedPRs, 120);
});

test("a report with an embedded snapshot is not read as an old-style report", () => {
  const tree = makeTree();
  tree.write(
    "blog/2026-07-31-july.mdx",
    report("2026-07-31", `export const snapshot = {};\n${V1_BODY}`),
  );
  assert.equal(tree.run(["--offline"]).status, 0);
  const july = tree.read(OUT_2026).velocity.monthlyPRs[6];
  assert.equal(july.month, "2026-07");
  assert.equal(july.source, null);
  assert.equal(july.total, null);
});

test("--year and --out choose the data and the file", () => {
  const tree = makeTree();
  tree.write("blog/2025-05-31-may.mdx", report("2025-05-31", V1_BODY));
  assert.equal(tree.run(["--year=2025", "--offline"]).status, 0);
  assert.equal(
    tree.read("scripts/data/annual-report-2025.json").coverage
      .completedReportMonths,
    1,
  );

  assert.equal(tree.run(["--offline", "--out=new/dir/x.json"]).status, 0);
  assert.equal(tree.read("new/dir/x.json").year, 2026);
  assert.equal(fs.existsSync(path.join(tree.root, OUT_2026)), false);
});

test("an invalid --year fails and leaves the snapshot alone", () => {
  for (const year of ["1999", "2101", "2026.5", "next"]) {
    const tree = makeTree();
    tree.write(OUT_2026, { keep: true });
    const res = tree.run([`--year=${year}`, "--offline"]);
    assert.equal(res.status, 1, year);
    assert.match(res.stderr, /Invalid --year value/);
    assert.deepEqual(tree.read(OUT_2026), { keep: true });
  }
});

test("an online run reads live daily counts and falls back to saved classic counts", () => {
  const tree = makeTree();
  const res = tree.run([], {
    [DAILY_URL]: {
      body: {
        days: [{ day: "2026-10-12", image: "dakota/main:stable", n: 42 }],
      },
    },
  });
  assert.equal(res.status, 0, res.stderr);
  const { headline } = tree.read(OUT_2026);
  assert.equal(headline.bluefinLatestCount, 42);
  assert.equal(headline.classicLatestCount, 4500);
  assert.equal(headline.combinedBluefinSystems, 4542);
});

test("a failed or malformed daily count response is reported as unavailable", () => {
  for (const route of [
    // Readable data in an error response must still not be used.
    {
      status: 503,
      body: {
        days: [{ day: "2026-10-12", image: "dakota/main:stable", n: 42 }],
      },
    },
    { body: { days: "none" } },
    { body: null },
  ]) {
    const tree = makeTree();
    assert.equal(tree.run([], { [DAILY_URL]: route }).status, 0);
    const daily = tree.read(OUT_2026).fleetAndEcosystem.firstPartyCountme;
    assert.equal(daily.unavailable, true);
    assert.equal(daily.stateReason, FIRST_PARTY_PENDING_REASON);
  }
});

test("refuses to overwrite when available sources become unavailable", () => {
  const tree = makeTree();
  assert.equal(tree.run(["--year=2026", "--offline"]).status, 0);
  const before = fs.readFileSync(path.join(tree.root, OUT_2026), "utf8");

  fs.rmSync(path.join(tree.root, "static/data/projectbluefin-releases.json"));
  fs.rmSync(path.join(tree.root, "static/data/flathub-stats.json"));

  const res = tree.run(["--year=2026", "--offline"]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /projectbluefin-releases/);
  assert.match(res.stderr, /flathub/);
  assert.match(res.stderr, /--allow-missing/);
  assert.equal(fs.readFileSync(path.join(tree.root, OUT_2026), "utf8"), before);
});

test("refuses to overwrite when a partial source becomes unavailable", () => {
  const tree = makeTree();
  assert.equal(tree.run(["--year=2026", "--offline"]).status, 0);
  const before = fs.readFileSync(path.join(tree.root, OUT_2026), "utf8");
  const initialSource = tree
    .read(OUT_2026)
    .sources.find((s) => s.id === "github-monthly-reports");
  assert.equal(initialSource.status, "partial");

  fs.rmSync(path.join(tree.root, "blog/2026-01-31-january.mdx"));

  const res = tree.run(["--year=2026", "--offline"]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /github-monthly-reports/);
  assert.equal(fs.readFileSync(path.join(tree.root, OUT_2026), "utf8"), before);
});

test("refuses to overwrite when an offline rerun drops live first-party countme", () => {
  const tree = makeTree();
  const online = tree.run(["--year=2026"], {
    [DAILY_URL]: {
      body: {
        days: [{ day: "2026-10-12", image: "dakota/main:stable", n: 42 }],
      },
    },
  });
  assert.equal(online.status, 0, online.stderr);
  const before = fs.readFileSync(path.join(tree.root, OUT_2026), "utf8");

  const offline = tree.run(["--year=2026", "--offline"]);
  assert.equal(offline.status, 1);
  assert.match(offline.stderr, /first-party-countme/);
  assert.match(offline.stderr, /rerun without --offline/);
  assert.equal(fs.readFileSync(path.join(tree.root, OUT_2026), "utf8"), before);
});

test("--allow-missing permits overwriting when sources become unavailable", () => {
  const tree = makeTree();
  assert.equal(tree.run(["--year=2026", "--offline"]).status, 0);

  fs.rmSync(path.join(tree.root, "static/data/projectbluefin-releases.json"));
  fs.rmSync(path.join(tree.root, "static/data/flathub-stats.json"));

  const res = tree.run(["--year=2026", "--offline", "--allow-missing"]);
  assert.equal(res.status, 0, res.stderr);

  const snap = tree.read(OUT_2026);
  assert.equal(snap.headline.totalReleases, null);
  assert.equal(snap.fleetAndEcosystem.flathub.bluefinDownloads, null);
  assert.equal(
    snap.sources.find((s) => s.id === "projectbluefin-releases").status,
    "unavailable",
  );
  assert.equal(
    snap.sources.find((s) => s.id === "flathub").status,
    "unavailable",
  );
});

test("does not refuse when a source that was already unavailable stays unavailable", () => {
  const tree = makeTree();
  fs.rmSync(path.join(tree.root, "static/data/iso-downloads.json"));
  assert.equal(tree.run(["--year=2026", "--offline"]).status, 0);
  assert.equal(
    tree.read(OUT_2026).sources.find((s) => s.id === "iso-downloads").status,
    "unavailable",
  );

  tree.write("blog/2026-02-28-february.mdx", report("2026-02-28", V1_BODY));
  const res = tree.run(["--year=2026", "--offline"]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(tree.read(OUT_2026).coverage.completedReportMonths, 2);
});
