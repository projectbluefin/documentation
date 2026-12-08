const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { loadTsxModule } = require("./lib/load-tsx");

const CAROUSEL_PATH = path.resolve(
  __dirname,
  "..",
  "src",
  "components",
  "blog",
  "ImageCarousel.tsx",
);

function loadCarousel(colorMode) {
  return loadTsxModule(CAROUSEL_PATH, (id) => {
    if (id.endsWith(".css")) return {};
    if (id === "@docusaurus/theme-common") {
      return { useColorMode: () => ({ colorMode }) };
    }
    if (id === "@theme/Heading") {
      return {
        __esModule: true,
        default: ({ as: Tag = "h2", children, ...rest }) =>
          React.createElement(Tag, rest, children),
      };
    }
    return undefined;
  }).default;
}

describe("ImageCarousel theme-aware srcDark", () => {
  const images = [
    {
      src: "/img/light-1.webp",
      srcDark: "/img/dark-1.webp",
      alt: "First slide",
      title: "First",
    },
    {
      src: "/img/shared-2.webp",
      alt: "Second slide",
      title: "Second",
    },
  ];

  it("renders light src in light mode", () => {
    const ImageCarousel = loadCarousel("light");
    const html = renderToStaticMarkup(
      React.createElement(ImageCarousel, { images }),
    );
    assert.ok(html.includes('src="/img/light-1.webp"'));
    assert.ok(html.includes('href="/img/light-1.webp"'));
    assert.ok(!html.includes("/img/dark-1.webp"));
  });

  it("renders srcDark in dark mode when provided and falls back to src when omitted", () => {
    const ImageCarousel = loadCarousel("dark");
    const html = renderToStaticMarkup(
      React.createElement(ImageCarousel, { images }),
    );
    assert.ok(html.includes('src="/img/dark-1.webp"'));
    assert.ok(html.includes('href="/img/dark-1.webp"'));
    assert.ok(!html.includes("/img/light-1.webp"));
    assert.ok(html.includes('src="/img/shared-2.webp"'));
  });
});
