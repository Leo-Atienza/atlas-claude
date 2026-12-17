// Offline tests for reach.mjs: parsers, routing and error paths (fetch stubbed), no network. Run: node --test
// Fixtures are trimmed copies of real responses captured 2026-10-27.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ReachError, chunkTranscript, clipItems, decodeEntities, flattenHN, htmlToText, mapTweet,
  parseArgs, parseJson3, parseVtt, route, run, scrub,
} from './reach.mjs';

const rejects = (fn, code) => assert.throws(fn, (e) => e instanceof ReachError && e.code === code);

test('route: X post links on every host form', () => {
  assert.deepEqual(route('https://x.com/jack/status/20'), { platform: 'x', user: 'jack', id: '20' });
  assert.deepEqual(route('https://mobile.twitter.com/jack/status/20?s=46'), { platform: 'x', user: 'jack', id: '20' });
  assert.deepEqual(route('https://x.com/i/web/status/20'), { platform: 'x', user: 'i', id: '20' });
  assert.deepEqual(route('https://fxtwitter.com/jack/status/20/photo/1'), { platform: 'x', user: 'jack', id: '20' });
  rejects(() => route('https://x.com/jack'), 'UNSUPPORTED');
});

test('route: HN, YouTube', () => {
  assert.deepEqual(route('https://news.ycombinator.com/item?id=8863'), { platform: 'hn', id: '8863' });
  assert.deepEqual(route('https://youtu.be/jNQXAC9IVRw?t=3'), { platform: 'youtube', id: 'jNQXAC9IVRw' });
  assert.deepEqual(route('https://www.youtube.com/watch?v=jNQXAC9IVRw&list=x'), { platform: 'youtube', id: 'jNQXAC9IVRw' });
  assert.deepEqual(route('https://youtube.com/shorts/jNQXAC9IVRw'), { platform: 'youtube', id: 'jNQXAC9IVRw' });
});

test('route: hostile and unknown input never reaches an adapter', () => {
  rejects(() => route('not a url'), 'BAD_INPUT');
  rejects(() => route('file:///C:/Windows/win.ini'), 'BAD_INPUT');
  rejects(() => route('https://user:pw@x.com/jack/status/20'), 'BAD_INPUT');
  // An id that is not 11 safe chars is refused, so yt-dlp only ever sees a URL rebuilt from a clean id.
  rejects(() => route('https://www.youtube.com/watch?v=--exec=calc'), 'UNSUPPORTED');
  rejects(() => route('https://x.com.evil.example/jack/status/20'), 'UNSUPPORTED');
  const gh = (() => { try { route('https://github.com/o/r'); } catch (e) { return e; } })();
  assert.equal(gh.code, 'UNSUPPORTED');
  assert.match(gh.hint, /gh repo view/);
});

test('htmlToText: HN paragraphs, links, entities', () => {
  const html = 'First &amp; best<p>See <a href="https:&#x2F;&#x2F;example.com&#x2F;a" rel="nofollow">https:&#x2F;&#x2F;example.com&#x2F;a</a><p>And <a href="https://b.example">docs</a> &gt; 2';
  assert.equal(htmlToText(html), 'First & best\n\nSee https://example.com/a\n\nAnd docs (https://b.example) > 2');
  assert.equal(decodeEntities('&#32;&#x41;&nbsp;&bogus;'), ' A &bogus;');
});

test('scrub: removes URL credentials and secret query values', () => {
  const s = scrub('GET https://u:p@h.example/x?v=1&signature=ABC&key=dg_yt0 failed');
  assert.equal(s, 'GET https://***@h.example/x?v=1&signature=***&key=*** failed');
});

test('mapTweet: fxtwitter shape', () => {
  const t = {
    url: 'https://x.com/jack/status/20', text: 'just setting up my twttr', raw_text: { text: 'just setting up my twttr' },
    author: { screen_name: 'jack', name: 'jack' }, replies: 1, retweets: 2, likes: 3, views: null,
    created_timestamp: 1142974214, media: { all: [{ type: 'photo', url: 'https://pbs.twimg.com/a.jpg' }] },
    quote: { url: 'https://x.com/b/status/1', text: 'q', author: { screen_name: 'b', name: 'B' } },
  };
  const m = mapTweet(t);
  assert.equal(m.author, '@jack (jack)');
  assert.equal(m.published_at, '2006-03-21T20:50:14.000Z');
  assert.deepEqual(m.media, [{ type: 'photo', url: 'https://pbs.twimg.com/a.jpg' }]);
  assert.equal(m.quote.author, '@b (B)');
});

test('flattenHN: depth-first, limit, total count', () => {
  const root = { children: [
    { id: 2, author: 'a', text: '<p>one', children: [{ id: 3, author: 'b', text: 'two', children: [] }] },
    { id: 4, author: 'c', text: 'three', children: [] },
    { id: 5, author: null, text: null, children: [] },
  ] };
  const { comments, total } = flattenHN(root, 2);
  assert.equal(total, 3);
  assert.deepEqual(comments.map((c) => [c.id, c.depth, c.text]), [[2, 0, 'one'], [3, 1, 'two']]);
});

// What every Reddit RSS feed answers since Reddit switched them off on 2026-11-13 (captured 2026-12-14).
const REDDIT_FEED_GONE = '<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n'
  + '<updated>2026-12-14T17:21:54Z</updated>\n<id>https://rss.reddit.com/</id>\n'
  + '<link rel="self" href="https://rss.reddit.com/" type="application/atom+xml" />\n<title>Not Found</title>\n</feed>';

// Reddit as it answers today: the old code fetched this 404 and told the reader the post did not exist.
async function withRedditGone(fn) {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(REDDIT_FEED_GONE, { status: 404, headers: { 'content-type': 'application/atom+xml; charset=UTF-8' } });
  };
  try {
    await fn();
  } finally {
    globalThis.fetch = real;
  }
  return calls;
}

const redditGone = (e) => {
  assert.ok(e instanceof ReachError, e?.stack);
  assert.equal(e.code, 'UNSUPPORTED');
  assert.match(e.message, /2026-11-13/);
  assert.match(e.hint, /site:reddit\.com/);
  assert.match(e.hint, /crwl "<thread url>"/);
  return true;
};

test('search reddit: UNSUPPORTED naming the working routes, never a bare 404', async () => {
  const calls = await withRedditGone(() => assert.rejects(run(['search', 'reddit', 'claude code hooks']), redditGone));
  assert.equal(calls, 0, 'no request: every Reddit feed is gone');
});

test('read on a Reddit link: UNSUPPORTED, not NOT_FOUND for a live thread', async () => {
  for (const url of [
    'https://old.reddit.com/r/programming/comments/1xbl8y1/eight_bits/',
    'https://redd.it/1xbl8y1',
    'https://www.reddit.com/r/LocalLLaMA/top/',
  ]) {
    const calls = await withRedditGone(() => assert.rejects(run(['read', url]), redditGone));
    assert.equal(calls, 0, url);
  }
});

test('parseVtt: rolling auto-caption cues collapse to unique lines', () => {
  const vtt = [
    'WEBVTT', 'Kind: captions', '',
    '00:00:01.000 --> 00:00:02.500 align:start position:0%', 'so<00:00:01.400><c> here</c><00:00:01.800><c> we</c>', '',
    '00:00:02.500 --> 00:00:02.510', 'so here we', '',
    '00:00:02.510 --> 00:00:05.000', 'so here we', 'are in &amp; front', '',
  ].join('\n');
  assert.deepEqual(parseVtt(vtt), [{ start: 1, text: 'so here we' }, { start: 2.51, text: 'are in & front' }]);
});

test('parseJson3 + chunkTranscript', () => {
  const j = JSON.stringify({ events: [
    { tStartMs: 1200, segs: [{ utf8: 'All right, so here we are,\nin front' }] },
    { tStartMs: 1500 },
    { tStartMs: 40000, segs: [{ utf8: 'and that' }, { utf8: "'s cool" }] },
  ] });
  const segs = parseJson3(j);
  assert.deepEqual(segs, [{ start: 1.2, text: 'All right, so here we are, in front' }, { start: 40, text: "and that's cool" }]);
  assert.equal(chunkTranscript(segs), "[0:01] All right, so here we are, in front\n[0:40] and that's cool");
});

test('clipItems: clips long fields and tolerates items without a comment list', () => {
  const r = { items: [{ text: 'x'.repeat(50), num_comments: 750, comments: [{ text: 'y'.repeat(50) }] }, { text: 'ok' }], notes: [] };
  clipItems(r, 10);
  assert.match(r.items[0].text, /^x{10}\n\[\.\.\. clipped at 10 chars\]$/);
  assert.match(r.items[0].comments[0].text, /clipped at 10/);
  assert.equal(r.items[1].text, 'ok');
  assert.equal(r.notes.length, 1);
});

test('parseArgs: limits are bounded integers', () => {
  assert.deepEqual(parseArgs(['read', 'u', '--limit', '500']).opts, { limit: 100 });
  assert.throws(() => parseArgs(['read', 'u', '--limit', 'x']), ReachError);
});
