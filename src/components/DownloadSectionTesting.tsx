import React from "react";
import DownloadCard from "./DownloadCard";

/** Testing ISOs from projectbluefin.dev */
const BASE = "https://projectbluefin.dev";

/** Dakotaraptor testing ISOs */
export const DakotaSection: React.FC = () => (
  <DownloadCard
    variant="dakotaraptor"
    title="Bluefin Dakotaraptor"
    description="Dakota is in Alpha — take appropriate precautions."
    gpuLogos={false}
    entries={[
      {
        label: "AMD / Intel + Nvidia (Unified)",
        isoUrl: `${BASE}/dakota-live-latest.iso`,
        isoFilename: "dakota-live-latest.iso",
        checksumUrl: `${BASE}/dakota-live-latest.iso-CHECKSUM`,
      },
    ]}
    sections={[
      {
        label: "Alpha 6",
        entries: [
          {
            label: "AMD / Intel + Nvidia (Unified)",
            isoUrl: `${BASE}/dakota-live-alpha6.iso`,
            isoFilename: "dakota-live-alpha6.iso",
            checksumUrl: `${BASE}/dakota-live-alpha6.iso-CHECKSUM`,
          },
        ],
      },
      {
        label: "Alpha 5",
        entries: [
          {
            label: "AMD / Intel + Nvidia (Unified)",
            isoUrl: `${BASE}/dakota-live-alpha5.iso`,
            isoFilename: "dakota-live-alpha5.iso",
            checksumUrl: `${BASE}/dakota-live-alpha5.iso-CHECKSUM`,
          },
        ],
      },
    ]}
  />
);

const DownloadSectionTesting: React.FC = () => (
  <>
    <DownloadCard
      variant="bluefin"
      title="Bluefin"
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
