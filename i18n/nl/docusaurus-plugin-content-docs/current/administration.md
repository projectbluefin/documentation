---
title: Administratorshandleiding
slug: /administration
---

#### Dagelijkse bediening

Bluefin is ontworpen om het leven lang van de hardware te installeren zonder herinstallatie. In tegenstelling tot traditionele besturingssystemen is de image altijd schoon en “puur”, wat upgrades minder problematisch maken. Updates zijn standaard automatisch en onopvallend.

Dit betekent doorgaans dat je je systeem één keer opzet en het daarna zo laat blijven. Waarschijnlijk kom je hier nooit meer terug. 🙂

:::tip

Ik wil dat “defaults-lifestyle”.

-- [Matt Ray](https://www.softwaredefinedtalk.com/hosts/matt)

:::

![Bluefin Desktop Environment Illustration](/img/user-attachments/229f3763-c876-4402-8249-e631303e722b.webp)

## Apps installeren

Gebruik [Bazaar](https://github.com/kolunmi/bazaar) om [toepassingen te installeren uit Flathub](https://flathub.org/). Systeemupdates en -upgrades worden niet door deze applicatie afgehandeld; het scala is beperkt tot het installeren van Flatpaks uit Flathub. Twee Flatpak-beheertools zijn meegeleverd:

- [Warehouse](https://flathub.org/apps/io.github.flattool.Warehouse) biedt toepassingsbeheer.
- [Flatseal](https://flathub.org/apps/com.github.tchx84.Flatseal) is ook meegeleverd voor rechtenbeheer.

## Systeemupdates

Bluefin is ontworpen om “hands off” te zijn. Het systeem controleert elke zes(6) uur op updates. Dit omvat systeemupdates, flatpaks, pet-containers en homebrew.

- De meeste images worden wekelijks gepubliceerd, maar het kan op elk moment een nieuwe update duwen.

Updates worden toegepast wanneer het systeem herstart. Daarom wordt aanbevolen om je apparaat regelmatig uit te zetten als het niet wordt gebruikt, ervoor te zorgen dat kernelupdates worden toegepast. Toepassingsupdates (zoals de browser) gebeuren onafhankelijk hiervan en vereisen geen herstart.

Machinefirmware-updates worden geboden via de Firmware-toepassing.

![Firmware](/img/user-attachments/701d18b2-a40a-432a-ae22-0e3ac29fe191.webp)

### Updates beheren

Selecteer in **Instellingen** → **Netwerk** → een netwerkinstelling **Metered Connection: has data limits or can incur charges** om Bluefin-updates te pauzeren:

![Instellingen → Netwerk → Een netwerkinstelling - `Metered Connection: has data limits or can incur charges` Gemarkeerd](/img/user-attachments/00d04190-3a68-4fd1-8e03-7e97ef3193f2.webp)

## Virtuele particuliere netwerken (VPN)

[Tailscale](https://tailscale.com) is standaard meegeleverd om VPN-diensten te bieden voor zowel desktop- als ontwikkelingsgebruik. [Tailscale is heel nuttig](https://blog.6nok.org/tailscale-is-pretty-useful/).

- [Tailscale gebruiken met Mullvad](https://tailscale.com/docs/features/exit-nodes/mullvad-exit-nodes) — biedt de beste kant-en-klare ervaring
- [Tailscale gebruiken met Docker](https://tailscale.com/docs/features/containers/docker) — voor ontwikkeling
- Tailscale's [YouTube-kanaal](https://www.youtube.com/@Tailscale) heeft veel geweldige tips en trucs
- Goede VPN-providers kunnen Wireguard-configuraties bieden die rechtstreeks in het Netwerkbeheer kunnen worden geïmporteerd; zie hun documentatie voor meer informatie:
  - [NordVPN](https://support.nordvpn.com/hc/en-us/articles/20347784574097-Connecting-to-NordVPN-Linux-Network-Manager)

Er zijn ook VPN-providers op Flathub die een goede ervaring bieden:

- [Mozilla VPN](https://flathub.org/apps/org.mozilla.vpn) ([Donate](https://foundation.mozilla.org/en/?form=donate&gad_source=1))
- [ProtonVPN-client](https://flathub.org/apps/com.protonvpn.www) — beschikbaar op Flathub

Andere VPN-providers die hier niet expliciet worden genoemd, kunnen een minder verpakkingservaring hebben en worden niet aanbevolen. Als je VPN-provider onder deze categorie valt, kan het exporteren van de wireguard-configuratie en deze handmatig importeren de beste aanpak zijn.

## Standaardwaarden overschrijven

Bluefin-systeemstandaarden worden op de base-image geleverd samen met Fedora-configuratie in `/usr/etc`. De meeste hiervan kunnen worden overschreven door een bestand in `/etc` te plaatsen.

Bijvoorbeeld: de Distrobox-configuratie zit in `/usr/etc/distrobox/distrobox.ini`. Je aanpassingsopties worden in `/etc/distrobox/distrobox.ini` geplaatst. Dit is nuttig in situaties waarin je een kopie van het originele bestand als referentie nodig hebt.

Zie de [XDG Base Directory Specification](https://specifications.freedesktop.org/basedir/latest/) voor meer informatie over configuratieopties, in het bijzonder `~/.local` en `~/.config`.

## Communityaliasen en -workarounds

[just](https://just.systems) wordt op Bluefin gebruikt als taskrunner. Dit zijn doorgaans community-hulpaliasen of meer complexe scripts die helpen om sommige taken of initiële opzet te automatiseren. Dit wordt gealiaseerd als `ujust`, zodat je `just` zelf voor je andere projecten kan gebruiken.

### Aan de slag met ujust

- `ujust --choose` — toont elk commando en het script dat wordt uitgevoerd wanneer dat commando wordt gekozen. Nuttig voor het doorbladeren van de beschikbare commando's
- `ujust -n $command` — de `-n` draait een commando in dry-run-modus, nuttig voor het inspecteren van de uitgevoerde commando's

:::tip

Pro-tip, bewaar je eigen taken en aliasen in `~/.Justfile`, en ze zijn ook handig om in de root van je projectbestanden te zetten voor het automatiseren van veelgebruikte taken, zie dit voorbeeld van [Fedora Kinoite](https://gitlab.com/fedora/ostree/ci-test/-/blob/main/justfile?ref_type=heads).

:::

### Samengestelde toolbundels

Bluefin bevat samengestelde CLI-toolcollecties. Deze commando's installeeren samengestelde collecties van tools via Homebrew:

| Commando            | Beschrijving                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `ujust bluefin-cli` | Moderne CLI-tools: atuin, bat, chezmoi, direnv, eza, fd, gh, glab, ripgrep, starship, tealdeer, television, zoxide, en meer |

## Systeemcommando's

| Commando                       | Beschrijving                                                                                                                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ujust update`                 | Manueel het systeem, flatpaks en brew-formules bijwerken                                                                                                                                                                                 |
| `ujust toggle-updates`         | Automatische systeemupdates in- of uitschakelen                                                                                                                                                                                          |
| `ujust changelogs`             | Toont de changelogs voor elk pakket sinds de laatste update                                                                                                                                                                              |
| `ujust bios`                   | Herstart de PC en betreed de BIOS/UEFI. Nuttig voor het draaien van dual-boot-systemen van onafhankelijke schijven                                                                                                                       |
| `ujust bios-info`              | Toont BIOS/UEFI-informatie (fabrikant, productnaam, versie, releasedatum)                                                                                                                                                                |
| `ujust device-info`            | Stuurt de status, flatpak-lijst en systeeminfo naar het CentOS-pastebin en geeft de URL terug naar de terminal. Hiermee kan het eindgebruiker de URL handmatig aankoppelen met hun info zodat anderen hen kunnen helpen bij het debuggen |
| `ujust rebase-helper`          | Interatieve assistent om tussen stromen te wisselen, te rebase naar andere images, of te rollback naar een vorige versie                                                                                                                 |
| `ujust clean-system`           | Ruim ongebruikte containers, volumes en flatpak-runtimes op                                                                                                                                                                              |
| `ujust check-idle-power-draw`  | Meet het idle-powerverbruik van je systeem met powerstat                                                                                                                                                                                 |
| `ujust check-local-overrides`  | Toont bestanden die verschillen tussen `/usr/etc` en `/etc` om lokale aanpassingen te identificeren                                                                                                                                      |
| `ujust logs-this-boot`         | Toont alle systeemlogboeken van de huidige boot                                                                                                                                                                                          |
| `ujust logs-last-boot`         | Toont alle systeemlogboeken van de vorige boot                                                                                                                                                                                           |
| `ujust enroll-secure-boot-key` | Rol de Nvidia-driver & KMOD-handtekeningkey in voor secure boot (wachtwoord: "universalblue")                                                                                                                                            |
| `ujust toggle-user-motd`       | Schakel de weergave van de message of the day in terminal in of uit                                                                                                                                                                      |
| `ujust toggle-tpm2`            | Schakel automatisch LUKS-schijvenloten via TPM in of uit (in- of uitschakelen met optionele PIN)                                                                                                                                         |
| `ujust toggle-iwd`             | Wissel tussen iwd en wpa_supplicant voor Wi-Fi-netwerk (iwd kan doorstroom verbeteren en latentie verlagen)                                                                                                                              |
| `ujust benchmark`              | Draait een eenminutige systembenchmark met stress-ng                                                                                                                                                                                     |
| `ujust powerwash`              | Fabrieksmatig reset dit apparaat naar zijn initiële staat (experimentele functie)                                                                                                                                                        |

## Developer Experience-commando's

| Commando               | Beschrijving                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `ujust devmode`        | Wissel tussen Bluefin en de Developer Experience (bluefin-dx)                                                                        |
| `ujust dx-group`       | Voeg je gebruiker toe aan docker, incus-admin, libvirt en dialout-groepen voor volledige developer-toegang                           |
| `ujust bluefin-cli`    | Installeer Bluefin's samengestelde commandoregelervaring met moderne tools (atuin, bat, eza, fd, ripgrep, starship, zoxide, en meer) |
| `ujust toggle-devmode` | Alias voor `ujust devmode`                                                                                                           |

## Apps-installatiecommando's

| Commando                              | Beschrijving                                                                                              |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `ujust jetbrains-toolbox`             | Installeer [JetBrains Toolbox](https://www.jetbrains.com/toolbox-app/) voor het beheer van JetBrains-IDEs |
| `ujust install-opentabletdriver`      | Installeer of verwijder [OpenTabletDriver](https://opentabletdriver.net/), een open source-tabletdriver   |
| `ujust install-system-flatpaks`       | Installeer de standaard systeemflatpaks (nuttig na een rebase)                                            |
| `ujust install-system-flatpaks-extra` | Installeer extra aanbevolen Flatpak-apps                                                                  |

Merk op dat Bluefin doorgaans probeert de systeem-Justfiles smal af te bakenen; de meeste hiervan zijn workarounds en geen volledig uitgeruste commando's. Ze kunnen worden verwijderd of gewijzigd afhankelijk van het probleem waarvoor ze oorspronkelijk waren bedoeld.

## Extensies beheren

Bluefin gebruikt de [Extension Manager](https://flathub.org/apps/com.mattjakeman.ExtensionManager) van Matthew Jakeman om de desktopextensies te beheren. De toepassing is standaard meegeleverd. Je kan er toegang toe via het [Logo Menu](https://github.com/Aryan20/Logomenu) (bedankt Aryan Kaushik!)

![GNOME Extension Menu Option (opens Extension Manager)](/img/user-attachments/c5ad1637-95c9-4692-8b25-e8ca6248e575.webp)

Dit is nuttig als je besluit dat je sommige van de met Bluefin meegeleverde niet wilt gebruiken.

![Extension Manager - System Extensions Highlight](/img/user-attachments/31255d26-580e-4179-a748-635bfa540e9a.webp)

:::note

In het onwaarschijnlijke geval dat je sessie crasht, worden al je extensies uitgeschakeld. In het zeldige geval dat dit gebeurt, moet je ze mogelijk allemaal weer inschakelen in de extensiebeheer.

:::

## Beheer op afstand

:::note[Help Gewenst]

Deze functie is onvolledig en nodig bijdragers om het een werkelijkheid te maken.

:::

Bluefin en Aurora bevatten Cockpit voor machinebeheer. We hopen meer kant-en-klare beheervorlagen mee te leveren, zie [deze issue](https://github.com/projectbluefin/bluefin/issues) als je geïnteresseerd bent om te volunteeren.

## Verificatie

Deze images zijn getekend met sigstore's [cosign](https://docs.sigstore.dev/cosign/). Bluefin Classic gebruikt key-based signing, verify het dus met de `cosign.pub`-key van [ublue-os/bluefin](https://github.com/ublue-os/bluefin):

```sh
cosign verify --key https://raw.githubusercontent.com/ublue-os/bluefin/main/cosign.pub \
  ghcr.io/ublue-os/bluefin:stable
```

Dakota en Utah zijn keyless getekend — zie [Supply Chain Security](/supply-chain) voor hun verificatiecommando's.
