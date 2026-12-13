---
title: Administrator-Handbuch
slug: /administration
---

#### Täglicher Betrieb

Bluefin ist dafür ausgelegt, für die Lebensdauer der Hardware ohne Neuinstallation installiert zu werden. Im Gegensatz zu herkömmlichen Betriebssystemen ist das Image immer unverändert und „sauber“, wodurch Upgrades weniger problematisch sind. Updates sind standardmäßig automatisch und still.

Das bedeutet in der Regel, dass du dein System einmal einrichten kannst und es dann so bleibt. Dann musst du wahrscheinlich nie mehr hierher zurückkommen. 🙂

:::tip

I want that "defaults lifestyle".

-- [Matt Ray](https://www.softwaredefinedtalk.com/hosts/matt)

:::

![Bluefin-Desktop-Umgebung-Illustration](/img/user-attachments/229f3763-c876-4402-8249-e631303e722b.webp)

## Anwendungen installieren

Verwende [Bazaar](https://github.com/kolunmi/bazaar), um [Anwendungen aus Flathub zu installieren](https://flathub.org/). System-Updates und Upgrades werden nicht von dieser Anwendung verwaltet; ihr Umfang wurde auf die Installation von Flatpaks aus Flathub reduziert. Zwei Flatpak-Verwaltungswerkzeuge sind enthalten:

- [Warehouse](https://flathub.org/apps/io.github.flattool.Warehouse) bietet Anwendungsverwaltung.
- [Flatseal](https://flathub.org/apps/com.github.tchx84.Flatseal) ist ebenfalls für die Berechtigungsverwaltung enthalten.

## System-Updates

Bluefin ist so konzipiert, dass es „ohne Zutun“ funktioniert. Das System prüft alle sechs (6) Stunden auf Updates. Dies umfasst System-Updates, Flatpaks, Pet-Container und Homebrew.

- Die meisten Images werden wöchentlich veröffentlicht, wir können aber jederzeit ein neues Update herausgeben.

Updates werden beim Neustart des Systems angewendet. Daher wird empfohlen, dein Gerät regelmäßig auszuschalten, wenn es nicht benutzt wird, um sicherzustellen, dass Kernel-Updates angewendet werden. Anwendungs-Updates (wie der Browser) erfolgen unabhängig davon und erfordern keinen Neustart.

Maschinen-Firmware-Updates werden über die Firmware-Anwendung bereitgestellt.

![Firmware](/img/user-attachments/701d18b2-a40a-432a-ae22-0e3ac29fe191.webp)

### Updates verwalten

Gehe in **Einstellungen** → **Netzwerk** → einer Netzwerkeinstellung und setze **Metered Connection: has data limits or can incur charges**, um Bluefin-Updates zu pausieren:

![Einstellungen → Netzwerk → einer Netzwerkeinstellung - `Metered Connection: has data limits or can incur charges` Hervorhebung](/img/user-attachments/00d04190-3a68-4fd1-8e03-7e97ef3193f2.webp)

## Virtuelle Private Netzwerke (VPN)

[Tailscale](https://tailscale.com) ist standardmäßig enthalten, um VPN-Dienste sowohl für Desktop- als auch für Entwicklungs-Anwendungsfälle bereitzustellen. [Tailscale ist ziemlich nützlich](https://blog.6nok.org/tailscale-is-pretty-useful/).

- [Tailscale mit Mullvad verwenden](https://tailscale.com/docs/features/exit-nodes/mullvad-exit-nodes) - bietet die beste Out-of-the-Box-Erfahrung
- [Tailscale mit Docker verwenden](https://tailscale.com/docs/features/containers/docker) - für die Entwicklung
- Tailscales [YouTube-Kanal](https://www.youtube.com/@Tailscale) hat viele großartige Tipps und Tricks
- Gute VPN-Anbieter stellen Wireguard-Konfigurationen bereit, die direkt in den Network Manager importiert werden können; sieh in deren Dokumentation für weitere Informationen:
  - [NordVPN](https://support.nordvpn.com/hc/en-us/articles/20347784574097-Connecting-to-NordVPN-Linux-Network-Manager)

Es gibt auch VPN-Anbieter auf Flathub, die eine gute Erfahrung bieten:

- [Mozilla VPN](https://flathub.org/apps/org.mozilla.vpn) ([Spenden](https://foundation.mozilla.org/en/?form=donate&gad_source=1))
- [ProtonVPN-Client](https://flathub.org/apps/com.protonvpn.www) - auf Flathub verfügbar

Andere VPN-Anbieter, die hier nicht explizit erwähnt werden, bieten möglicherweise eine schlechte Paketierungserfahrung und werden nicht empfohlen. Wenn dein VPN-Anbieter in diese Kategorie fällt, ist möglicherweise der Export der Wireguard-Konfiguration und der manuelle Import der beste Ansatz.

## System-Standardeinstellungen überschreiben

Bluefin-Systemstandards werden auf dem Basis-Image zusammen mit der Fedora-Konfiguration in `/usr/etc` ausgeliefert. Die meisten davon können überschrieben werden, indem eine Datei in `/etc` abgelegt wird.

Zum Beispiel befindet sich die Distrobox-Konfiguration in `/usr/etc/distrobox/distrobox.ini`. Deine Anpassungsoptionen werden in `/etc/distrobox/distrobox.ini` abgelegt. Dies ist nützlich, wenn du eine Kopie der Originaldatei als Referenz benötigst.

Sieh in die [XDG Base Directory Specification](https://specifications.freedesktop.org/basedir/latest/) für weitere Informationen zu Konfigurationsoptionen, insbesondere `~/.local` und `~/.config`.

## Community-Aliase und Workarounds

[just](https://just.systems) wird als Task-Runner auf Bluefin verwendet. Dies sind üblicherweise Community-Bequemlichkeits-Aliase oder komplexere Skripte, die helfen, einige Aufgaben oder Ersteinrichtung zu automatisieren. Dies ist als `ujust` aliasiert, damit du `just` selbst für deine anderen Projekte verwenden kannst.

### Erste Schritte mit ujust

- `ujust --choose` - Zeigt jeden Befehl und das Skript, das ausgeführt wird, wenn dieser Befehl gewählt wird. Nützlich, um die verfügbaren Befehle zu durchsuchen
- `ujust -n $command` - Das `-n` führt einen Befehl im Dry-Run-Modus aus, was nützlich ist, um die ausgeführten Befehle zu inspizieren

:::tip

Profi-Tipp: Halte deine eigenen Tasks und Aliase in `~/.Justfile`, und sie eignen sich auch gut, um sie im Stammverzeichnis deiner Projektdateien abzulegen, um gängige Tasks zu automatisieren; sieh dir dieses von [Fedora Kinoite](https://gitlab.com/fedora/ostree/ci-test/-/blob/main/justfile?ref_type=heads) an.

:::

### Kuratierte Tool-Bundles

Bluefin enthält kuratierte CLI-Tool-Sammlungen. Diese Befehle installieren kuratierte Sammlungen von Tools via Homebrew:

| Befehl              | Beschreibung                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ujust bluefin-cli` | Moderne CLI-Tools: atuin, bat, chezmoi, direnv, eza, fd, gh, glab, ripgrep, starship, tealdeer, television, zoxide und mehr |

### Systembefehle

| Befehl                         | Beschreibung                                                                                                                                                                                                                                         |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ujust update`                 | System, Flatpaks und Brew-Formeln manuell aktualisieren                                                                                                                                                                                              |
| `ujust toggle-updates`         | Automatische System-Updates aktivieren oder deaktivieren                                                                                                                                                                                             |
| `ujust changelogs`             | Changelogs für jedes Paket seit dem letzten Update anzeigen                                                                                                                                                                                          |
| `ujust bios`                   | Den PC neu starten und in das BIOS/UEFI wechseln. Nützlich für Dual-Boot-Systeme mit unabhängigen Festplatten                                                                                                                                        |
| `ujust bios-info`              | BIOS/UEFI-Informationen anzeigen (Hersteller, Produktname, Version, Veröffentlichungsdatum)                                                                                                                                                          |
| `ujust device-info`            | Sendet den Status, die Flatpak-Liste und Systeminformationen an den CentOS-Pastebin und gibt die URL im Terminal aus. Dies ermöglicht es dem Endnutzer, die URL mit seinen Informationen bequem einzufügen, damit andere beim Debuggen helfen können |
| `ujust rebase-helper`          | Interaktiver Assistent zum Wechseln zwischen Streams, Rebase auf andere Images oder Zurückrollen auf eine frühere Version                                                                                                                            |
| `ujust clean-system`           | Nicht verwendete Container, Volumes und Flatpak-Runtimes aufräumen                                                                                                                                                                                   |
| `ujust check-idle-power-draw`  | Leerlaufleistungsaufnahme deines Systems mit powerstat messen                                                                                                                                                                                        |
| `ujust check-local-overrides`  | Dateien anzeigen, die sich zwischen `/usr/etc` und `/etc` unterscheiden, um lokale Anpassungen zu identifizieren                                                                                                                                     |
| `ujust logs-this-boot`         | Alle System-Logmeldungen vom aktuellen Boot anzeigen                                                                                                                                                                                                 |
| `ujust logs-last-boot`         | Alle System-Logmeldungen vom vorherigen Boot anzeigen                                                                                                                                                                                                |
| `ujust enroll-secure-boot-key` | Den Nvidia-Treiber- & KMOD-Signierschlüssel für Secure Boot enrollen (Passwort: „universalblue“)                                                                                                                                                     |
| `ujust toggle-user-motd`       | Anzeige der „Message of the Day“ im Terminal umschalten                                                                                                                                                                                              |
| `ujust toggle-tpm2`            | Automatisches LUKS-Disk-Unlock via TPM umschalten (aktivieren/deaktivieren mit optionaler PIN)                                                                                                                                                       |
| `ujust toggle-iwd`             | Zwischen iwd und wpa_supplicant für WLAN-Netzwerke wechseln (iwd kann Durchsatz verbessern und Latenz reduzieren)                                                                                                                                    |
| `ujust benchmark`              | Einen einminütigen System-Benchmark mit stress-ng ausführen                                                                                                                                                                                          |
| `ujust powerwash`              | Diesen Rechner auf den Anfangszustand zurücksetzen (experimentelles Feature)                                                                                                                                                                         |

### Developer-Experience-Befehle

| Befehl                 | Beschreibung                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ujust devmode`        | Zwischen Bluefin und der Developer Experience (bluefin-dx) umschalten                                                                |
| `ujust dx-group`       | Deinen Benutzer zu den Gruppen docker, incus-admin, libvirt und dialout für vollen Entwicklerzugriff hinzufügen                      |
| `ujust bluefin-cli`    | Bluefins kuratiertes Command-Line-Erlebnis mit modernen Tools installieren (atuin, bat, eza, fd, ripgrep, starship, zoxide und mehr) |
| `ujust toggle-devmode` | Alias für `ujust devmode`                                                                                                            |

### Befehle zur Anwendungsinstallation

| Befehl                                | Beschreibung                                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `ujust jetbrains-toolbox`             | [JetBrains Toolbox](https://www.jetbrains.com/toolbox-app/) zur Verwaltung von JetBrains-IDEs installieren                        |
| `ujust install-opentabletdriver`      | [OpenTabletDriver](https://opentabletdriver.net/), einen Open-Source-Treiber für Grafiktabletts, installieren oder deinstallieren |
| `ujust install-system-flatpaks`       | Die Standard-System-Flatpaks installieren (nützlich nach einem Rebase)                                                            |
| `ujust install-system-flatpaks-extra` | Zusätzliche empfohlene Flatpak-Anwendungen installieren                                                                           |

Generell versucht Bluefin, die System-Justfiles fein abzugrenzen; die meisten davon sind Workarounds und keine vollwertigen Befehle. Sie können entfernt oder geändert werden, je nachdem, welches Problem sie ursprünglich lösen sollten.

## Erweiterungen verwalten

Bluefin verwendet den [Extension Manager](https://flathub.org/apps/com.mattjakeman.ExtensionManager) von Matthew Jakeman zur Verwaltung der Desktop-Erweiterungen. Die Anwendung ist standardmäßig enthalten. Du kannst sie über das [Logo-Menü](https://github.com/Aryan20/Logomenu) aufrufen (danke Aryan Kaushik!)

![GNOME-Erweiterungsmenü-Option (öffnet Extension Manager)](/img/user-attachments/c5ad1637-95c9-4692-8b25-e8ca6248e575.webp)

Dies ist nützlich, wenn du entscheidest, dass du einige der mit Bluefin gebündelten Erweiterungen nicht verwenden möchtest.

![Extension Manager - Systemerweiterungen Hervorhebung](/img/user-attachments/31255d26-580e-4179-a748-635bfa540e9a.webp)

:::note

In dem unwahrscheinlichen Fall, dass deine Session abstürzt, werden alle deine Erweiterungen deaktiviert. In dem seltenen Fall, dass dies passiert, musst du möglicherweise alle im Erweiterungs-Manager wieder aktivieren.

:::

## Fernverwaltung

:::note[Helfer gesucht]

Dieses Feature ist unvollständig und benötigt Mitwirkende, um es Realität werden zu lassen

:::

Bluefin und Aurora enthalten Cockpit zur Maschinenverwaltung. Wir hoffen, weitere Out-of-the-Box-Verwaltungsvorlagen aufzunehmen; bitte [sieh dir dieses Issue an](https://github.com/projectbluefin/bluefin/issues), wenn du dich freiwillig beteiligen möchtest.

## Verifizierung

Diese Images sind mit sigstores [cosign](https://docs.sigstore.dev/cosign/) signiert. Bluefin Classic verwendet schlüsselbasierte Signierung, also verifiziere es mit dem `cosign.pub`-Schlüssel aus [ublue-os/bluefin](https://github.com/ublue-os/bluefin):

```sh
cosign verify --key https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub \
  ghcr.io/ublue-os/bluefin:stable
```

Dakota und Utah sind stattdessen schlüssellos signiert — siehe [Supply Chain Security](/supply-chain) für deren Verifizierungsbefehle.
