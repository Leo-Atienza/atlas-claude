// lesson.mjs — shared scene builder for make-video study VIDEO episodes (6×6 stage, word-cued GSAP fx).
// Each episode file declares its SCENES and calls episode({...}).run(process.argv[2]).
//   node episode.mjs script   → script.json (narration for voice.mjs)
//   node episode.mjs build    → project/index.html (+ narration copied into project/assets)
// One beat = one narration line + one ≤10-word lecture line + the stage changes cued on its words.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROUTE = path.dirname(fileURLToPath(import.meta.url));
const PUSH = 1.03; // stage scale at a scene's end; 1 turns the push-in off

// ---------- layout ----------
// Stage = 1080 × 750 px, a 6×6 grid: rows A–F (125 px), columns 1–6 (180 px).
const COL = 180, ROW = 125, GAP = 14;
export function box(range) {
  const [from, to = from] = Array.isArray(range) ? range : [range];
  const row = (cell) => cell.charCodeAt(0) - 65, col = (cell) => Number(cell.slice(1)) - 1;
  return {
    top: row(from) * ROW + GAP / 2, left: col(from) * COL + GAP / 2,
    h: (row(to) - row(from) + 1) * ROW - GAP, w: (col(to) - col(from) + 1) * COL - GAP,
  };
}
export function at(range) {
  const b = box(range);
  return `style="top:${b.top}px;left:${b.left}px;width:${b.w}px;height:${b.h}px"`;
}
export const tagHtml = (tag) => tag ? `<div data-layout-ignore class="tag${tag.startsWith('Learn') ? ' must' : ''}">${tag}</div>` : '';
export const card = (id, cell, tag, term, def, plain = '', extra = '') =>
  `<div class="card" id="${id}" ${at(cell[0])}>${tagHtml(tag)}<div class="term">${term}</div><div class="def">${def}</div>${plain ? `<div class="plain">${plain}</div>` : ''}${extra}</div>`;

// Line icons, 24-unit grid, drawn for these episodes.
const ICONS = {
  person: '<circle cx="12" cy="7" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="8.5" r="2.8"/><path d="M17 14c2.8 0 4.8 2 4.8 5"/>',
  laptop: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.6 4.2 4.2 0 0 0 7 18z"/>',
  server: '<rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/><path d="M8 6.5h.01M8 17.5h.01"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  receipt: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5v11M15 9h-4a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  headset: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>',
  building: '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  hanger: '<path d="M10 6.5a2 2 0 1 1 2.6 1.9c-.4.1-.6.5-.6.9V10"/><path d="M12 10 3 17h18z"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="13" r=".6"/><circle cx="16.5" cy="13" r=".6"/>',
  shield: '<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/>',
  fuel: '<rect x="4" y="3" width="10" height="18" rx="1"/><path d="M4 9h10M14 8l4 3v7a2 2 0 0 1-4 0v-3"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  signal: '<path d="M4 20v-3M9 20v-7M14 20v-11M19 20V4"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z" transform="translate(0 2)"/><path d="M14 6v12" stroke-dasharray="2 2"/>',
  parking: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M10 17V7h3a3 3 0 0 1 0 6h-3"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16"/><path d="M20 21v-5h-5"/>',
  report: '<path d="M6 2h9l4 4v16H6z"/><path d="M9 17v-3M12 17v-6M15 17v-4"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  wrench: '<path d="M14.5 6.5a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.5-8.5"/><path d="M14.5 6.5 17 4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  gift: '<rect x="3" y="8" width="18" height="13" rx="1"/><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S9 8 12 8c3 0 6-.5 6-1.5S14 4 12 8"/>',
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// A AND B = result, drawn as three lamps (logic-gate picture).
export const gate = (id, range, [a, b, out] = ['Utility', 'Warranty', 'Value']) => `<div class="gate" id="${id}" ${at(range)}>
  <div class="lamp" id="${id}-u"><i></i><span>${a}</span></div><span class="op">and</span>
  <div class="lamp" id="${id}-w"><i></i><span>${b}</span></div><span class="op">=</span>
  <div class="lamp big" id="${id}-v"><i></i><span>${out}</span></div></div>`;

// A recall card: the question shows first, the answer flips in on its cue.
export const flash = (id, range, q, a) => `<div class="flip" id="${id}" ${at(range)}><div class="flip-in" data-layout-allow-overlap>
  <div class="face front"><span class="fq">Try it</span><div>${q}</div></div>
  <div class="face back"><div>${a}</div></div></div></div>`;

// An arrow that draws on (two strokes: shaft, then head). w×h box, horizontal by default.
export const arrow = (id, style, w = 200, h = 60, cls = '') => `<svg class="arrow ${cls}" id="${id}" style="${style};width:${w}px;height:${h}px" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path class="dr" pathLength="1" d="M6 ${h / 2}H${w - 10}"/><path class="dr" pathLength="1" d="M${w - 24} ${h / 2 - 13}L${w - 8} ${h / 2}L${w - 24} ${h / 2 + 13}"/></svg>`;

// ---------- validation (fail in node, not as a blank frame in the browser) ----------
const strip = (s) => s.replace(/[.,!?;:"'“”‘’()]/g, '').toLowerCase();
export function checkScenes(scenes) {
  const problems = [];
  scenes.forEach((s) => s.beats.forEach((b, k) => {
    const where = `${s.id} beat ${k + 1}`;
    const lw = b.lecture.split(/\s+/).length;
    if (lw > 10) problems.push(`${where}: lecture line has ${lw} words (max 10)`);
    const words = b.say.split(/\s+/).map(strip);
    for (const f of b.fx) {
      const n = words.filter((w) => w === f.w.toLowerCase()).length;
      if (n < (f.nth ?? 1)) problems.push(`${where}: cue word "${f.w}"${f.nth ? ` #${f.nth}` : ''} not in narration`);
    }
    const ids = [f => f.show, f => f.hide, f => f.pop, f => f.grow, f => f.draw, f => f.strike].flatMap((g) => b.fx.flatMap((f) => g(f) ?? []));
    for (const sel of ids) for (const id of sel.split(',').map((x) => x.trim().split(' ')[0]))
      if (id.startsWith('#') && !scenes.some((sc) => sc.stage.includes(`id="${id.slice(1)}"`))) problems.push(`${where}: no element ${id}`);
  }));
  return problems;
}
function validate(scenes) {
  const problems = checkScenes(scenes);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
}

// ---------- CSS ----------
const CSS = `
:root{--bg:#F6F4EF;--ink:#18212F;--muted:#5B6472;--accent:#0F766E;--accent-soft:#D5EFEB;--warn:#9A4A06;--warn-soft:#FDEBD3;--bad:#B42318;--bad-soft:#FDE2DF;--card:#FFFFFF;--line:#E2DDD2;--blue:#1D4ED8;--blue-soft:#DCE7FD;--plum:#7E22CE;--plum-soft:#F0E3FB}
body{margin:0;background:var(--bg);color:var(--ink);font-family:system-ui,sans-serif}
#root{position:relative;width:100%;height:100%;overflow:hidden;background:var(--bg)}
.bar{position:absolute;left:80px;right:80px;top:44px;height:60px;display:flex;align-items:center;justify-content:space-between;font-size:28px;color:var(--muted);border-bottom:2px solid var(--line)}
.bar b{color:var(--accent);font-weight:700}
.prog{position:absolute;left:80px;right:80px;top:103px;height:4px;background:var(--accent);transform-origin:left;transform:scaleX(0)}
.scene{position:absolute;inset:0}
.scene-title{position:absolute;left:80px;top:130px;font-size:44px;font-weight:750;letter-spacing:-.01em}
.lecture{position:absolute;left:80px;top:210px;width:600px;display:flex;flex-direction:column;gap:22px}
.lec{font-size:31px;line-height:1.25;color:var(--ink);opacity:.38;padding:10px 16px;border-left:6px solid rgba(15,118,110,0);background-color:rgba(230,243,241,0);border-radius:6px}
.stage{position:absolute;left:760px;top:170px;width:1080px;height:750px}
.stage>*{position:absolute;box-sizing:border-box}
.card{background:var(--card);border:2px solid var(--line);border-radius:18px;padding:20px 24px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.tag{align-self:flex-start;font-size:18px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);background:#EFECE5;padding:4px 10px;border-radius:999px}
.tag.must{color:var(--accent);background:var(--accent-soft)}
.tag.tr{position:absolute;top:18px;right:20px}
.term{font-size:32px;font-weight:750;display:flex;align-items:center;gap:12px}
.term .ic{font-size:38px;color:var(--accent);flex:none}
.def{font-size:28px;line-height:1.35}
.plain{font-size:28px;line-height:1.35;color:var(--muted)}
.plain b{color:var(--ink)}
.ex{color:var(--accent)}
.example{background:#F0F7F6;border-color:#BFE3DD}
.hl{border-radius:6px;padding:0 4px;background-image:linear-gradient(var(--accent-soft),var(--accent-soft));background-repeat:no-repeat;background-size:0% 100%}
.note{background:var(--accent-soft);border-radius:14px;padding:18px 24px;font-size:28px;line-height:1.35;display:flex;align-items:center}
.watch{background:var(--warn-soft);border:2px solid #F3C98F;border-radius:18px;padding:18px 24px;display:flex;flex-direction:column;justify-content:center;gap:10px}
.watch .term{color:var(--warn);font-size:28px}
.watch .def{display:flex;align-items:center;gap:12px}.watch .def .ic{font-size:34px;color:var(--warn);flex:none}
.trap{background:var(--bad-soft);border:2px solid #F4B4AC;border-radius:18px;padding:16px 24px;display:flex;align-items:center;justify-content:center;text-align:center}
.trap .def{color:var(--bad);font-weight:650}
.rule{background:var(--accent);color:#fff;border-radius:18px;display:flex;align-items:center;justify-content:center;gap:18px;font-size:34px;font-weight:750;text-align:center;padding:0 24px}
.chips{display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:16px}
.chip{font-size:30px;font-weight:650;background:var(--card);border:2px solid var(--line);border-radius:999px;padding:12px 26px;display:flex;align-items:center;gap:10px}
.chip .ic{font-size:32px;color:var(--accent)}
.chips.small .chip{font-size:28px;padding:10px 20px;background:var(--accent-soft);border-color:#BFE3DD}
.path{display:flex;align-items:center;gap:10px}
.step{flex:1;height:130px;background:var(--card);border:2px solid var(--line);border-radius:16px;font-size:28px;font-weight:650;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;padding:8px}
.step b{font-size:30px;color:var(--accent)}
.app .row{font-size:28px;padding:16px 18px;border-radius:12px;border:2px solid var(--line);display:flex;gap:12px;align-items:center}
.pay{display:flex;align-items:center;gap:16px;font-size:28px;padding:10px 16px;border-radius:12px;background:#F7F5F0}
.pay span:nth-child(2){margin-left:auto;font-variant-numeric:tabular-nums;color:var(--muted)}
.pay .tk{width:40px;height:40px;border-radius:50%;background:var(--accent);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800}
.tick{color:var(--accent);font-weight:800}
.verdict{margin-left:auto;font-weight:800;font-size:28px}
.big-q{display:flex;align-items:center;justify-content:center;text-align:center;font-size:64px;font-weight:800;color:var(--accent);line-height:1.05}
.list{margin:0;padding:0;list-style:none;font-size:28px;line-height:1.5;display:flex;flex-direction:column;gap:6px}
.list li{display:flex;align-items:center;gap:12px}.list .ic{font-size:30px;color:var(--muted);flex:none}
.s{position:relative}
.s::after{content:"";position:absolute;left:-4px;right:-4px;top:52%;height:4px;background:var(--bad);transform:scaleX(var(--strike,0));transform-origin:left}
.two{display:flex;gap:28px;font-size:28px;line-height:1.35}.two>div{flex:1}
.eq{display:flex;align-items:center;justify-content:center;gap:22px;font-size:46px;font-weight:800;background:var(--accent);color:#fff;border-radius:18px}
.pause{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:var(--card);border:2px dashed #9DD6CC;border-radius:18px}
.pause .def{font-size:32px;font-weight:700;color:var(--accent)}
.ring{width:92px;height:92px;border-radius:50%;background:conic-gradient(var(--accent) calc(var(--p,0)*1turn),var(--accent-soft) 0)}
.ic{width:1em;height:1em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.arrow{position:absolute;overflow:visible}
.arrow .dr{fill:none;stroke:var(--accent);stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1}
.arrow.muted .dr{stroke:var(--muted)}
.gate{display:flex;align-items:center;justify-content:center;gap:26px;background:var(--card);border:2px solid var(--line);border-radius:18px}
.lamp{display:flex;flex-direction:column;align-items:center;gap:8px;font-size:26px;font-weight:700}
.lamp i{display:block;width:54px;height:54px;border-radius:50%;background:#E8E4DA;border:3px solid #D3CDBF}
.lamp.big i{width:70px;height:70px}
.op{font-size:30px;font-weight:700;color:var(--muted)}
.flip{perspective:1600px}
.flip-in{position:absolute;inset:0;transform-style:preserve-3d}
.face{position:absolute;inset:0;backface-visibility:hidden;border-radius:18px;padding:18px 28px;display:flex;align-items:center;gap:22px;font-size:30px;line-height:1.35;box-sizing:border-box}
.face.front{background:var(--card);border:2px dashed #9DD6CC;font-weight:700;color:var(--accent)}
.face.back{background:var(--accent-soft);border:2px solid #9DD6CC;transform:rotateY(180deg)}
.fq{flex:none;font-size:18px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;background:var(--accent);color:#fff;border-radius:999px;padding:6px 12px}
.captions{position:absolute;left:80px;right:80px;bottom:44px;height:92px;display:flex;align-items:center;justify-content:center}
.cap-group{position:absolute;font-size:30px;line-height:1.3;text-align:center;color:var(--muted);max-width:1500px}
.cap-word{color:color-mix(in srgb,var(--ink) calc(var(--on,0)*100%),var(--muted))}
`;

// ---------- episode ----------
export function episode({ here, course, num, subtitle, scenes, voice = { voice: 'af_heart', speed: 0.9 }, speeds = {}, css = '' }) {
  function lines() {
    const out = [];
    for (const s of scenes) for (const b of s.beats) out.push({ scene: s.id, text: b.say, ...(b.tts ? { tts: b.tts } : {}), ...(b.pause ? { pause_after_ms: b.pause } : {}), ...(speeds[s.id] ? { speed: speeds[s.id] } : {}) });
    return out;
  }

  function writeScript() {
    validate(scenes);
    writeFileSync(path.join(here, 'script.json'), JSON.stringify({ mode: 'video', ...voice, lines: lines() }, null, 2));
    const words = lines().reduce((n, l) => n + l.text.split(/\s+/).length, 0);
    console.log(`script.json: ${lines().length} lines, ${words} words (~${(words / 150).toFixed(1)} min at 150 wpm)`);
  }

  function build() {
    validate(scenes);
    const voiceDir = path.join(here, 'voice');
    const timing = JSON.parse(readFileSync(path.join(voiceDir, 'timing.json'), 'utf8'));
    if (timing.starts.length !== lines().length) throw new Error(`timing.json has ${timing.starts.length} lines, script has ${lines().length}: re-run voice.mjs`);
    const proj = path.join(here, 'project');
    mkdirSync(path.join(proj, 'assets'), { recursive: true });
    copyFileSync(path.join(voiceDir, 'narration.wav'), path.join(proj, 'assets', 'narration.wav'));
    // Inlined code must not contain "</script" (cues.js has one in its usage comment): it would end the block early.
    const inline = (f) => readFileSync(f, 'utf8').replace(/<\/script/gi, '<\\/script');
    const studyData = inline(path.join(voiceDir, 'study-data.js'));
    const cuesJs = inline(path.join(ROUTE, 'cues.js'));

    const END_HOLD = 1.5;
    const total = +(timing.end + END_HOLD).toFixed(3);
    const J = JSON.stringify;
    const sel = (x) => J(Array.isArray(x) ? x.join(',') : x);
    let li = 0;
    const sceneHtml = [];
    const fxCode = [];
    scenes.forEach((s, si) => {
      const first = li, last = li + s.beats.length - 1;
      const start = si === 0 ? 0 : timing.starts[first] - 0.25;
      const next = si === scenes.length - 1 ? total : timing.starts[last + 1] - 0.25;
      const dur = +(next - start).toFixed(3);
      sceneHtml.push(`<section class="scene clip" id="sc-${s.id}" data-start="${start.toFixed(3)}" data-duration="${dur}" data-track-index="1">
  <div class="scene-in" id="in-${s.id}">
    <div class="scene-title">${s.title}</div>
    <div class="lecture">${s.beats.map((b, k) => `<div class="lec" id="lec-${first + k}">${b.lecture}</div>`).join('')}</div>
    <div class="stage">${s.stage}</div>
  </div>
</section>`);
      fxCode.push(`tl.fromTo('#in-${s.id}', {opacity:0}, {opacity:1, duration:0.35, ease:'power1.out'}, ${start.toFixed(3)});`);
      fxCode.push(`tl.fromTo('#in-${s.id} .scene-title', {x:-24}, {x:0, duration:0.5, ease:'power2.out'}, ${start.toFixed(3)});`);
      // Slow push-in across the scene, so the picture never holds dead still between beats (raea check: frozen > 3 s).
      fxCode.push(`tl.fromTo('#in-${s.id} .stage', {scale:1, transformOrigin:'50% 50%'}, {scale:${PUSH}, duration:${dur}, ease:'none'}, ${start.toFixed(3)});`);
      s.beats.forEach((b, k) => {
        const L = first + k;
        fxCode.push(`hi(${L});`);
        for (const f of b.fx) {
          const t = `cue(${L}, ${J(f.w)}${f.nth ? `, ${f.nth}` : ''})${f.d ? ` + ${f.d}` : ''}`;
          if (f.show) fxCode.push(`tl.fromTo(${sel(f.show)}, {opacity:0, y:22}, {opacity:1, y:0, duration:0.45, ease:'power2.out', stagger:0.08}, ${t});`);
          if (f.pop) fxCode.push(`tl.fromTo(${sel(f.pop)}, {opacity:0, scale:0.55, transformOrigin:'50% 50%'}, {opacity:1, scale:1, duration:0.45, ease:'back.out(1.8)', stagger:0.12}, ${t});`);
          if (f.grow) fxCode.push(`tl.fromTo(${sel(f.grow)}, {scaleY:0, transformOrigin:'50% 100%'}, {scaleY:1, duration:${f.dur ?? 0.5}, ease:'power2.out', stagger:0.1}, ${t});`);
          if (f.draw) fxCode.push(`tl.fromTo(${sel(f.draw)}, {strokeDashoffset:1}, {strokeDashoffset:0, duration:0.4, ease:'power1.inOut', stagger:0.3}, ${t});`);
          if (f.hide) fxCode.push(`tl.to(${sel(f.hide)}, {opacity:0, duration:0.3}, ${t});`);
          if (f.flip) fxCode.push(`tl.fromTo(${J(f.flip + ' .flip-in')}, {rotationY:0}, {rotationY:180, duration:0.75, ease:'power2.inOut'}, ${t});`);
          if (f.pulse) fxCode.push(`tl.fromTo(${sel(f.pulse)}, {scale:1}, {scale:1.05, duration:0.22, yoyo:true, repeat:1, ease:'power1.inOut'}, ${t});`);
          if (f.tw) fxCode.push(f.tw.from
            ? `tl.fromTo(${J(f.tw.sel)}, ${J(f.tw.from)}, {...${J(f.tw.to)}, duration:${f.tw.dur ?? 0.6}, ease:${J(f.tw.ease ?? 'power2.inOut')}, stagger:${f.tw.stagger ?? 0}}, ${t});`
            : `tl.to(${J(f.tw.sel)}, {...${J(f.tw.to)}, duration:${f.tw.dur ?? 0.6}, ease:${J(f.tw.ease ?? 'power2.inOut')}, stagger:${f.tw.stagger ?? 0}}, ${t});`);
          if (f.mark) fxCode.push(`mark(${sel(f.mark)}, ${t});`);
          if (f.good) fxCode.push(`state(${sel(f.good)}, 'good', ${t});`);
          if (f.bad) fxCode.push(`state(${sel(f.bad)}, 'bad', ${t});`);
          if (f.lit) fxCode.push(`state(${J(f.lit + ' i')}, 'lit', ${t});`);
          if (f.dark) fxCode.push(`state(${J(f.dark + ' i')}, 'dark', ${t});`);
          if (f.strike) fxCode.push(`tl.fromTo(${sel(f.strike)}, {'--strike':0}, {'--strike':1, duration:0.35, stagger:0.15, ease:'power1.inOut'}, ${t});`);
          if (f.ring) fxCode.push(`tl.fromTo(${J(f.ring)}, {'--p':0}, {'--p':1, duration:${((b.pause ?? 2000) / 1000 + 0.6).toFixed(2)}, ease:'none'}, line(${L}) + ${timing.durs[L].toFixed(3)} - 0.3);`);
        }
      });
      li += s.beats.length;
    });

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1920, height=1080" />
<title>${course} — Episode ${num}</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>${CSS}${css}</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-width="1920" data-height="1080" data-duration="${total}">
  <div class="bar"><span><b>${course}</b> · Part ${num}</span><span>${subtitle}</span></div>
  <div class="prog" id="prog"></div>
  ${sceneHtml.join('\n  ')}
  <div class="captions" id="captions"></div>
  <audio id="narration" src="assets/narration.wav" data-start="0" data-duration="${timing.end}" data-track-index="2" data-volume="1"></audio>
</div>
<script>${studyData}</script>
<script>${cuesJs}</script>
<script>
  window.__timelines = window.__timelines || {};
  const tl = gsap.timeline({ paused: true });
  const { cue, line, captions } = StudyCues(tl);
  const STARTS = window.STUDY_TIMING.starts, DURS = window.STUDY_TIMING.durs;
  // Lecture line: highlighted while its narration line plays, readable but dimmed after.
  function hi(i) {
    tl.to('#lec-' + i, { opacity: 1, borderLeftColor: '#0F766E', backgroundColor: '#E6F3F1', duration: 0.25 }, Math.max(0, STARTS[i] - 0.1));
    tl.to('#lec-' + i, { opacity: 0.6, borderLeftColor: 'rgba(15,118,110,0)', backgroundColor: 'rgba(230,243,241,0)', duration: 0.25 }, STARTS[i] + DURS[i] + 0.15);
  }
  // State changes are plain style tweens: GSAP 3 has no className tweening, and seeking must be able to undo them.
  const STATES = {
    good: { backgroundColor: '#D5EFEB', borderColor: '#9DD6CC' },
    bad: { backgroundColor: '#FDE2DF', borderColor: '#B42318', color: '#B42318' },
    on: { backgroundColor: '#0F766E', borderColor: '#0F766E', color: '#FFFFFF' },
    lit: { backgroundColor: '#0F766E', borderColor: '#0F766E', boxShadow: '0 0 0 12px rgba(15,118,110,0.18)' },
    dark: { backgroundColor: '#B42318', borderColor: '#B42318', boxShadow: '0 0 0 12px rgba(180,35,24,0.14)' },
  };
  function state(sel, kind, t) {
    tl.to(sel, { ...STATES[kind], duration: 0.3, ease: 'power1.out' }, t);
    if (kind === 'bad' && document.querySelector(sel + ' .crash')) tl.to(sel + ' .crash', { opacity: 1, duration: 0.3 }, t);
  }
  function mark(sel, t) {
    if (document.querySelector(sel).classList.contains('hl')) tl.to(sel, { backgroundSize: '100% 100%', duration: 0.5, ease: 'power2.out' }, t);
    else state(sel, 'on', t);
  }
  tl.fromTo('#prog', { scaleX: 0 }, { scaleX: 1, duration: ${total}, ease: 'none' }, 0);
  ${fxCode.join('\n  ')}
  captions(document.getElementById('captions'), 10);
  window.__timelines['main'] = tl;
</script>
</body>
</html>
`;
    writeFileSync(path.join(proj, 'index.html'), html);
    console.log(`project/index.html: ${scenes.length} scenes, ${li} beats, ${total}s`);
  }

  return {
    run(cmd) {
      if (cmd === 'script') writeScript();
      else if (cmd === 'build') build();
      else { console.error('usage: node episode.mjs script|build'); process.exit(2); }
    },
  };
}
