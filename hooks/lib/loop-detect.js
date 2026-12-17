// Loop detector (v10.21, harvest finding 32). Shapes from OpenHands' stuck detector
// (software-agent-sdk stuck_detector.py, MIT) and browser-use's ActionLoopDetector +
// PageFingerprint (MIT); re-implemented here, no code copied.
//
// post-tool-monitor (successes) and tool-failure-handler (failures) feed one ring of the
// last 12 calls per session; prompt-router clears it at each user prompt, so a loop is
// counted within one turn only. Each nudge fires once per streak.
'use strict';

const path = require('path');
const crypto = require('crypto');
const { paths, readJsonSafe, writeJsonSafe } = require('../lib');

const WINDOW = 12;
const BROWSER = /^mcp__(Claude_Browser|claude-in-chrome|MCP_DOCKER)__/;
const STALL_ACTS = 3;

const stateFile = (sessionId) => path.join(paths.tmp, `claude-loop-${sessionId}.json`);
const fresh = () => ({ ring: [], warned: [], obs: {}, acts: 0, stale: 0 });

function hash(value) {
  const text = typeof value === 'string' ? value
    : JSON.stringify(value, (k, v) => (/duration|elapsed|timestamp/i.test(k) ? undefined : v));
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 12);
}

// 'observe' = reads the page; 'act' = may change it; null = neither (or not a browser tool).
function browserKind(tool, input) {
  if (!BROWSER.test(tool)) return null;
  const name = tool.split('__').pop();
  const action = String((input && input.action) || '');
  if (/^(read_page|get_page_text|browser_snapshot|browser_take_screenshot)$/.test(name)
    || (name === 'computer' && /^(screenshot|zoom)$/.test(action))) return 'observe';
  if (/^(form_input|navigate|browser_(click|type|press_key|select_option|fill_form|drag|hover|navigate))$/.test(name)
    || (name === 'computer' && /click|type|key|scroll|drag/.test(action))) return 'act';
  return null;
}

// Pure check over the ring: returns { key, text } for the first loop shape found, or null.
function findLoop(ring) {
  const n = ring.length;
  const last = ring[n - 1];
  const same = (k) => n >= k && ring.slice(-k).every((e) => e.c === last.c && e.r === last.r);
  if (!last.e && same(4)) {
    return { key: `repeat:${last.c}${last.r}`, text: `LOOP: the same ${last.t} call returned the same result 4 times in a row. Running it again will not change the answer: change the input or the approach, or stop and tell the user what blocks you.` };
  }
  if (last.e && same(3)) {
    return { key: `error:${last.c}${last.r}`, text: `LOOP: the same ${last.t} call failed with the same error 3 times (${last.e}). Repeating the exact same call will not work: read the error, then change the input or the approach.` };
  }
  if (n >= 6) {
    const k = ring.slice(-6).map((e) => e.c + e.r);
    if (k[5] !== k[4] && k.every((v, i) => i < 2 || v === k[i - 2])) {
      return { key: `pingpong:${k[4]}${k[5]}`, text: `LOOP: the last 6 calls alternate between two actions (${ring[n - 2].t} and ${last.t}), A-B-A-B. Each step seems to undo the other: stop and rethink before the next call.` };
    }
  }
  return null;
}

// Record one finished call; returns a nudge string or null. Fail-open: never throws.
function observe(sessionId, tool, input, result, isError) {
  if (!sessionId) return null;
  try {
    const file = stateFile(sessionId);
    const s = { ...fresh(), ...readJsonSafe(file, {}) };
    const out = [];
    const errText = isError ? String(typeof result === 'string' ? result : JSON.stringify(result)).replace(/\s+/g, ' ').slice(0, 120) : '';
    s.ring.push({ t: tool, c: hash(`${tool}\n${JSON.stringify(input || {})}`), r: hash(isError ? errText : result), e: errText });
    if (s.ring.length > WINDOW) s.ring = s.ring.slice(-WINDOW);

    const loop = findLoop(s.ring);
    if (loop && !s.warned.includes(loop.key)) { s.warned.push(loop.key); out.push(loop.text); }

    const kind = isError ? null : browserKind(tool, input);
    if (kind === 'act') s.acts += 1;
    if (kind === 'observe') {
      const key = hash(`${tool}\n${JSON.stringify(input || {})}`);
      const now = hash(result);
      const prev = s.obs[key];
      if (prev && s.acts > prev.at) {
        if (prev.r === now) s.stale += s.acts - prev.at;
        else { s.stale = 0; s.warned = s.warned.filter((w) => w !== 'stall'); }
      }
      s.obs = { ...Object.fromEntries(Object.entries(s.obs).slice(-3)), [key]: { r: now, at: s.acts } };
      if (s.stale >= STALL_ACTS && !s.warned.includes('stall')) {
        s.warned.push('stall');
        out.push(`BROWSER STALLED: the last ${s.stale} browser actions left the page unchanged (the same ${tool.split('__').pop()} output before and after). Read the page (find or read_page) before acting again. A combobox wants type, wait, then click a suggestion, not Enter. On a login wall or CAPTCHA, stop and report; never solve it.`);
      }
    }
    writeJsonSafe(file, s);
    return out.length ? out.join('\n\n') : null;
  } catch (_) {
    return null;
  }
}

// prompt-router module contract: a user prompt starts a new window. Never adds context.
function run(data) {
  if (data && data.session_id) writeJsonSafe(stateFile(data.session_id), fresh());
  return null;
}

module.exports = { observe, findLoop, browserKind, run };
