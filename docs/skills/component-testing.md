---
name: component-testing
version: "1.1"
last_updated: "2026-09-06"
id: component-testing
one_line_purpose: Unit-test React components in-memory using node --test.
entry_point: docs/skills/component-testing.md
category: test-authoring
status: active
tags: [components, testing, react, node-test]
description: >-
  Unit-test React components using the repository node --test runner without
  extra test tooling. Use when adding or changing components under
  src/components/, testing correctness rules, or verifying render output.
metadata:
  type: procedure
  context7-sources:
    - /microsoft/typescript-website
    - /reactjs/react.dev
---

# Component testing

This repository has no React test harness and does not need one. `npm test`
runs `node --test scripts/*.test.js`, and both `typescript` and `react-dom` are
already dependencies. A presentational component can therefore be transpiled in
memory and rendered to a string inside that same runner.

## When to Use

- A component under `src/components/` encodes a rule that must not silently
  regress — how missing data renders, whether a scale is shared, what a screen
  reader is told.
- A component is pure and presentational: props in, markup out.
- You are about to reach for Jest, Vitest, or Testing Library. Don't; use this.

## When NOT to Use

- **The component fetches data or relies on effects.** `renderToStaticMarkup`
  produces non-interactive HTML and does not run effects, so a data-fetching
  dashboard renders as its loading state and the test proves nothing. Extract
  the presentational part and test that.
- **A catalog schema is changing.** Verify the component's identifiers and
  grouping logic against the producer's output contract, then regenerate
  `static/data/` through its pipeline. Never hand-edit generated catalog data
  to make a component test pass.
- **You want to assert on user interaction.** There is no DOM and no event
  simulation here. Test the pure logic instead, or verify through a build.
- **The behaviour is already covered by `tsc`.** Do not write a test that only
  re-checks a type.

## Core Process

1. Put the test in `scripts/<name>.test.js` so the existing glob picks it up.
   It is CommonJS, like every other file there.
2. Load the component through `scripts/lib/load-tsx.js`, stubbing only the
   imports a test cannot run:

   ```js
   const React = require("react");
   const { renderToStaticMarkup } = require("react-dom/server");
   const { loadTsxModule } = require("./lib/load-tsx");

   const mod = loadTsxModule(tsxPath, (id) => {
     // `*.module.css` resolves to an object of class names at build time;
     // in the test runner it must be stubbed or the require throws.
     if (id.endsWith(".css")) return {};
     if (id.includes("EChart")) return echartStub;
     return undefined; // fall through to real resolution
   });
   ```

   The loader hands itself down to relative imports and resolves Docusaurus's
   `@site/…` alias against the repository root, including `.mjs` and `.json`.
   Both matter: a nested local import resolved by node's `require` throws
   `MODULE_NOT_FOUND`, and a stubbed `@site/scripts/lib/*.mjs` would mean the
   test asserts against its own copy of a rule the page is supposed to obey.
   Write a fresh inline transpiler only when the component needs a shim the
   shared loader cannot express.

3. Render with props and assert on the markup string:

   ```js
   const render = (props) =>
     renderToStaticMarkup(React.createElement(Component, props));
   ```

   The `.css` stub makes every `styles.x` render as `undefined`, so never
   match CSS-module class names in the markup. Assert on text, `title`,
   `aria-*`, or `role` instead.

   When a component composes sibling components, stub those sibling imports in
   the same require shim and assert the composition contract (for example,
   chart identifiers and visible section labels) without mounting a second
   test harness. Keep separate tests for the composed component's unavailable
   state; it must render a status and source reason rather than return `null`.

   When a component imports generated data from `@site/static/data/*.json` at
   module scope, the require shim must resolve a missing file to
   `{ unavailable: true }` rather than throw. Those files are gitignored
   generated output, so a clean CI checkout does not have them, and an
   unguarded `readFileSync` fails the suite before any assertion runs.
   `scripts/portal-static-render.test.js` is the reference pattern.

4. Assert the rules that matter, not the pixels. Markup assertions are brittle
   if they pin exact coordinates; count elements, check for the presence of a
   marker, and assert that forbidden output is absent.

5. Prefer asserting a **hazard cannot recur**. A test that documents why a
   default is dangerous is worth more than one that restates the happy path.

## Worked assertions

These are the classes of rule this harness is good at:

```js
// A gap must not be drawn as a value.
assert.equal(countOf(render({ data: [1, 2, null, 8] }), "<polyline"), 2);

// Autoscaling pins both extremes, which is why grids need a shared domain.
assert.equal(pointsOf(low)[0], pointsOf(high)[0]);

// Missing data must not be silently indistinguishable from zero.
assert.ok(
  render({ data: [], emptyLabel: "accumulating data" }).includes(
    "accumulating data",
  ),
);

// An information-bearing graphic must be announceable.
assert.ok(
  render({ data: [1, 2], label: "Queue: 2 now" }).includes('role="img"'),
);

// Output must be deterministic, or SSG diffs churn between builds.
assert.equal(render(props), render(props));

// Floating image streams share a channel tag ("stable") across daily builds;
// older-row partitioning must partition by publication timestamp, not tag string,
// or same-tag historical snapshots are discarded as duplicate current releases.
assert.ok(render(timelineWithSameTagRows).includes(olderDateMarker));
```

## Effectful visual components

`renderToStaticMarkup` does not run effects. For a component whose visible
behavior depends on scrolling, resizing, media queries, or browser observers:

1. Extract coordinate math and state transitions into a pure TypeScript module
   and test that module with `node:test`.
2. Static-render the component shell to prove deterministic, accessible SSR
   markup and verify browser globals are deferred to `useEffect`.
3. Run `npm run build:ci` to exercise Docusaurus server rendering and route
   generation.
4. Start `just dev --port 3000` and use local Chromium for the behavior only a
   browser can prove: transforms, overflow, responsive visibility, focus, media
   preferences, console errors, and hydration.

Do not add a DOM test framework merely to simulate browser layout. Pure logic,
static SSR output, the production build, and one local-browser check are the
smallest complete test stack for this class of component.

For analytics charts, a visually hidden caption still needs a visible current
value beside the plot. Derive that number from the plotted series, not a separate
headline calculation. A total chart must add every source chart's values on each
date; inspect the ECharts data and scale, not just the heading text. First-party
daily counts use the same UTC date. Classic uses its real badge publication
history, with each weekly reading held until the next publication. Preserve
missing daily readings and invalid Classic publications as gaps; never backfill
today's Classic badge into earlier history.

Populate Classic history with `npm run fetch-classic-countme` before browser
checks. `build:ci` can compile successfully while a runtime data file is missing.

## Common Rationalizations

| Rationalization                          | Reality                                                                                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Components need a real test framework." | Two existing dependencies and 30 lines of harness cover pure components. Adding a framework adds config, CI time, and a second way to write tests. |
| "`tsc` passing means it renders."        | Type-checking cannot tell you that a missing sample was coerced to zero, or that every cell of a grid autoscaled to look identical.                |
| "The build passing means it works."      | A build proves it compiles and mounts. It does not exercise the empty, missing, or single-point branches.                                          |
| "I'll assert the exact SVG string."      | It breaks on any cosmetic change and gets deleted. Assert counts and invariants.                                                                   |
| "It renders fine in my browser."         | The branch that matters is the one with no data, which is exactly the one you did not open.                                                        |

## Red Flags

- A component that renders `null` on insufficient data, with no test covering it —
  silent disappearance is indistinguishable from healthy on a dashboard.
- A grid of small multiples with no test proving the series use a shared domain.
- An `aria-hidden` graphic that is the sole carrier of a claim.
- Tests that only exercise well-formed input, when the component's whole job is
  degrading honestly.
- Reaching for a browser or a framework to test a function that takes props and
  returns SVG.

## Verification

- [ ] Test lives in `scripts/*.test.js` and is picked up by `npm test`.
- [ ] No new dependency was added to `package.json`.
- [ ] The empty, missing, single-point, and all-zero branches are each asserted.
- [ ] Output is asserted deterministic where the component is used in SSG.
- [ ] `npm test` passes in full, not just the new file.
- [ ] `npm run typecheck` and `npm run lint` are clean.

## Caveats worth knowing

- `ts.transpileModule` has no access to a full program, so it can emit wrong
  output for code that would error under `isolatedModules`. Keep tested
  components free of cross-file type re-exports, and treat a strange transpile
  result as a signal to simplify the component's imports rather than to fight
  the harness.
- `renderToStaticMarkup` returns non-interactive HTML by design. It is the right
  tool here precisely because it has no hydration, no effects, and no DOM.
- When stubbing CSS modules for components that assert class names in markup,
  a bare object returns `undefined` for class lookups. Use a Proxy that
  reflects the requested key name:
  `const cssStub = new Proxy({}, { get: (_target, key) => key === "__esModule" ? true : typeof key === "string" ? key : undefined });`
  and return `{ __esModule: true, default: cssStub }`.
- Dashboard components under `src/components/` must not embed raw 6-digit hex
  colors in CSS or TSX. `scripts/factory-theming.test.js` enforces this; new
  accent colors belong in `src/components/factory/tokens.css` as `hsl()` tokens
  and should be consumed via `var(--fx-*)` and `color-mix()`.
- Analytics panels and charts under `src/components/analytics/` are bound by the
  visible-unavailability rule enforced in `scripts/panel-unavailability.test.js`.
  They must never return `null` from top-level component guards when data is
  missing, in-flight, or unavailable; render `<Unavailable what={...} reason={...} />`
  instead, and ensure `minPoints` (e.g. 3) suppresses premature trends with
  "accumulating data" rather than failing silently. A _retained_ snapshot is the
  exception: `ContributorMetricsCharts` and `DevelopmentMetricsCharts` render the
  retained values with no unavailability notice, so the rule covers missing,
  malformed or in-flight data, never a stale-but-valid dataset.
- `<ul>` components rendered inside `.markdown` inherit Infima's
  `.markdown li + li` (`0,1,2`) `margin-top: 0.25rem`, which shifts the first
  item higher in a horizontal grid or flex row. Reset it with a two-class
  selector (e.g. `.pills > .pill { margin: 0; }`).
- `--ifm-color-primary-dark` and `--ifm-color-primary-darkest` stay dark in
  `[data-theme="dark"]`, so highlighted pills or tabs that use them need
  explicit dark-mode text colors (`--ifm-color-primary-lightest` or
  `--ifm-font-color-base`).

## Sources

- `ts.transpileModule` and its `isolatedModules` caveat —
  `/microsoft/typescript-website`
- `renderToStaticMarkup(reactNode, options?)` returning non-interactive HTML —
  `/reactjs/react.dev`
