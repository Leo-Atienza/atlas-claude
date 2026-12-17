#!/usr/bin/env node
// The svg-engine lane's runnable check: every shape, expression, eye style and
// motion state renders a well-formed, deterministic SVG; option strings are
// escaped; unknown ids fail loudly. Exit 1 on the first failure.
import "./register-ts.mjs";
import assert from "node:assert/strict";

const { createMascot, frameToSvg } = await import("../mascot.ts");
const { SHAPES } = await import("../engine/skins.ts");
const { EXPRESSIONS } = await import("../engine/expressions.ts");
const { EYE_STYLES } = await import("../engine/eye-styles.ts");
const { STATES } = await import("../engine/states.ts");

let renders = 0;
function render(look, time, options) {
  const svg = frameToSvg(createMascot(look).sample(time), options);
  const where = `${JSON.stringify(look)} at ${time}s`;
  assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"), `not an svg document: ${where}`);
  assert.equal(svg.split("<svg").length, 2, `nested svg: ${where}`);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity|null/, `bad number in ${where}`);
  assert.match(svg, /<path d="M[^"]+" fill="/, `no body path: ${where}`);
  renders++;
  return svg;
}

for (const { id } of SHAPES) render({ shape: id }, 1);
for (const { id } of EXPRESSIONS) render({ expression: id }, 1);
for (const { id } of EYE_STYLES) render({ eyes: id }, 1);
for (const { id } of STATES) for (const t of [0, 0.4, 1.3, 3, 9]) render({ state: id }, t);

// Same inputs, same frame: the engine is a pure function of time.
const look = { shape: "fleur5", expression: "heureux", eyes: "star", state: "orbit" };
assert.equal(render(look, 2.2), render(look, 2.2), "non-deterministic frame");

// Option strings are escaped (mountMascot assigns the markup to innerHTML).
const hostile = render({}, 1, { color: '"><script>alert(1)</script>', label: "<b>" });
assert.doesNotMatch(hostile, /<script|<b>/, "unescaped option string");

// CSS colors work too: depth particles fall back to opacity instead of hex mixing.
for (const t of [0.4, 1.3]) render({ state: "burst" }, t, { color: "currentColor" });

for (const bad of [{ shape: "nope" }, { expression: "nope" }, { eyes: "nope" }, { state: "nope" }])
  assert.throws(() => createMascot(bad), /unknown/, `accepted ${JSON.stringify(bad)}`);
assert.throws(() => frameToSvg(createMascot().sample(1), { size: -1 }), /size/);

console.log(`svg-engine self-check: ${renders} renders OK`);
