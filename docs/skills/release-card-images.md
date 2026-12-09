---
name: release-card-images
version: "1.2"
last_updated: "2026-12-09"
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
https://docs.projectbluefin.io/img/cards/{bluefin,dakota,bluefin-lts}-{light,dark}.png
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

## Core Process

### Every card reads a live source

| Card          | Title           | Mascot          | Source                                                                                       |
| ------------- | --------------- | --------------- | -------------------------------------------------------------------------------------------- |
| `bluefin`     | Bluefin Classic | `bluefin-small` | `static/feeds/bluefin-releases.json` (ublue-os/bluefin) + SBOM enrichment (`bluefin-stable`) |
| `dakota`      | Bluefin         | `dakotaraptor`  | `static/feeds/dakota-releases.json` + SBOM enrichment (fallback: SBOM-only synthesis)        |
| `bluefin-lts` | Bluefin LTS     | `achillobator`  | `static/feeds/bluefin-lts-releases.json` (ublue-os/bluefin-lts) + its SBOM (`bluefin-lts`)   |

Titles follow the image families on [`/images`](/images) and live in `TITLES`
in `scripts/lib/card-template.mjs`. `OsReleaseCard.tsx` uses the same names:
`"Bluefin"` for Dakota, `"Bluefin Classic"` for the stable and daily streams.
Mascots are `static/img/characters/<name>.png`, loaded by
`loadMascotDataUri()` in the generator.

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

### Bluefin LTS reads its versions from the SBOM only

`ublue-os/bluefin-lts` release notes have no "Major packages" table. Each image
gets a `## 📦 <image> Packages` section with optional `### ✨ Added`,
`### ❌ Removed` and `### 🔄 Changed` tables, and **only packages that changed
are listed**. An unchanged kernel or GNOME is absent, and the kernel (swapped in
from akmods) can stay absent across months of release notes while the shipped
image moves ahead. Release notes are therefore never a version source for this
card.

`buildLtsRelease()` in `scripts/lib/card-feed-parser.mjs`:

- walks the feed newest first (handling both Markdown bodies from the GitHub
  Releases API and HTML bodies from the Atom feed fallback) and takes the first
  `lts.YYYYMMDD` release whose own `bluefin-lts` SBOM entry (`lts-YYYYMMDD`)
  carries chip versions;
- takes every header chip from that SBOM entry, and marks a chip changed only
  when the base image's `🔄 Changed` table lists its RPM (`LTS_CHIP_RPMS`);
- counts `updated · added · removed` from the base image (`bluefin`) section
  only, not `bluefin-dx` or other variants. LTS notes carry no commit table, so
  the card shows no commit count.

The `bluefin-lts` stream in `scripts/fetch-github-sbom.js` reads the dated
`lts-YYYYMMDD` tags of `ghcr.io/ublue-os/bluefin`. Its trust entry in
`scripts/lib/signing-trust.js` verifies the image index signature with the
`ublue-os/bluefin-lts` public key: SLSA provenance is attached to each
per-platform digest rather than the dated tag's index, so
`cosign verify-attestation <tag>` finds nothing on the index tag. The LTS SBOM
also lists a stale RPM database from an ostree repository embedded under
`/sysroot`; `isSysrootRpmRecord()` in `scripts/lib/sbom/parser.js` drops records
read solely from `/sysroot/` so `bootc`, `systemd` and `flatpak` report the
versions in `/usr/share/rpm`, not the previous build's embedded copies.

The SBOM stream reaches `static/data/sbom-attestations-frontend.json` through
`update-sbom-cache.yml`. When the cache has no matching `bluefin-lts` entry for
any release in the feed, the generator warns and skips the slug.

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
GH_TOKEN=... node scripts/fetch-feeds.js   # bluefin, bluefin-lts, dakota feeds
curl -s "https://docs.projectbluefin.io/data/sbom-attestations-frontend.json?cb=$RANDOM" \
  -o /tmp/sbom.json
cp static/data/sbom-attestations-frontend.json /tmp/sbom-seed.json
cp /tmp/sbom.json static/data/sbom-attestations-frontend.json
node scripts/generate-card-images.mjs
cp /tmp/sbom-seed.json static/data/sbom-attestations-frontend.json   # always restore
```

Then view every `static/img/cards/*-{light,dark}.png`. Never commit the swapped
seed. When the live JSON lacks a newly added stream before its first scheduled
`update-sbom-cache.yml` run, execute `processStream()` from
`scripts/fetch-github-sbom.js` for that stream alone (requires `oras` and
`cosign` on `PATH`), merge its slim output into the swapped copy, render, and
restore the seed the same way.

`static/data/card-hashes.json` caches a content hash per slug; a card is only
re-rendered when its release data or `scripts/lib/card-template.mjs` changes.
Delete the entry if you need to force a re-render.

### Tests

Parsing lives in `scripts/lib/card-feed-parser.mjs` as pure exported functions
so `scripts/generate-card-images.test.js` can exercise it offline:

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
| "The LTS kernel is in older notes; walk back to it."    | LTS notes list only changes. The kernel can be months stale there; use the SBOM.    |

## Red Flags

- A version string literal anywhere in `scripts/lib/card-template.mjs` or the
  generator.
- A fallback that substitutes an older release when the SBOM lookup is empty.
- An LTS chip version taken from release notes rather than the SBOM entry of
  the same release.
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
- [ ] The `bluefin-lts` chips match the image: compare with the release's
      SBOM entry and the image's `ostree.linux` label, not with the notes.
- [ ] `static/data/sbom-attestations-frontend.json` is restored to the tracked
      seed — `git status` shows it unmodified.
- [ ] The rendered PNG was actually opened and looked at, in both light and dark.

## Sources

- `scripts/generate-card-images.mjs` — the generator; warns and skips a slug on
  empty data rather than falling back.
- `scripts/lib/card-feed-parser.mjs` — pure exported parsing functions,
  including `buildDakotaRelease()`, `parseLtsFeedItem()` and
  `buildLtsRelease()`.
- `scripts/fixtures/bluefin-lts-releases.fixture.json` — trimmed real
  `ublue-os/bluefin-lts` feed items for the offline LTS tests.
- `scripts/fetch-github-sbom.js` (`bluefin-lts` stream),
  `scripts/lib/signing-trust.js` and `scripts/lib/sbom/parser.js`
  (`isSysrootRpmRecord()`) — the LTS SBOM source.
- `scripts/lib/card-template.mjs` — card layout and family `TITLES`; a change
  busts the `card-hashes.json` cache.
- `src/components/OsReleaseCard.tsx` and `src/components/FirehoseFeed.tsx` →
  `getDakotaOsEvent()` — the React-side cards whose family titles and Dakota
  source must agree with the PNGs.
