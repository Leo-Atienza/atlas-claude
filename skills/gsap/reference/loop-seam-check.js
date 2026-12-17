// loop-seam-check.js — does every infinite loop on the page end where it starts? (ATLAS v10.22)
// Run it in the page: paste into the in-app browser's javascript_tool or DevTools, or in
// Playwright `await page.evaluate(fs.readFileSync('<this file>', 'utf8'))`. It returns
// 'every infinite loop ends where it starts' or one line per animation whose properties jump
// at the wrap, e.g. "pulse on #badge jumps: transform".
// Covers CSS animations and element.animate() loops, pseudo-elements included. Skips
// `alternate` loops and steps() sprite loops, which close by design. Pauses each animation
// for a moment to sample it, then restores it.
// Idea from alexgreensh/anidoodle's loop-seam gate (Apache-2.0: compare the last frame with
// frame 0); re-implemented for live pages, no code copied. Tested 2026-10-21 in Playwright's
// Chromium, Firefox and WebKit: flags a scale(1)->scale(1.2) pulse and a 0->40px WAAPI drift;
// passes rotate(360deg), rotate: 1turn at 100 ms, hue-rotate(0->360deg), an alternate loop,
// a steps(4) sprite and a ::after loop.
(() => {
  const NUM = /(-?\d*\.?\d+(?:e-?\d+)?)(deg|turn)?/g, IDLE = { transform: 'matrix(1, 0, 0, 1, 0, 0)', rotate: '0deg', scale: '1', translate: '0px' };
  const same = (p, a, b) => {
    [a, b] = [a, b].map((v) => (v === 'none' && IDLE[p]) || v);
    const x = [...a.matchAll(NUM)], y = [...b.matchAll(NUM)];
    return a.replace(NUM, '#') === b.replace(NUM, '#') && x.every((m, i) => {
      const turn = { deg: 360, turn: 1 }[m[2]], d = m[1] - y[i][1];
      return Math.abs(turn ? ((d % turn) + 1.5 * turn) % turn - turn / 2 : d) <= 0.01 * Math.max(1, Math.abs(m[1]));
    });
  };
  const bad = [];
  for (const a of document.getAnimations()) {
    const fx = a.effect, t = fx?.getTiming?.(), dur = fx?.getComputedTiming().duration;
    if (!t || !dur || t.iterations !== Infinity || /alternate/.test(t.direction)) continue;
    const frames = fx.getKeyframes();
    if ([t.easing, ...frames.map((f) => f.easing)].some((e) => /steps/.test(e))) continue; // sprite loops jump by design
    const props = [...new Set(frames.flatMap(Object.keys))].filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p));
    const css = getComputedStyle(fx.target, fx.pseudoElement);
    const read = (time) => { a.currentTime = time; return props.map((p) => css.getPropertyValue(p.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()))); };
    const was = a.currentTime, running = a.playState === 'running', start = t.delay || 0;
    a.pause();
    const first = read(start), last = read(start + dur * (1 - 1e-6));
    a.currentTime = was;
    if (running) a.play();
    const jumps = props.filter((p, i) => !same(p, first[i], last[i]));
    if (jumps.length) bad.push(`${a.animationName || a.id || 'animation'} on ${fx.target.id ? '#' + fx.target.id : fx.target.tagName.toLowerCase()}${fx.pseudoElement || ''} jumps: ${jumps.join(', ')}`);
  }
  return bad.length ? bad : 'every infinite loop ends where it starts';
})()
