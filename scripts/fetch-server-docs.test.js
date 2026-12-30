import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareServerDoc, syncServerDocs } from "./fetch-server-docs.mjs";
import { prepareReadme, serverDocRelToSlug } from "./fetch-readmes.mjs";

test("prepareServerDoc enforces mdx.format: md, edit url, keeps allowed frontmatter, and rewrites links", async () => {
  const input = [
    "---",
    'title: "System Extensions"',
    "sidebar_position: 2",
    "mdx:",
    "  format: mdx",
    "custom_edit_url: https://evil.example/edit",
    "slug: /override",
    "---",
    "",
    "# System Extensions",
    "",
    "See [ZFS](zfs.md#services), [Updates](../updates.md), [Element](../../elements/oci/zfs-sysext.bst), ![Diagram](../arch.png), and [Web](https://example.com).",
    "",
    "```md",
    "[Code Example](zfs.md)",
    "```",
    "",
    "<script>alert(1)</script>",
  ].join("\n");

  const knownDocs = new Set([
    "sysexts/index.md",
    "sysexts/zfs.md",
    "updates.md",
  ]);
  const result = await prepareServerDoc(input, "sysexts/index.md", {
    knownDocs,
  });

  assert.match(result, /^---\nmdx:\n  format: md\n/);
  assert.match(result, /title: System Extensions\n/);
  assert.match(result, /sidebar_position: 2\n/);
  assert.doesNotMatch(result, /slug:|evil\.example/);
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
  assert.match(
    result,
    /!\[Diagram\]\(https:\/\/raw\.githubusercontent\.com\/projectbluefin\/server\/main\/docs\/arch\.png\)/,
  );
  assert.match(result, /\[Web\]\(https:\/\/example\.com\)/);
  assert.match(result, /```md\n\[Code Example\]\(zfs\.md\)\n```/);
  assert.doesNotMatch(result, /<script>/);
});

test("prepareServerDoc neutralizes unsafe URL schemes", async () => {
  const input = [
    "[inline](javascript:alert(1)) and [mail](mailto:a@example.com)",
    "",
    "![image](data:text/html,payload)",
    "",
    "[ref][r]",
    "",
    "[r]: vbscript:payload",
  ].join("\n");

  const result = await prepareServerDoc(input, "updates.md");
  assert.doesNotMatch(result, /javascript:|data:|vbscript:/);
  assert.match(result, /\[inline\]\(#\)/);
  assert.match(result, /!\[image\]\(#\)/);
  assert.match(result, /\[r\]: #/);
  assert.match(result, /\[mail\]\(mailto:a@example\.com\)/);
});

test("syncServerDocs walks localDir, skips skills, validates _category_.json, prunes stale files, and fails loudly", async () => {
  const dir = await mkdtemp(join(tmpdir(), "server-docs-test-"));
  const localDir = join(dir, "upstream");
  const outRoot = join(dir, "out");

  try {
    await mkdir(join(localDir, "sysexts"), { recursive: true });
    await mkdir(join(localDir, "skills"), { recursive: true });
    await mkdir(outRoot, { recursive: true });
    await writeFile(join(outRoot, "stale.md"), "# Old\n");

    await writeFile(
      join(localDir, "boot.md"),
      "# Boot\n\nSee [Sysexts](sysexts/index.md) and [Skill](skills/internal.md).\n",
    );
    await writeFile(join(localDir, "sysexts", "index.md"), "# Sysexts\n");
    await writeFile(
      join(localDir, "sysexts", "_category_.json"),
      JSON.stringify({ label: "System Extensions" }),
    );
    await writeFile(join(localDir, "skills", "internal.md"), "# Internal\n");

    const result = await syncServerDocs({ localDir, outRoot });
    assert.deepEqual(result.docs, ["boot.md", "sysexts/index.md"]);
    assert.deepEqual(result.categories, ["sysexts/_category_.json"]);
    assert.equal(existsSync(join(outRoot, "stale.md")), false);
    assert.equal(existsSync(join(outRoot, "skills", "internal.md")), false);
    assert.equal(existsSync(join(outRoot, "sysexts", "_category_.json")), true);

    const boot = await readFile(join(outRoot, "boot.md"), "utf8");
    assert.match(boot, /\[Sysexts\]\(\/server\/sysexts\/\)/);
    assert.match(
      boot,
      /\[Skill\]\(https:\/\/github\.com\/projectbluefin\/server\/blob\/main\/docs\/skills\/internal\.md\)/,
    );

    await writeFile(join(localDir, "boot.md"), "   ");
    await assert.rejects(
      () => syncServerDocs({ localDir, outRoot }),
      /Empty server doc/,
    );
    // Existing output stays untouched on error.
    assert.equal(await readFile(join(outRoot, "boot.md"), "utf8"), boot);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("README links to operator server docs share serverDocRelToSlug routes", async () => {
  const source = {
    product: "server",
    repo: "projectbluefin/server",
    ref: "main",
    readmePath: "README.md",
  };
  for (const rel of [
    "boot-and-install.md",
    "new-guide.md",
    "sysexts/index.md",
    "sysexts/zfs.md",
  ]) {
    const slug = serverDocRelToSlug(rel);
    const out = await prepareReadme(`[Page](docs/${rel}#sec)\n`, source);
    assert.ok(out.includes(`[Page](${slug}/#sec)`), `mismatch for ${rel}`);
  }
});
