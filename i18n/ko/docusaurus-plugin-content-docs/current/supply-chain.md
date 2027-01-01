---
title: 공급망 보안
sidebar_label: 공급망 보안
sidebar_position: 3
description: Bluefin 이미지가 Sigstore, SLSA, Syft를 사용해 어떻게 서명·검증·감사되는지 설명합니다.
---

# 공급망 보안

설치하기 전에 Bluefin 데스크톱 이미지 서명을 검증하고 빌드 위임 증명을 확인할 수 있습니다. Bluefin Server의 경우 릴리스 아티팩트의 빌드 위임 증명을 검증하세요.

## 서명 방식

다운로드하는 대상에 따라 검증 방법이 다릅니다.

| 방식                       | 이미지                                                              | 검증                                     |
| -------------------------- | ------------------------------------------------------------------- | ---------------------------------------- |
| **키 기반**                | Bluefin Classic (`ghcr.io/ublue-os/bluefin`, `bluefin-nvidia-open`) | 저장소 공개 키로 `cosign verify` 실행    |
| **키리스 (OIDC/Sigstore)** | 모든 Dakota, 모든 Utah                                              | Rekor 투명성 로그로 `cosign verify` 실행 |
| **키리스 빌드 감사**       | Bluefin Server 릴리스 아티팩트                                      | `gh attestation verify` 실행             |

### Bluefin Classic 검증 (키 기반)

```bash
cosign verify --new-bundle-format=false \
  --key https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub \
  ghcr.io/ublue-os/bluefin:stable
```

:::note

이 페이지의 이미지 서명 검증 명령은 cosign 2.5 이상이 필요합니다. `--new-bundle-format=false` 옵션을 사용하면 cosign 3에서 기본적으로 건너뛰는 기존 `.sig` 서명을 읽을 수 있습니다. 이전 버전의 cosign 2를 사용한다면 이 옵션을 제거하세요. 이 옵션은 더 이상 권장되지 않으며 향후 버전에서 제거될 수 있습니다.

:::

### Dakota 검증 (keyless)

```bash
cosign verify --new-bundle-format=false \
  ghcr.io/projectbluefin/dakota:stable \
  --certificate-identity-regexp="https://github.com/projectbluefin/dakota/.github/workflows/publish.yml" \
  --certificate-oidc-issuer=https://token.actions.githubusercontent.com
```

`stable` 대신 특정 태그(예: `stable-20260501`)를 알려진 안전한 릴리스로 고정하세요.

## SLSA 위임 증명

Bluefin Classic과 Dakota는 이미지와 함께 [SLSA v1](https://slsa.dev/provenance/v1) 위임 증명 감사를 GHCR에 게시합니다. 위임 증명은 항상 서명 저장소의 GitHub Actions OIDC 신원에 따라 keyless로 검증되며, Classic처럼 키로 서명된 이미지에서도 그렇습니다. Utah와 Bluefin Server는 아래를 참고하세요.

위임 증명을 가져와 확인하세요:

```bash
cosign verify-attestation ghcr.io/ublue-os/bluefin:stable \
  --type slsaprovenance1 \
  --certificate-identity-regexp="^https://github.com/ublue-os/bluefin/.github/workflows/" \
  --certificate-oidc-issuer=https://token.actions.githubusercontent.com | jq -r '.payload' | base64 -d | jq
```

### Utah testing 이미지 위임 증명 검증

`<digest>` 자리에는 설치하려는 Utah testing 이미지의 다이제스트를 입력하세요. 다른 변형(`utah-nvidia`, `utah-gaming`, `utah-nvidia-gaming`)을 사용하는 경우 `utah` 이미지 이름을 해당 이름으로 바꾸세요. 감사는 Utah의 testing 브랜치에서 생성되고 Bluefin의 공유 빌드 워크플로우로 서명되어야 합니다.

```bash
gh attestation verify 'oci://ghcr.io/projectbluefin/utah@sha256:<digest>' \
  --repo projectbluefin/utah \
  --source-ref refs/heads/testing \
  --signer-workflow projectbluefin/actions/.github/workflows/reusable-build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

### Bluefin Server 릴리스 위임 증명 검증

Bluefin Server는 릴리스 아티팩트에 대해 키리스 빌드 위임 증명을 게시합니다. GitHub CLI를 사용해 아티팩트가 Server 릴리스 워크플로우에서 빌드되었는지 확인하세요. [릴리스 태그](https://github.com/projectbluefin/server/releases)에서 맨 앞의 `v`를 제외하고, 예시 버전을 설치하려는 버전으로 바꾸세요.

다운로드한 USB 설치 이미지는 드라이브에 기록하기 전에 검증하세요. 파일이 있는 디렉터리에서 명령을 실행하거나 전체 경로를 지정하세요.

```bash
gh attestation verify ./bluefin-server-installer_26.12.5743.raw \
  --repo projectbluefin/server \
  --signer-workflow projectbluefin/server/.github/workflows/build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

GHCR에서 릴리스를 가져오는 경우 레지스트리 아티팩트를 별도로 검증하세요:

```bash
gh attestation verify oci://ghcr.io/projectbluefin/bluefin-server:26.12.5743 \
  --repo projectbluefin/server \
  --signer-workflow projectbluefin/server/.github/workflows/build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

## SBOM

[Syft](https://github.com/anchore/syft) SPDX JSON SBOM이 각 이미지에 OCI 감사로 첨부됩니다. [Images](/images) 페이지에서는 밤마다 이 SBOM에서 추출한 주요 패키지 버전을 표시합니다.

모든 이미지의 SBOM을 가져오세요:

```bash
# Install oras: https://oras.land
oras discover --artifact-type application/vnd.syft+json ghcr.io/ublue-os/bluefin:stable
```

## OpenSSF Scorecard

소스 저장소는 매주 [OpenSSF Scorecard](https://securityscorecards.dev)로 점수를 받습니다. 점수는 [Projects](/donations/projects) 페이지에서 확인할 수 있습니다.

## 도구 체인

| 도구                                         | 역할                                            |
| -------------------------------------------- | ----------------------------------------------- |
| [cosign](https://github.com/sigstore/cosign) | 이미지 서명 및 감사 검증                        |
| [ORAS](https://oras.land)                    | OCI 아티팩트 올리기/가져오기 (SBOM, provenance) |
| [Syft](https://github.com/anchore/syft)      | SBOM 생성                                       |
| [SLSA](https://slsa.dev)                     | 위임 증명 규격                                  |
| [Scorecard](https://securityscorecards.dev)  | 저장소 보안 태도 점수                           |

이 모든 도구는 [CNCF / OpenSSF](https://openssf.org) 생태계의 일부이며, [Projects](/donations/projects) 페이지에서 확인할 수 있습니다.
