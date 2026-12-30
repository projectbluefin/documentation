---
name: release-card-images
version: "1.2"
last_updated: "2026-12-16"
id: release-card-images
one_line_purpose: Generate and debug embeddable release card PNG images.
entry_point: docs/skills/release-card-images.md
category: meta
status: active
tags: [release-cards, images, satori, badges]
description: >-
  Generate and debug the embeddable release card PNGs served from /img/cards/.
  Use when a card shows stale or missing version data, when adding a card for a
  new image stream, when changing card layout, or when generate-card-images skips
  a slug.
metadata:
  type: procedure
---

# Release card images

`scripts/generate-card-images.mjs` renders the embeddable PNG cards that other
repositories hotlink from their READMEs:

```
https://docs.projectbluefin.io/img/cards/{bluefin,dakota}-{light,dark}.png
```

The PNGs are gitignored and regenerated during the CI build, so **a card is only
as fresh as the data source it reads**. A card that reads a constant will look
correct forever and be wrong within a month.

## When to Use

- A published card shows the wrong version, or no version.
- Adding a card for a new image stream.
- Changing `scripts/lib/card-template.mjs` layout or styling.
- The generator logs a skipped slug during the build.

## When NOT to Use

- Panels and charts on `/factory` — see
  [`factory-dashboard-content.md`](factory-dashboard-content.md).
- The pinned release cards rendered in React on `/changelogs` — those are
  components, though they must agree with the PNGs (see below).
- Bluefin LTS — Bluefin LTS is retired and intentionally excluded from
  release card images.

## Core Process

### Every card reads a live source

| Card      | Source                                                                                |
| --------- | ------------------------------------------------------------------------------------- |
| `bluefin` | `static/feeds/bluefin-releases.json` + SBOM enrichment                                |
| `dakota`  | `static/feeds/dakota-releases.json` + SBOM enrichment (fallback: SBOM-only synthesis) |

`buildDakotaRelease()` in `scripts/lib/card-feed-parser.mjs` reads the newest
release item from `static/feeds/dakota-releases.json` when present, enriches with
SBOM versions, and falls back to the `dakota-stable` SBOM stream directly.
This mirrors `getDakotaOsEvent()` in `src/components/FirehoseFeed.tsx` — the PNG
and the pinned card on `/changelogs` agree, so keep both pipelines aligned.

`/dakota` renders the same card inline as the React component
(`<LatestOsReleaseCard stream="dakota" />`), refreshed on every Pages build;
the Dakota README no longer needs to hotlink the PNG, and
`scripts/fetch-readmes.mjs` strips it if it does.
On `/changelogs`, Dakota is the single pinned card at the top, titled `"Bluefin"`
while preserving the stylized Dakotaraptor card artwork and accent border.

Two traps in the SBOM cache:

- **The newest entry is often empty.** `packageVersions: {}` shows up for recent
  builds whose attestation has not been scanned yet. Select the newest entry
  that actually carries versions, not the newest entry.
- **No data means no card, not a stale card.** When the cache yields nothing,
  the generator warns and skips the slug rather than falling back to a constant.

### Regenerating and eyeballing a card

The tracked SBOM seed is deliberately small, so local output may lag the live
site. To render exactly what production renders:

```bash
curl -s "https://docs.projectbluefin.io/data/sbom-attestations-frontend.json?cb=$RANDOM" \
  -o /tmp/sbom.json
cp static/data/sbom-attestations-frontend.json /tmp/sbom-seed.json
cp /tmp/sbom.json static/data/sbom-attestations-frontend.json
node scripts/generate-card-images.mjs
cp /tmp/sbom-seed.json static/data/sbom-attestations-frontend.json   # always restore
```

Then view `static/img/cards/dakota-light.png`. Never commit the swapped seed.

`static/data/card-hashes.json` caches a content hash per slug. The hash includes
the release data, `scripts/lib/card-template.mjs`, and the installed versions of
both `satori` (which creates the drawing) and `@resvg/resvg-js` (which turns it
into a PNG). Upgrading either renderer therefore redraws cached cards. Delete an
entry if you need to force a re-render.

The `pages.yml` Actions cache key also includes `package-lock.json`, so a
renderer dependency update saves a fresh cache entry after the cards are
redrawn. Keep that cache input in sync with the renderers that affect the PNG.

### Tests

Parsing and card hashing live in pure exported functions under `scripts/lib/`,
so `scripts/generate-card-images.test.js` can exercise parsing and renderer
version invalidation offline:

```bash
node --test scripts/generate-card-images.test.js
```

## Common Rationalizations

| Rationalization                                         | Reality                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| "The newest SBOM entry is the one to use."              | The newest entry is often `packageVersions: {}`. Pick the newest entry with data.   |
| "I'll hardcode the version until the feed is fixed."    | A constant renders correct today and wrong next month, with nothing to catch it.    |
| "No data — I'll fall back to the last known version."   | No data means no card. A stale card is a false claim; a missing one is honest.      |
| "The card renders locally, so it's right."              | The tracked seed lags production. Render against the live JSON before believing it. |
| "I updated the PNG, the `/changelogs` card can follow." | They publish the same claim. Disagreeing sources are a bug in both.                 |

## Red Flags

- A version string literal anywhere in `scripts/lib/card-template.mjs` or the
  generator.
- A fallback that substitutes an older release when the SBOM lookup is empty.
- A committed `static/data/sbom-attestations-frontend.json` that came from the
  live-site swap instead of the tracked seed.
- `buildDakotaRelease()` changed without the matching change to
  `getDakotaOsEvent()` in `src/components/FirehoseFeed.tsx`.
- Parsing logic added directly to the generator rather than to the exported
  functions in `scripts/lib/card-feed-parser.mjs`.

## Verification

- [ ] `node --test scripts/generate-card-images.test.js` passes.
- [ ] Every card's version came from a live source, not a literal.
- [ ] An empty SBOM lookup skips the slug rather than emitting a stale card.
- [ ] The Dakota PNG and the `/changelogs` pinned card report the same version.
- [ ] `static/data/sbom-attestations-frontend.json` is restored to the tracked
      seed — `git status` shows it unmodified.
- [ ] The rendered PNG was actually opened and looked at, in both light and dark.

## Sources

- `scripts/generate-card-images.mjs` — the generator; warns and skips a slug on
  empty data rather than falling back.
- `scripts/lib/card-feed-parser.mjs` — pure exported parsing functions,
  including `buildDakotaRelease()`.
- `scripts/lib/card-template.mjs` — card layout; a change busts the
  `card-hashes.json` cache.
- `src/components/FirehoseFeed.tsx` → `getDakotaOsEvent()` — the React-side
  Dakota source the PNG must agree with.
