import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import yaml from "js-yaml";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import {
  isSafeUrl,
  sanitizeHtmlFragment,
  serverDocRelToSlug,
} from "./fetch-readmes.mjs";

const execFileAsync = promisify(execFile);
const SERVER_REPO = "projectbluefin/server";
const SERVER_REF = "main";
const DOCS_OUT_ROOT = fileURLToPath(new URL("../docs/server", import.meta.url));
const ALLOWED_FM_KEYS = [
  "title",
  "description",
  "sidebar_label",
  "sidebar_position",
];

function isIncludedDocPath(relPath) {
  const parts = relPath.split("/");
  return parts.every((p) => p && !p.startsWith(".")) && parts[0] !== "skills";
}

function buildFrontmatter(markdown, relSrc) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  const parsed = match
    ? yaml.load(match[1], { schema: yaml.CORE_SCHEMA })
    : null;
  const upstream =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  const fm = { mdx: { format: "md" } };
  for (const key of ALLOWED_FM_KEYS) {
    if (upstream[key] !== undefined && upstream[key] !== null) {
      fm[key] = upstream[key];
    }
  }
  fm.custom_edit_url = `https://github.com/${SERVER_REPO}/edit/${SERVER_REF}/docs/${relSrc}`;
  return {
    frontmatter: `---\n${yaml.dump(fm, { lineWidth: -1 }).trimEnd()}\n---\n`,
    body: match ? markdown.slice(match[0].length) : markdown,
  };
}

function resolveDocLink(rawUrl, relSrc, { knownDocs, isImage = false } = {}) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(rawUrl)) return rawUrl;
  const [pathPart, hashPart] = rawUrl.split("#", 2);
  if (!pathPart) return rawUrl;

  const baseDir = posix.dirname(`docs/${relSrc}`);
  const resolved = pathPart.startsWith("/")
    ? posix.normalize(pathPart.slice(1))
    : posix.normalize(posix.join(baseDir, pathPart));

  if (!isImage && resolved.startsWith("docs/")) {
    const rel = resolved.slice("docs/".length);
    const isKnown = knownDocs
      ? knownDocs.has(rel)
      : rel.endsWith(".md") && isIncludedDocPath(rel);
    if (isKnown) {
      const slug = serverDocRelToSlug(rel);
      return hashPart ? `${slug}/#${hashPart}` : `${slug}/`;
    }
  }

  const base = isImage
    ? `https://raw.githubusercontent.com/${SERVER_REPO}/${SERVER_REF}/`
    : `https://github.com/${SERVER_REPO}/blob/${SERVER_REF}/`;
  return hashPart ? `${base}${resolved}#${hashPart}` : `${base}${resolved}`;
}

export async function prepareServerDoc(markdown, relSrc, { knownDocs } = {}) {
  const { frontmatter, body } = buildFrontmatter(markdown, relSrc);
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkStringify);
  const tree = processor.parse(body);
  const imageRefs = new Set();
  const walk = (node, visit) => {
    visit(node);
    node.children?.forEach((child) => walk(child, visit));
  };
  walk(tree, (node) => {
    if (node.type === "imageReference") imageRefs.add(node.identifier);
  });
  walk(tree, (node) => {
    if (node.url) {
      const isImage = node.type === "image" || imageRefs.has(node.identifier);
      node.url = isSafeUrl(node.url)
        ? resolveDocLink(node.url, relSrc, { knownDocs, isImage })
        : "#";
    }
    if (node.type === "html") node.value = sanitizeHtmlFragment(node.value);
  });
  walk(tree, (node) => {
    if (node.children) {
      node.children = node.children.filter(
        (child) => child.type !== "html" || child.value.trim(),
      );
    }
  });
  return `${frontmatter}\n${processor.stringify(tree)}`;
}

async function discoverLocalFiles(localDir, subDir = "") {
  const dir = subDir ? join(localDir, subDir) : localDir;
  const docs = [];
  const categories = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = subDir ? posix.join(subDir, entry.name) : entry.name;
    if (!isIncludedDocPath(rel)) continue;
    if (entry.isDirectory()) {
      const nested = await discoverLocalFiles(localDir, rel);
      docs.push(...nested.docs);
      categories.push(...nested.categories);
    } else if (entry.isFile()) {
      if (entry.name.endsWith(".md")) docs.push(rel);
      else if (entry.name === "_category_.json") categories.push(rel);
    }
  }
  return { docs: docs.sort(), categories: categories.sort() };
}

async function withServerDocsClone(fn) {
  const tmp = await mkdtemp(join(tmpdir(), "server-docs-"));
  try {
    await execFileAsync("git", [
      "clone",
      "--depth=1",
      "--filter=blob:none",
      "--sparse",
      "--branch",
      SERVER_REF,
      `https://github.com/${SERVER_REPO}.git`,
      tmp,
    ]);
    await execFileAsync("git", ["-C", tmp, "sparse-checkout", "set", "docs"]);
    return await fn(join(tmp, "docs"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export async function syncServerDocs({
  localDir = process.env.SERVER_DOCS_DIR || "",
  outRoot = DOCS_OUT_ROOT,
} = {}) {
  const run = async (sourceDir) => {
    const { docs, categories } = await discoverLocalFiles(sourceDir);
    if (docs.length === 0) {
      throw new Error(`No server operator docs found in ${sourceDir}`);
    }
    const knownDocs = new Set(docs);
    const prepared = [];
    for (const relSrc of docs) {
      const markdown = await readFile(join(sourceDir, relSrc), "utf8");
      if (!markdown.trim()) throw new Error(`Empty server doc: docs/${relSrc}`);
      prepared.push({
        relSrc,
        content: await prepareServerDoc(markdown, relSrc, { knownDocs }),
      });
    }
    for (const relSrc of categories) {
      const parsed = JSON.parse(
        await readFile(join(sourceDir, relSrc), "utf8"),
      );
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`Invalid category JSON: docs/${relSrc}`);
      }
      prepared.push({
        relSrc,
        content: `${JSON.stringify(parsed, null, 2)}\n`,
      });
    }
    await rm(outRoot, { recursive: true, force: true });
    await mkdir(outRoot, { recursive: true });
    for (const { relSrc, content } of prepared) {
      const output = join(outRoot, relSrc);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, content);
    }
    console.log(
      `Server docs synced: ${docs.length} page(s), ${categories.length} category file(s)`,
    );
    return { docs, categories };
  };
  return localDir ? run(localDir) : withServerDocsClone(run);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.env.SKIP_FETCH_SERVER_DOCS === "1") process.exit(0);
  await syncServerDocs();
}
