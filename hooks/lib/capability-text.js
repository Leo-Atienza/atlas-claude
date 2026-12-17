// lib/capability-text.js — the ONE tokenizer behind the capability index and router (v10.32).
//
// scripts/build-capability-index.js turns descriptions into trigger utterances with it;
// hooks/capability-router.js turns a prompt into the same shape at prompt time. Both sides
// must agree byte-for-byte (a trigger that stems one way at build time and another at
// prompt time never matches), so the stemmer and stopword list live here and nowhere else.
//
// Deliberately small: lowercase, split on non-alphanumerics (keeps `c++` out — fine, no
// capability is named by punctuation), drop stopwords and tokens under 3 chars, light
// suffix stemming (trailing s/es/ing/ed) — the "lightweight stemming normalizes inflected
// forms" rule opencode-triage uses (MIT), re-implemented, not copied.

'use strict';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'you', 'are', 'was', 'were', 'has', 'have',
  'had', 'not', 'but', 'any', 'all', 'can', 'use', 'used', 'using', 'when', 'what', 'which', 'who', 'how', 'why',
  'where', 'then', 'than', 'also', 'its', 'our', 'out', 'per', 'via', 'one', 'two', 'new', 'get', 'set', 'etc',
  'such', 'like', 'just', 'only', 'ever', 'every', 'each', 'other', 'more', 'most', 'some', 'they', 'them', 'their',
  'there', 'here', 'about', 'after', 'before', 'over', 'under', 'between', 'through', 'without', 'within', 'should',
  'would', 'could', 'will', 'may', 'might', 'must', 'need', 'needs', 'want', 'wants', 'make', 'makes', 'made', 'does',
  'did', 'done', 'doing', 'let', 'please', 'help', 'thanks', 'thank', 'yes', 'okay', 'sure', 'file', 'files',
  'user', 'users', 'asks', 'ask', 'asked', 'skill', 'skills', 'tool', 'tools', 'claude', 'the user', 'leos', 'whenever',
  'always', 'never', 'read', 'see', 'take', 'give', 'know', 'say', 'said', 'own', 'well', 'way',
  'into', 'onto', 'off', 'back', 'still', 'already', 'being', 'been', 'because', 'while', 'once', 'same', 'very',
  'something', 'anything', 'everything', 'nothing', 'now', 'today', 'thing', 'things', 'work', 'works', 'working',
  'covers', 'cover', 'including', 'includes', 'include', 'based', 'full', 'complete', 'any', 'another', 'both',
  'either', 'these', 'those', 'many', 'much', 'few', 'lot', 'right', 'left', 'top', 'end', 'start',
]);
// Kept on purpose (they carry routing signal): last, first, next ("last week" → recall, "next" → Next.js).

const MIN_TOKEN = 3;

/**
 * Light stemmer. The only property that matters is that inflections of one word collapse to ONE
 * form on both sides: plural → -ing/-ed → doubled consonant → trailing e. So `page`/`pages` → `pag`,
 * `scrape`/`scraping`/`scraped` → `scrap`, `deploy`/`deployed` → `deploy`, `release`/`releases` → `releas`,
 * `copied`/`copy` → `copy`, `stopped`/`stop` → `stop`. Not a dictionary stem; never shown to anyone.
 */
function stem(word) {
  let w = word;
  if (w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 5) w = w.slice(0, -3) + 'y';
  else if (w.endsWith('ied') && w.length > 5) w = w.slice(0, -3) + 'y';
  else if (/(?:[sxz]|ch|sh)es$/.test(w) && w.length > 5) w = w.slice(0, -2);
  else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 4) w = w.slice(0, -1);
  if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith('ed') && w.length > 5) w = w.slice(0, -2);
  if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(?:ll|ss|zz)$/.test(w)) w = w.slice(0, -1);
  if (w.endsWith('e') && w.length > 3) w = w.slice(0, -1);
  return w;
}

/**
 * @param {string} text
 * @returns {string[]} stemmed content tokens, in order (duplicates kept so bigrams stay adjacent)
 */
function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= MIN_TOKEN && !STOPWORDS.has(w))
    .map(stem)
    .filter((w) => w.length >= MIN_TOKEN && !STOPWORDS.has(w));
}

/** Adjacent-pair bigrams of a token list, space-joined. */
function bigrams(tokens) {
  const out = [];
  for (let i = 0; i + 1 < tokens.length; i++) out.push(`${tokens[i]} ${tokens[i + 1]}`);
  return out;
}

/** A hand-written trigger phrase → the same canonical form the prompt side produces. */
function canonPhrase(phrase) {
  return tokenize(phrase).join(' ');
}

module.exports = { tokenize, bigrams, stem, canonPhrase, STOPWORDS };
