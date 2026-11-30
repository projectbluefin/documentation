#!/usr/bin/env node
/**
 * Generate the weekly report blog post.
 *
 * Usage:
 *   node scripts/generate-weekly-report.mjs              # the last full week
 *   node scripts/generate-weekly-report.mjs 2026-11-23   # the week starting that Monday
 *   node scripts/generate-weekly-report.mjs --stdout     # print instead of writing
 *
 * Weeks run Monday 12:00 AM to Sunday 11:59 PM, America/New_York. The post is
 * written to weekly/<next Monday>-weekly-report-<Sunday>.mdx (the /weekly
 * blog, separate from the main blog) with an exclusive
 * write, so rerunning a week whose post already exists fails instead of
 * overwriting it. Needs GITHUB_TOKEN or GH_TOKEN for the GraphQL search API.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { githubHeaders, githubToken } from "./lib/gh.js";
import {
  DEFAULT_ORG,
  dailyWindows,
  mergedSearchQuery,
  normalizePullRequest,
  previousWeekMonday,
  renderWeeklyReport,
  summarizeWeek,
  weekWindow,
  weeklyReportFileName,
} from "./lib/weekly-report.mjs";

const GRAPHQL_URL = "https://api.github.com/graphql";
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

async function main(argv) {
  const toStdout = argv.includes("--stdout");
  const monday = argv.find((arg) => !arg.startsWith("--")) ?? previousWeekMonday();
  const window = weekWindow(monday);
  const prs = await fetchWeek(window);
  const post = renderWeeklyReport(summarizeWeek(prs), window);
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
