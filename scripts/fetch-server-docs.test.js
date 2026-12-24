import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SERVER_DOCS,
  fetchServerDoc,
  prepareServerDoc,
} from "./fetch-server-docs.mjs";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));

test("prepareServerDoc injects mdx.format: md frontmatter and rewrites relative links", async () => {
  const entry = SERVER_DOCS.find((d) => d.src === "sysexts/index.md");
  const input = [
    "# System Extensions",
    "",
    "See [ZFS](zfs.md#services), [Updates](../updates.md), [Element](../../elements/oci/zfs-sysext.bst), and [Web](https://example.com).",
    "",
    "```md",
    "[Code Example](zfs.md)",
    "```",
    "",
    "<script>alert(1)</script>",
  ].join("\n");

  const result = await prepareServerDoc(input, entry);
  assert.match(result, /^---\nmdx:\n  format: md\n/);
  assert.match(result, /slug: \/server\/sysexts\n/);
  assert.match(
    result,
    /custom_edit_url: https:\/\/github\.com\/projectbluefin\/server\/edit\/main\/docs\/sysexts\/index\.md\n/,
  );
  assert.match(result, /\[ZFS\]\(\/server\/sysexts\/zfs\/#services\)/);
  assert.match(result, /\[Updates\]\(\/server\/updates\/\)/);
  assert.match(
    result,
    /\[Element\]\(https:\/\/github\.com\/projectbluefin\/server\/blob\/main\/elements\/oci\/zfs-sysext\.bst\)/,
  );
  assert.match(result, /\[Web\]\(https:\/\/example\.com\)/);
  assert.match(result, /```md\n\[Code Example\]\(zfs\.md\)\n```/);
  assert.doesNotMatch(result, /<script>/);
});

test("fetchServerDoc preserves committed seed on HTTP failure and supports localDir", async () => {
  const dir = await mkdtemp(join(tmpdir(), "server-docs-"));
  const localDir = join(dir, "upstream");
  const outRoot = join(dir, "out");
  const entry = SERVER_DOCS.find((d) => d.src === "sysexts/zfs.md");

  try {
    await writeFile(join(dir, "seed.txt"), "ok");
    const outFile = join(outRoot, entry.src);
    await fetchServerDoc(entry, {
      localDir: "",
      outRoot,
      fetchImpl: async () => new Response("# Initial\n"),
    });
    const initial = await readFile(outFile, "utf8");
    assert.match(initial, /# Initial/);

    await fetchServerDoc(entry, {
      localDir: "",
      outRoot,
      fetchImpl: async () => new Response("not found", { status: 404 }),
    });
    assert.equal(await readFile(outFile, "utf8"), initial);

    await fetchServerDoc(entry, {
      localDir: "",
      outRoot,
      fetchImpl: async () => new Response("   "),
    });
    assert.equal(await readFile(outFile, "utf8"), initial);

    await import("node:fs/promises").then((fs) =>
      fs.mkdir(join(localDir, "sysexts"), { recursive: true }),
    );
    await writeFile(
      join(localDir, entry.src),
      "# OpenZFS Local\n\nSee [Hub](index.md).\n",
    );
    await fetchServerDoc(entry, { localDir, outRoot });
    const updated = await readFile(outFile, "utf8");
    assert.match(updated, /# OpenZFS Local/);
    assert.match(updated, /\[Hub\]\(\/server\/sysexts\/\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("SERVER_DOCS manifest matches committed seeds and sidebars.ts", async () => {
  const sidebars = await readFile(join(REPO_ROOT, "sidebars.ts"), "utf8");
  for (const entry of SERVER_DOCS) {
    const seedPath = join(REPO_ROOT, "docs", "server", entry.src);
    assert.ok(existsSync(seedPath), `missing seed file: ${seedPath}`);
    const docId = `server/${entry.src.replace(/\.md$/, "")}`;
    assert.ok(
      sidebars.includes(`"${docId}"`),
      `sidebars.ts missing doc id "${docId}"`,
    );
  }
});
