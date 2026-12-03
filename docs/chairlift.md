---
title: Control Center
description: Desktop system management tool for Bluefin covering updates, Homebrew apps, local AI agents, developer tools, customization, and maintenance.
slug: /control-center
---

Control Center is the desktop system management application for Bluefin. The project, repository, binary, and Homebrew cask are named Chairlift.

Built with GTK4 and Libadwaita, Control Center gives system administrators and users a single interface for system updates, Homebrew packages, local AI models, developer tooling, desktop customization, and system maintenance. Controls automatically adapt to what is installed on the host and what the administrator configuration enables.

---

## Setup Assistant

![Control Center Setup Assistant](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/0-setup.png)

On Bluefin, Setup Assistant opens at first login until completed or dismissed. You can reopen it at any time from Setup Assistant in the application menu, or by running `chairlift --setup` (alias `--first-run`).

The assistant walks through Welcome, Livery, Features, Apps, and Agents, skipping any page unavailable on the host. Bluefin CLI for Bash is selected by default unless previously disabled; selecting Next on the Features step applies that choice and waits for completion. Selecting Back preserves your choices without applying changes, and Dismiss Setup (or `Escape`) skips the tour without undoing prior completion.

---

## Updates

![Control Center Updates page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/1-updates.png)

The Updates page consolidates update status and actions into a single view:

- **One-button updates**: A single primary button switches between Check Again, Update All, and Retry Failed across all available sources. A failing source does not block the others, and long runs send a desktop notification when finished.
- **Update sources**: Groups System Updates (System Components and Operating System via `bootc`) and Apps and Tools (Applications via Flatpak including runtimes and extensions, Developer Tools via Homebrew, and Printer Drivers where supported). Missing or admin-disabled sources are hidden from the main list.
- **Preferences** (`Ctrl+,`): Lets users toggle individual update sources on or off. Sources disabled by an administrator or unavailable on the host are shown as disabled with the reason.
- **Background activity**: When an update, download, cleanup, or collection install is running, a spinner appears in the title bar. Clicking it opens Activity to show active tasks, downloader status, and progress estimates.
- **Automatic updates**: Toggles the host's `uupd.timer` background update unit where shipped.
- **System details and diffs**: Displays the currently booted image and any staged deployment behind Details, provides Download System Update, and lets you inspect pending package additions, removals, or upgrades under What's Changing (Compare).
- **Per-source actions and tap trust**: The Applications and Developer Tools rows list pending updates individually. If a Homebrew package comes from an untrusted tap (Homebrew 6+), Manage Source Trust lets you trust individual packages or the entire tap without root.
- **Advanced**: Holds Get Updates Early (release channel switch) and Graphics Driver (NVIDIA variant switch) when a valid target image exists. Both stage a `bootc` switch and require a reboot.

---

## Apps

![Control Center Apps page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/2-applications.png)

The Apps page focuses on curated collections and Homebrew package management:

- **App collections**: Expandable collections with per-app checkboxes and a Select All button. Each entry labels its origin (Homebrew, Brew Tap, or Flathub). Already-installed entries are marked and locked, and Install Selected handles tap trust automatically.
- **Installed apps and command-line tools**: Lists installed Homebrew casks and explicitly requested formulae, hiding dependency-only formulae. Packages can be uninstalled with confirmation, and formulae can be pinned or unpinned.
- **Backup**: Export Package List writes a `Brewfile` to your home directory (`~/Brewfile`), replacing any existing file.

---

## Agents

![Control Center Agents page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/3-agents.png)

The Agents page manages local AI inference and troubleshooting tools in user space without administrator privileges:

- **Agent Mode**: Installs [llmman](https://github.com/llmmanorg/llmman) via Homebrew and runs it as a systemd user service bound to `127.0.0.1:17434` with its web shell and prompt history disabled. Newly opened apps and terminals receive `OLLAMA_HOST`. Turning Agent Mode off stops the service while keeping the software and downloaded models intact.
- **Active Model and Manage Models**: Selects the active downloaded model once the server is ready, or opens `llmman`'s model manager to pull, remove, and test models.
- **Troubleshooting**: Configures Goose Desktop and `linux-mcp-server` via Homebrew (`x86_64` only for Goose Desktop), providing read-only access to host logs, services, and network state alongside Project Bluefin knowledge base search. Control Center writes an isolated profile on launch so your personal Goose config is untouched. You can also launch it directly with `chairlift --ask-bluefin` or toggle Show Ask Bluefin in Menu.
- **Contribute to Bluefin**: Launches the Hive contributor appliance in a terminal after preflight checks verify `xdg-terminal-exec`, `ujust`, the `contribute` recipe, `podman`, and a Hive registration file.

---

## Features

![Control Center Features page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/4-features.png)

The Features page exposes system-level capabilities and developer environment toggles:

- **Game Mode**: Stages a `bootc` switch between standard and gaming OS images (Steam, Gamescope, Open Gaming Collective kernel) with a reboot confirmation. Flatpaks are left untouched.
- **Terminal (Bluefin CLI)**: Enables or removes managed Bash integration (`ugrep`, Starship, `zoxide`, `direnv`, `mise`, and `eza`/`bat`/`ug` aliases) while preserving personal configuration. Fish and Zsh are not modified.
- **Desktop integrations**: Toggles GNOME Quick Settings extensions for Tailscale Integration and Sync Folder Integration (experimental) without installing or starting the underlying services.
- **Developer Mode** (also `chairlift --dx-mode`): Grants `docker`, `incus-admin`, `libvirt`, and `dialout` group membership (effective at next login) and installs the `devcontainer` CLI via Homebrew. When configured, it can also install the Pulp feed reader and stage developer feeds. Includes an independent Monospace Fonts collection, WSL Mode (`nsl` or Lima Ubuntu LTS VMs, requiring hardware virtualization and `/dev/kvm`), Enable Docker (rootful system Docker daemon, `docker` CLI with `buildx` and `compose`, and optional VS Code extensions), and individual install rows for Visual Studio Code, VSCodium, JetBrains Toolbox, Cursor, Antigravity, and Zed.
- **Printers**: Runs user-scoped containerized printer drivers (Ghostscript, PostScript, HPLIP, and Gutenprint) with per-driver USB Printer assignment and a Manage button for the local CUPS web interface.
- **Compass**: Installs the keyboard-first `Super+Space` launcher from FlatPark (`x86_64` only).
- **Optional features**: Displays distribution-defined Updex toggles when present.

---

## Hardware

![Control Center Hardware page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/5-hardware.png)

The Hardware page appears only on supported ASUS laptops and Framework machines (hidden elsewhere, including ASUS desktop motherboards):

- **ASUS laptops**: Installs `asusctl` (prompting graphically for your password) and ROG Control Center, enables `asusd.service`, and displays the ASUS top-bar logo.
- **Framework systems**: Manages `framework_tool`, Framework Wallpapers, the Framework top-bar logo, natural scroll, 125% Laptop 13 display text scaling, and the Framework Desktop audio profile.

---

## Livery

![Control Center Livery page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/6-livery.png)

The Livery page handles visual customization with live previews:

- **Profile Picture**: Sets your login and lock screen avatar to one of Project Bluefin's dinosaurs via AccountsService (or saves to your home folder when AccountsService is unavailable).
- **Wallpapers**: Installs the Valhalla slideshow app and More Dinosaurs extra wallpapers from Bluefin's Homebrew tap, converting SVG, JPEG XL, and AVIF assets into PNGs in your user data directory.
- **App Launcher Icon**: Replaces the GNOME Show Applications or KDE Plasma Kickoff icon using the Simple Icons catalog or a custom SVG.
- **Top Bar Icon** (GNOME only, requires Custom Command Menu): Sets a monochrome foundation or project mark in the top panel, with an option to rotate at login.
- **Files Icon**: Replaces the GNOME Files or KDE Dolphin icon with a color mark from [cncf/artwork](https://github.com/cncf/artwork) or a custom SVG, with an option to rotate at login.

---

## Maintenance

![Control Center Maintenance page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/7-maintenance.png)

The Maintenance page groups cleanup and recovery actions:

- **Free Up Space**: Cleans unused Homebrew downloads and packages and unused Flatpak runtimes without touching installed apps, user files, or containers.
- **Maintenance Tasks**: Runs custom maintenance scripts configured by the system administrator.
- **Powerwash**: Holds destructive or recovery operations under Maintenance → Powerwash. Roll Back reverts to the previous `bootc` OS deployment when available, Powerwash removes Flatpak apps and Distrobox containers while leaving Homebrew packages intact, and Factory Reset reinstalls the operating system (experimental; hidden unless explicitly enabled by an administrator).

---

## Help

![Control Center Help page](https://raw.githubusercontent.com/projectbluefin/chairlift/main/docs/screenshots/8-help.png)

The Help page provides support links and diagnostic tools:

- **Support links**: Shows Browse Documentation, Report a Problem, and Ask for Help when configured.
- **Diagnostics**: System Diagnostics copies OS, image, system version, full build digest, kernel, desktop, and GPU details to the clipboard without including your username or home directory.
- **Feature availability**: When configured groups cannot run due to missing tools (such as Homebrew, Flatpak, or a non-`bootc` host), Why Is Something Missing? explains what each missing feature requires.

---

## Configuration and CLI Reference

### Configuration Precedence

Chairlift reads YAML configuration from the first existing file in this order:

1. `/etc/chairlift/config.yml` (administrator overrides — never overwritten by installs or upgrades)
2. `/usr/share/chairlift/config.yml` (distribution or OS image defaults)
3. `config.dev.yml` beside the executable or in the working directory
4. `config.yml` beside the executable or in the working directory

The first file found is authoritative. If it is unreadable, malformed, or fails schema validation, Chairlift fails closed: it disables all feature groups, logs `CONFIGURATION ERROR`, and displays a persistent error toast naming the file and cause rather than falling back to a lower-priority file.

When all functional groups on a page are disabled (`enabled: false`), that page is omitted from the sidebar and shortcuts (except Help, which always remains visible).

```yaml
# Example: /etc/chairlift/config.yml — disable Agent Mode and cleanup
agents_page:
  agents_group:
    enabled: false

maintenance_page:
  maintenance_freespace_group:
    enabled: false
```

### Command-Line Flags

| Flag                           | Description                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `--dry-run`, `-d`              | Preview UI and operations without modifying the system                             |
| `--setup`, `--first-run`, `-s` | Open the Setup Assistant walkthrough                                               |
| `--ask-bluefin`                | Launch Goose Desktop with the active model, or open Agents showing what is needed  |
| `--prompt-file PATH`           | Prefill Goose's first message from a UTF-8 file (up to 4 KiB) with `--ask-bluefin` |
| `--dx-mode`                    | Open directly to the Developer Mode detail view under Features                     |

### Keyboard Shortcuts

| Shortcut          | Action                                 |
| ----------------- | -------------------------------------- |
| `Ctrl+,`          | Open Preferences                       |
| `Alt+1` … `Alt+N` | Jump to visible pages in sidebar order |
| `Ctrl+?`          | Show keyboard shortcuts dialog         |
| `F1`              | Open Help                              |
| `F10`             | Open main menu                         |
| `Ctrl+Q`          | Quit                                   |

### Upstream Documentation

- [projectbluefin/chairlift](https://github.com/projectbluefin/chairlift) — Source repository and issue tracker
- [Configuration Reference (`CONFIG.md`)](https://github.com/projectbluefin/chairlift/blob/main/CONFIG.md) — Full YAML schema, group keys, and distribution profiles
- [Walkthrough (`docs/walkthrough.md`)](https://github.com/projectbluefin/chairlift/blob/main/docs/walkthrough.md) — Detailed per-screen behavior notes
- [Troubleshooting Reference (`docs/reference.md`)](https://github.com/projectbluefin/chairlift/blob/main/docs/reference.md) — Recovery procedures and operational limits
