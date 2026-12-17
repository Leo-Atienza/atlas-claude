> **In the ATLAS web-dev system:** the *raw-WebGL* lane. **SK-007 `threejs`** (R3F + Drei, SSR-safe Next 16) is the DEFAULT for React 3D and owns the ship path; reach for THIS skill only to hand-write imperative Three.js / GLSL that R3F doesn't wrap (custom render loops, bespoke `ShaderMaterial` GLSL, `EffectComposer` passes, low-level raycasting) or to study the underlying API Drei abstracts. Depth must carry meaning — one 3D moment per page ([[principles]] signature-effect gate + reduced-motion fallback still apply).
>
> Licence: MIT, Copyright (c) 2026 CloudAI-X. See `../NOTICE-imperative.md`. Prefer Context7 `three` docs when authority matters.

# Three.js (imperative) — reference index

Vendored topic references (raw/vanilla Three.js, r160+ API, `three/addons/` import paths):

| Topic | File | Covers |
|---|---|---|
| Fundamentals | [threejs-fundamentals.md](threejs-fundamentals.md) | Scene / camera / renderer, Object3D hierarchy, coordinate systems, the `animate()` loop, resize |
| Geometry | [threejs-geometry.md](threejs-geometry.md) | BufferGeometry, primitives, custom attributes, instancing |
| Materials | [threejs-materials.md](threejs-materials.md) | Standard/Physical/Basic materials, transparency, PBR |
| Lighting | [threejs-lighting.md](threejs-lighting.md) | Ambient/directional/point/spot, shadows, environment |
| Textures | [threejs-textures.md](threejs-textures.md) | Loading, wrapping, UVs, mipmaps, color space |
| Animation | [threejs-animation.md](threejs-animation.md) | AnimationMixer, clips, clock-driven motion |
| Loaders | [threejs-loaders.md](threejs-loaders.md) | GLTFLoader, DRACO, environment/HDR loaders |
| Shaders | [threejs-shaders.md](threejs-shaders.md) | ShaderMaterial, GLSL uniforms/varyings, raw shaders |
| Post-processing | [threejs-postprocessing.md](threejs-postprocessing.md) | EffectComposer, render passes (bloom, FXAA, custom) |
| Cinematic kit | [threejs-cinematic.md](threejs-cinematic.md) | HDR post stack (pmndrs postprocessing + N8AO, AgX), volumetric spotlights, planar reflections, studio env map, compile before the reveal, low-memory settings. MIT (dioramas), license confirmed |
| Interaction | [threejs-interaction.md](threejs-interaction.md) | Raycasting, pointer picking, controls |

_(Upstream README preserved as `reference/_upstream-README.md`.)_

## When to use this vs R3F (`../SKILL.md`)

- **Default → R3F (`../SKILL.md`)** — declarative React Three Fiber + Drei, SSR-safe in Next 16. Drei already wraps most of the above (`useGLTF`, `OrbitControls`, `shaderMaterial`, `@react-three/postprocessing`).
- **This reference** → only imperative/vanilla Three.js or GLSL outside R3F, or to understand the primitives Drei abstracts. Don't hand-roll a render loop in a Next.js app when R3F will do it.

## Reduced motion & performance
Gate autoplaying 3D with `prefers-reduced-motion`; cap `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`; dispose geometries/materials/textures on teardown; one meaningful 3D moment per page (signature-effect restraint, [[principles]]).
