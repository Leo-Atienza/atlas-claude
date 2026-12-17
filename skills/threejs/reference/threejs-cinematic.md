# Cinematic scene kit — HDR post stack, volumetric beams, planar reflections

> Added 2026-10-19 (v10.20, harvest #30). Code from blendi-remade/dioramas @ `868539f` (`src/core/engine.js`,
> `src/core/volumetric.js`, `src/core/reflector.js`, `docs/ENGINE.md`), MIT License, Copyright (c) 2026 Blendi:
> permission is granted, free of charge, to deal in the Software without restriction, provided this copyright
> notice and permission notice are included in all copies or substantial portions; the Software is provided
> "as is", without warranty of any kind.
> The repo's GLB models and images are CC BY 4.0 (credit "Dioramas (github.com/blendi-remade/dioramas)"), so
> they are free to use with credit; its fal.ai generation scripts cost money and are not needed.

This page uses pmndrs [`postprocessing`](https://github.com/pmndrs/postprocessing) and `n8ao`, not the
three/examples `EffectComposer` of [threejs-postprocessing.md](threejs-postprocessing.md). The R3F version of
the stack lives in `skills/threejs/SKILL.md` § Cinematic post stack.

## 1. The post stack

Order matters. Tone mapping runs in post, after the HDR bloom, so the renderer does none. Effects that work in
HDR space (volumetric beams) go before the tone mapping; display-space grain and vignette go after it.
Chromatic aberration reads its input buffer directly, so it gets its own pass after tone mapping, or it reads
raw HDR. SMAA runs last, which is why the renderer has no MSAA.

```js
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode,
  SMAAEffect, VignetteEffect, NoiseEffect, ChromaticAberrationEffect, BlendFunction,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping; // tone mapping happens in the post stack (HDR bloom first)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // r186 removed PCFSoftShadowMap; soften with light.shadow.radius

// pre: HDR-space effects (for example a VolumetricSpotEffect). ca: chromatic aberration offset, 0 = off.
function cinematicPost(renderer, scene, camera, { pre = [], ca = 0 } = {}) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera, 1, 1);
  Object.assign(ao.configuration, {
    aoRadius: 1.2, distanceFalloff: 1.0, intensity: 2.2, denoiseSamples: 8, denoiseRadius: 12,
    aoSamples: 16, halfRes: true, gammaCorrection: false,
  });
  composer.addPass(ao);
  const noise = new NoiseEffect({ premultiply: false, blendFunction: BlendFunction.OVERLAY });
  noise.blendMode.opacity.value = 0.06;
  composer.addPass(new EffectPass(camera,
    new BloomEffect({ intensity: 0.9, luminanceThreshold: 0.85, luminanceSmoothing: 0.3, mipmapBlur: true, radius: 0.72, levels: 8 }),
    ...pre,
    new ToneMappingEffect({ mode: ToneMappingMode.AGX }),
    new VignetteEffect({ offset: 0.3, darkness: 0.62 }),
    noise,
  ));
  if (ca) composer.addPass(new EffectPass(camera, new ChromaticAberrationEffect({ offset: new THREE.Vector2(ca, ca), radialModulation: true, modulationOffset: 0.35 })));
  composer.addPass(new EffectPass(camera, new SMAAEffect()));
  return composer; // composer.render(dt) each frame; composer.setSize(w, h) on resize
}
```

Soft studio light with no HDR file: a gradient dome and three softbox panels baked into a PMREM map
(`scene.environment = studioEnvironment(renderer)`). With `scene.environment`, set its strength through
`scene.environmentIntensity`: in r186 `material.envMapIntensity` only applies to a material with its own `envMap`.

```js
/** Soft studio lighting baked into a PMREM env map: a dim gradient dome with bright softbox panels. */
export function studioEnvironment(renderer, {
  top = 0x1a1a1f, bottom = 0x050506, panels = [
    { pos: [0, 6, 4], size: [8, 3], intensity: 6, color: 0xffffff },
    { pos: [-7, 2, -2], size: [3, 6], intensity: 3, color: 0xfff1e0 },
    { pos: [7, 3, -3], size: [2, 7], intensity: 2.5, color: 0xe0ecff },
  ], blur = 0.04,
} = {}) {
  const s = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color(top) }, bottom: { value: new THREE.Color(bottom) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(-0.4, 0.8, vP.y)), 1.); }',
    }),
  );
  s.add(dome);
  for (const p of panels) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(p.size[0], p.size[1]),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.intensity), side: THREE.DoubleSide }));
    m.position.set(...p.pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, blur);
  pm.dispose();
  return rt.texture;
}
```

## 2. Volumetric spotlights — `VolumetricSpotEffect`

Raymarched beams as a post effect: 32 steps to scene depth, so beams end on surfaces and pass behind objects.
Interleaved-gradient jitter, two noise octaves drifting on `uWind`, a cone from the light's angle and penumbra,
quadratic falloff, up to 4 `SpotLight`s. Put it in `pre` of the stack above, then `.add(spotLight, { scale, range, softness })`.
Give every spot light a `.target` that is added to the scene. When the camera is inside a beam the whole view
hazes: keep `density` low (0.02–0.05) and let the noise shape it.

```js
// Raymarched volumetric spotlights as a post effect. The march stops at scene depth, so beams end on
// surfaces and pass behind objects correctly; noise gives drifting dust. Up to 4 lights.
import * as THREE from 'three';
import { Effect, EffectAttribute, BlendFunction } from 'postprocessing';

const frag = /* glsl */`
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform int uCount;
uniform vec3 uLPos[4];
uniform vec3 uLDir[4];
uniform vec3 uLCol[4];
uniform vec2 uLCone[4];
uniform float uLRange[4];
uniform float uDensity;
uniform float uTime;
uniform float uNoise;
uniform float uNoiseScale;
uniform float uMaxDist;
uniform vec3 uWind;
uniform float uFloorY;

float vhash(vec3 p){ p = fract(p * 0.3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(vhash(i), vhash(i + vec3(1,0,0)), f.x), mix(vhash(i + vec3(0,1,0)), vhash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(vhash(i + vec3(0,0,1)), vhash(i + vec3(1,0,1)), f.x), mix(vhash(i + vec3(0,1,1)), vhash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec4 clip = vec4(uv * 2. - 1., depth * 2. - 1., 1.);
  vec4 vp = uProjInv * clip; vp /= vp.w;
  vec3 wp = (uCamWorld * vec4(vp.xyz, 1.)).xyz;
  vec3 ro = uCamPos;
  vec3 rd = wp - ro;
  float len = min(length(rd), uMaxDist);
  rd = normalize(rd);
  const int STEPS = 32;
  float stepL = len / float(STEPS);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 acc = vec3(0.);
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jitter) * stepL;
    vec3 p = ro + rd * t;
    vec3 q = p * uNoiseScale + uWind * uTime;
    float n = vnoise(q) * 0.65 + vnoise(q * 2.7 + 7.1) * 0.35;
    float dens = uDensity * mix(1.0, n * n * 2.4, uNoise) * smoothstep(uFloorY - 0.2, uFloorY + 0.6, p.y);
    for (int l = 0; l < 4; l++) {
      if (l >= uCount) break;
      vec3 d = p - uLPos[l];
      float dist = max(length(d), 1e-3);
      float c = dot(d / dist, uLDir[l]);
      float cone = smoothstep(uLCone[l].x, uLCone[l].y, c);
      float att = 1.0 / (1.0 + dist * dist * uLRange[l]);
      acc += uLCol[l] * cone * att * dens * stepL;
    }
  }
  outputColor = vec4(inputColor.rgb + acc, inputColor.a);
}`;

export class VolumetricSpotEffect extends Effect {
  constructor(camera, { density = 0.08, noise = 0.8, noiseScale = 1.4, maxDist = 30, wind = new THREE.Vector3(0.02, 0.05, 0.01), floorY = -100 } = {}) {
    const vec3s = () => [0, 1, 2, 3].map(() => new THREE.Vector3());
    super('VolumetricSpotEffect', frag, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ['uProjInv', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamWorld', new THREE.Uniform(new THREE.Matrix4())],
        ['uCamPos', new THREE.Uniform(new THREE.Vector3())],
        ['uCount', new THREE.Uniform(0)],
        ['uLPos', new THREE.Uniform(vec3s())],
        ['uLDir', new THREE.Uniform(vec3s())],
        ['uLCol', new THREE.Uniform(vec3s())],
        ['uLCone', new THREE.Uniform([0, 1, 2, 3].map(() => new THREE.Vector2(0.9, 0.95)))],
        ['uLRange', new THREE.Uniform([0.05, 0.05, 0.05, 0.05])],
        ['uDensity', new THREE.Uniform(density)],
        ['uTime', new THREE.Uniform(0)],
        ['uNoise', new THREE.Uniform(noise)],
        ['uNoiseScale', new THREE.Uniform(noiseScale)],
        ['uMaxDist', new THREE.Uniform(maxDist)],
        ['uWind', new THREE.Uniform(wind)],
        ['uFloorY', new THREE.Uniform(floorY)],
      ]),
    });
    this.camera = camera;
    this.lights = [];
    this._d = new THREE.Vector3();
    this._p = new THREE.Vector3();
  }

  /** Track a THREE.SpotLight. `scale` multiplies its colour*intensity into the fog; `range` is quadratic falloff. */
  add(light, { scale = 0.02, range = 0.04, softness = 0.12 } = {}) {
    this.lights.push({ light, scale, range, softness });
    return this;
  }

  update(renderer, inputBuffer, dt) {
    const u = this.uniforms;
    const cam = this.camera;
    u.get('uProjInv').value.copy(cam.projectionMatrixInverse);
    u.get('uCamWorld').value.copy(cam.matrixWorld);
    u.get('uCamPos').value.setFromMatrixPosition(cam.matrixWorld);
    u.get('uTime').value += dt;
    const n = Math.min(4, this.lights.length);
    u.get('uCount').value = n;
    for (let i = 0; i < n; i++) {
      const { light, scale, range, softness } = this.lights[i];
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
      this._p.setFromMatrixPosition(light.matrixWorld);
      this._d.setFromMatrixPosition(light.target.matrixWorld).sub(this._p).normalize();
      u.get('uLPos').value[i].copy(this._p);
      u.get('uLDir').value[i].copy(this._d);
      const on = light.visible ? light.intensity * scale : 0;
      u.get('uLCol').value[i].set(light.color.r * on, light.color.g * on, light.color.b * on);
      const outer = Math.cos(light.angle);
      const inner = Math.cos(light.angle * (1 - Math.max(light.penumbra, softness)));
      u.get('uLCone').value[i].set(outer, inner);
      u.get('uLRange').value[i] = range;
    }
  }
}
```

## 3. Planar reflections — `PlanarReflection`

A mirrored camera renders into a mip-mapped HalfFloat target with an oblique near plane; the floor material
samples it with `textureLod`, so the material's roughness drives the blur. It adds Schlick fresnel and an edge
fade, and it skips its first two frames so the shadow maps exist before the mirrored render. Usage:
`const refl = new PlanarReflection(renderer, { resolution: 0.5 })`, `refl.hidden.push(floorMesh)`,
`refl.patch(floorMesh.material, { strength, distort, lodScale, lodBias, f0 })`, `refl.setSize(w, h, dpr)` on resize,
`refl.update(scene, camera)` each frame before the composer renders.

```js
// Planar reflections for glossy floors (polished stone, wet asphalt, lacquered boards).
// Renders a mirrored camera into a mipmapped HDR target; the floor samples it with a roughness-driven LOD,
// so blur is essentially free and follows the material's roughness map.
import * as THREE from 'three';

export class PlanarReflection {
  constructor(renderer, { resolution = 0.5, normal = new THREE.Vector3(0, 1, 0), point = new THREE.Vector3(), clipBias = 0.003 } = {}) {
    this.renderer = renderer;
    this.resolution = resolution;
    this.normal = normal.clone().normalize();
    this.point = point.clone();
    this.clipBias = clipBias;
    this.rt = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      colorSpace: THREE.LinearSRGBColorSpace, samples: 0,
    });
    this.cam = new THREE.PerspectiveCamera();
    this.texMatrix = new THREE.Matrix4();
    this.hidden = [];
    this.enabled = true;
    this.uniforms = { uRefl: { value: this.rt.texture }, uReflMat: { value: this.texMatrix } };
    this._v = { rp: new THREE.Vector3(), cp: new THREE.Vector3(), rot: new THREE.Matrix4(), look: new THREE.Vector3(), view: new THREE.Vector3(), target: new THREE.Vector3(), plane: new THREE.Plane(), clip: new THREE.Vector4(), q: new THREE.Vector4() };
  }

  setSize(w, h, dpr) {
    this.rt.setSize(Math.max(2, Math.round(w * dpr * this.resolution)), Math.max(2, Math.round(h * dpr * this.resolution)));
  }

  update(scene, camera) {
    if (!this.enabled) return;
    // Shadow maps are created by the first main render; rendering before that binds an empty shadow sampler.
    if ((this._n = (this._n ?? 0) + 1) < 3) return;
    const { rp, cp, rot, look, view, target, plane, clip, q } = this._v;
    const n = this.normal;
    rp.copy(this.point);
    cp.setFromMatrixPosition(camera.matrixWorld);
    view.subVectors(rp, cp);
    if (view.dot(n) > 0) return;
    view.reflect(n).negate().add(rp);
    rot.extractRotation(camera.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(rot).add(cp);
    target.subVectors(rp, look).reflect(n).negate().add(rp);
    const vc = this.cam;
    vc.position.copy(view);
    vc.up.set(0, 1, 0).applyMatrix4(rot).reflect(n);
    vc.lookAt(target);
    vc.far = camera.far; vc.near = camera.near;
    vc.updateMatrixWorld();
    vc.projectionMatrix.copy(camera.projectionMatrix);
    this.texMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMatrix.multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // Oblique near plane so nothing below the floor leaks into the reflection.
    plane.setFromNormalAndCoplanarPoint(n, rp).applyMatrix4(vc.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = vc.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + e[8]) / e[0];
    q.y = (Math.sign(clip.y) + e[9]) / e[5];
    q.z = -1; q.w = (1 + e[10]) / e[14];
    clip.multiplyScalar(2 / clip.dot(q));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1 - this.clipBias; e[14] = clip.w;
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();

    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevShadow = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    for (const o of this.hidden) o.visible = false;
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, vc);
    for (const o of this.hidden) o.visible = true;
    r.setRenderTarget(prevRT);
    r.shadowMap.autoUpdate = prevShadow;
  }

  /** Patch a MeshStandard/Physical material so it reflects this target. */
  patch(material, { strength = 1, distort = 0.04, lodScale = 7, lodBias = 0.5, f0 = 0.04, tint = new THREE.Color(1, 1, 1) } = {}) {
    const u = this.uniforms;
    material.userData.reflUniforms = Object.assign(u, {
      uReflStrength: { value: strength }, uReflDistort: { value: distort }, uReflLod: { value: lodScale }, uReflBias: { value: lodBias },
      uReflF0: { value: f0 }, uReflTint: { value: tint },
    });
    material.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, material.userData.reflUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vReflW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvReflW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vReflW; uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflStrength, uReflDistort, uReflLod, uReflBias, uReflF0; uniform vec3 uReflTint;`)
        .replace('#include <opaque_fragment>', `
          {
            vec4 rp = uReflMat * vec4(vReflW, 1.0);
            vec2 ruv = rp.xy / rp.w + normal.xy * uReflDistort;
            float lod = uReflBias + roughnessFactor * uReflLod;
            vec2 texel = exp2(lod) / vec2(textureSize(uRefl, 0));
            float l1 = max(lod - 1.0, 0.0);
            vec3 refl = textureLod(uRefl, ruv, l1).rgb * 0.28
              + textureLod(uRefl, ruv + vec2( 0.9,  0.5) * texel, l1).rgb * 0.18
              + textureLod(uRefl, ruv + vec2(-0.9, -0.5) * texel, l1).rgb * 0.18
              + textureLod(uRefl, ruv + vec2(-0.5,  0.9) * texel, l1).rgb * 0.18
              + textureLod(uRefl, ruv + vec2( 0.5, -0.9) * texel, l1).rgb * 0.18;
            float ndv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            float fres = uReflF0 + (1.0 - uReflF0) * pow(1.0 - ndv, 5.0);
            float edge = smoothstep(0.0, 0.04, ruv.x) * smoothstep(1.0, 0.96, ruv.x) * smoothstep(0.0, 0.04, ruv.y) * smoothstep(1.0, 0.96, ruv.y);
            outgoingLight += refl * uReflTint * uReflStrength * fres * (1.0 - roughnessFactor * 0.6) * edge;
          }
          #include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => 'planar-refl';
    material.needsUpdate = true;
    return material;
  }
}
```

## 4. Settings for a 4 GB card (this machine)

The source tunes for 60 fps at 1440x900 on an RTX 4090 and expects laptops 2–3x slower. Start at half:
volumetric `density` 0.02–0.05 with at most 2 beams, reflection `resolution` 0.5 (or lower), N8AO `halfRes: true`,
pixel ratio capped at 1.5, and the model budget in `skills/threejs/SKILL.md` § Loading GLTF. The engine has no
`prefers-reduced-motion` path and no WebGL fallback: add both (signature-effects.md § Shared).

## 5. Before the reveal

- `await renderer.compileAsync(scene, camera)` (R3F: `gl.compileAsync(scene, camera)`) while the loader is still
  up, so the first visible frame does not stall on shader compiles.
- Transmission glass refracts the clear colour; the post stack clears with alpha 0, so glass renders as a white
  void. Give scenes with glass a `scene.background` or a backdrop mesh.
- `impeccable/scripts/shot.mjs --gpu` reviews it on the real GPU: renderer string, a screenshot and the frame
  rate at five scroll stops.
