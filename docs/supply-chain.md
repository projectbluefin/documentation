---
title: Supply Chain Security
sidebar_label: Supply Chain
sidebar_position: 3
description: How Bluefin images are signed, verified, and attested using Sigstore, SLSA, and Syft.
---

# Supply Chain Security

You can verify Bluefin desktop image signatures and check build provenance before installing. For Bluefin Server, verify the release artifact’s build provenance.

## Signing paradigms

Verification depends on what you download.

| Paradigm                      | Images                                                              | Verification                                |
| ----------------------------- | ------------------------------------------------------------------- | ------------------------------------------- |
| **Key-based**                 | Bluefin Classic (`ghcr.io/ublue-os/bluefin`, `bluefin-nvidia-open`) | `cosign verify` with repo public key        |
| **Keyless (OIDC/Sigstore)**   | All Dakota, all Utah                                                | `cosign verify` with Rekor transparency log |
| **Keyless build attestation** | Bluefin Server release artifacts                                    | `gh attestation verify`                     |

### Verify Bluefin Classic (key-based)

```bash
cosign verify --new-bundle-format=false \
  --key https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub \
  ghcr.io/ublue-os/bluefin:stable
```

:::note

The image signature commands on this page need cosign 2.5 or newer. The `--new-bundle-format=false` option tells cosign to read the legacy `.sig` signature, which cosign 3 otherwise skips. On an older cosign 2 release, remove that option. cosign has deprecated it, so a future release may drop it.

:::

### Verify Dakota (keyless)

```bash
cosign verify --new-bundle-format=false \
  ghcr.io/projectbluefin/dakota:stable \
  --certificate-identity-regexp="https://github.com/projectbluefin/dakota/.github/workflows/publish.yml" \
  --certificate-oidc-issuer=https://token.actions.githubusercontent.com
```

Substitute your specific tag (e.g. `stable-20260501`) for `stable` to pin to a known-good release.

## SLSA provenance

Bluefin Classic and Dakota publish [SLSA v1](https://slsa.dev/provenance/v1) provenance attestations alongside the image in GHCR. Provenance is always verified keylessly through the signing repo's GitHub Actions OIDC identity, even for a key-signed image like Classic. See below for Utah and Bluefin Server.

Fetch and inspect provenance:

```bash
cosign verify-attestation ghcr.io/ublue-os/bluefin:stable \
  --type slsaprovenance1 \
  --certificate-identity-regexp="^https://github.com/ublue-os/bluefin/.github/workflows/" \
  --certificate-oidc-issuer=https://token.actions.githubusercontent.com | jq -r '.payload' | base64 -d | jq
```

### Verify Utah testing image provenance

Use the digest of the Utah testing image you plan to install in place of
`<digest>`. Replace the image name `utah` if you use another variant
(`utah-nvidia`, `utah-gaming`, or `utah-nvidia-gaming`). The attestation must
come from Utah’s testing branch and be signed by Bluefin’s shared build workflow.

```bash
gh attestation verify 'oci://ghcr.io/projectbluefin/utah@sha256:<digest>' \
  --repo projectbluefin/utah \
  --source-ref refs/heads/testing \
  --signer-workflow projectbluefin/actions/.github/workflows/reusable-build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

### Verify Bluefin Server release provenance

Bluefin Server publishes keyless build provenance for its release artifacts.
Use the GitHub CLI to check that the artifact was built by the Server release
workflow. Replace the example version with the one you plan to install, omitting
the leading `v` from the [release tag](https://github.com/projectbluefin/server/releases).

Verify the downloaded USB installer before writing it to a drive. Run the
command from the directory containing the file or supply its full path.

```bash
gh attestation verify ./bluefin-server-installer_26.12.5743.raw \
  --repo projectbluefin/server \
  --signer-workflow projectbluefin/server/.github/workflows/build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

If you pull the release from GHCR, verify the registry artifact separately:

```bash
gh attestation verify oci://ghcr.io/projectbluefin/bluefin-server:26.12.5743 \
  --repo projectbluefin/server \
  --signer-workflow projectbluefin/server/.github/workflows/build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

## SBOM

A [Syft](https://github.com/anchore/syft) SPDX JSON SBOM is attached to each image as an OCI attestation. The [Images](/images) page surfaces key package versions extracted from these SBOMs nightly.

Fetch the SBOM for any image:

```bash
# Install oras: https://oras.land
oras discover --artifact-type application/vnd.syft+json ghcr.io/ublue-os/bluefin:stable
```

## OpenSSF Scorecard

Source repositories are scored weekly by [OpenSSF Scorecard](https://securityscorecards.dev). Scores are surfaced on the [Projects](/donations/projects) page.

## Toolchain

| Tool                                         | Role                                       |
| -------------------------------------------- | ------------------------------------------ |
| [cosign](https://github.com/sigstore/cosign) | Image signing and attestation verification |
| [ORAS](https://oras.land)                    | OCI artifact push/pull (SBOMs, provenance) |
| [Syft](https://github.com/anchore/syft)      | SBOM generation                            |
| [SLSA](https://slsa.dev)                     | Provenance specification                   |
| [Scorecard](https://securityscorecards.dev)  | Repository security posture scoring        |

These are all part of the [CNCF / OpenSSF](https://openssf.org) ecosystem and are highlighted on the [Projects](/donations/projects) page.
