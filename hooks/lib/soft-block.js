'use strict';
// soft-block.js — tells a bot-wall / block page apart from real content in fetched text.
//
// Why: `crwl` exits 0 and prints the block page as if it were the article (crawl4ai keeps the
// block only in error_message), and WebFetch / Firecrawl return challenge pages as content. A
// block page read as content becomes a wrong summary or a false "the page says nothing".
// Detection only: the answer to a block is the next cascade rung or asking the user, never evasion.
//
// Tiers follow crawl4ai's antibot_detector.py (Apache-2.0): a false positive costs one line of
// context, a false negative costs a wrong answer.
//   1. vendor markers, at any size
//   2. generic block phrases, only in short output (< 10 KB), where they are the page
//   3. near-empty output (< 50 visible characters)

const VENDOR = [
  // crawl4ai prints this when the crawl produced no page; the real cause sits in error_message.
  [/object has no attribute 'raw_markdown'/, 'crwl returned no page: a TLS error, a robots.txt refusal or a block. '
    + 'For the cause, run crwl crawl "<url>" -o all -O <scratch>.json and read success, status_code and error_message'],
  [/Pardon Our Interruption/i, 'Akamai block page'],
  [/Reference\s*#\s*\d+\.[0-9a-f]{6,}/i, 'Akamai reference number'],
  [/Attention Required!?\s*\|\s*Cloudflare|cf-error-details|Error 1020|challenge-platform|cf-chl-/i, 'Cloudflare challenge or block'],
  [/px-captcha|_pxhd|Press (?:&|and) Hold/i, 'PerimeterX challenge'],
  [/captcha-delivery\.com|geo\.captcha-delivery/i, 'DataDome challenge'],
  [/Incapsula incident ID|_Incapsula_Resource/i, 'Imperva Incapsula block'],
  [/Sucuri WebSite Firewall/i, 'Sucuri firewall block'],
  [/KPSDK|ips\.js\?.*kasada/i, 'Kasada challenge'],
  [/blocked by network security/i, 'network-security block'],
];

const GENERIC = [
  [/\bAccess Denied\b/i, 'access denied'],
  [/Checking your browser|Just a moment\.\.\./i, 'browser check interstitial'],
  [/Enable JavaScript and cookies to continue/i, 'JavaScript/cookie wall'],
  [/Request unsuccessful/i, 'request rejected'],
  [/verify (?:that )?you are (?:a )?human|are you a robot|unusual traffic from your (?:computer )?network/i, 'human-verification wall'],
  [/g-recaptcha|h-captcha|hcaptcha\.com|recaptcha\/api/i, 'CAPTCHA'],
];

const SHORT_BYTES = 10 * 1024;
const MIN_VISIBLE = 50;

/**
 * Returns a reason string when `text` looks like a block page, else null.
 * `nearEmpty: false` skips tier 3, for output that is short for a reason other than a block.
 */
function detectSoftBlock(text, { nearEmpty = true } = {}) {
  const s = String(text || '');
  for (const [re, why] of VENDOR) if (re.test(s)) return why;
  if (Buffer.byteLength(s) < SHORT_BYTES) {
    for (const [re, why] of GENERIC) if (re.test(s)) return why;
  }
  if (!nearEmpty) return null;
  const visible = s.replace(/[#*_`>\[\]()!\-|=\s]+/g, '');
  if (visible.length < MIN_VISIBLE) return `near-empty output (${visible.length} visible characters)`;
  return null;
}

/**
 * Where a shell command's crwl fetch puts the page: 'stdout' (the whole page is the output), 'piped' (a filter
 * sits between the page and the output, so short output proves nothing), or null when stdout holds no page:
 * crwl is only mentioned (`which crwl`, a grep), has no URL, or writes to a file (`>`, `-O`, `--output-file`).
 * Quote-blind on purpose: a miss costs one skipped advisory.
 */
function crwlShape(command) {
  for (const piece of String(command || '').split(/;|&&|\|\||\n/)) {
    const [first, ...filters] = piece.split('|');
    if (!/^\s*crwl\s[^|]*https?:\/\//.test(first)) continue;
    if (/(^|\s)(-O|--output-file)(\s|=)|(^|[^2&])>{1,2}(?!&)|&>/.test(first)) return null;
    return filters.length ? 'piped' : 'stdout';
  }
  return null;
}

/** Full text of a PostToolUse tool_response: Bash stdout, a WebFetch string, or MCP content parts. */
function responseText(resp) {
  if (typeof resp === 'string') return resp;
  if (!resp || typeof resp !== 'object') return '';
  if (typeof resp.stdout === 'string') return resp.stdout;
  const parts = [];
  (function walk(v, depth) {
    if (depth > 4 || v == null) return;
    if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    else if (typeof v === 'object') for (const x of Object.values(v)) walk(x, depth + 1);
  })(resp, 0);
  return parts.join('\n');
}

module.exports = { detectSoftBlock, responseText, crwlShape };
