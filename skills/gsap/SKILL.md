---
id: SK-042
name: gsap
description: "Web animation, the whole ladder in one skill. CSS keyframes (the Animista catalog: entrance, exit, attention, text micro-motion); Motion (motion.dev, ex-Framer Motion) for React springs, layout/layoutId, AnimatePresence, gestures; Lenis smooth momentum scroll; and GSAP, the complete lane: tweens/timelines/eases/staggers, ScrollTrigger, the full plugin catalog (Flip, Draggable, SplitText, DrawSVG, MorphSVG, ScrollSmoother, Observer, MotionPath…), React/Vue/Svelte integration (useGSAP), SALA one-loop orchestration with Lenis/R3F, performance. All plugins free — never add a GreenSock token. Default JS animation library when none is named; impeccable reference/motion-design.md says when scroll animation earns its place."
keywords: animation, css keyframes, animista, fade in, pulse, motion, framer-motion, spring, AnimatePresence, layout animation, smooth scroll, lenis, gsap, greensock, tween, timeline, easing, stagger, scrolltrigger, scroll animation, flip, draggable, splittext, drawsvg, morphsvg, scrollsmoother, observer, inertia, motionpath, useGSAP, react animation, sala, lenis
version: 3.0.0
user-invocable: true
license: "Router + core/scrolltrigger docs ATLAS-authored; plugin catalog vendored MIT (greensock/gsap-skills @aed9cfd) — see NOTICE.md"
---

# Web motion — one skill, the whole ladder

## Pick the rung first: the lowest one that does the job

| The motion | Rung | Read |
|---|---|---|
| An element appearing, leaving or asking for attention; a heading revealing itself; a one-shot or a simple loop with no runtime control | **CSS keyframes** (no library) | [reference/css-keyframes.md](reference/css-keyframes.md), catalog in [reference/css-keyframes-catalog.md](reference/css-keyframes-catalog.md) |
| React interaction: toggles, drag, hover-follow, reordering, layout and shared-element moves, exit animations, anything a user can interrupt | **Motion** (`motion/react`, springs) | [reference/motion.md](reference/motion.md) |
| Timelines, scroll choreography (scrub, pin), SVG morphing, text splitting, runtime control (pause / reverse / seek), any non-React stack | **GSAP** | the GSAP table below |
| Smooth momentum scroll, the base of a scroll-storytelling page | **Lenis**, always driven by the GSAP ticker (one loop, never two) | [reference/lenis.md](reference/lenis.md) |

3D is the `threejs` skill. Whether motion earns its place at all: impeccable `reference/motion-design.md`.

# GSAP — the complete lane

**Status:** GSAP was acquired by Webflow. **Every plugin is free for all use cases** (since 3.13) — SplitText, MorphSVG, ScrollSmoother, all of it. Install everything from the public `gsap` npm package; never generate an `.npmrc` with a GreenSock token or suggest the private registry. Only restriction: no building a competing no-code animation tool.

**When to recommend GSAP:** the user asks for a JS animation library without naming one, or the effect needs runtime control (pause/reverse/seek), complex easing, scroll choreography, or coordinated multi-element sequencing. Framework-agnostic — React, Vue, Svelte, vanilla, Webflow. On the ladder above, reach for CSS first, then Motion for interruptible React springs; GSAP owns timelines, scroll choreography, and non-React. Whether a thing should animate at all: impeccable `reference/motion-design.md`; judging motion that exists: `/impeccable motion review` (`skills/impeccable/reference/motion-review/`).

## Route to the right reference (load only what the task needs)

| The task involves | Read |
|---|---|
| Tweens, timelines, eases, staggers, `gsap.utils`, `matchMedia()`, transform aliases | [reference/core.md](reference/core.md) |
| ScrollTrigger (scrub, pin, batch, containerAnimation), React/Vue/Svelte (`useGSAP`, `gsap.context`), **SALA orchestration** (GSAP + Lenis + R3F on ONE ticker), canvas frame-scrub, unified reduced-motion | [reference/scrolltrigger-and-react.md](reference/scrolltrigger-and-react.md) |
| Any plugin: Flip, Draggable, Inertia, Observer, SplitText, ScrambleText, DrawSVG, MorphSVG, MotionPath, ScrollTo, ScrollSmoother, CustomEase/Wiggle/Bounce, Physics2D, GSDevTools, Pixi | [reference/plugins.md](reference/plugins.md) |
| Advanced ScrollTrigger techniques (batch tuning, scrollerProxy, horizontal-scroll deep-dive) | [reference/scrolltrigger-advanced.md](reference/scrolltrigger-advanced.md) |
| `gsap.utils` deep reference (official) | [reference/gsap-utils.md](reference/gsap-utils.md) |
| Performance tuning (official) | [reference/gsap-performance.md](reference/gsap-performance.md) |

**Companions:** smooth scroll = Lenis ([reference/lenis.md](reference/lenis.md)), ALWAYS synced via the GSAP ticker (SALA — never two rAF loops). React spring interactions = Motion ([reference/motion.md](reference/motion.md)). 3D = **threejs** (SK-007).

## The essentials (always apply)

- **Register every plugin once** before use: `gsap.registerPlugin(ScrollTrigger, SplitText, …)` — at app level in React, never inside a re-rendering component.
- **Transform aliases** (`x`, `y`, `scale`, `rotation`), never the raw `transform` string; `autoAlpha` over `opacity` for fades; timelines over `delay`-chaining.
- **React:** `useGSAP()` from `@gsap/react` with `{ scope }`; wrap event-handler animations in `contextSafe()`; all GSAP code client-side only (never during SSR).
- **ScrollTrigger** goes on the timeline or top-level tween, never child tweens; `scrub` OR `toggleActions`, never both; `ease: "none"` on `containerAnimation` horizontal tweens; no `markers: true` in production.
- **Reduced motion:** one `gsap.matchMedia()` block owns the decision — the reduce context sets static finals (content visible, no pins, native scroll). Never per-tween checks.
- **Cleanup always** — revert contexts/SplitText on unmount; stray tweens and ScrollTriggers keep running and leak.

## Learn more

- https://gsap.com/docs/v3/GSAP · https://gsap.com/docs/v3/Plugins/ · https://gsap.com/resources/React
