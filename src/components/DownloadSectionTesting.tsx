import React from "react";
import DownloadCard from "./DownloadCard";

/** Testing ISOs from projectbluefin.dev */
const BASE = "https://projectbluefin.dev";

/** Dakotaraptor testing ISO, published daily by projectbluefin/dakota */
export const DakotaSection: React.FC = () => (
  <DownloadCard
    variant="dakotaraptor"
    title="Bluefin Dakotaraptor"
    description="Dakota is in Alpha — take appropriate precautions."
    gpuLogos={false}
    entries={[
      {
        label: "AMD / Intel + Nvidia (Unified)",
        isoUrl: `${BASE}/dakota-live-testing.iso`,
        isoFilename: "dakota-live-testing.iso",
        checksumUrl: `${BASE}/dakota-live-testing.iso-CHECKSUM`,
        signatureUrl: `${BASE}/dakota-live-testing.iso-CHECKSUM.sigstore.json`,
      },
    ]}
  />
);

const DownloadSectionTesting: React.FC = () => (
  <>
    <DownloadCard
      variant="bluefin"
      title="Bluefin Classic"
      recommended
      description={
        <>
          The most current testing build, based on the latest Fedora.{" "}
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

export default DownloadSectionTesting;
