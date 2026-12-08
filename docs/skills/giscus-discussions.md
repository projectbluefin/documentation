---
name: giscus-discussions
version: "1.7"
last_updated: "2026-12-08"
id: giscus-discussions
one_line_purpose: Verify, recover, and archive blog Giscus discussion threads.
entry_point: docs/skills/giscus-discussions.md
category: meta
status: active
tags: [giscus, github-discussions, blog, comments]
description: >-
  Verify, recover, and archive Bluefin blog Giscus Discussions. Use when a
  published blog post has no comments, the Open Discussion on New Blog Post
  workflow fails or skips, or a source Discussion must be replaced by its blog
  post.
metadata:
  type: procedure
  context7-sources:
    - /websites/github_en_graphql
---

# Giscus Discussions

## When to Use

Use this procedure after publishing a Bluefin blog post when:

- the `Open Discussion on New Blog Post` workflow fails, or succeeds without
  creating a Discussion;
- the post’s Giscus comment area cannot find its Discussion;
- an existing draft Discussion must point readers to the published post.

## When NOT to Use

Do not use this procedure to change the Giscus component, its repository,
mapping, category, or styling. Do not create a Discussion for a draft post, and
do not archive the source Discussion before the published post and its comment
Discussion are both verified.

## Core Process

1. Confirm the post is live at
   `https://docs.projectbluefin.io/blog/<slug>/` and that its HTML includes
   `giscus`.
2. Inspect the matching `Open Discussion on New Blog Post` workflow run, and
   read its log rather than its conclusion. The workflow triggers via
   `workflow_run` after `Deploy to GitHub Pages` succeeds on `main`, diffs
   `blog/*.md` and `blog/*.mdx` from the previous successful `Deploy to GitHub Pages`
   `push` run to `HEAD` (so non-blog deploys never re-scan old blog posts while
   superseded back-to-back merges are still covered), checks
   `projectbluefin/discussions` via both `repository.discussions` and `search`
   (without `type:discussion`, which breaks GraphQL `search(type: DISCUSSION)`),
   and polls `https://docs.projectbluefin.io/blog/<slug>/` for HTTP `200` before
   creating the Discussion. It mints a short-lived
   token using the org-level **MergeRaptor** GitHub App
   (`secrets.MERGERAPTOR_APP_ID` and `secrets.MERGERAPTOR_PRIVATE_KEY` via
   `actions/create-github-app-token`, scoped to `projectbluefin/discussions`
   with `discussions: write`). If the token is unavailable, the job logs
   `MergeRaptor app token is not available` and exits green so an unprovisioned
   environment never blocks `main`. A green run carrying that line created no
   Discussion. The normal fix is to ensure MergeRaptor has `discussions: write`
   on `projectbluefin` (org installation `115719940`, repository selection
   `all`) and `MERGERAPTOR_APP_ID` / `MERGERAPTOR_PRIVATE_KEY` are accessible,
   then rerun the workflow. Do not create a replacement token, GitHub App, or
   credential scheme.
3. Search `projectbluefin/discussions` for the exact title
   `<post title>` (without ` | Bluefin`, since `src/theme/ThemeProvider/TitleFormatter/index.tsx` strips that suffix from `og:title`). If it already exists, verify its body contains the
   expected SHA-1 marker and do not create a duplicate.
4. If the post is live, the workflow cannot run with its existing secret, and
   an authorized maintainer must recover the thread immediately, use GitHub
   GraphQL with the maintainer’s existing authenticated `gh` account. Obtain
   the repository and category IDs from
   `src/components/GiscusComments/index.tsx`; they are the source of truth for
   the configured Giscus target.
5. Create the Discussion with the exact title `<post title>` (matching `og:title`, which has no ` | Bluefin` suffix) and a
   body containing:

   ```md
   A new blog post is up: **[<post title>](https://docs.projectbluefin.io/blog/<slug>)**

   Read it and join the conversation below! 🦕

   <!-- sha1: <sha1 of "<post title>"> -->
   ```

   Calculate the marker from the complete title:

   ```sh
   printf %s '<post title>' | sha1sum
   ```

   GitHub’s documented `createDiscussion` mutation requires `repositoryId`,
   `categoryId`, `title`, and `body`:

   ```graphql
   mutation (
     $repositoryId: ID!
     $categoryId: ID!
     $title: String!
     $body: String!
   ) {
     createDiscussion(
       input: {
         repositoryId: $repositoryId
         categoryId: $categoryId
         title: $title
         body: $body
       }
     ) {
       discussion {
         id
         url
       }
     }
   }
   ```

6. Query the created Discussion and confirm its exact title, canonical post
   link, SHA-1 marker, and comment count. A count of zero is valid for a new
   post. The marker is required because the site maps Giscus with
   `mapping="og:title"` and `strict="1"`.
7. Query the source Discussion with
   `repository.discussion(number: <number>)` and use the returned GraphQL `id`
   for `updateDiscussion` and `closeDiscussion`. Its REST numeric `id` is not
   accepted by those mutations.
8. Only after the Giscus Discussion is verified, replace the source draft
   Discussion body with links to the live post and comment Discussion, then
   close it. Use GitHub GraphQL `updateDiscussion` and `closeDiscussion`
   mutations when the REST update endpoint is unavailable to the authenticated
   maintainer.

## Common Rationalizations

| Rationalization                                                    | Reality                                                                                                                                                                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “The workflow failed, but the post is live, so comments can wait.” | A strict Giscus mapping has no discussion to attach to. Create or recover the exact matching Discussion before closing the source thread.                                                             |
| “A similar title is close enough.”                                 | Giscus strict mode matches the exact `og:title` hash. Use the exact `<post title>` without adding a `\| Bluefin` suffix.                                                                              |
| “I can make a new token to unblock this.”                          | The supported automation uses the org-level MergeRaptor GitHub App (`MERGERAPTOR_APP_ID` / `MERGERAPTOR_PRIVATE_KEY`). Fix its `discussions: write` permission; do not add another credential scheme. |
| “The workflow run is green, so the secret must be configured.”     | The job exits green by design when the token is absent. Read the log for the skip notice before concluding the automation ran.                                                                        |
| “The original discussion can be closed first.”                     | Readers lose the migration path until the post and its comments are both live. Archive it last.                                                                                                       |

## Red Flags

- The workflow reports a created Discussion that does not exist in
  `projectbluefin/discussions`. A green run whose log carries the
  `MergeRaptor app token is not available` skip notice is the documented
  unprovisioned-token path, not a silent success.
- The Giscus title differs from the exact `<post title>` (for example, by adding ` | Bluefin`).
- A GraphQL `search(type: DISCUSSION)` query includes `type:discussion` in the query string — that qualifier causes GitHub Search to return zero results and silently bypasses duplicate detection.
- The Discussion body lacks its SHA-1 marker.
- More than one Discussion exists with the exact blog-comment title.
- The source draft Discussion is closed before the live post and comment
  Discussion are verified.

## Verification

- [ ] The live post returns successfully and includes the Giscus integration.
- [ ] Exactly one matching Discussion exists in `projectbluefin/discussions`.
- [ ] Its title, canonical post URL, and SHA-1 marker match the published post.
- [ ] The comment count has been checked; zero is recorded as a valid initial state.
- [ ] The source Discussion links to both the post and Giscus Discussion, then
      is closed.

## Sources

- GitHub GraphQL API Discussions guide, verified through Context7:
  [`/websites/github_en_graphql`](https://docs.github.com/en/graphql/guides/using-the-graphql-api-for-discussions)
