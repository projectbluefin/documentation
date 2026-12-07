import React from "react";
import Giscus from "@giscus/react";
import { useColorMode } from "@docusaurus/theme-common";

export default function GiscusComments(): React.ReactElement {
  const { colorMode } = useColorMode();

  return (
    <div
      style={{ marginTop: "2rem", marginBottom: "4rem", minHeight: "400px" }}
    >
      <Giscus
        id="comments"
        repo="projectbluefin/discussions"
        repoId="R_kgDOWJh-Og"
        category="General"
        categoryId="DIC_kwDOWJh-Os4DM3OA"
        mapping="og:title"
        strict="1"
        reactionsEnabled="1"
        emitMetadata="0"
        inputPosition="top"
        theme={colorMode === "dark" ? "dark" : "light"}
        lang="en"
        loading="lazy"
      />
    </div>
  );
}
