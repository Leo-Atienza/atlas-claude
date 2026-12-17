# svg-engine: a code-native animated SVG mascot

A rounded body with two eyes that blinks, looks around, changes mood and morphs. It's
plain vector output from pure TypeScript. No image generator, API key, network or
runtime dependency. The same inputs always produce the same frame.

The engine (`engine/`) comes from the [Maskot](https://github.com/ExtraBinoss/Maskot)
character studio, which ported it from Bloub by Jérémy Perret (MIT, see
`engine/LICENSE`, `engine/NOTICE.txt`, `LICENSE-maskot.md`, `NOTICE-maskot.txt`).
`mascot.ts` and `scripts/` are ATLAS's own: a string port of Maskot's React renderer
plus a browser runtime, an exporter and a self-check.

## Pick a look

Explore by hand in the Maskot studio, <https://maskot.plinka.eu>, where the same ids
apply. Or list them: `node <lane>/scripts/export.mjs --list`.

| Axis | Ids (English gloss) |
|---|---|
| `shape` (32) | cercle circle · galet pebble · squircle · capsule · triangle · hexagone · nuage cloud · goutte drop · ovale · oeuf egg · coussin cushion · rectangle · losange diamond · pentagone · heptagone · octogone · nonagone · decagone · coeur heart · etoile4/5/6/8 star · fleur4/5/6/8 flower · haricot bean · cacahuete peanut · fantome ghost · montagne mountain · vague wave |
| `expression` (32) | neutre neutral · attentif attentive · surpris surprised · excite excited · heureux happy · hilare laughing · colere angry · triste sad · effraye scared · mefiant wary · confus confused · curieux curious · fier proud · timide shy · blase bored · somnolent sleepy · amuse amused · complice knowing · charmeur charming · determine determined · concentre focused · reveur dreamy · inquiet worried · sceptique skeptical · impatient · epuise exhausted · paisible peaceful · boudeur sulky · ebloui dazzled · malicieux mischievous · intrigue intrigued · nostalgique nostalgic |
| `eyes` (32) | capsule · sparkle · star · round · oval · squircle · square · diamond · triangle · hexagon · octagon · heart · drop · leaf · shield · arch · plus · cross · chevron · kite · bolt · star4 · star6 · star8 · star12 · sun · flower4/5/6/8 · gear · pebble |
| `state` (15) | see *Motion* below |
| `color` | palette id (encre ink · brun brown · rouge red · orange · ambre amber · vert green · turquoise · bleu blue · violet · rose pink · gris grey · creme cream) or any CSS color, `currentColor` included |

The design fit comes first: one mascot per product, a silhouette that reads at 24 px, and a
color from the project's tokens (impeccable / tactile own that call), not the palette's.

## Motion

| Kind | States | Behavior |
|---|---|---|
| Face | `idle` `wink` `wide` `notify` `swirl` | Eyes animate on the face. Loops. `notify` adds the blue badge. |
| Symbol | `thinking` `alert` `exclaim` `sleep` | The face becomes a symbol (dots, `!`, Zz) until another state is set. Good for loading, warnings and away states. |
| Shape | `egg` `hexagon` `play` | The body morphs, the eyes stay. |
| One-shot | `orbit` `burst` `comet` | Plays for about 2–3 s, then settles back to the face. Good for success moments. |

Idle life (blinks, gaze drift, breathing) runs on its own. Every change morphs over about 0.45 s.

## Still export (logo, favicon, app icon, README)

```
node ~/.claude/skills/mascot/svg-engine/scripts/export.mjs --shape fleur5 --expression heureux --eyes star --color "#e152b0" --blush --out mascot.svg
node ~/.claude/skills/mascot/svg-engine/scripts/export.mjs --shape coussin --expression malicieux --portrait --png icon.png --size 1024
```

- `--portrait` crops tight (avatars, icons). `--time <s>` picks the frame (default `1`: settled, eyes open). For symbol and one-shot states, choose the time on purpose.
- `--png` writes a transparent PNG through Playwright. iOS icons must be opaque, so flatten onto a background color with image-editing (SK-152). An Android adaptive-icon foreground stays transparent: export without `--portrait` so the body sits inside the safe zone, and check the masked result on a device.
- An SVG favicon can use the exported file as is.

## Live in a page (web, Tauri webview)

Copy the engine, the wrapper and the licenses into the project (MIT requires the notices):

```
src/mascot/engine/        <- svg-engine/engine/ (includes LICENSE + NOTICE.txt)
src/mascot/mascot.ts      <- svg-engine/mascot.ts
src/mascot/LICENSE-maskot.md
```

The engine is erasable TypeScript with extensionless relative imports, which bundlers
(Vite, Next, Metro) resolve as is. Verified here with Node's type stripping and in Chromium;
check the first build on any other toolchain.

```ts
import { mountMascot } from "./mascot/mascot";

const mascot = mountMascot(el, { shape: "nuage", expression: "curieux", eyes: "round" },
  { color: "currentColor", paper: "var(--bg)", follow: true, label: "Pip, the helper" });
mascot.setState("thinking");     // while loading
mascot.setState("burst");        // on success, then it settles back
mascot.setExpression("heureux");
mascot.destroy();                // on unmount
```

React (client component; under Next.js add `"use client"`):

```tsx
import { useEffect, useRef } from "react";
import { mountMascot, type MascotLook, type MountedMascot, type MountOptions } from "./mascot/mascot";
import type { StateId } from "./mascot/engine/bot-types";

export function Mascot({ look, state = "idle", options, className }: {
  look?: MascotLook; state?: StateId; options?: MountOptions; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const live = useRef<MountedMascot | null>(null);
  // Look and options are read once at mount; remount with a `key` to change them.
  useEffect(() => {
    live.current = mountMascot(box.current!, look, options);
    return () => live.current?.destroy();
  }, []);
  useEffect(() => live.current?.setState(state), [state]);
  return <div ref={box} className={className} />;
}
```

Give the container a fixed size (the SVG fills it), so nothing shifts while it mounts.

- **Theming.** Eyes are painted with `paper`, not cut out. On a dark surface, set `paper`
  to that surface's color, or set `eyeColor`. With `color: "currentColor"`, the CSS
  `color` drives the body, so dark mode is one CSS rule. `currentColor` and `var(--x)` in
  `color`/`paper` were verified in Chromium.
- **Accessibility.** The SVG has `role="img"` and `aria-label` (`label`). If it's
  decorative, put `aria-hidden="true"` on the container. `prefers-reduced-motion` is
  honored automatically: no loop, and each change redraws one settled still. Pointer-follow
  is opt-in (`follow: true`) and still works under reduced motion.
- **Ids.** Each mount gets unique `clipPath`/gradient ids. Pass `id` only when rendering server-side markup yourself.
- **Cost.** One `innerHTML` write per animation frame (marked as a `ponytail:` ceiling in
  `mascot.ts`): fine for a few mascots per page, and it pauses in hidden tabs.

## Expo / React Native

`mountMascot` needs the DOM. On native, render strings with `react-native-svg`:

```tsx
import { SvgXml } from "react-native-svg";
import { createMascot, frameToSvg } from "./mascot/mascot";

const xml = frameToSvg(createMascot({ shape: "galet", expression: "heureux" }).sample(1), { color: "#3b93f0" });
<SvgXml xml={xml} width={96} height={96} />
```

A still is the proven path. Animating on native means setting `xml` from a timer that
calls `engine.sample(t)`. That's untested on a device, so check frame rate and battery with
the `mobile` MCP before shipping, and honor `AccessibilityInfo.isReduceMotionEnabled()`.

## Check

`node ~/.claude/skills/mascot/svg-engine/scripts/self-check.mjs` renders every
shape, expression, eye style and state, checks the output is deterministic, escaped, and
rejects bad ids. Exit 1 on any failure.

## Not included

Maskot's Thinking Orbs, animated symbols, timeline editor and WebM export (Mediabunny,
MPL-2.0). For those, design in the studio and export from it.
