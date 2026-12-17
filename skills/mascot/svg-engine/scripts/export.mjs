#!/usr/bin/env node
// Export one still frame of a mascot as a standalone SVG (skills/mascot, svg-engine lane).
//   node scripts/export.mjs --shape fleur5 --expression heureux --eyes star --color rose --out mascot.svg
//   node scripts/export.mjs --portrait --png icon.png --size 1024   (transparent PNG; needs Playwright)
//   node scripts/export.mjs --list        (every shape / expression / eye / state / color id)
// Without --out or --png the SVG goes to stdout. Needs Node >= 22.18.
import "./register-ts.mjs";
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { createMascot, frameToSvg } = await import("../mascot.ts");
const { SHAPES, COLORS } = await import("../engine/skins.ts");
const { EXPRESSIONS } = await import("../engine/expressions.ts");
const { EYE_STYLES } = await import("../engine/eye-styles.ts");
const { STATES } = await import("../engine/states.ts");

const { values } = parseArgs({
  options: {
    shape: { type: "string" },
    expression: { type: "string" },
    eyes: { type: "string" },
    state: { type: "string" },
    time: { type: "string", default: "1" },
    color: { type: "string" },
    paper: { type: "string" },
    "eye-color": { type: "string" },
    blush: { type: "boolean", default: false },
    portrait: { type: "boolean", default: false },
    size: { type: "string" },
    label: { type: "string" },
    out: { type: "string" },
    png: { type: "string" },
    list: { type: "boolean", default: false },
  },
});

if (values.list) {
  const ids = (items) => items.map((item) => item.id).join(" ");
  console.log(`shapes:      ${ids(SHAPES)}`);
  console.log(`expressions: ${ids(EXPRESSIONS)}`);
  console.log(`eyes:        ${ids(EYE_STYLES)}`);
  console.log(`states:      ${ids(STATES)}`);
  console.log(`colors:      ${COLORS.map((c) => `${c.id}=${c.hex}`).join(" ")}`);
  process.exit(0);
}

const time = Number(values.time);
const size = values.size === undefined ? undefined : Number(values.size);
if (!Number.isFinite(time) || time < 0) throw new Error(`--time must be seconds >= 0: ${values.time}`);

const engine = createMascot({
  shape: values.shape,
  expression: values.expression,
  eyes: values.eyes,
  state: values.state,
});
const svg = frameToSvg(engine.sample(time), {
  color: values.color,
  paper: values.paper,
  eyeColor: values["eye-color"],
  blush: values.blush,
  portrait: values.portrait,
  size,
  label: values.label,
});
if (values.out) {
  writeFileSync(values.out, `${svg}\n`);
  console.log(`wrote ${values.out} (${svg.length} chars)`);
}
if (values.png) {
  const px = size ?? 1024;
  const browser = await loadPlaywright().chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: px, height: px } });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${px}px;height:${px}px}</style>${svg}`,
    );
    await page.locator("svg").screenshot({ path: values.png, omitBackground: true });
  } finally {
    await browser.close();
  }
  console.log(`wrote ${values.png} (${px}x${px}, transparent)`);
}
if (!values.out && !values.png) process.stdout.write(`${svg}\n`);

// Playwright is optional: only --png needs it. Local install first, then the global npm root.
function loadPlaywright() {
  try {
    return createRequire(import.meta.url)("playwright");
  } catch {
    const root = execSync("npm root -g", { encoding: "utf8" }).trim();
    try {
      return createRequire(join(root, "noop.js"))("playwright");
    } catch {
      throw new Error("--png needs Playwright: npm i -g playwright && npx playwright install chromium");
    }
  }
}
