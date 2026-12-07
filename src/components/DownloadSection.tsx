import React from "react";
import DownloadCard from "./DownloadCard";

/** Stable production ISOs from download.projectbluefin.io */
const BASE = "https://download.projectbluefin.io";

const DownloadSection: React.FC = () => (
  <>
    <DownloadCard
      variant="bluefin"
      title="Bluefin"
      recommended
      description={
        <>
          The default experience for users.{" "}
          <a href="/">📖 Read the documentation</a> to learn about features and
          differences.
        </>
      }
      entries={[
        {
          label: "AMD / Intel",
          isoUrl: `${BASE}/bluefin-classic-stable-x86_64.iso`,
          isoFilename: "bluefin-classic-stable-x86_64.iso",
          torrentUrl: `${BASE}/bluefin-classic-stable-x86_64.iso.torrent`,
          checksumUrl: `${BASE}/bluefin-classic-stable-x86_64.iso-CHECKSUM`,
        },
        {
          label: "Nvidia",
          isoUrl: `${BASE}/bluefin-classic-nvidia-stable-x86_64.iso`,
          isoFilename: "bluefin-classic-nvidia-stable-x86_64.iso",
          torrentUrl: `${BASE}/bluefin-classic-nvidia-stable-x86_64.iso.torrent`,
          checksumUrl: `${BASE}/bluefin-classic-nvidia-stable-x86_64.iso-CHECKSUM`,
        },
      ]}
    />
  </>
);

/** Latest Dakota ISO, published daily by projectbluefin/dakota */
const DAKOTA_BASE = "https://projectbluefin.dev";

export const BluefinDownloadSection: React.FC = () => (
  <DownloadCard
    variant="bluefin"
    title="Bluefin"
    recommended
    description={
      <>
        The recommended desktop experience.{" "}
        <a href="/dakota">📖 Read the documentation</a> to learn about features
        and differences.
      </>
    }
    gpuLogos={false}
    entries={[
      {
        label: "AMD / Intel + Nvidia (Unified)",
        isoUrl: `${DAKOTA_BASE}/dakota-live-testing.iso`,
        isoFilename: "dakota-live-testing.iso",
        checksumUrl: `${DAKOTA_BASE}/dakota-live-testing.iso-CHECKSUM`,
        signatureUrl: `${DAKOTA_BASE}/dakota-live-testing.iso-CHECKSUM.sigstore.json`,
      },
    ]}
  />
);

export default DownloadSection;
