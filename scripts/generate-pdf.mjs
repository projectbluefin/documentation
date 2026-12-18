#!/usr/bin/env node
/**
 * scripts/generate-pdf.mjs
 *
 * Open-source post-build PDF generator for the Bluefin documentation site.
 * Reads the resolved Docusaurus sidebar metadata, serves the static `./build`
 * directory locally, renders each page via headless Chromium (`puppeteer-core`),
 * prepends a cover page and a 2-pass Table of Contents with clickable internal
 * jump links, adds 2-level PDF outline bookmarks, and stamps page footers.
 *
 * Usage:
 *   node scripts/generate-pdf.mjs [--out pdf/bluefin.pdf] [--build-dir build] [--chrome /path/to/chrome]
 */

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  StandardFonts,
  rgb,
} from "pdf-lib";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
};

const TOC_LINK_PREFIX = "https://toc.bluefin.local/doc/";

export const PRINT_CSS = `
  .navbar,
  .theme-doc-sidebar-container,
  .theme-doc-toc-desktop,
  .theme-doc-toc-mobile,
  .pagination-nav,
  .theme-doc-footer,
  footer,
  .theme-edit-this-page,
  .hash-link,
  [class*="announcementBar"],
  button[class*="copyButton"],
  .breadcrumbs,
  .theme-back-to-top-button {
    display: none !important;
  }

  html, body, #__docusaurus, .main-wrapper, .docMainContainer, main, article {
    width: 100% !important;
    max-width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
  }

  .container {
    max-width: 100% !important;
    padding: 0 !important;
  }

  pre, code, table, blockquote, .admonition, figure {
    break-inside: avoid;
  }

  h1, h2, h3, h4 {
    break-after: avoid;
  }

  img {
    max-width: 100% !important;
    height: auto !important;
  }
`;

export function parseArgs(argv) {
  const args = {
    out: "pdf/bluefin.pdf",
    buildDir: "build",
    chrome: undefined,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" && i + 1 < argv.length) {
      args.out = argv[++i];
    } else if (arg.startsWith("--out=")) {
      args.out = arg.slice("--out=".length);
    } else if (arg === "--build-dir" && i + 1 < argv.length) {
      args.buildDir = argv[++i];
    } else if (arg.startsWith("--build-dir=")) {
      args.buildDir = arg.slice("--build-dir=".length);
    } else if (arg === "--chrome" && i + 1 < argv.length) {
      args.chrome = argv[++i];
    } else if (arg.startsWith("--chrome=")) {
      args.chrome = arg.slice("--chrome=".length);
    }
  }
  return args;
}

export function collectSidebarDocs(sidebar) {
  if (!Array.isArray(sidebar)) return [];
  const docs = [];
  const seen = new Set();

  function walk(items, topCategory) {
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (item.type === "link" && item.href && !seen.has(item.href)) {
        seen.add(item.href);
        docs.push({
          category: topCategory || "Documentation",
          label: item.label || item.href,
          href: item.href,
        });
      } else if (item.type === "category") {
        const cat = topCategory || item.label || "Documentation";
        if (item.href && !seen.has(item.href)) {
          seen.add(item.href);
          docs.push({
            category: cat,
            label: item.label || item.href,
            href: item.href,
          });
        }
        if (Array.isArray(item.items)) {
          walk(item.items, cat);
        }
      }
    }
  }

  walk(sidebar, null);
  return docs;
}

export function loadSidebarDocs(repoRoot) {
  const pDir = path.join(
    repoRoot,
    ".docusaurus/docusaurus-plugin-content-docs/default/p",
  );
  if (!fs.existsSync(pDir)) {
    throw new Error(`Docusaurus sidebar directory not found: ${pDir}`);
  }
  const indexFile = fs
    .readdirSync(pDir)
    .find((f) => f.startsWith("index-") && f.endsWith(".json"));
  if (!indexFile) {
    throw new Error(`Could not find index-*.json in ${pDir}`);
  }
  const data = JSON.parse(fs.readFileSync(path.join(pDir, indexFile), "utf8"));
  const sidebar = data?.version?.docsSidebars?.baseSidebar;
  if (!Array.isArray(sidebar)) {
    throw new Error("baseSidebar missing from Docusaurus metadata");
  }
  return collectSidebarDocs(sidebar);
}

export function resolveBuildFile(buildDir, reqPathname) {
  const root = path.resolve(buildDir);
  const rel = reqPathname.replace(/^\/+/, "");
  const candidate = path.resolve(root, rel);

  if (candidate !== root && !candidate.startsWith(root + path.sep)) {
    return null;
  }

  if (fs.existsSync(candidate)) {
    const stat = fs.statSync(candidate);
    if (stat.isFile()) return candidate;
    if (stat.isDirectory()) {
      const idx = path.join(candidate, "index.html");
      if (fs.existsSync(idx) && fs.statSync(idx).isFile()) return idx;
    }
  }

  const cleanIdx = path.join(candidate, "index.html");
  if (
    cleanIdx.startsWith(root + path.sep) &&
    fs.existsSync(cleanIdx) &&
    fs.statSync(cleanIdx).isFile()
  ) {
    return cleanIdx;
  }

  return null;
}

export function findChromeExecutable({
  explicitPath,
  envPath = process.env.CHROME_PATH,
  homeDir = os.homedir(),
  exists = fs.existsSync,
} = {}) {
  const candidates = [];
  if (explicitPath) candidates.push(explicitPath);
  if (envPath) candidates.push(envPath);
  candidates.push(
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  );

  const puppeteerCache = path.join(homeDir, ".cache/puppeteer/chrome");
  if (exists(puppeteerCache)) {
    try {
      const versions = fs.readdirSync(puppeteerCache).sort().reverse();
      for (const ver of versions) {
        candidates.push(
          path.join(puppeteerCache, ver, "chrome-linux64/chrome"),
        );
      }
    } catch {
      // Ignore unreadable cache directory
    }
  }

  for (const candidate of candidates) {
    if (candidate && exists(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "Could not find a Chrome/Chromium executable. Set CHROME_PATH or pass --chrome <path>.",
  );
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildCoverHtml(
  wordmarkSvg,
  dateStr = new Date().toISOString().slice(0, 10),
) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    width: 210mm;
    height: 297mm;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: linear-gradient(160deg, #f8fafc 0%, #eff6ff 55%, #dbeafe 100%);
    color: #0f172a;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 28mm 24mm;
    border-left: 8mm solid #2563eb;
  }
  .brand svg {
    width: 72mm;
    height: auto;
    display: block;
  }
  .hero {
    margin-top: 24mm;
  }
  .kicker {
    font-size: 11pt;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #2563eb;
    margin-bottom: 6mm;
  }
  h1 {
    font-size: 34pt;
    line-height: 1.12;
    margin: 0 0 6mm 0;
    font-weight: 800;
    color: #0f172a;
  }
  .subtitle {
    font-size: 13pt;
    line-height: 1.5;
    color: #334155;
    max-width: 140mm;
  }
  .meta {
    border-top: 1px solid #cbd5e1;
    padding-top: 6mm;
    font-size: 10pt;
    color: #475569;
    display: flex;
    justify-content: space-between;
  }
</style>
</head>
<body>
  <div class="brand">${wordmarkSvg}</div>
  <div class="hero">
    <div class="kicker">Project Bluefin</div>
    <h1>Bluefin Documentation</h1>
    <p class="subtitle">
      The next-generation Linux workstation, cloud-native developer environment,
      and immutable server platform.
    </p>
  </div>
  <div class="meta">
    <span>https://docs.projectbluefin.io</span>
    <span>Generated ${escapeHtml(dateStr)}</span>
  </div>
</body>
</html>`;
}

export function buildTocHtml(entries) {
  const groups = new Map();
  entries.forEach((entry, index) => {
    const cat = entry.category || "Documentation";
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push({ ...entry, index });
  });

  let sectionsHtml = "";
  for (const [cat, items] of groups.entries()) {
    const rows = items
      .map(
        (item) => `
      <a class="row" href="${TOC_LINK_PREFIX}${item.index}">
        <span class="label">${escapeHtml(item.label)}</span>
        <span class="dots"></span>
        <span class="page">${item.pageNum ?? ""}</span>
      </a>`,
      )
      .join("");
    sectionsHtml += `
    <div class="group">
      <h2>${escapeHtml(cat)}</h2>
      ${rows}
    </div>`;
  }

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4; margin: 20mm 16mm; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #0f172a;
    margin: 0;
    font-size: 10.5pt;
  }
  h1 {
    font-size: 20pt;
    margin: 0 0 8mm 0;
    padding-bottom: 3mm;
    border-bottom: 2px solid #2563eb;
  }
  .group {
    margin-bottom: 5mm;
    break-inside: avoid;
  }
  h2 {
    font-size: 11.5pt;
    color: #1d4ed8;
    margin: 0 0 2mm 0;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  a.row {
    display: flex;
    align-items: baseline;
    line-height: 1.55;
    color: inherit;
    text-decoration: none;
  }
  .label {
    flex: 0 0 auto;
  }
  .dots {
    flex: 1 1 auto;
    border-bottom: 1px dotted #cbd5e1;
    margin: 0 6px;
  }
  .page {
    flex: 0 0 auto;
    color: #475569;
    font-variant-numeric: tabular-nums;
  }
</style>
</head>
<body>
  <h1>Table of Contents</h1>
  ${sectionsHtml}
</body>
</html>`;
}

/**
 * Rewrite Chromium-generated external URI link annotations on TOC pages into
 * internal PDF /Dest jump links pointing to the target page of each doc.
 */
export function rewriteTocLinks(mergedDoc, tocPageIndices, targetPageIndices) {
  let rewritten = 0;

  for (const tocPageIdx of tocPageIndices) {
    const page = mergedDoc.getPage(tocPageIdx);
    const annots = page.node.Annots();
    if (!annots) continue;

    for (let i = 0; i < annots.size(); i++) {
      const annot = mergedDoc.context.lookupMaybe(annots.get(i), PDFDict);
      if (!annot) continue;

      const subtype = annot.get(PDFName.of("Subtype"));
      if (subtype !== PDFName.of("Link")) continue;

      const action = annot.lookupMaybe(PDFName.of("A"), PDFDict);
      if (!action) continue;

      const uriObj = action.get(PDFName.of("URI"));
      const uri =
        uriObj && typeof uriObj.decodeText === "function"
          ? uriObj.decodeText()
          : uriObj && typeof uriObj.asString === "function"
            ? uriObj.asString()
            : "";

      if (!uri.startsWith(TOC_LINK_PREFIX)) continue;
      const docIdx = Number(uri.slice(TOC_LINK_PREFIX.length));
      const targetPageIdx = targetPageIndices[docIdx];
      if (!Number.isInteger(targetPageIdx)) continue;

      const targetPage = mergedDoc.getPage(targetPageIdx);
      const dest = PDFArray.withContext(mergedDoc.context);
      dest.push(targetPage.ref);
      dest.push(PDFName.of("Fit"));

      annot.delete(PDFName.of("A"));
      annot.set(PDFName.of("Dest"), dest);
      rewritten++;
    }
  }

  return rewritten;
}

/**
 * Attach a 2-level PDF /Outlines bookmark tree (categories -> docs).
 */
export function addPdfOutlines(mergedDoc, entries) {
  if (!entries.length) return;
  const ctx = mergedDoc.context;

  const groups = [];
  const byCategory = new Map();
  for (const entry of entries) {
    const cat = entry.category || "Documentation";
    if (!byCategory.has(cat)) {
      const group = { category: cat, items: [] };
      byCategory.set(cat, group);
      groups.push(group);
    }
    byCategory.get(cat).items.push(entry);
  }

  const outlineRootRef = ctx.nextRef();
  const groupRefs = groups.map(() => ctx.nextRef());

  let totalVisible = 0;
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    const groupRef = groupRefs[g];
    const childRefs = group.items.map(() => ctx.nextRef());
    const firstTargetIdx = group.items[0].pageIndex ?? 0;

    const groupDict = ctx.obj({
      Title: PDFHexString.fromText(group.category),
      Parent: outlineRootRef,
      First: childRefs[0],
      Last: childRefs[childRefs.length - 1],
      Count: PDFNumber.of(group.items.length),
      Dest: [mergedDoc.getPage(firstTargetIdx).ref, PDFName.of("Fit")],
    });
    if (g > 0) groupDict.set(PDFName.of("Prev"), groupRefs[g - 1]);
    if (g < groups.length - 1) {
      groupDict.set(PDFName.of("Next"), groupRefs[g + 1]);
    }
    ctx.assign(groupRef, groupDict);
    totalVisible += 1 + group.items.length;

    for (let c = 0; c < group.items.length; c++) {
      const item = group.items[c];
      const targetIdx = item.pageIndex ?? 0;
      const childDict = ctx.obj({
        Title: PDFHexString.fromText(item.label),
        Parent: groupRef,
        Dest: [mergedDoc.getPage(targetIdx).ref, PDFName.of("Fit")],
      });
      if (c > 0) childDict.set(PDFName.of("Prev"), childRefs[c - 1]);
      if (c < group.items.length - 1) {
        childDict.set(PDFName.of("Next"), childRefs[c + 1]);
      }
      ctx.assign(childRefs[c], childDict);
    }
  }

  const rootDict = ctx.obj({
    Type: PDFName.of("Outlines"),
    First: groupRefs[0],
    Last: groupRefs[groupRefs.length - 1],
    Count: PDFNumber.of(totalVisible),
  });
  ctx.assign(outlineRootRef, rootDict);
  mergedDoc.catalog.set(PDFName.of("Outlines"), outlineRootRef);
  mergedDoc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}

function startStaticServer(buildDir) {
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    const filePath = resolveBuildFile(
      buildDir,
      decodeURIComponent(reqUrl.pathname),
    );
    if (!filePath) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
    });
    fs.createReadStream(filePath).pipe(res);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const buildDir = path.resolve(args.buildDir);
  const repoRoot = path.dirname(buildDir);
  const outPath = path.resolve(args.out);
  const chromePath = findChromeExecutable({ explicitPath: args.chrome });

  const docs = loadSidebarDocs(repoRoot);
  console.log(`Found ${docs.length} sidebar docs.`);

  const wordmarkPath = path.join(
    repoRoot,
    "static/img/bluefin-wordmark-light.svg",
  );
  const wordmarkSvg = fs.existsSync(wordmarkPath)
    ? fs.readFileSync(wordmarkPath, "utf8")
    : "<strong>Bluefin</strong>";

  const { server, port } = await startStaticServer(buildDir);
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Serving ${buildDir} on ${baseUrl}`);

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1200, height: 1600 });

    const renderedDocs = [];
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const url = `${baseUrl}${doc.href}`;
      console.log(`[${i + 1}/${docs.length}] Rendering ${doc.href} ...`);
      await page.goto(url, { waitUntil: "networkidle2", timeout: 30000 });
      await page.evaluate(() => {
        document.documentElement.setAttribute("data-theme", "light");
        for (const d of document.querySelectorAll("details")) {
          d.open = true;
        }
        for (const img of document.querySelectorAll("img")) {
          if (!img.complete || img.naturalWidth === 0) {
            img.style.display = "none";
          }
        }
      });
      await page.addStyleTag({ content: PRINT_CSS });
      const pdfBytes = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "20mm", bottom: "20mm", left: "16mm", right: "16mm" },
      });
      const pdfDoc = await PDFDocument.load(pdfBytes);
      renderedDocs.push({
        ...doc,
        pdfDoc,
        pageCount: pdfDoc.getPageCount(),
      });
    }

    await page.setContent(buildCoverHtml(wordmarkSvg), { waitUntil: "load" });
    const coverDoc = await PDFDocument.load(
      await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "0", bottom: "0", left: "0", right: "0" },
      }),
    );

    await page.setContent(buildTocHtml(renderedDocs), { waitUntil: "load" });
    const tocPass1 = await PDFDocument.load(
      await page.pdf({ format: "A4", printBackground: true }),
    );
    const tocPageCount = tocPass1.getPageCount();

    let nextZeroBasedIndex = 1 + tocPageCount;
    for (const d of renderedDocs) {
      d.pageIndex = nextZeroBasedIndex;
      d.pageNum = nextZeroBasedIndex + 1;
      nextZeroBasedIndex += d.pageCount;
    }

    await page.setContent(buildTocHtml(renderedDocs), { waitUntil: "load" });
    const tocDoc = await PDFDocument.load(
      await page.pdf({ format: "A4", printBackground: true }),
    );

    const merged = await PDFDocument.create();
    merged.setTitle("Bluefin Documentation");
    merged.setAuthor("Project Bluefin");
    merged.setSubject("https://docs.projectbluefin.io");
    merged.setCreator("Project Bluefin Open-Source PDF Generator");

    const appendDoc = async (srcDoc) => {
      const copied = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
      for (const p of copied) merged.addPage(p);
    };

    await appendDoc(coverDoc);
    await appendDoc(tocDoc);
    for (const d of renderedDocs) {
      await appendDoc(d.pdfDoc);
    }

    const tocPageIndices = Array.from(
      { length: tocDoc.getPageCount() },
      (_, idx) => 1 + idx,
    );
    const targetPageIndices = renderedDocs.map((d) => d.pageIndex);
    const rewritten = rewriteTocLinks(
      merged,
      tocPageIndices,
      targetPageIndices,
    );
    console.log(`Rewrote ${rewritten}/${renderedDocs.length} TOC links.`);

    addPdfOutlines(merged, renderedDocs);

    const font = await merged.embedFont(StandardFonts.Helvetica);
    const totalPages = merged.getPageCount();
    const slate = rgb(0.39, 0.45, 0.55);
    for (let idx = 1; idx < totalPages; idx++) {
      const p = merged.getPage(idx);
      const { width } = p.getSize();
      p.drawText("Bluefin Documentation", {
        x: 45,
        y: 22,
        size: 8.5,
        font,
        color: slate,
      });
      const numText = `${idx + 1} / ${totalPages}`;
      const numWidth = font.widthOfTextAtSize(numText, 8.5);
      p.drawText(numText, {
        x: width - 45 - numWidth,
        y: 22,
        size: 8.5,
        font,
        color: slate,
      });
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const finalBytes = await merged.save();
    fs.writeFileSync(outPath, finalBytes);
    console.log(
      `Wrote ${outPath} (${totalPages} pages, ${(finalBytes.length / 1048576).toFixed(2)} MiB)`,
    );
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
