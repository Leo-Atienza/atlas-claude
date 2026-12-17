# ScrollTrigger, framework integration & orchestration

Scroll-driven animation (ScrollTrigger), React/Vue/Svelte integration (`useGSAP`, `gsap.context()`), and the SALA one-loop orchestration pattern for pages that combine GSAP with Lenis and/or R3F. For core tweens, timelines, and utilities see [core.md](core.md); for the full plugin catalog (Flip, Draggable, SplitText, DrawSVG, MorphSVG, …) see [plugins.md](plugins.md); for advanced ScrollTrigger techniques (batch, scrollerProxy, containerAnimation deep-dives) see [scrolltrigger-advanced.md](scrolltrigger-advanced.md). (MPA page transitions with GSAP timeline hooks were covered by the archived `barba-js` skill — restore from `skills/ARCHIVE-DIRECTORY.md` if that need returns.)

---

## ScrollTrigger

### Registration

Register once before any ScrollTrigger usage:

```javascript
gsap.registerPlugin(ScrollTrigger);
```

### Basic Trigger

```javascript
gsap.to(".box", {
  x: 500,
  duration: 1,
  scrollTrigger: {
    trigger: ".box",
    start: "top center",   // when top of trigger hits center of viewport
    end: "bottom center",
    toggleActions: "play reverse play reverse"
  }
});
```

**start / end** format: `"triggerPosition viewportPosition"` (e.g. `"top top"`, `"center 80%"`). Can also be a number (px from top of scroller) or `"max"`. Use `"clamp(top bottom)"` (v3.12+) to prevent exceeding page bounds. Can be a function receiving the ScrollTrigger instance.

### Key Config Options

| Property | Description |
|---|---|
| **trigger** | Element whose position defines activation (required) |
| **start** | When trigger becomes active. Default `"top bottom"` (`"top top"` if pinned) |
| **end** | When trigger ends. Default `"bottom top"`. Use `endTrigger` for a different element |
| **scrub** | Link to scroll. `true` = direct; number = seconds to "catch up" |
| **toggleActions** | Four actions: onEnter, onLeave, onEnterBack, onLeaveBack. Values: `"play"`, `"pause"`, `"resume"`, `"reset"`, `"restart"`, `"complete"`, `"reverse"`, `"none"`. Default `"play none none none"` |
| **pin** | `true` = pin trigger. Animate children, not the pinned element itself |
| **pinSpacing** | Default `true`; adds spacer to prevent layout collapse |
| **horizontal** | `true` for horizontal scroll |
| **scroller** | Custom scroll container; default is viewport |
| **markers** | `true` for dev markers. Remove in production |
| **once** | Kill ScrollTrigger after first end-pass; animation keeps running |
| **id** | Unique id for `ScrollTrigger.getById(id)` |
| **refreshPriority** | Create ScrollTriggers top-to-bottom; set this when order differs |
| **toggleClass** | Add/remove class when active: string or `{ targets, className }` |
| **snap** | Snap to progress values: number, array, `"labels"`, or config object |
| **containerAnimation** | For fake horizontal scroll (see below) |
| **onEnter/onLeave/onEnterBack/onLeaveBack** | Callbacks; receive ScrollTrigger instance |
| **onUpdate** | Fires when progress changes |

### Scrub

```javascript
gsap.to(".box", {
  x: 500,
  scrollTrigger: {
    trigger: ".box",
    start: "top center",
    end: "bottom center",
    scrub: true   // or number for lag smoothness (e.g. scrub: 1)
  }
});
```

### Pinning

```javascript
scrollTrigger: {
  trigger: ".section",
  start: "top top",
  end: "+=1000",
  pin: true,
  scrub: 1
}
```

`pinSpacing: false` only when layout is managed separately.

### Timeline + ScrollTrigger

Put ScrollTrigger on the **timeline**, not on child tweens:

```javascript
const tl = gsap.timeline({
  scrollTrigger: {
    trigger: ".container",
    start: "top top",
    end: "+=2000",
    scrub: 1,
    pin: true
  }
});
tl.to(".a", { x: 100 }).to(".b", { y: 50 }).to(".c", { opacity: 0 });
```

### ScrollTrigger.batch()

Batches callbacks for multiple elements firing at the same time (good alternative to IntersectionObserver):

```javascript
ScrollTrigger.batch(".box", {
  onEnter: (elements, triggers) => {
    gsap.to(elements, { opacity: 1, y: 0, stagger: 0.15 });
  },
  onLeave: (elements, triggers) => {
    gsap.to(elements, { opacity: 0, y: 100 });
  },
  start: "top 80%",
  interval: 0.1,    // max collection window in seconds
  batchMax: 4       // max per batch
});
```

Batched callbacks receive `(elements, triggers)` arrays (not a single ScrollTrigger instance).

### Standalone ScrollTrigger

```javascript
ScrollTrigger.create({
  trigger: "#id",
  start: "top top",
  end: "bottom 50%+=100px",
  onUpdate: self => console.log(self.progress.toFixed(3), self.direction)
});
```

### Fake Horizontal Scroll (containerAnimation)

Pin a section; animate content horizontally as user scrolls vertically. **The horizontal tween must use `ease: "none"`** — critical, breaks sync otherwise.

```javascript
const scrollTween = gsap.to(".horizontal-el", {
  xPercent: () => -(scrollingEl.offsetWidth - window.innerWidth),
  ease: "none",  // REQUIRED
  scrollTrigger: {
    trigger: ".horizontal-el",
    pin: ".horizontal-el-parent",
    start: "top top",
    end: "+=1000",
    scrub: true
  }
});

// Trigger nested elements based on horizontal position
gsap.to(".nested-el", {
  y: 100,
  scrollTrigger: {
    containerAnimation: scrollTween,
    trigger: ".nested-wrapper",
    start: "left center",
    toggleActions: "play none none reset"
  }
});
```

Pinning and snapping are not available on `containerAnimation`-based ScrollTriggers.

### ScrollTrigger.scrollerProxy()

Override scroll reads/writes for third-party smooth scroll libraries:

```javascript
ScrollTrigger.scrollerProxy(document.body, {
  scrollTop(value) {
    if (arguments.length) scrollbar.scrollTop = value;
    return scrollbar.scrollTop;
  },
  getBoundingClientRect() {
    return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight };
  }
});
scrollbar.addListener(ScrollTrigger.update);
```

### Refresh and Cleanup

```javascript
ScrollTrigger.refresh();                         // after layout changes
ScrollTrigger.getAll().forEach(t => t.kill());   // kill all
ScrollTrigger.getById("my-id")?.kill();          // kill by id
```

Refresh is automatically debounced on viewport resize (200ms). Create ScrollTriggers top-to-bottom on the page; if creating in a different order, set `refreshPriority`.

---

## React Integration

### Installation

```bash
npm install gsap @gsap/react
```

### useGSAP Hook (Preferred)

```javascript
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP); // register once at app level

const containerRef = useRef(null);

useGSAP(() => {
  gsap.to(".box", { x: 100 });
  gsap.from(".item", { opacity: 0, stagger: 0.1 });
}, { scope: containerRef }); // scope scopes selectors to container
```

With dependencies and `revertOnUpdate`:

```javascript
useGSAP(() => {
  // gsap code
}, {
  dependencies: [endX],
  scope: container,
  revertOnUpdate: true  // revert + re-run when dependency changes
});
```

### Context-Safe Callbacks

Animations created inside event handlers (after useGSAP executes) won't be in the context. Wrap with `contextSafe`:

```javascript
useGSAP((context, contextSafe) => {
  const onClick = contextSafe(() => {
    gsap.to(ref.current, { rotation: 180 });
  });
  ref.current.addEventListener("click", onClick);
  return () => ref.current.removeEventListener("click", onClick);
}, { scope: container });
```

### gsap.context() in useEffect (fallback)

```javascript
useEffect(() => {
  const ctx = gsap.context(() => {
    gsap.to(".box", { x: 100 });
  }, containerRef);
  return () => ctx.revert();
}, []);
```

### SSR (Next.js)

- Keep all GSAP code inside `useGSAP` or `useEffect` — runs client-side only
- Do not call `gsap.*` or `ScrollTrigger.*` during server render

---

## Vue Integration

### Vue 3 (Composition API / script setup)

```javascript
import { onMounted, onUnmounted, ref } from "vue";
import { gsap } from "gsap";

const container = ref(null);
let ctx;

onMounted(() => {
  if (!container.value) return;
  ctx = gsap.context(() => {
    gsap.to(".box", { x: 100, duration: 0.6 });
    gsap.from(".item", { autoAlpha: 0, y: 20, stagger: 0.1 });
  }, container.value);
});

onUnmounted(() => ctx?.revert());
```

Template: `<div ref="container">...</div>`

---

## Svelte Integration

```javascript
import { onMount } from "svelte";
import { gsap } from "gsap";

let container;

onMount(() => {
  if (!container) return;
  const ctx = gsap.context(() => {
    gsap.to(".box", { x: 100 });
    gsap.from(".item", { autoAlpha: 0, stagger: 0.1 });
  }, container);
  return () => ctx.revert(); // onMount cleanup = component destroy
});
```

Template: `<div bind:this={container}>...</div>`

---

## Framework Principles (All Frameworks)

- **Create** tweens/ScrollTriggers after DOM is ready (onMounted, onMount, useGSAP)
- **Revert** in cleanup (onUnmounted, onMount return, useGSAP cleanup) — kills animations and reverts inline styles
- **Scope selectors** — always pass the container to `gsap.context(callback, scope)` or `useGSAP({ scope })`
- **Register plugins** once at app level, not inside components that re-render
- **ScrollTrigger.refresh()** after layout changes (data load, dynamic content); use nextTick (Vue) or tick (Svelte) for DOM-update-dependent refreshes

---

## Best Practices

- ✅ `gsap.registerPlugin(ScrollTrigger)` once before any usage
- ✅ In React, use `useGSAP()` from `@gsap/react`; wrap event-handler animations in `contextSafe()`
- ✅ In Vue/Svelte, use `gsap.context(callback, containerRef)` and call `ctx.revert()` on destroy
- ✅ Use `scrub` for scroll-linked progress **or** `toggleActions` for discrete play/reverse — not both on the same trigger
- ✅ Use `ease: "none"` on the horizontal tween when using `containerAnimation`
- ✅ Create ScrollTriggers top-to-bottom; set `refreshPriority` when order differs
- ✅ Call `ScrollTrigger.refresh()` after DOM/layout changes; viewport resize is auto-handled
- ✅ Put ScrollTrigger on the timeline or top-level tween, never on child tweens
- ✅ Revert `SplitText` instances on unmount; use `autoSplit` + `onSplit` for responsive layouts

## Do Not

- ❌ Put ScrollTrigger on a child tween inside a timeline — put it on the timeline itself
- ❌ Nest ScrollTriggered animations inside a parent timeline
- ❌ Use `scrub` and `toggleActions` together on the same ScrollTrigger
- ❌ Use any ease other than `"none"` on the horizontal tween when using `containerAnimation`
- ❌ Create ScrollTriggers in random order without setting `refreshPriority`
- ❌ Leave `markers: true` in production
- ❌ Use a plugin in a tween without registering it first with `gsap.registerPlugin()`
- ❌ Ship GSDevTools to production
- ❌ Target by selector without a scope in React/Vue/Svelte components
- ❌ Skip cleanup — stray tweens and ScrollTriggers keep running and leak
- ❌ Run GSAP or ScrollTrigger during SSR

## Learn More

- https://gsap.com/docs/v3/Plugins/ScrollTrigger/
- https://gsap.com/docs/v3/Plugins/
- https://gsap.com/resources/React

---

## Orchestration: One Loop, One Owner (SALA)

When ScrollTrigger shares a page with Lenis smooth scroll and/or R3F, run **exactly one rAF driver per page: GSAP's ticker**. Independent loops drift by a frame — scroll, tween, and 3D render each see different data, which reads as jitter.

### Single Animation Loop Architecture (SALA)

```javascript
gsap.registerPlugin(ScrollTrigger);

// Lenis: disable its own rAF; GSAP's ticker drives it (ticker time is seconds)
const lenis = new Lenis({ autoRaf: false });
lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((t) => lenis.raf(t * 1000));
gsap.ticker.lagSmoothing(0);

// R3F: <Canvas frameloop="never">, advanced from the same ticker
// const advance = useThree((s) => s.advance);
// useEffect(() => { const tick = () => advance(performance.now() / 1000);
//   gsap.ticker.add(tick); return () => gsap.ticker.remove(tick); }, [advance]);
```

This stack is **Lenis + ScrollTrigger** — not ScrollSmoother (see the ScrollSmoother note above). Full Lenis setup (ReactLenis provider, `scrollTo`, required CSS) → [lenis.md](lenis.md).

### Layer Ownership

Each element is animated by **exactly one** tool. Two drivers writing to one element = jank and property fights.

| Element | Owner |
|---|---|
| Simple reveals, hover states | CSS (transitions, scroll-driven `animation-timeline`) |
| Pinned / scrubbed / orchestrated sequences | GSAP ScrollTrigger |
| 3D meshes, cameras, shader uniforms | R3F — values may be tweened *by* ScrollTrigger, which is still one writer per property |

### Canvas Image-Sequence Scrub

Scroll-scrubbed frame sequence on a pinned `<canvas>` — preload via `createImageBitmap`, draw only when the frame index changes:

```javascript
const N = 120, frames = [];
const canvas = document.querySelector("#seq"), ctx2d = canvas.getContext("2d");
let last = -1, ready = false;
const url = (i) => `/frames/${String(i).padStart(4, "0")}.webp`;

const poster = new Image();                       // poster frame while loading
poster.src = url(0);
poster.onload = () => { if (!ready) ctx2d.drawImage(poster, 0, 0, canvas.width, canvas.height); };

ScrollTrigger.create({                            // lazy preload, one viewport early
  trigger: ".seq-section", start: "top bottom", once: true,
  onEnter: async () => {
    const bitmaps = await Promise.all(Array.from({ length: N }, (_, i) =>
      fetch(url(i)).then((r) => r.blob()).then((b) => createImageBitmap(b))));
    frames.push(...bitmaps);
    ready = true;
  }
});

ScrollTrigger.create({
  trigger: ".seq-section", start: "top top", end: "+=3000", pin: true, scrub: true,
  onUpdate: (self) => {
    if (!ready) return;
    const i = Math.min(N - 1, Math.floor(self.progress * N));
    if (i !== last) { ctx2d.drawImage(frames[i], 0, 0, canvas.width, canvas.height); last = i; }
  }
});
```

### Unified Reduced Motion

One `gsap.matchMedia()` block owns the decision — never per-tween checks. The reduce context registers **static finals**: content visible, no pins, last sequence frame drawn once, native scroll.

```javascript
const mm = gsap.matchMedia();

mm.add("(prefers-reduced-motion: no-preference)", () => {
  const sala = initSALA();          // the ticker wiring above, wrapped in a function
  initScrollAnimations();           // pins, scrubs, sequence scrub
  return () => sala.destroy();      // matchMedia cleanup if the preference flips
});

mm.add("(prefers-reduced-motion: reduce)", () => {
  gsap.set(".reveal", { autoAlpha: 1, clearProps: "transform" });  // content visible, no Lenis, no pins
  const final = new Image();                                       // sequence: last frame, drawn once
  final.src = url(N - 1);
  final.onload = () => ctx2d.drawImage(final, 0, 0, canvas.width, canvas.height);
});
```

For when scroll-driven motion earns its place at all, see **impeccable** `reference/scroll-storytelling.md`.

Orchestration patterns extracted from the archived **cinematic-web-engine** skill (SK-096, ATLAS-internal, archived 2026-04-27).
