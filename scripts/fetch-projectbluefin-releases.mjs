#!/usr/bin/env node
/**
 * Fetch all published GitHub releases across the `projectbluefin` organization
 * via GitHub GraphQL (including exact `descriptionHTML` and `mentions` PFPs).
 *
 * Writes `static/data/projectbluefin-releases.json`.
 * Never fails the build: on missing token or API failure, preserves any valid
 * existing dataset or writes `{ unavailable: true, stateReason }` and exits 0.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { githubHeaders, githubToken } from "./lib/gh.js";
import { seedIsFresh } from "./lib/seed-cache.js";
import {
  buildRecentReleasesDataset,
  buildReleasesDataset,
  normalizeRelease,
  RECENT_RELEASES_LIMIT,
  unavailableDataset,
} from "./lib/projectbluefin-releases.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_PATH = resolve(
  __dirname,
  "../static/data/projectbluefin-releases.json",
);
const RECENT_OUT_PATH = resolve(
  __dirname,
  "../static/data/projectbluefin-releases-recent.json",
);
const ORG = "projectbluefin";
const GRAPHQL_URL = "https://api.github.com/graphql";
const DEFAULT_CACHE_HOURS = 6;

const ORG_REPOS_QUERY = `
  query ($org: String!, $after: String) {
    organization(login: $org) {
      repositories(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          url
          description
          isArchived
          isPrivate
          releases { totalCount }
        }
      }
    }
  }
`;

const REPO_RELEASES_QUERY = `
  query ($org: String!, $repo: String!, $after: String) {
    repository(owner: $org, name: $repo) {
      releases(first: 50, orderBy: { field: CREATED_AT, direction: DESC }, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          name
          tagName
          url
          publishedAt
          isDraft
          isPrerelease
          descriptionHTML
          author { login avatarUrl url }
          mentions(first: 100) {
            nodes { login name avatarUrl url }
          }
        }
      }
    }
  }
`;

async function graphql(query, variables, token) {
  const res = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: { ...githubHeaders(token), "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) {
    throw new Error(`GitHub GraphQL returned HTTP ${res.status}`);
  }
  const body = await res.json();
  if (body.errors?.length) {
    throw new Error(
      `GitHub GraphQL error: ${body.errors.map((e) => e.message).join("; ")}`,
    );
  }
  return body.data;
}

async function fetchOrgReposWithReleases(org, token) {
  const repos = [];
  let after = null;
  for (;;) {
    const data = await graphql(ORG_REPOS_QUERY, { org, after }, token);
    const connection = data?.organization?.repositories;
    if (!connection) break;
    for (const node of connection.nodes ?? []) {
      if (node && !node.isPrivate && (node.releases?.totalCount ?? 0) > 0) {
        repos.push(node);
      }
    }
    if (!connection.pageInfo?.hasNextPage) break;
    after = connection.pageInfo.endCursor;
  }
  return repos;
}

async function fetchRepoReleases(org, repoNode, token) {
  const out = [];
  let after = null;
  for (;;) {
    const data = await graphql(
      REPO_RELEASES_QUERY,
      { org, repo: repoNode.name, after },
      token,
    );
    const connection = data?.repository?.releases;
    if (!connection) break;
    for (const rel of connection.nodes ?? []) {
      const normalized = normalizeRelease(repoNode, rel);
      if (normalized) out.push(normalized);
    }
    if (!connection.pageInfo?.hasNextPage) break;
    after = connection.pageInfo.endCursor;
  }
  return out;
}

function hasValidExistingDataset(filePath) {
  if (!existsSync(filePath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    return (
      parsed &&
      parsed.unavailable === false &&
      Array.isArray(parsed.releases) &&
      parsed.releases.length > 0
    );
  } catch {
    return false;
  }
}

function writeJson(filePath, payload) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(payload)}\n`, "utf8");
}

function writeDatasets(dataset) {
  writeJson(OUT_PATH, dataset);
  writeJson(
    RECENT_OUT_PATH,
    buildRecentReleasesDataset(dataset, RECENT_RELEASES_LIMIT),
  );
}

function writeUnavailableIfNeeded(reason) {
  if (hasValidExistingDataset(OUT_PATH)) return;
  const dataset = unavailableDataset(reason);
  writeJson(OUT_PATH, dataset);
  if (!hasValidExistingDataset(RECENT_OUT_PATH)) {
    writeJson(RECENT_OUT_PATH, buildRecentReleasesDataset(dataset));
  }
}

async function main() {
  const cacheHoursEnv = process.env.PROJECTBLUEFIN_RELEASES_CACHE_HOURS;
  const cacheHours =
    cacheHoursEnv !== undefined ? Number(cacheHoursEnv) : DEFAULT_CACHE_HOURS;

  if (seedIsFresh(OUT_PATH, cacheHours)) {
    if (!existsSync(RECENT_OUT_PATH)) {
      const existing = JSON.parse(readFileSync(OUT_PATH, "utf8"));
      writeJson(
        RECENT_OUT_PATH,
        buildRecentReleasesDataset(existing, RECENT_RELEASES_LIMIT),
      );
    }
    console.log(
      `fetch-projectbluefin-releases: cache fresh (<${cacheHours}h), skipping`,
    );
    return;
  }

  const token = githubToken();
  if (!token) {
    const reason =
      "GITHUB_TOKEN or GH_TOKEN is not set; cannot fetch projectbluefin GitHub releases.";
    console.warn(`fetch-projectbluefin-releases: ${reason}`);
    writeUnavailableIfNeeded(reason);
    return;
  }

  try {
    const repos = await fetchOrgReposWithReleases(ORG, token);
    const allReleases = [];
    for (const repoNode of repos) {
      const repoReleases = await fetchRepoReleases(ORG, repoNode, token);
      allReleases.push(...repoReleases);
    }
    const dataset = buildReleasesDataset(allReleases, { org: ORG });
    writeDatasets(dataset);
    console.log(
      `fetch-projectbluefin-releases: wrote ${dataset.totalReleases} releases across ${dataset.repos.length} repositories`,
    );
  } catch (err) {
    const reason = `Failed to fetch projectbluefin GitHub releases: ${err.message}`;
    console.warn(`fetch-projectbluefin-releases: ${reason}`);
    writeUnavailableIfNeeded(reason);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
