import test from "node:test";
import assert from "node:assert/strict";
import { optimize } from "svgo";

test("SVG optimization matches attribute selectors when inlining styles", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><style>rect[data-kind="paint"] { fill: red } circle { fill: blue }</style><rect data-kind="paint" width="10" height="10"/><circle r="2"/></svg>`;
  const { data } = optimize(svg, { plugins: ["inlineStyles"] });

  assert.match(data, /<rect[^>]*data-kind="paint"[^>]*style="fill:red"/);
  assert.match(data, /<circle[^>]*style="fill:blue"/);
});

test("SVG optimization keeps deprecated attributes referenced by selectors", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" lang="en" xml:lang="en"><style>[xml\\:lang] { fill: red }</style><rect width="10" height="10"/></svg>`;
  const { data } = optimize(svg, { plugins: ["removeDeprecatedAttrs"] });

  assert.match(data, /xml:lang="en"/);
});
