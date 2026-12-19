const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("collectSidebarDocs walks categories, category links, and deduplicates hrefs", async () => {
  const { collectSidebarDocs } = await import("./generate-pdf.mjs");

  const sidebar = [
    {
      type: "category",
      label: "Get Bluefin",
      items: [
        { type: "link", label: "Welcome", href: "/" },
        { type: "link", label: "Downloads", href: "/downloads" },
      ],
    },
    {
      type: "category",
      label: "Images",
      href: "/images",
      items: [
        { type: "link", label: "Images Duplicate", href: "/images" },
        { type: "link", label: "Dakota", href: "/dakota" },
      ],
    },
  ];

  assert.deepEqual(collectSidebarDocs(sidebar), [
    { category: "Get Bluefin", label: "Welcome", href: "/" },
    { category: "Get Bluefin", label: "Downloads", href: "/downloads" },
    { category: "Images", label: "Images", href: "/images" },
    { category: "Images", label: "Dakota", href: "/dakota" },
  ]);
  assert.deepEqual(collectSidebarDocs(null), []);
});

test("resolveBuildFile resolves root, clean URLs, static assets, and blocks traversal", async (t) => {
  const { resolveBuildFile } = await import("./generate-pdf.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-build-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(path.join(dir, "index.html"), "<h1>Home</h1>");
  fs.mkdirSync(path.join(dir, "downloads"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "downloads/index.html"),
    "<h1>Downloads</h1>",
  );
  fs.mkdirSync(path.join(dir, "img"), { recursive: true });
  fs.writeFileSync(path.join(dir, "img/logo.svg"), "<svg></svg>");

  assert.equal(resolveBuildFile(dir, "/"), path.join(dir, "index.html"));
  assert.equal(
    resolveBuildFile(dir, "/downloads"),
    path.join(dir, "downloads/index.html"),
  );
  assert.equal(
    resolveBuildFile(dir, "/downloads/"),
    path.join(dir, "downloads/index.html"),
  );
  assert.equal(
    resolveBuildFile(dir, "/img/logo.svg"),
    path.join(dir, "img/logo.svg"),
  );
  assert.equal(resolveBuildFile(dir, "/missing"), null);
  assert.equal(resolveBuildFile(dir, "/../../etc/passwd"), null);
});

test("parseArgs parses defaults and overrides", async () => {
  const { parseArgs } = await import("./generate-pdf.mjs");

  assert.deepEqual(parseArgs([]), {
    out: "pdf/bluefin.pdf",
    buildDir: "build",
    chrome: undefined,
  });

  assert.deepEqual(
    parseArgs([
      "--out",
      "dist/out.pdf",
      "--build-dir=site-build",
      "--chrome",
      "/usr/bin/chromium",
    ]),
    {
      out: "dist/out.pdf",
      buildDir: "site-build",
      chrome: "/usr/bin/chromium",
    },
  );
});

test("findChromeExecutable prefers explicit path, falls back to env, and throws when missing", async () => {
  const { findChromeExecutable } = await import("./generate-pdf.mjs");

  assert.equal(
    findChromeExecutable({
      explicitPath: "/custom/chrome",
      envPath: "/env/chrome",
      homeDir: "/nonexistent-home",
      exists: (p) => p === "/custom/chrome",
    }),
    "/custom/chrome",
  );

  assert.equal(
    findChromeExecutable({
      envPath: "/env/chrome",
      homeDir: "/nonexistent-home",
      exists: (p) => p === "/env/chrome",
    }),
    "/env/chrome",
  );

  assert.throws(
    () =>
      findChromeExecutable({
        homeDir: "/nonexistent-home",
        exists: () => false,
      }),
    /Could not find a Chrome\/Chromium executable/,
  );
});

test("buildCoverHtml and buildTocHtml escape HTML and emit clickable TOC sentinel links", async () => {
  const { escapeHtml, buildCoverHtml, buildTocHtml } =
    await import("./generate-pdf.mjs");

  assert.equal(escapeHtml(`<script>"&"`), "&lt;script&gt;&quot;&amp;&quot;");

  const cover = buildCoverHtml("<svg id='wm'></svg>", "2026-12-03");
  assert.match(cover, /<svg id='wm'><\/svg>/);
  assert.match(cover, /Bluefin Documentation/);
  assert.match(cover, /Generated 2026-12-03/);

  const toc = buildTocHtml([
    { category: "Get Bluefin", label: "Welcome <Home>", pageNum: 3 },
    { category: "Images", label: "Dakota", pageNum: 10 },
  ]);
  assert.match(toc, /href="https:\/\/toc\.bluefin\.local\/doc\/0"/);
  assert.match(toc, /href="https:\/\/toc\.bluefin\.local\/doc\/1"/);
  assert.match(toc, /Welcome &lt;Home&gt;/);
  assert.match(toc, />10</);
});

test("rewriteTocLinks converts sentinel URI annotations to internal PDF Dest links", async () => {
  const { rewriteTocLinks } = await import("./generate-pdf.mjs");
  const { PDFArray, PDFDocument, PDFName, PDFString } = await import("pdf-lib");

  const doc = await PDFDocument.create();
  doc.addPage(); // 0: cover
  const tocPage = doc.addPage(); // 1: TOC
  const targetPage = doc.addPage(); // 2: first doc

  const annotDict = doc.context.obj({
    Type: PDFName.of("Annot"),
    Subtype: PDFName.of("Link"),
    Rect: [10, 700, 300, 720],
    A: {
      S: PDFName.of("URI"),
      URI: PDFString.of("https://toc.bluefin.local/doc/0"),
    },
  });
  const annotRef = doc.context.register(annotDict);
  const annotsArr = PDFArray.withContext(doc.context);
  annotsArr.push(annotRef);
  tocPage.node.set(PDFName.of("Annots"), annotsArr);

  const count = rewriteTocLinks(doc, [1], [2]);
  assert.equal(count, 1);

  assert.equal(annotDict.get(PDFName.of("A")), undefined);
  const dest = annotDict.get(PDFName.of("Dest"));
  assert.ok(dest instanceof PDFArray);
  assert.equal(dest.get(0), targetPage.ref);
  assert.equal(dest.get(1), PDFName.of("Fit"));
});

test("addPdfOutlines attaches 2-level Outlines bookmark tree to catalog", async () => {
  const { addPdfOutlines } = await import("./generate-pdf.mjs");
  const { PDFDict, PDFDocument, PDFName } = await import("pdf-lib");

  const doc = await PDFDocument.create();
  doc.addPage();
  doc.addPage();
  doc.addPage();

  addPdfOutlines(doc, [
    { category: "Get Bluefin", label: "Welcome", pageIndex: 1 },
    { category: "Images", label: "Dakota", pageIndex: 2 },
  ]);

  const outlines = doc.catalog.lookupMaybe(PDFName.of("Outlines"), PDFDict);
  assert.ok(outlines, "Outlines dict should be attached to catalog");
  assert.equal(
    doc.catalog.get(PDFName.of("PageMode")),
    PDFName.of("UseOutlines"),
  );
});

// End-to-end coverage for the puppeteer-core render path (main()): the unit
// tests above exercise only the pure helpers, and .github/workflows/pdf.yml
// runs on schedule/dispatch only, so nothing else ran this path in PR CI.
// Skips where no Chrome/Chromium executable exists (developer machines), but
// fails when CI is set: GitHub-hosted ubuntu runners ship
// /usr/bin/google-chrome, so a missing browser there is a broken runner, not a
// reason to go green without running.
test("main() renders a fixture site end-to-end into a merged PDF (#2039)", async (t) => {
  const { main, findChromeExecutable } = await import("./generate-pdf.mjs");

  let chromePath;
  try {
    chromePath = findChromeExecutable();
  } catch {
    if (process.env.CI) {
      throw new Error(
        "CI must provide Chrome/Chromium for the PDF end-to-end test",
      );
    }
    t.skip("no Chrome/Chromium executable available");
    return;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-e2e-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const buildDir = writeFixtureSite(dir);

  const outPath = path.join(dir, "out", "bluefin.pdf");
  await main([
    "--build-dir",
    buildDir,
    "--out",
    outPath,
    "--chrome",
    chromePath,
  ]);

  const bytes = fs.readFileSync(outPath);
  assert.equal(bytes.subarray(0, 5).toString("latin1"), "%PDF-");

  const { PDFDocument, PDFDict, PDFName } = await import("pdf-lib");
  const pdf = await PDFDocument.load(bytes);
  // Cover page + table of contents + one page per fixture doc.
  assert.ok(
    pdf.getPageCount() >= 4,
    `expected at least 4 pages (cover, TOC, 2 docs), got ${pdf.getPageCount()}`,
  );
  assert.equal(pdf.getTitle(), "Bluefin Documentation");
  const outlines = pdf.catalog.lookupMaybe(PDFName.of("Outlines"), PDFDict);
  assert.ok(outlines, "rendered PDF should carry the outline bookmarks");
});

// main() starts a static server before launching the browser and closes it in
// `finally`. A --chrome path that does not exist would not reach the launch:
// findChromeExecutable falls back to the system browser, or throws before the
// server starts. So point --chrome at a file that exists but exits at once,
// which makes puppeteer.launch itself reject. Needs no real browser.
test(
  "main() closes its static server when the browser fails to launch",
  { timeout: 30000, skip: process.platform === "win32" },
  async (t) => {
    const { main } = await import("./generate-pdf.mjs");

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-launch-fail-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const buildDir = writeFixtureSite(dir);

    const fakeChrome = path.join(dir, "not-a-browser");
    fs.writeFileSync(fakeChrome, "#!/bin/sh\nexit 1\n", { mode: 0o755 });

    const listeningServers = () =>
      process.getActiveResourcesInfo().filter((r) => r === "TCPServerWrap")
        .length;
    const before = listeningServers();

    await assert.rejects(
      main([
        "--build-dir",
        buildDir,
        "--out",
        path.join(dir, "out", "bluefin.pdf"),
        "--chrome",
        fakeChrome,
      ]),
    );

    // server.close() releases the listening handle asynchronously; give it a
    // moment to settle. A server left open never does, and fails below.
    for (let i = 0; i < 50 && listeningServers() > before; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(
      listeningServers(),
      before,
      "main() left its static server listening after the launch failed",
    );
    assert.equal(fs.existsSync(path.join(dir, "out", "bluefin.pdf")), false);
  },
);

// Minimal stand-in for Docusaurus build output under `dir`: the resolved
// sidebar metadata the generator reads, plus two rendered pages to print.
// Returns the build directory to pass as --build-dir.
function writeFixtureSite(dir) {
  const metaDir = path.join(
    dir,
    ".docusaurus/docusaurus-plugin-content-docs/default/p",
  );
  fs.mkdirSync(metaDir, { recursive: true });
  fs.writeFileSync(
    path.join(metaDir, "index-fixture.json"),
    JSON.stringify({
      version: {
        docsSidebars: {
          baseSidebar: [
            {
              type: "category",
              label: "Guides",
              items: [
                { type: "link", label: "Intro", href: "/docs/intro" },
                { type: "link", label: "Install", href: "/docs/install" },
              ],
            },
          ],
        },
      },
    }),
  );

  const buildDir = path.join(dir, "build");
  for (const [slug, title] of [
    ["intro", "Intro"],
    ["install", "Install"],
  ]) {
    const pageDir = path.join(buildDir, "docs", slug);
    fs.mkdirSync(pageDir, { recursive: true });
    fs.writeFileSync(
      path.join(pageDir, "index.html"),
      `<!doctype html><html><body><main><h1>${title}</h1>` +
        `<p>Fixture page for the PDF generator end-to-end test.</p>` +
        `<details><summary>More</summary><p>Expanded content.</p></details>` +
        `</main></body></html>`,
    );
  }
  return buildDir;
}
