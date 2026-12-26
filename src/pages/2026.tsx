import React from "react";
import Layout from "@theme/Layout";
import annualReport2026 from "@site/scripts/data/annual-report-2026.json";
import AnnualRetrospective from "../components/retrospective/AnnualRetrospective";
import type { AnnualSnapshot } from "../components/retrospective/types";

export default function Retrospective2026Page(): React.JSX.Element {
  return (
    <Layout
      title="2026 Year in Review"
      description="Year-in-review infographic covering Project Bluefin pull requests, contributors, releases, countme, and monthly dinosaur reports in 2026."
    >
      <main>
        <AnnualRetrospective
          snapshot={annualReport2026 as unknown as AnnualSnapshot}
        />
      </main>
    </Layout>
  );
}
