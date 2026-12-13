---
slug: /bluefin-dx
---

# Developer Mode

The Bluefin Developer Experience (`bluefin-dx`) is a dedicated developer image with bundled tools. Unlike traditional Linux systems, the operating system and developer environment are explicitly and purposely separated. This means that tooling is not installed on the host, and is instead containerized, in a virtual machine, or scoped to the user's home directory. It is designed to meet the following use cases:

Bluefin endeavors to ship:

- The world's most powerful [cloud native developer environment](https://landscape.cncf.io/)
- Full virtualization support centered around QEMU/KVM, as well as support for Docker and Incus

:::info[Stronger Together]

There are [15.6 million cloud native developers](https://www.cncf.io/announcements/2025/11/11/cncf-and-slashdata-survey-finds-cloud-native-ecosystem-surges-to-15-6m-developers/) in the world. Our workflow is based on the development lessons learned from these techniques

:::

## The Cloud Native Development Approach

Bluefin goes "all in" on cloud native development and is used differently than a traditional distribution such as Ubuntu:

- Development is done containers, common container patterns include:
  - [Devcontainers](https://containers.dev/) with VSCode, Jetbrains, or neovim
  - [Podman Desktop](https://podman-desktop.io/docs/intro) for container development with a graphical (GUI) interface. Here's [an example of a podman/vscode setup](https://podman-desktop.io/blog/2025/05/05/vs-code-with-podman-desktop) - these extensions are included in Bluefin
  - [Podman](https://podman.io/docs) or [Docker](https://docs.docker.com/reference/cli/docker/) command line container management.
- Command line applications are installed using [homebrew](https://brew.sh)
- Preconfigured ad-hoc containers for Ubuntu, Fedora, and Wolfi are included. Use whichever distribution you want.

This differs from traditional distributions by making the development process operating system agnostic. There is no equivalent to `apt install php` on Bluefin; development is done with `podman` or `docker` directly via an IDE.

We also believe in easy access to other thriving ecosystems like Python via `uv`. We throw in the towel on "one Linux system package manager to rule them all" because these ecosystems are giants themselves. Critics will say we ship too many package managers, we say we don't ship package managers, we ship _ecosystems that users want_. And these modern package managers are designed for a world running on containers because that's actually true. And we want it on our desktops out of the box.

:::tip[Why cloud native?]

We picked the cloud native pattern because local development in containers translates to deployment of containers on modern infrastructure.

:::

![image](/img/user-attachments/51415b6c-b7fe-45e9-af74-c01694b26fbe.webp)

The pattern in Bluefin centers around [devcontainers](https://containers.dev). Since devcontainers live in the project's git repository, they can be deployed on any operating system: Linux, macOS, or Windows (via WSL). This facilitates "distributed by default" development and avoids Linux users being "the odd one out" when working with teammates on other operating systems.

Each project includes a declarative environment intended to start the user with a "best practice" cloud-native workflow out of the box. The [Ultimate Guide to Dev Containers](https://web.archive.org/web/20260313112015/https://www.daytona.io/dotfiles/ultimate-guide-to-dev-containers) has a good write-up on the advantages of using devcontainers. This means that the development environment is kept in version control instead of coupled to the host.

Homebrew can also be used to install development tools. However, it is recommended to avoid that and declare the project's dependencies in version control. It's so convenient sometimes, [it's okay](https://www.youtube.com/shorts/lKwavoyaaFA).

Mise is a tool that allows you to install specific versions of applications for a project, (such as node 20 in one project, and node 21 in another). You can use the `mise.toml` file in your repository to keep track of what specific tools you require. [These can also be installed globally](https://mise.jdx.dev/configuration.html#global-config-config-mise-config-toml). This can be used similar to devcontainers, but does not require you to switch into a container to use it.

You can always use whatever you want. You do not need to use everything in here in order to be productive -- at the end of the day it's your computer and this is a set of defaults.

## Enabling Developer Mode

You can turn Developer Mode on in the Control Panel: 

![chairlift](https://github.com/user-attachments/assets/3d8b5673-1e87-4892-a973-994a0e7b63ce)

## Features

### Visual Studio Code

- [Dev Containers Documentation](https://code.visualstudio.com/docs/devcontainers/containers) - you can skip most of the installation instructions and go directly to [the tutorial](https://code.visualstudio.com/docs/devcontainers/tutorial#_install-the-extension)
- [Dev Containers Specification](https://containers.dev/)
- [Beginner's Series to: Dev Containers](https://www.youtube.com/watch?v=b1RavPr_878) - great introductory tutorial from the [VS Code YouTube channel](https://www.youtube.com/@code/videos)

The most current [Docker Engine](https://docs.docker.com/engine/) is included by default and is set up to be the default container runtime for VSCode Using [docker compose](https://danielquinn.org/blog/developing-with-docker/) is also a great way to get started in container development and is an option if devcontainers don't fit your style. Note, Docker Desktop is not available, use Podman Desktop for graphical container management.

#### Using Podman with Dev Containers

The Dev Containers extension defaults to Docker. To switch it to Podman, add these settings to VS Code:

```json
"dev.containers.dockerComposePath": "podman-compose"
"dev.containers.dockerPath": "podman"
"dev.containers.dockerSocketPath": "/run/user/1000/podman/podman.sock"
```

Run `systemctl --user status podman.socket` to confirm the socket path for your user ID. For rootful Podman, use `/run/podman/podman.sock`.

### Podman and Podman Desktop

![Podman Desktop](/img/user-attachments/69f64ed1-7fcc-4040-9a3d-12b71308da1b.webp)

[Podman Desktop](https://podman-desktop.io/) is included to provide container management. Check out the Podman Desktop [documentation](https://podman-desktop.io/docs/intro) for more information. All the upstream `podman` tools are included. This is the default system container runtime and is the recommended developer configuration for new users.

### Built-in Performance Tooling

[Sysprof](https://www.sysprof.com/) is included as a systemwide performance profiler. As well as [Brendan Gregg's](https://www.brendangregg.com/) recommended CLI tools:

- `bcc`, `bpftrace`, `iproute2`, `nicstat`, `numactl`, `sysprof`, `sysstat`, `tiptop`, `trace-cmd`, and `util-linux`

Thanks to Ubuntu and Canonical for the [detailed specification](https://discourse.ubuntu.com/t/spec-include-performance-tooling-in-ubuntu/43134) and rationale. The project hopes that the inclusion of performance tools will [lead to better upstream software](https://blogs.gnome.org/chergert/2024/09/25/messaging-needs/).

### Quality of Life Improvements

- A collection of well-curated monospace fonts
- [Just](https://github.com/casey/just) task runner for automation tasks
- `fish` and `zsh` available as optional shells

#### Pet Containers

Pet containers are available as interactive terminals via [distrobox](https://distrobox.it/). Manage these via the included [DistroShelf](https://github.com/ranfdev/DistroShelf) application, available via the logomenu in the top left corner of your desktop under "Containers":

![image](/img/user-attachments/bdab71b0-c04a-4562-a73d-396d4b907060.webp)

Use DistroShelf's interface to create your own pet containers from whichever distribution is on the list:

![image](/img/user-attachments/2daf276d-2aed-47b9-9792-923d674ef226.webp)

## Other Tooling

### JetBrains

- Check the [JetBrains documentation](https://www.jetbrains.com/help/idea/podman.html) for integrating those tools with the podman runtime.
- Check out how to [setup JetBrains with devcontainers](https://www.jetbrains.com/help/idea/connect-to-devcontainer.html)
- [Uninstallation instructions](https://toolbox-support.jetbrains.com/hc/en-us/articles/115001313270-How-to-uninstall-Toolbox-App-)

The JetBrains blog also has more information on JetBrains Dev Containers support:

- [Using Dev Containers in JetBrains IDEs – Part 1](https://blog.jetbrains.com/idea/2024/07/using-dev-containers-in-jetbrains-ides-part-1/)

### Neovim

`brew install neovim devcontainer` then follow these directions for a devcontainer setup:

- [Running Neovim with Devcontainers](https://cadu.dev/running-neovim-on-devcontainers/)

### Virtualization and Container Runtimes

Bluefin also includes Virt Manager and Incus:

- [virt-manager](https://virt-manager.org/) and associated tooling (KVM, qemu)
- [Incus](https://linuxcontainers.org/incus/) provides system containers

### Kubernetes

Install a common set of tools used by Kubernetes administrators via Homebrew (`brew install <name>`):

| Name                                                     | Description                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [cdk8s](https://formulae.brew.sh/formula/cdk8s)          | Defines Kubernetes applications and reusable abstractions using familiar programming languages                  |
| [dagger](https://formulae.brew.sh/formula/dagger)        | A portable devkit for CI/CD pipelines                                                                           |
| [grype](https://formulae.brew.sh/formula/grype)          | A vulnerability scanner for container images and filesystems                                                    |
| [helm](https://formulae.brew.sh/formula/helm)            | The package manager for Kubernetes                                                                              |
| [k0sctl](https://k0sproject.io/)                         | A command-line tool for bootstrapping and managing k0s Kubernetes clusters                                      |
| [k3sup](https://formulae.brew.sh/formula/k3sup)          | A light-weight utility to install k3s on any local or remote VM                                                 |
| [k9s](https://formulae.brew.sh/formula/k9s)              | Provides a terminal UI to interact with your Kubernetes clusters                                                |
| [kind](https://formulae.brew.sh/formula/kind)            | A tool for running local Kubernetes clusters using Docker container "nodes"                                     |
| [kubectl](https://kubernetes.io/docs/reference/kubectl/) | The Kubernetes command-line tool, allows you to run commands against Kubernetes clusters                        |
| [kubectx](https://formulae.brew.sh/formula/kubectx)      | A tool to switch between contexts (clusters) on kubectl faster                                                  |
| [pack](https://buildpacks.io/)                           | A CLI tool to build apps using Cloud Native Buildpacks                                                          |
| [syft](https://formulae.brew.sh/formula/syft)            | A CLI tool and library for generating a Software Bill of Materials (SBOM) from container images and filesystems |

#### CNCF Tools

For access to the full suite of [Cloud Native Computing Foundation](https://l.cncf.io) tools, use `ujust cncf` to browse and install from an extensive collection of 89 CNCF projects including graduated, incubating, and sandbox tools. This includes Argo, Cilium, Envoy, Flux, Istio, Linkerd, Prometheus, and many more.

### Fonts

Install curated developer fonts via Homebrew (`brew install --cask <font-name>`), or use the included [Embellish](https://flathub.org/en/apps/io.github.getnf.embellish) tool:

| Name                                                                                          |
| --------------------------------------------------------------------------------------------- |
| [CaskaydiaMono Nerd Font](https://formulae.brew.sh/cask/font-caskaydia-mono-nerd-font)        |
| [Comic Shanns Mono Nerd Font](https://formulae.brew.sh/cask/font-comic-shanns-mono-nerd-font) |
| [Droid Sans Mono Nerd Font](https://formulae.brew.sh/cask/font-droid-sans-mono-nerd-font)     |
| [Go Mono Nerd Font](https://formulae.brew.sh/cask/font-go-mono-nerd-font)                     |
| [Blex Mono Nerd Font](https://formulae.brew.sh/cask/font-blex-mono-nerd-font)                 |
| [Sauce Code Pro Nerd Font](https://formulae.brew.sh/cask/font-sauce-code-pro-nerd-font)       |
| [Source Code Pro](https://formulae.brew.sh/cask/font-source-code-pro)                         |
| [Ubuntu Nerd Font](https://formulae.brew.sh/cask/font-ubuntu-nerd-font)                       |
| [FiraCode Nerd Font](https://formulae.brew.sh/cask/font-fira-code-nerd-font)                  |
| [0xProto Nerd Font](https://formulae.brew.sh/cask/font-0xproto-nerd-font)                     |
