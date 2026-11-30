const test = require("node:test");
const assert = require("node:assert/strict");

const {
  decodeHtmlEntities,
  extractMetadataFromHtml,
  fetchPlaylistMetadata,
} = require("./fetch-playlist-metadata.js");

test("decodeHtmlEntities decodes the entities used in YouTube meta descriptions", () => {
  assert.equal(
    decodeHtmlEntities(
      "Bluefin &amp; Friends &quot;Live&quot; &#39;26 &lt;beta&gt;",
    ),
    'Bluefin & Friends "Live" \'26 <beta>',
  );
});

test("extractMetadataFromHtml prefers ytInitialData metadata when present", () => {
  const ytInitialData = {
    sidebar: {
      playlistSidebarRenderer: {
        items: [
          {
            playlistSidebarPrimaryInfoRenderer: {
              description: { simpleText: "The canonical Bluefin playlist" },
              thumbnailRenderer: {
                playlistVideoThumbnailRenderer: {
                  thumbnail: {
                    thumbnails: [
                      { url: "https://img.example.com/small.jpg" },
                      { url: "https://img.example.com/large.jpg" },
                    ],
                  },
                },
              },
            },
          },
        ],
      },
    },
  };

  const html = `<script>var ytInitialData = ${JSON.stringify(ytInitialData)};</script>`;
  const metadata = extractMetadataFromHtml(html);

  assert.equal(metadata.description, "The canonical Bluefin playlist");
  assert.equal(metadata.thumbnailUrl, "https://img.example.com/large.jpg");
});

test("extractMetadataFromHtml falls back to og tags and decodes entities", () => {
  const html = [
    '<meta property="og:image" content="https://img.example.com/fallback.jpg">',
    '<meta property="og:description" content="Bluefin &amp; Friends &quot;Live&quot;">',
  ].join("\n");
  const metadata = extractMetadataFromHtml(html);

  assert.equal(metadata.thumbnailUrl, "https://img.example.com/fallback.jpg");
  assert.equal(metadata.description, 'Bluefin & Friends "Live"');
});

test("fetchPlaylistMetadata preserves localThumbnail without downloading over it", async (t) => {
  const originalFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      text: async () =>
        '<meta property="og:description" content="Custom cover">',
    };
  };
  t.after(() => {
    global.fetch = originalFetch;
  });

  const result = await fetchPlaylistMetadata(
    "PLVX54_KfdSpU",
    "Final Form Perfected",
    "/img/playlists/PLVX54_KfdSpU.jpg",
  );

  assert.equal(fetchCalls, 1);
  assert.equal(result.thumbnailUrl, "/img/playlists/PLVX54_KfdSpU.jpg");
  assert.equal(result.description, "Custom cover");
});
