---
title: Installation
slug: /installation
---

# Installation Runbook

In order to set yourself up for success, it's useful to plan out your Bluefin installation into phases so that you can avoid common pitfalls and poorly supported configurations. On Linux-friendly hardware, booting into the installation process and clicking through the recommended installer defaults is usually enough. But you can never be too sure—here's the nitty-gritty in case you need it.

:::info[💙 Please do not send your loved ones to this page 💙]

This runbook is for experienced users who are installing Bluefin for someone else. It is intended to be at an advanced technical skill level. Don't forget to [pick a good playlist](/music) for maximum immersion.

:::

This page is a short [runbook](https://www.pagerduty.com/resources/learn/what-is-a-runbook/) for the Bluefin installation process. Read the entirety of this documentation to ensure survival (in case of a raptor attack).

## Support Tiers

Bluefin is purposely designed to follow the state of the art of Linux development, the project optimizes a "golden path" to provide users the best chance to succeed. However sometimes you just get lucky (or unlucky). This section is inspired by Homebrew's [support tiers](https://docs.brew.sh/Support-Tiers). Not all configurations are supported. Here is a quick guide:

### Tier 1 - The best experience

A Tier 1 configuration is considered fully supported. These configurations receive the highest level of coverage and are prioritized.

#### Requirements

- Linux friendly hardware (no external kernel modules required)
  - Linux laptop vendors may or may not fall under this tier.
  - "Our hardware is fully supported in the upstream Linux kernel" ← good
  - "We only support Ubuntu 24.04" ← probably not good
- Software packaged for modern Linuxes (Flatpak for desktop apps, containers for development, etc)

#### Users can expect

- The most reliable and intended Bluefin experience

**Recommendation:** Bluefin

### Tier 2 - You're probably ok

A Tier 2 configuration is not fully supported and may contain compromises due to hardware or software choices.
It can mostly work but may need post-install configuration. Some of these work fine but are put here because the software is delivered by the vendor and not something the team can control like Nvidia drivers.

#### Requirements

- NVidia GPUs on desktops
- Some Linux laptop vendors may fall under this tier
  - Might have good kernel support but needs an external module for a fan controller or some other component
- Locally layered packages or other software configurations not covered in the documentation
- ARM/aarch64 hardware - the core team does not have access to this hardware but generates images for the community

#### Users can expect

- Unreliable upgrades and manual system maintenance
  - The team typically does not take these configurations into account when testing.
- Generally works fine day to day

**Recommendation:** Try Bluefin and see how it runs. Some people make custom images, investigation may be needed.

### Tier 3 - Who knows?

Tier 3 is mostly unsupported - it may work perfectly or be a disaster.

#### Requirements

- Known problematic hardware (Asus and Apple laptops). For 2018–2020 Intel Macs with the T2 security chip, see the community [T2 Mac Installation Guide](/t2-mac).
- Dual GPU laptops with Nvidia hardware
- Old school "good luck with this!" packaging formats
  - .run files, tarballs, and Appimages
  - Anything where the software asks for DKMS
- Exotic hardware in general - in some cases a Tier 3 installation may be used as bragging rights.

#### Users can expect

- Unreliable upgrades and manual system maintenance
  - The team typically does not take these configurations into account when testing.
- "Flaky support" - wireless may or may not work occasionally, suspend/resume issues, etc.

**Recommendation:** Ubuntu or a custom image.

## System Requirements

Review the following considerations before installing Bluefin:

- Use the [Fedora Media Writer](https://docs.fedoraproject.org/en-US/fedora-user-docs/preparing-boot-media/#_fedora_media_writer) to create installation media. Other creation methods may not work properly
  - Use of Ventoy is **unsupported**
- Older BIOS-based systems are **unsupported**; only UEFI systems are supported
- Dual booting off of the same disk is **unsupported**; use a dedicated drive for another operating system and use your BIOS to choose another OS to boot off of
  - Bluefin supports an [installation on an external drive](#alternative-bluefin-to-go-external-drive) if you want to try it on bare metal before committing
- We **strongly recommend** using automated partitioning during installation; manual partitioning is unnecessary unless you are on a multi-disk system
- A stock Bluefin installation is ~12.4 GB (~17.4 GB with developer mode enabled)

### Quick Reference

| Component    | Minimum                              | Recommended                                      |
| ------------ | ------------------------------------ | ------------------------------------------------ |
| **CPU**      | 64-bit x86_64                        | As much as you can spend                         |
| **RAM**      | 16 GB                                | 32 GB+ / As much as you can spend if you use ZFS |
| **Storage**  | 128 GB (SSD only, HDDs are too slow) | As much as you can spend                         |
| **Graphics** | Any modern Intel/AMD GPU             | Any modern GPU except Nvidia Maxwell and older   |
| **Boot**     | UEFI (BIOS unsupported)              | UEFI with Secure Boot                            |

### Disk Usage

This is how much disk space each image of Bluefin by default, this includes the flatpak applications (which can be removed):

#### Bluefin

~12.4 GB / ~17.4 GB with developer mode enabled

### Why 16 GB RAM Minimum?

Bluefin ships with an extensive cloud-native development stack. These workloads typically scale out to replicate entire clusters of computers and demand more resources than typical workloads.

_These requirements ensure smooth operation of Bluefin's integrated development workflow and container-first architecture._

## Alternative: Bluefin to Go (External Drive)

You can install Bluefin on an external drive to get a portable Bluefin installation:

![bluefin-drive](/img/user-attachments/f3ea0252-b0ba-4c68-8566-68cfbdbfc6b2.webp)

**Don't forget to select full disk encryption during installation!**

Use Cases:

- Great way to try Linux; if you like it, move the drive into your main machine without needing to reinstall.
- Or buy a new drive for your PC and put your existing OS in an external case as a backup.
- Temporarily repurposing a machine or trying out hardware before purchasing.
- Sharing a PC without arguing about Linux.
- Homelab and portable development setups.
- Add a Bluefin DX drive to a docked [Bazzite-powered](https://bazzite.gg) handheld.

### Windows to Go

You can also do the inverse: use [Rufus](https://rufus.ie) to install Windows onto an external drive in [Windows to Go](https://en.wikipedia.org/wiki/Windows_To_Go) mode for firmware updates or rare Windows-only software.

## Day 0: Planning

Most pain points can be addressed directly by planning ahead of time. Note that the term "Day" is an abstract—please do not install Bluefin over the course of three days. Typically, an installation should take about twenty minutes.

### All Users

- Is your hardware Linux-friendly?
  - Do you understand the limitations of having an Nvidia GPU (if applicable)?
    - Nvidia Optimus laptops tend to be particularly troublesome
  - Does the hardware require an out-of-tree kernel module? This may lead to long-term maintenance issues
  - Does the software you use require an out-of-tree kernel module?
    - VirtualBox and VMware are not supported
    - Nvidia, Xbox One Controller Support, wl drivers, and v4l2loopback are supported (these are "best effort"; in certain cases we cannot control third-party software that breaks with newer versions of the Linux kernel)
    - [openzfs](https://github.com/openzfs/zfs) is included out of the box. It is used by maintainers regularly and has not yet fallen behind the kernels Bluefin ships. However, we still cannot guarantee this as it is an out-of-tree kernel module
  - Is your wireless card supported by Linux?
    - Poorly supported cards include Broadcom
    - Check [USB-Wifi](https://github.com/morrownr/USB-WiFi) if you are not sure
  - Is your printer/scanner well supported in Linux?
    - [Driverless printers](https://openprinting.github.io/printers/) are strongly recommended; we cannot guarantee every printer will work
    - [Scanner support](http://www.sane-project.org/sane-mfgs.html)
- Is the BIOS/UEFI up to date on the device?
- We recommend having all hardware firmware updates completed and up to date before installation
- Are the applications you depend on well supported on Flathub?
- Does your VPN provider provide a wireguard configuration to import into Network Manager?
- Dedicated disk ready to go?
  - Bluefin does not support dual booting from the same disk
  - Bluefin does not support rebasing from a pre-existing installation of Fedora
- Remember that this is a custom Fedora based image, it does move at a brisk pace compared to something like Ubuntu LTS
- Read this documentation in its entirety, here's some associated upstream documentation:
  - [Homebrew](https://docs.brew.sh/) ([Donate](https://github.com/Homebrew/brew#donations))
  - [Flathub](https://docs.flathub.org/)
  - [bootc](https://bootc.dev/bootc/)

### Developers

- Do you know [how to use containers](https://docker-curriculum.com/#introduction) for development?
- Do you know how to manage [systemd service units](https://systemd.io/) for both the system and user accounts?

## Day 1: Deployment and Configuration

### Deployment

:::info[Download Bluefin]

Download the right ISO from [the website](https://projectbluefin.io/#scene-picker)

:::

- Install the operating system
  - Use the entire disk with automatic partitioning
  - (Optional): [Set up Secure Boot](#secure-boot)
  - (Optional): `ujust rebase-helper` to move to `:stable` or `:testing`
- Set up, test, and **verify backups** - While the system image is reproducible data, your user data in your home folder still needs to be backed up. Bluefin ships with two backup utilities depending on your preference. They are installed as Flatpaks so you can remove the one you don't use. `rclone` ([Donate](https://github.com/sponsors/rclone)) and `restic` ([Donate](https://github.com/sponsors/restic)) are also preinstalled if you prefer command line tools
  - [Deja Dup](https://apps.gnome.org/DejaDup/) ([Donate](https://liberapay.com/DejaDup))
  - [Pika Backup](https://apps.gnome.org/PikaBackup/) ([Donate](https://opencollective.com/pika-backup))
  - Ensure your backups are functional _before_ moving on to configuration

### Configuration

The rest of these steps are user specific configuration and something that we tend to leave up to you. Automating this step is a good place to use tools like [chezmoi](https://www.chezmoi.io/) for dotfile configuration and syncing: `brew install chezmoi`

Since the user space is all in your home directory, any tool you use to automate this step should work as you expect. Ideally, configuration that you might have done at the system level in the past is configured at your user level now, leading to a clean separation between user configuration and the system image.

- Software Installation
  - Use the Bazaar store to install applications
  - (Optional): Install Command line applications via `brew`
- Post-installation Configuration
  - Select/Change default applications as you see fit
  - (Optional) Import your [wireguard configuration via `wg-quick`](https://blogs.gnome.org/thaller/2019/03/15/wireguard-in-networkmanager/) or use the VPN configuration in the network manager GUI
- (Optional) Developer Configuration
  - Open [Control Center](/control-center#features) and enable Developer Mode from the Features page (older images: `ujust devmode`, then `ujust dx-group`)
  - Start VSCode and configure your settings and extensions

## Day 2: Operations and Maintenance

Bluefin strives to make maintenance as straightforward as possible, however many of the automated tasks can be run manually.

- Run a System Upgrade via the menu option or `ujust update` to observe an update and reboot
  - `ujust changelogs` will show incoming changes and updates coming from Fedora
  - `ujust bios` will reboot the machine and enter the BIOS/UEFI menu. This is useful for booting into a Windows drive
- Subscribe to the [blog](/blog)
- Install the [Warehouse application](https://flathub.org/apps/io.github.flattool.Warehouse) (not installed by default) to manage Flatpak lifecycle:
  - Pin to an old version or rollback
  - Easily remove applications at once
- `ujust clean-system` to clean up old containers and unused flatpak runtimes

And one more piece of advice: The more you invest into day 0, the smoother your day 1 will be, which results in an even smoother day 2. After that, it's all bragging rights. The `fastfetch` ([Donate](https://github.com/sponsors/LinusDierheimer)) command will be there to remind you of your milestone:

![image](/img/user-attachments/e1b77128-6aaf-4a95-a9fc-cb1409a176fc.webp)

## Secure Boot

Secure Boot is supported by default on Bluefin. Bluefin chains Fedora's Microsoft-signed shim (`shimx64.efi`) to Bluefin's signed `systemd-boot` bootloader, signed kernel, and signed kernel modules.

The public signing certificate is available in the [Bluefin repository](https://github.com/projectbluefin/dakota/blob/testing/files/boot-keys/modules/linux-module-cert.crt) (`linux-module-cert.crt`, PEM format). Signed Bluefin images also ship it in DER format at `/usr/lib/dakota/secure-boot/dakota-secure-boot.der`, and the live ISO places a copy on its EFI System Partition as `Enroll Dakota Secure Boot key.cer`.

:::note
Signed Bluefin images boot with `lockdown=integrity`, which blocks hibernation and unsigned or locally built kernel modules whether or not Secure Boot is enabled in firmware.
:::

### During installation

The Bluefin live ISO installer enables Secure Boot setup by default and queues Bluefin's signing key for enrollment automatically if it is not already enrolled.

1. On the first reboot after installation, the blue [MokManager UEFI menu](https://docs.fedoraproject.org/en-US/quick-docs/mok-enrollment/#_enrolling_self_signing_key_after_reboot) waits for a keypress (_QWERTY_ keyboard input and navigation).
2. Choose **Enroll MOK** → **Continue** → **Yes**, enter **`dakota`** as the password, and choose **Reboot**.
3. If Secure Boot was disabled during installation, enable it in your UEFI firmware settings after enrolling the key (`ujust bios` reboots directly into UEFI setup).

If Secure Boot is already enabled before booting the live ISO, firmware may launch MokManager on first boot of the USB media. You can enroll `Enroll Dakota Secure Boot key.cer` from the ISO's EFI System Partition (**Enroll key from disk**) or temporarily disable Secure Boot until enrollment completes.

### After installation

If Secure Boot setup was skipped during installation, run:

```sh
ujust enroll-secure-boot-key
```

This command runs `/usr/libexec/dakota-secure-boot enroll`, which:

- Installs Fedora's Microsoft-signed shim, MokManager (`mmx64.efi`), and Bluefin's signed `systemd-boot` onto the EFI System Partition and puts the `Dakota` boot entry first (`dakota-secure-boot-update.service` refreshes these copies automatically on updates).
- Queues `/usr/lib/dakota/secure-boot/dakota-secure-boot.der` for MOK enrollment with the password **`dakota`** and sets `mokutil --timeout -1` so MokManager waits for a keypress.
- If your disk uses TPM2 auto-unlock, temporarily suspends PCR 7 binding across the switchover and reseals it on the first boot with Secure Boot enabled. Make sure you have your disk recovery key or passphrase available before continuing.

After running the command, reboot, finish enrollment in MokManager using the password **`dakota`**, and enable Secure Boot in your UEFI firmware settings.

### Pre-enrolling from another Linux system

To queue Bluefin's signing key from another Linux installation before installing Bluefin, download the certificate, convert it from PEM to DER, and import it with `mokutil`:

```sh
curl -fsSLO https://raw.githubusercontent.com/projectbluefin/dakota/testing/files/boot-keys/modules/linux-module-cert.crt
openssl x509 -in linux-module-cert.crt -outform DER -out dakota-secure-boot.der
sudo mokutil --timeout -1
sudo mokutil --import dakota-secure-boot.der
```

:::note
On a booted Bluefin system, use `ujust enroll-secure-boot-key` instead of bare `mokutil --import`. Bluefin's key is built into the kernel keyring, so `mokutil` skips it without `--ignore-keyring`, and bare `mokutil` does not install the shim chain or UEFI boot entry on the EFI System Partition.
:::

### Verifying Secure Boot status

Check the complete Secure Boot setup (Secure Boot state, shim on the ESP, UEFI boot entry, signing key enrollment, and kernel lockdown mode):

```sh
ujust secure-boot-status
```

To inspect enrolled MOK keys directly with `mokutil`:

```sh
mokutil --list-enrolled
```

Look for `CN=Dakota Secure Boot Signing Key` (`O=Project Bluefin, OU=Dakota`). To test directly against the shipped certificate:

```sh
mokutil --ignore-keyring --test-key /usr/lib/dakota/secure-boot/dakota-secure-boot.der
```

To check Easy Anti-Cheat for Linux v2 readiness:

```sh
ujust check-anticheat
```

### TPM disk unlock

If a firmware update or Secure Boot change causes TPM2 disk unlock to stop working automatically, unlock the disk with your recovery key or passphrase and run:

```sh
ujust reseal-tpm-unlock
```

### Lenovo ThinkPad firmware note

Lenovo ThinkPad users (P, T, X series): Before enabling Secure Boot, go to BIOS (`F1`) → **Security** → **Secure Boot** and enable **"Allow Microsoft 3rd party UEFI CA"**. This setting is required for Fedora's Microsoft-signed shim bootloader used by Bluefin to be recognized by the firmware. Without it, Secure Boot will fail with a violation error.
