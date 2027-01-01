---
name: skill-improvement
version: "1.1"
last_updated: "2026-09-06"
id: skill-improvement
one_line_purpose: Capture learnings and durable patterns into docs/skills/.
entry_point: docs/skills/skill-improvement.md
category: meta
status: active
tags: [skills, improvement, documentation, conventions]
description: >-
  The two-output rule for this repository: every session ships the work and the
  learning. Use when finishing a task, when you hit a workaround worth
  remembering, or when tempted to write a changelog.
metadata:
  type: policy
---

# Skill improvement

The factory gets smarter only if agents write back what they learn. Without
that, every session starts from zero.

## When to Use

- Use when finishing a non-trivial implementation, fix, or documentation task.
- Use when a workaround, convention, or failure mode would be expensive for the
  next agent to rediscover.
- Use before creating a changelog or session note to route the learning to a
  maintained skill instead.

## When NOT to Use

- Do not use for read-only research or audits that produce no repository output.
- Do not record facts that are obvious from the source, task-specific status,
  or personal and sensitive information.

## Core Process

1. Ship the requested work and verify it.
2. Extract one reusable, non-obvious lesson from the work.
3. Put that lesson in the smallest relevant `docs/skills/` file.
4. Update the applicable agent instruction file when the lesson changes how an
   agent must investigate, validate, design, or ship work.
5. Commit the skill and agent-instruction updates with the work in the same
   pull request.
6. Re-read the skill as a new agent and remove status reports, dates, and
   resolved issue lists.

## The two-output rule

Every session produces two outputs:

1. **The work** — the PR, fix, or feature.
2. **The learning** — what a future agent needs to know, in the relevant skill
   and, when applicable, agent instructions.

Output 1 without output 2 means the factory did not improve. The learning goes
in `docs/skills/` and any applicable agent instructions, in the **same pull
request**, never a follow-up.

## What earns a skill file

Something non-obvious, repeatable, and expensive to rediscover. Two real
examples from this repository:

- `npm run prettier-lint` cannot pass — roughly 150 files already fail it, so
  the gate is per-path. An agent that does not know this either wastes a cycle
  or reformats the repository and buries its own diff.
- A tracked data seed cannot use file mtime as a cache key, because `git
checkout` stamps every tracked file with the current time and the TTL never
  expires in CI. This cost a shipped build before it was caught.
- For generated multi-stream caches, freshness and provenance are separate
  checks: parse the payload's `generatedAt`, then require every stream the
  current upstream data would emit and verify each stream's source marker
  before short-circuiting. A newly populated optional stream must invalidate a
  fresh older cache until the output is rebuilt.
- **Run prettier before the final test run, not after.** Formatting rewraps
  long lines, so any assertion that reads whole lines can pass locally and then
  fail in CI. This broke a production deploy once already; the fix is to parse
  the thing you are asserting on rather than its layout.
- When a service transforms what you publish, **fetch the transformed result
  back and diff it against the source**. The hive sanitizes a custom stylesheet
  server-side; four rounds of "looks right in the repository" shipped a theme
  that rendered as a no-op, and only the diff showed which rules had been
  silently discarded and why.
- Music playlist metadata is ignored build output, while cached playlist
  thumbnails under `static/img/playlists/` are tracked. Adding a playlist
  requires updating both `docs/music.md` and the `PLAYLISTS` list in
  `scripts/fetch-playlist-metadata.js`, running `npm run fetch-playlists`, and
  committing only the new thumbnail. For a playlist that uses custom local
  cover art instead of YouTube's thumbnail, set `localThumbnail` on its
  `PLAYLISTS` entry so `npm run fetch-playlists` preserves the tracked file.
- Stream registries are easier to keep correct when exported as a test seam;
  pair each new GHCR stream with a canonical dated-tag fixture so configuration
  and tag matching are verified together.
- Build-time data fetchers must degrade successfully when upstream data is
  missing: preserve a valid cache, otherwise write an explicit
  `unavailable: true` and `stateReason` payload. The top-level error handler
  must use that same fallback path before returning exit 0; handling only the
  normal empty-result branch can still leave consumers without a valid
  generated artifact. A silently empty file makes unavailable data look healthy
  and can still break consumers that expect the generated artifact to exist.
- Dependent SBOM consumers must preserve only generated outputs explicitly
  marked `source: "sbom"` when the upstream cache is unavailable. Preserving a
  legacy feed/API-derived output would keep the build green while violating
  the source-of-truth contract; otherwise write an explicit unavailable
  payload.
- Image catalogs should route every displayed version field, including NVIDIA,
  through the SBOM stream lookup. Release feeds may still provide links or
  timestamps, but they must not provide versions. Cache short-circuiting must
  require the complete current product set and an explicit SBOM provenance
  marker; missing SBOM input must produce an unavailable payload instead of a
  catalog filled with null versions. Keep release URLs in separate metadata so
  they survive source-of-truth migrations.
- SBOM cache validation must require at least one release entry, not just a
  non-empty `streams` object. A structurally valid but unpopulated cache must
  produce an explicit unavailable payload with a no-release reason instead of
  generating products whose versions are all null.
- Multi-stream SBOM fetches must validate the required primary streams before
  replacing a good cache. An aggregate release count can hide a partial run
  where only an optional stream succeeded, so preserve the last complete cache
  until the primary data is present.
- BuildStream-based SPDX SBOMs diverge in schema across products: Dakota emits `bst-element` in `externalRefs`, whereas Bluefin Server emits `collect_manifest` SPDX without `externalRefs` and encodes element paths into `SPDXID`. SBOM parsers must support both the referenceLocator suffix match and exact element prefix matching on `SPDXID` (`SPDXRef-freedesktop-sdk-components-linux-0`), and release backfillers must accept SemVer tags (`vYY.MM.build`) as well as dated tags.
- Bluefin Classic images are published from `ublue-os/bluefin` to `ghcr.io/ublue-os/bluefin` and `ghcr.io/ublue-os/bluefin-nvidia-open`. Verification commands and catalog packages must point to `ublue-os`, not `projectbluefin`.
- OCI container images with detached cosign signatures use `.sig` tag extensions (`sha256-<digest>.sig`) rather than referrers. When validating image signing in CI or scraper pipelines, inspect the actual manifest mediaType: a Sigstore bundle referrer carrying an in-toto SLSA predicate proves build provenance, not container key-signing.
- Match the provenance command to the published subject. Pass a local path to
  `gh attestation verify` for a downloaded release file and an `oci://` reference
  for a registry artifact. For reusable workflows, verify the source repository
  and ref separately from the signer workflow.
- Troubleshooting and system diagnostics use `ublue-os/tap/linux-mcp-server`
  and Goose. Keep diagnostics zero-auth and local-first; external SaaS accounts
  and internal cluster/lab endpoints must never appear in public
  troubleshooting documentation.
- Contributor agents query the org knowledge base and live Hive state via the
  public MCP endpoint at `https://mcp.projectbluefin.io/mcp` (`search_knowledge`,
  `get_factory_status`, `get_work_queue`). Searches must remain keyword-specific
  and never dump the full corpus; results cap at 25 entries to protect agent
  context windows.
- Sidebar categories in `sidebars.ts` reference doc IDs, which match document
  filenames without extensions under `docs/` rather than markdown slugs or
  headings. When moving docs such as `artwork` and `music` out of existing
  categories into dedicated categories like "Lore", keep `sidebars.ts`
  formatting minimal and verify document IDs against the active docs manifest.
- When a workflow changes on its main guide, check related entry points such as
  installation guides for the old command or location. Readers may reach the
  same setup through more than one page, so updating only the feature guide can
  leave stale directions in place.

- When documenting the Node.js minimum, check the engine ranges in the lockfile
  for both production dependencies and development tools. The contributor setup
  must account for the development tools even when the site runtime can use an
  older release. Keep the root engine metadata in the manifest and lockfile in sync.

Each is invisible from the source alone. Each would be paid again by the next
agent. That is the bar.

## Common Rationalizations

| Rationalization                                         | Reality                                                                           |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| "I'll write the skill up in a follow-up PR."            | You won't, and the next agent pays the same cost. Same PR or it did not happen.   |
| "This was obvious, it doesn't need writing down."       | You found it by trial and error. That is the definition of not obvious.           |
| "There's no skill file for this area."                  | Then create one. A missing file is the gap, not the excuse.                       |
| "I know this library well enough to skip Context7."     | Training data on library APIs goes stale silently. Fetch it and cite the ID.      |
| "The existing skill is close enough."                   | Audit it against the spec in [`../SKILL.md`](../SKILL.md). Missing Red Flags and  |
|                                                         | Verification are the usual gaps.                                                  |
| "I'll note it in a changelog file instead."             | Changelog files are banned here. Git history has the what; skills carry the rule. |
| "The mistake was mine, not the docs' — nothing to fix." | If the docs did not prevent it, the docs have a gap. Write the rule that would.   |

## Red Flags

- The session ends with implementation changes but no skill and agent
  instruction updates when the lesson applies to both.
- A skill contains dates, resolved work items, live status, or a running
  backlog.
- The learning is a summary of changed files rather than an operating rule.
- A future agent would need to infer the workaround from commit history.

## What does not earn one

A restatement of what the code already says. A summary of a task. A list of
files changed. If a reader could learn it faster by opening the file, it is not
a skill.

## Banned

- **Changelog files.** `IMPROVEMENTS.md`, `CHANGELOG.md`, `CHANGES.md`,
  `SESSION.md` and friends. Agents append to them instead of updating skills,
  and the result is a stale log beside skill files nobody maintained. Delete on
  sight.
- **Session notes in the repository.** `NOTES.md`, `PLAN.md`, `TODO.md`,
  progress files. They become stale context that misleads every future agent.
  Session state lives in the agent's session folder.
- **"Append here" instructions.** Any document inviting an append is a
  hallucination magnet. Route to `docs/skills/<file>.md` instead.

## Verification

- [ ] The skill has frontmatter with a name and trigger-bearing description.
- [ ] The skill explains when to use it and when not to use it.
- [ ] The skill contains a numbered core process.
- [ ] The learning is timeless, reusable, and free of session state.
- [ ] The skill update is committed with the implementation.

## Before marking work done

- [ ] Discovered a workaround, pattern, or convention?
- [ ] Skill file updated, or created and added to [`docs/SKILL.md`](../SKILL.md)?
- [ ] Committed in this same pull request?

## A caveat specific to this repository

`docs/` is mounted at `routeBasePath: "/"`, so every file here **publishes** to
[docs.projectbluefin.io](https://docs.projectbluefin.io/). Skills are written for a public audience.
Internal design reasoning belongs in `adr/` at the repository root, which does
not publish.

When maintaining the Sync Folder guide, keep device pairing and folder sharing
as separate steps: accepting a device does not automatically share a folder.
Preserve the Bluefin menu entry points supplied by maintainers, and link to
Syncthing's upstream guide for general configuration rather than expanding the
desktop guide into a full application manual.

## Sources

- [Syncthing getting started guide](https://docs.syncthing.net/intro/getting-started.html):
  device pairing and folder sharing are separate configuration steps.
- `/addyosmani/agent-skills` via Context7: canonical skill anatomy and section
  requirements.
- `scripts/fetch-github-sbom.js` and `scripts/fetch-github-sbom.test.js`: GHCR
  stream configuration and tag-matching tests.
