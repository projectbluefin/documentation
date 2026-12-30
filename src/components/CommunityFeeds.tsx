import React from "react";
import Layout from "@theme/Layout";
import ChangelogsFeed from "../components/ChangelogsFeed";
import styles from "./CommunityFeeds.module.css";

const CommunityFeeds: React.FC = () => {
  return (
    <Layout
      title="Changelogs"
      description="Bluefin current version and release announcements across Project Bluefin."
    >
      <div className="container margin-vert--lg">
        <div className={styles.hero}>
          <img
            src="/img/angry-dinosaur.webp"
            alt=""
            width={104}
            height={104}
            className={styles.heroDino}
          />
          <div className={styles.heroText}>
            <h1 className={styles.heroTitle}>Changelogs</h1>
            <p className={styles.heroSubtitle}>
              Track updates from Bluefin and the rest of the cloud native
              ecosystem
            </p>
            <p className={styles.heroLinks}>
              Need project-wide status? See{" "}
              <a href="/blog/tags/monthly-report">Monthly Reports</a> for
              delivery summaries from{" "}
              <a href="https://todo.projectbluefin.io">
                todo.projectbluefin.io
              </a>
              .
            </p>
          </div>
        </div>

        <ChangelogsFeed />
      </div>
    </Layout>
  );
};

export default CommunityFeeds;
