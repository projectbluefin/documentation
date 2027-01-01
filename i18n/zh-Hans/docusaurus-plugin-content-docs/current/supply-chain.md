---
title: 供应链安全
sidebar_label: 供应链
sidebar_position: 3
description: Bluefin 镜像如何使用 Sigstore、SLSA 和 Syft 进行签名、验证和出具证明。
---

# 供应链安全

安装前，你可以验证 Bluefin 桌面镜像的签名和构建来源。对于 Bluefin Server，你可以验证发布文件的构建来源。

## 签名方式

请根据下载的内容选择验证方式。

| 签名方式                    | 镜像或发布文件                                                       | 验证方式                                |
| --------------------------- | -------------------------------------------------------------------- | --------------------------------------- |
| **基于密钥**                | Bluefin Classic（`ghcr.io/ublue-os/bluefin`、`bluefin-nvidia-open`） | 使用仓库公钥运行 `cosign verify`        |
| **无密钥（OIDC/Sigstore）** | 所有 Dakota 和 Utah 镜像                                             | 使用 Rekor 透明日志运行 `cosign verify` |
| **无密钥构建证明**          | Bluefin Server 发布文件                                              | `gh attestation verify`                 |

### 验证 Bluefin Classic（基于密钥）

```bash
cosign verify --new-bundle-format=false \
  --key https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub \
  ghcr.io/ublue-os/bluefin:stable
```

:::note

本页的镜像签名验证命令需要 cosign 2.5 或更高版本。`--new-bundle-format=false` 选项让 cosign 读取旧格式的 `.sig` 签名，否则 cosign 3 会跳过这些签名。如果使用较早的 cosign 2 版本，请移除此选项。此选项已弃用，未来版本可能会移除它。

:::

### 验证 Dakota（无密钥）

```bash
cosign verify --new-bundle-format=false \
  ghcr.io/projectbluefin/dakota:stable \
  --certificate-identity-regexp="https://github.com/projectbluefin/dakota/.github/workflows/publish.yml" \
  --certificate-oidc-issuer=https://token.actions.githubusercontent.com
```

将你的具体标签（例如 `stable-20260501`）替换 `stable`，以固定到已知的良好版本。

## SLSA 构建来源

Bluefin Classic 和 Dakota 在 GHCR 中随镜像发布 [SLSA v1](https://slsa.dev/provenance/v1) 构建来源证明。即使镜像本身使用密钥签名（如 Classic），验证构建来源时也始终使用签名仓库的 GitHub Actions OIDC 身份，无需密钥。Utah 和 Bluefin Server 的验证步骤见下文。

获取并检查构建来源证明：

```bash
cosign verify-attestation ghcr.io/ublue-os/bluefin:stable \
  --type slsaprovenance1 \
  --certificate-identity-regexp="^https://github.com/ublue-os/bluefin/.github/workflows/" \
  --certificate-oidc-issuer=https://token.actions.githubusercontent.com | jq -r '.payload' | base64 -d | jq
```

### 验证 Utah testing 镜像的构建来源

将 `<digest>` 替换为你计划安装的 Utah testing 镜像的摘要。如果使用其他版本，请将镜像名 `utah` 替换为 `utah-nvidia`、`utah-gaming` 或 `utah-nvidia-gaming`。证明必须来自 Utah 仓库的 `testing` 分支，并由 Bluefin 的共享构建工作流签名。

```bash
gh attestation verify 'oci://ghcr.io/projectbluefin/utah@sha256:<digest>' \
  --repo projectbluefin/utah \
  --source-ref refs/heads/testing \
  --signer-workflow projectbluefin/actions/.github/workflows/reusable-build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

### 验证 Bluefin Server 发布文件的构建来源

Bluefin Server 为发布文件提供无密钥构建来源证明。使用 GitHub CLI 检查文件是否由 Server 的发布工作流构建。请将示例中的版本号替换为你计划安装的版本号，去掉[发布标签](https://github.com/projectbluefin/server/releases)开头的 `v`。

将下载的 USB 安装镜像写入 U 盘前，请先验证该文件。在文件所在目录运行以下命令，或指定文件的完整路径。

```bash
gh attestation verify ./bluefin-server-installer_26.12.5743.raw \
  --repo projectbluefin/server \
  --signer-workflow projectbluefin/server/.github/workflows/build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

如果从 GHCR 拉取镜像，请单独验证镜像仓库中的发布文件：

```bash
gh attestation verify oci://ghcr.io/projectbluefin/bluefin-server:26.12.5743 \
  --repo projectbluefin/server \
  --signer-workflow projectbluefin/server/.github/workflows/build.yml \
  --predicate-type https://slsa.dev/provenance/v1
```

## SBOM

[Syft](https://github.com/anchore/syft) SPDX JSON SBOM 作为 OCI 证明附加在每个镜像上。[Images](/images) 页面每晚展示从这些 SBOM 中提取的关键包版本。

获取任何镜像的 SBOM：

```bash
# Install oras: https://oras.land
oras discover --artifact-type application/vnd.syft+json ghcr.io/ublue-os/bluefin:stable
```

## OpenSSF Scorecard

源代码仓库每周由 [OpenSSF Scorecard](https://securityscorecards.dev) 打分。分数展示在 [Projects](/donations/projects) 页面上。

## 工具链

| Tool                                         | Role                                       |
| -------------------------------------------- | ------------------------------------------ |
| [cosign](https://github.com/sigstore/cosign) | Image signing and attestation verification |
| [ORAS](https://oras.land)                    | OCI artifact push/pull (SBOMs, provenance) |
| [Syft](https://github.com/anchore/syft)      | SBOM generation                            |
| [SLSA](https://slsa.dev)                     | Provenance specification                   |
| [Scorecard](https://securityscorecards.dev)  | Repository security posture scoring        |

这些都是 [CNCF / OpenSSF](https://openssf.org) 生态系统的一部分，并在 [Projects](/donations/projects) 页面上被突出显示。
