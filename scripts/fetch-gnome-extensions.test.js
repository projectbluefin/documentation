const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { loadTsxModule } = require("./lib/load-tsx");

const {
  buildExtensionRecord,
  buildUnavailableOutput,
  isStale,
} = require("./fetch-gnome-extensions.js");

test("buildExtensionRecord normalizes remote GNOME extension fields", () => {
  assert.deepEqual(
    buildExtensionRecord(
      5724,
      {
        uuid: "battery-health@example.com",
        name: "Battery Health",
        creator: "Bluefin",
        creator_url: "/accounts/profile/bluefin",
        description: "Keeps your battery healthy",
        screenshot: "/static/screenshots/battery.png",
        icon: "/static/icons/battery.png",
        donate_url: "https://example.com/donate",
      },
      "/img/extensions/5724.png",
    ),
    {
      id: 5724,
      uuid: "battery-health@example.com",
      name: "Battery Health",
      creator: "Bluefin",
      creatorUrl: "https://extensions.gnome.org/accounts/profile/bluefin",
      description: "Keeps your battery healthy",
      url: "https://extensions.gnome.org/extension/5724/",
      screenshot: "/img/extensions/5724.png",
      remoteScreenshot:
        "https://extensions.gnome.org/static/screenshots/battery.png",
      icon: "https://extensions.gnome.org/static/icons/battery.png",
      donateUrl: "https://example.com/donate",
    },
  );
});

test("isStale returns true when the cache file does not exist", async () => {
  assert.equal(
    await isStale(
      path.join(
        __dirname,
        "..",
        "static",
        "data",
        "missing-gnome-extensions.json",
      ),
    ),
    true,
  );
});

test("the page reader accepts the dated payload and the older bare array", () => {
  const { readGnomeExtensions } = loadTsxModule(
    path.join(__dirname, "..", "src", "utils", "gnomeExtensions.ts"),
  );
  const extensions = [{ id: 5724 }];
  const loaded = { extensions, reason: null };
  assert.deepEqual(readGnomeExtensions(extensions), loaded);
  assert.deepEqual(
    readGnomeExtensions({ generatedAt: "2026-12-24T00:00:00Z", extensions }),
    loaded,
  );
  assert.deepEqual(readGnomeExtensions(buildUnavailableOutput("Down")), {
    extensions: [],
    reason: "Down",
  });
  for (const malformed of [null, {}, "text", { extensions: {} }]) {
    assert.deepEqual(readGnomeExtensions(malformed), {
      extensions: [],
      reason: "Extension data unavailable.",
    });
  }
});

test("buildUnavailableOutput creates unavailable payload with reason", () => {
  const payload = buildUnavailableOutput("Service unreachable");
  assert.equal(payload.unavailable, true);
  assert.equal(payload.stateReason, "Service unreachable");
  assert.deepEqual(payload.extensions, []);
  assert.ok(payload.generatedAt);
});
