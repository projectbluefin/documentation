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
import { prepareReadme } from "./fetch-readmes.mjs";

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

test("fetchServerDoc preserves committed seed on HTTP failure and supports localDir", async (t) => {
  // The stubbed 404 below would otherwise print a real CI annotation.
  t.mock.method(console, "log", () => {});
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

test("fetchServerDoc raises a build annotation only for a permanently missing source", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const annotations = () =>
    log.mock.calls
      .map((call) => call.arguments[0])
      .filter((line) => line.startsWith("::warning::"));
  const outRoot = await mkdtemp(join(tmpdir(), "server-docs-"));
  const entry = SERVER_DOCS.find((d) => d.src === "updates.md");
  const outFile = join(outRoot, entry.src);
  const refresh = (status) =>
    fetchServerDoc(entry, {
      localDir: "",
      outRoot,
      fetchImpl: async () => new Response("unavailable", { status }),
    });

  try {
    await writeFile(outFile, "# Seed\n");
    await refresh(503);
    assert.deepEqual(annotations(), []);
    assert.equal(warn.mock.callCount(), 1);
    await refresh(404);
    await refresh(410);
    assert.equal(annotations().length, 2);
    for (const line of annotations()) {
      assert.match(line, /projectbluefin\/server docs\/updates\.md/);
    }
    assert.equal(warn.mock.callCount(), 1);
    assert.equal(await readFile(outFile, "utf8"), "# Seed\n");
  } finally {
    await rm(outRoot, { recursive: true, force: true });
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

test("prepareServerDoc neutralizes unsafe schemes in links, images and definitions", async () => {
  const entry = SERVER_DOCS.find((d) => d.src === "updates.md");
  const input = [
    "[inline](javascript:alert(1)) and [mail](mailto:a@example.com)",
    "",
    "![image](data:text/html,payload)",
    "",
    "[reference][ref]",
    "",
    "[ref]: vbscript:payload",
  ].join("\n");

  const result = await prepareServerDoc(input, entry);
  assert.doesNotMatch(result, /javascript:|data:|vbscript:/);
  assert.match(result, /\[inline\]\(#\)/);
  assert.match(result, /!\[image\]\(#\)/);
  assert.match(result, /\[ref\]: #/);
  assert.match(result, /\[mail\]\(mailto:a@example\.com\)/);
});

// The README importer keeps its own path-to-route table, so a page added only
// to SERVER_DOCS would send README readers to GitHub instead of this site.
test("README links to every server page resolve to the route in SERVER_DOCS", async () => {
  const source = {
    product: "server",
    repo: "projectbluefin/server",
    ref: "main",
    readmePath: "README.md",
  };
  for (const { src, slug } of SERVER_DOCS) {
    const result = await prepareReadme(`[Page](docs/${src}#part)\n`, source);
    assert.ok(
      result.includes(`[Page](${slug}/#part)`),
      `README link to docs/${src} did not resolve to ${slug}`,
    );
  }
});
