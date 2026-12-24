---
mdx:
  format: md
title: "kubeadm"
slug: /server/sysexts/kubeadm
description: "Run Bluefin Server as a kubeadm worker or single-node control plane."
custom_edit_url: https://github.com/projectbluefin/server/edit/main/docs/sysexts/kubeadm.md
---

# kubeadm Sysext

The `kubeadm` sysext provides the Kubernetes node stack (`kubelet`, `kubeadm`, `containerd`, `runc`, and CNI plugins). It is **image-locked** to the OS version.

For a single-binary Kubernetes distribution, see [k0s](/server/sysexts/k0s/). For turnkey multi-node templates with Cilium, Envoy Gateway, and add-ons, see [Homelab](/server/sysexts/homelab/).

## Enable and Merge

```bash
sudo updatectl enable --now kubeadm
sudo systemd-sysext refresh
```

Verify the merged binaries:

```bash
systemd-sysext status
command -v kubeadm kubelet containerd
```

Services (`containerd.service`, `kubelet.service`, `kubeadm-init.service`) ship disabled by preset (`80-kubeadm.preset`). Enable only the services required for your node role.

## Worker Node

1. Start `containerd.service`:

```bash
sudo systemctl enable --now containerd.service
```

2. Join an existing cluster using your control plane's join command:

```bash
sudo kubeadm join <control-plane>:6443 --token <token> \
  --discovery-token-ca-cert-hash sha256:<hash>
```

## Single-Node Control Plane

For standalone control planes provisioned via Ignition or [Homelab](/server/sysexts/homelab/), `kubeadm-init-config.service` and `kubeadm-init.service` initialize the cluster once on first boot.

Check cluster health:

```bash
sudo kubectl --kubeconfig=/etc/kubernetes/admin.conf get nodes
systemctl status containerd.service kubelet.service
```

## Containerd Drop-in Imports

Bluefin Server configures `containerd` to import drop-in configs (used by extensions such as the [NVIDIA Container Toolkit](/server/sysexts/nvidia/#nvidia-container-toolkit-cdi) to register the `nvidia` runtime handler without editing `/etc/containerd/config.toml` directly).

## Kernel Networking

The base kernel includes Cilium and Kubernetes networking options (VXLAN, GENEVE, BPF classifiers/actions, INET diagnostics, and NOTRACK).

## Automatic Reboots (`kured`)

When `kubelet.service` is active, `bluefin-host kube-interlock` holds `systemd-sysupdate-reboot.service` and writes `/run/reboot-required` so `kured` drains and reboots the node safely. See [Updates and Verification](/server/updates/#reboot-holds-and-coordination).

## Related Pages

* [Homelab](/server/sysexts/homelab/) — automated kubeadm/k0s templates and add-ons.
* [Boot and Install](/server/boot-and-install/#base-os-storage-clients) — base-OS NFS and iSCSI clients for persistent volumes.
