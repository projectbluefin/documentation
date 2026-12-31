/**
 * signing-trust.js
 *
 * Single source of truth for the cosign trust policy of every repo that signs
 * a Project Bluefin image stream.
 *
 * Two independent consumers used to restate this policy in incompatible shapes:
 *   - scripts/fetch-github-sbom.js   (per-stream `keyless` / `cosignKeyUrl` literals)
 *   - scripts/fetch-github-images.js (per-repo KEYLESS_REPOS / KEY_REPOS inside
 *                                     buildSecurityInfo, which renders the
 *                                     `cosign verify` commands shown to users)
 * Nothing gated their agreement, so a signing-model change in one product repo
 * could leave the website publishing a verify command that does not verify.
 * Both now derive from the table below, keyed by signing repo.
 *
 * Fields:
 *   keyless         true  → GitHub OIDC / Sigstore keyless signing.
 *                   false → key-based signing; cosignKeyUrl is required.
 *   cosignKeyUrl    Public key URL for key-based repos, null for keyless ones.
 *   signerIdentity  Certificate identity regexp for a reusable signing workflow.
 *   attestationLive Whether SLSA provenance is published for the image.
 *   githubProvenance Optional GitHub Actions source ref and signer workflow
 *                    for verification with `gh attestation verify`.
 */

const SIGNING_TRUST = {
  // Bluefin Classic: key-based image signature + OCI-published keyless SLSA provenance.
  "ublue-os/bluefin": {
    keyless: false,
    cosignKeyUrl:
      "https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub",
    attestationLive: true,
  },
  // Utah: keyless signing and GitHub build provenance for testing images.
  // It calls a shared workflow, so require its identity and the calling repo.
  "projectbluefin/utah": {
    signerIdentity: String.raw`^https://github\.com/projectbluefin/actions/\.github/workflows/reusable-build\.yml@.+$`,
    keyless: true,
    cosignKeyUrl: null,
    attestationLive: true,
    githubProvenance: {
      sourceRef: "refs/heads/testing",
      signerWorkflow:
        "projectbluefin/actions/.github/workflows/reusable-build.yml",
    },
  },
  // Dakota: keyless signing + live OCI-published SLSA provenance.
  "projectbluefin/dakota": {
    keyless: true,
    cosignKeyUrl: null,
    attestationLive: true,
  },
  // Bluefin Server: keyless signing + live OCI-published SLSA provenance.
  "projectbluefin/server": {
    keyless: true,
    cosignKeyUrl: null,
    attestationLive: true,
  },
};

/**
 * Look up the trust policy for a signing repo.
 *
 * @param {string} keyRepo  "owner/repo" of the source repository for the image.
 * @returns {{keyless: boolean, cosignKeyUrl: string|null, signerIdentity?: string, attestationLive: boolean, githubProvenance?: {sourceRef: string, signerWorkflow: string}}|null}
 *          null when the repo has no declared policy — callers decide whether
 *          that is fatal (spec normalisation) or a no-pipeline render.
 */
function trustForRepo(keyRepo) {
  const entry = SIGNING_TRUST[keyRepo];
  if (!entry) return null;
  const { githubProvenance } = entry;
  return githubProvenance
    ? { ...entry, githubProvenance: { ...githubProvenance } }
    : { ...entry };
}

/**
 * Trust policy for a signing repo, throwing when the repo is undeclared.
 * Used where a silent default would ship a wrong verification command.
 *
 * @param {string} keyRepo
 * @param {string} context  Human-readable location for the error message.
 */
function requireTrustForRepo(keyRepo, context) {
  const entry = trustForRepo(keyRepo);
  if (!entry) {
    throw new Error(
      `No cosign trust policy declared for signing repo "${keyRepo}"` +
        (context ? ` (${context})` : "") +
        ` — add it to scripts/lib/signing-trust.js`,
    );
  }
  return entry;
}

const OIDC_ISSUER = "https://token.actions.githubusercontent.com";

function certificateArgs(keyRepo) {
  const { signerIdentity } = requireTrustForRepo(keyRepo);
  const args = [
    "--certificate-oidc-issuer",
    OIDC_ISSUER,
    "--certificate-identity-regexp",
    signerIdentity || `^https://github.com/${keyRepo}/.github/workflows/`,
  ];
  if (signerIdentity) {
    args.push("--certificate-github-workflow-repository", keyRepo);
  }
  return args;
}

/** Every signing repo with a declared trust policy. */
function knownSigningRepos() {
  return Object.keys(SIGNING_TRUST);
}

module.exports = {
  OIDC_ISSUER,
  certificateArgs,
  SIGNING_TRUST,
  trustForRepo,
  requireTrustForRepo,
  knownSigningRepos,
};
