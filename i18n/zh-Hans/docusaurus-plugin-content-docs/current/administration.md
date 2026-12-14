---
title: 管理员指南
slug: /administration
---

#### 日常运维

Bluefin 设计为在硬件的整个生命周期中安装而无需重新安装。与传统操作系统不同，镜像始终是"干净"的，使升级更少出问题。更新默认是自动且静默的。

这通常意味着你可以一次性设置好系统，然后让它保持那样。然后你可能永远不需要再回到这里。🙂

:::tip

我想要那种"默认生活方式"。

-- [Matt Ray](https://www.softwaredefinedtalk.com/hosts/matt)

:::

![Bluefin Desktop Environment Illustration](/img/user-attachments/229f3763-c876-4402-8249-e631303e722b.webp)

## 安装应用

使用 [Bazaar](https://github.com/kolunmi/bazaar) [从 Flathub 安装应用](https://flathub.org/)。系统更新和升级不由这个应用处理，它的范围已缩减为只从 Flathub 安装 Flatpak。包含两个 Flatpak 管理工具：

- [Warehouse](https://flathub.org/apps/io.github.flattool.Warehouse) 提供应用管理。
- [Flatseal](https://flathub.org/apps/com.github.tchx84.Flatseal) 也包含在内用于权限管理。

## 系统更新

Bluefin 设计为"放手不管"。系统每六（6）小时检查一次更新。这包括系统更新、flatpak、pet container 和 homebrew。

- 大多数镜像每周发布，但我们可能在任何时候推送新更新。

更新在系统重启时应用。因此，建议在不使用设备时定期关机，以确保内核更新被应用。应用更新（如浏览器）独立于此发生，不需要重启。

机器固件更新通过 Firmware 应用提供。

![Firmware](/img/user-attachments/701d18b2-a40a-432a-ae22-0e3ac29fe191.webp)

### 管理更新

在 **Settings** → **Network** → 某个 network setting 中，将 **Metered Connection: has data limits or can incur charges** 设置为暂停 Bluefin 更新：

![Settings → Network → A network setting - `Metered Connection: has data limits or can incur charges` Highlight](/img/user-attachments/00d04190-3a68-4fd1-8e03-7e97ef3193f2.webp)

## 虚拟专用网络（VPN）

[Tailscale](https://tailscale.com) 默认包含在内，为桌面和开发使用场景提供 VPN 服务。[Tailscale is pretty useful](https://blog.6nok.org/tailscale-is-pretty-useful/)。

- [Using Tailscale with Mullvad](https://tailscale.com/docs/features/exit-nodes/mullvad-exit-nodes) - 提供最好的开箱即用体验
- [Using Tailscale with Docker](https://tailscale.com/docs/features/containers/docker) - 用于开发
- Tailscale 的[YouTube channel](https://www.youtube.com/@Tailscale)有很多很好的技巧和窍门
- 好的 VPN 提供商可能提供可以直接导入到 Network Manager 的 Wireguard 配置，查看他们的 documentation 获取更多信息：
  - [NordVPN](https://support.nordvpn.com/hc/en-us/articles/20347784574097-Connecting-to-NordVPN-Linux-Network-Manager)

Flathub 上也有 VPN 提供商会提供良好的体验：

- [Mozilla VPN](https://flathub.org/apps/org.mozilla.vpn) ([Donate](https://foundation.mozilla.org/en/?form=donate&gad_source=1))
- [ProtonVPN client](https://flathub.org/apps/com.protonvpn.www) - 在 Flathub 上可用

其他在这里没有明确提到的 VPN 提供商可能有较差的打包体验，不推荐。如果你的 VPN 提供商属于这一类，那么导出 wireguard 配置并手动导入可能是最好的方法。

## 覆盖系统默认值

Bluefin 系统默认值随基础镜像一起提供，Fedora 配置在 `/usr/etc` 中。大多数可以通过在 `/etc` 中放置文件来覆盖。

例如，Distrobox 配置在 `/usr/etc/distrobox/distrobox.ini`。你的定制选项将放在 `/etc/distrobox/distrobox.ini`。这在某些情况下有用，当你需要原始文件的副本作为参考时。

查看 [XDG Base Directory Specification](https://specifications.freedesktop.org/basedir/latest/) 获取关于配置选项的更多信息，特别是 `~/.local` 和 `~/.config`。

## 社区别名与变通方法

[just](https://just.systems) 在 Bluefin 上作为任务运行器使用。这些通常是社区便利别名，或更复杂的脚本来帮助自动化一些任务或初始设置。它被别名为 `ujust`，这样你就可以用 `just` 本身来处理你的其他项目。

### 开始使用 ujust

- `ujust --choose` - 显示每个命令以及选择该命令时正在执行的脚本。用于浏览可用命令很有用
- `ujust -n $command` - `-n` 将以 dry-run 模式运行命令，用于检查正在运行的命令很有用

:::tip

提示，把你自己任务和别名放在 `~/.Justfile` 中，把它们放在你项目文件的根目录来自动化常见任务也很方便，看看来自 [Fedora Kinoite](https://gitlab.com/fedora/ostree/ci-test/-/blob/main/justfile?ref_type=heads) 的这个示例。

:::

### 精选工具包

Bluefin 包含精选的 CLI 工具集合。这些命令通过 Homebrew 安装精选的工具集合：

| 命令              |  Description                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ujust bluefin-cli` | 现代 CLI 工具：atuin、bat、chezmoi、direnv、eza、fd、gh、glab、ripgrep、starship、tealdeer、television、zoxide 等 |

### 系统命令

| 命令                        |  Description                                                                                                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ujust update`                 | 手动更新系统、flatpak 和 brew 公式                                                                                                                                                           |
| `ujust toggle-updates`         | 启用或禁用自动系统更新                                                                                                                                                                        |
| `ujust changelogs`             | 显示每个包自上次更新以来的变更日志                                                                                                                                                        |
| `ujust bios`                   | 重启 PC 并进入 BIOS/UEFI。用于从独立磁盘运行双启动系统                                                                                                                |
| `ujust bios-info`              | 显示 BIOS/UEFI 信息（制造商、产品名称、版本、发布日期）                                                                                                                                 |
| `ujust device-info`            | 将状态、flatpak 列表和系统信息发送到 CentOS pastebin，并将 URL 返回到终端。这允许终端用户方便地粘贴他们的 URL 以便帮助他们调试 |
| `ujust rebase-helper`          | 交互式助手，用于在流之间切换、rebase 到不同镜像，或回滚到之前的版本                                                                                                   |
| `ujust clean-system`           | 清理未使用的容器、卷和 flatpak 运行时                                                                                                                                                         |
| `ujust check-idle-power-draw`  | 使用 powerstat 测量你系统的空闲功耗                                                                                                                                                      |
| `ujust check-local-overrides`  | 显示 `/usr/etc` 和 `/etc` 之间不同的文件，以识别本地定制                                                                                                                             |
| `ujust logs-this-boot`         | 显示当前启动的所有系统日志消息                                                                                                                                                                |
| `ujust logs-last-boot`         | 显示上次启动的所有系统日志消息                                                                                                                                                               |
| `ujust enroll-secure-boot-key` | 为 secure boot 注册 Nvidia 驱动 & KMOD 签名密钥（密码：`universalblue`）                                                                                                                           |
| `ujust toggle-user-motd`       | 开关终端中每日消息的显示                                                                                                                                                              |
| `ujust toggle-tpm2`            | 通过 TPM 自动 LUKS 磁盘解锁的开关（启用/禁用，可选 PIN）                                                                                                                                      |
| `ujust toggle-iwd`             | 在 iwd 和 wpa_supplicant 之间切换 Wi-Fi 网络（iwd 可以提高吞吐并降低延迟）                                                                                                        |
| `ujust benchmark`              | 使用 stress-ng 运行一分钟的系统基准测试                                                                                                                                                                 |
| `ujust powerwash`              | 将此设备工厂重置为初始状态（实验性功能）                                                                                                                                             |

### 开发者体验命令

| 命令                |  Description                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `ujust devmode`        | 在 Bluefin 和开发者体验（bluefin-dx）之间切换                                                               |
| `ujust dx-group`       | 把你的用户加入 docker、incus-admin、libvirt 和 dialout 组以获得完整的开发者访问权限                                    |
| `ujust bluefin-cli`    | 使用现代工具（atuin、bat、eza、fd、ripgrep、starship、zoxide 等）安装 Bluefin 精选的命令行体验 |
| `ujust toggle-devmode` | `ujust devmode` 的别名                                                                                                      |

### 应用安装命令

| 命令                               |  Description                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `ujust jetbrains-toolbox`          | 安装 [JetBrains Toolbox](https://www.jetbrains.com/toolbox-app/) 以管理 JetBrains IDEs              |
| `ujust install-opentabletdriver`   | 安装或卸载 [OpenTabletDriver](https://opentabletdriver.net/)，一个开源的 tablet 驱动 |
| `ujust install-system-flatpaks`    | 安装默认系统 flatpak（在 rebase 后有用）                                          |
| `ujust install-system-flatpaks-extra` | 安装额外的推荐的 flatpak 应用                                                       |

请注意，一般来说 Bluefin 尽量保持系统的 Justfiles 范围精细，其中大多数是变通方法而非完整的命令。它们可能根据它们最初旨在解决的问题被移除或更改。

## 管理扩展

Bluefin 使用 Matthew Jakeman 的 [Extension Manager](https://flathub.org/apps/com.mattjakeman.ExtensionManager) 来管理桌面扩展。该应用默认包含在内。你可以通过 [Logo Menu](https://github.com/Aryan20/Logomenu)（感谢 Aryan Kaushik！）访问它。

![GNOME Extension Menu Option (opens Extension Manager)](/img/user-attachments/c5ad1637-95c9-4692-8b25-e8ca6248e575.webp)

如果你决定不想使用一些随 Bluefin 捆绑的扩展，这很有用。

![Extension Manager - System Extensions Highlight](/img/user-attachments/31255d26-580e-4179-a748-635bfa540e9a.webp)

:::note

在极 unlikely 的情况下你的会话崩溃，那么你所有的扩展都会被禁用。在罕见情况下发生这种事时，你可能需要在扩展管理器中把它们全部重新打开。

:::

## 远程管理

:::note[Help Wanted]

这个功能不完整，需要贡献者来实现它

:::

Bluefin 和 Aurora 包含 Cockpit 用于机器管理。我们希望包含更多开箱即用的管理模板，如果你有兴趣志愿参与，请[查看这个 issue](https://github.com/projectbluefin/bluefin/issues)。

## 验证

这些镜像使用 sigstore 的 [cosign](https://docs.sigstore.dev/cosign/) 签名。Bluefin Classic 使用基于密钥的签名，因此使用来自 [ublue-os/bluefin](https://github.com/ublue-os/bluefin) 的 `cosign.pub` 密钥来验证：

```sh
cosign verify --key https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub \
  ghcr.io/ublue-os/bluefin:stable
```

Dakota 和 Utah 使用 keyless（无密钥）签名——参见 [Supply Chain Security](/supply-chain) 获取它们的验证命令。
