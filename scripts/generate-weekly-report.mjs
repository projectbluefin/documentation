#!/usr/bin/env node
/**
 * Generate the weekly report blog post.
 *
 * Usage:
 *   node scripts/generate-weekly-report.mjs              # the last full week
 *   node scripts/generate-weekly-report.mjs 2026-11-22   # the week starting that Sunday
 *   node scripts/generate-weekly-report.mjs --stdout     # print instead of writing
 *
 * Weeks match the leaderboards: Sunday 00:00 UTC to the next Sunday 00:00 UTC.
 * The post is written to weekly/<publish Sunday>-weekly-report-<Saturday>.mdx
 * (the /weekly blog, separate from the main blog) with an exclusive
 * write, so rerunning a week whose post already exists fails instead of
 * overwriting it. Needs GITHUB_TOKEN or GH_TOKEN for the GraphQL search API.
 */

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { githubHeaders, githubToken } from "./lib/gh.js";
import {
  DEFAULT_ORG,
  dailyWindows,
  mergedSearchQuery,
  normalizePullRequest,
  previousWeekSunday,
  renderWeeklyReport,
  seasonAt,
  summarizeWeek,
  weekWindow,
  weeklyReportFileName,
} from "./lib/weekly-report.mjs";

const require = createRequire(import.meta.url);
// The leaderboards' own GNOME release parsing, so seasons match them exactly.
const { parseGnomeReleases, parseGnomeNickname } = require("./lib/gnome-season.js");

const GRAPHQL_URL = "https://api.github.com/graphql";
const GNOME_FEED_URL = "https://release.gnome.org/atom.xml";
const SEARCH_CAP = 1000;

const SEARCH_QUERY = `
  query ($q: String!, $after: String) {
    search(query: $q, type: ISSUE, first: 100, after: $after) {
      issueCount
      pageInfo { hasNextPage endCursor }
      nodes {
        ... on PullRequest {
          number
          title
          url
          mergedAt
          repository { nameWithOwner description }
          author { __typename login }
          mergedBy { __typename login }
          reviews(states: APPROVED, first: 20) {
            nodes { author { __typename login } }
          }
        }
      }
    }
  }
`;

async function graphql(query, variables, token) {
  const response = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: { ...githubHeaders(token), "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) {
    throw new Error(`GitHub GraphQL returned HTTP ${response.status}`);
  }
  const body = await response.json();
  if (body.errors?.length) {
    throw new Error(`GitHub GraphQL error: ${body.errors.map((e) => e.message).join("; ")}`);
  }
  return body.data;
}

/** Every merged pull request in one search window, failing loudly if GitHub would truncate it. */
async function searchMerged(q, token) {
  const out = [];
  let after = null;
  for (;;) {
    const { search } = await graphql(SEARCH_QUERY, { q, after }, token);
    if (search.issueCount > SEARCH_CAP) {
      throw new Error(`Search "${q}" matched ${search.issueCount} results; GitHub returns at most ${SEARCH_CAP}.`);
    }
    for (const node of search.nodes) {
      const pr = normalizePullRequest(node);
      if (pr) out.push(pr);
    }
    if (!search.pageInfo.hasNextPage) return out;
    after = search.pageInfo.endCursor;
  }
}

export async function fetchWeek(window, { org = DEFAULT_ORG, token = githubToken() } = {}) {
  if (!token) throw new Error("GITHUB_TOKEN or GH_TOKEN is required.");
  const prs = [];
  for (const day of dailyWindows(window)) {
    prs.push(...(await searchMerged(mergedSearchQuery(org, day.start, day.end), token)));
  }
  return prs;
}

async function fetchText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return response.text();
}

/**
 * The leaderboard season at the moment the report publishes, with its GNOME
 * nickname. Returns { season, seasonError }: a failure leaves a note in the
 * draft instead of stopping the report.
 */
export async function fetchSeason(window) {
  try {
    const releases = parseGnomeReleases(await fetchText(GNOME_FEED_URL), window.end.getTime());
    const season = seasonAt(releases, window.end);
    if (!season) return { season: null, seasonError: "no GNOME release before this week" };
    let name = null;
    try {
      name = parseGnomeNickname(
        season.version,
        await fetchText(`https://release.gnome.org/${season.version}/`),
      );
    } catch (error) {
      console.warn(`GNOME ${season.version} nickname unavailable: ${error.message}`);
    }
    return { season: { ...season, name }, seasonError: null };
  } catch (error) {
    console.warn(`Season unavailable: ${error.message}`);
    return { season: null, seasonError: error.message };
  }
}

async function main(argv) {
  const toStdout = argv.includes("--stdout");
  const sunday = argv.find((arg) => !arg.startsWith("--")) ?? previousWeekSunday();
  const window = weekWindow(sunday);
  const prs = await fetchWeek(window);
  const { season, seasonError } = await fetchSeason(window);
  const post = renderWeeklyReport(summarizeWeek(prs), window, { season, seasonError });
  if (toStdout) {
    process.stdout.write(post);
    return;
  }
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const file = join(root, "weekly", weeklyReportFileName(window));
  writeFileSync(file, post, { flag: "wx" });
  console.log(`Wrote ${file} (${prs.length} pull requests)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
