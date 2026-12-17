// Offline tests for lesson.mjs (no browser, no audio): node --test lesson.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { at, box, checkScenes } from './lesson.mjs';

test('box/at: grid cells map to the 1080 × 750 stage with a 14 px gutter', () => {
  assert.deepEqual(box('A1'), { top: 7, left: 7, h: 111, w: 166 });
  assert.deepEqual(box(['B2', 'C3']), { top: 132, left: 187, h: 236, w: 346 });
  assert.equal(at(['F1', 'F6']), 'style="top:632px;left:7px;width:1066px;height:111px"');
});

const scene = (beat) => [{ id: 's', stage: '<div id="a"></div><svg id="arr"></svg>', beats: [beat] }];

test('checkScenes: a clean beat passes, including nth cues and descendant selectors', () => {
  assert.deepEqual(checkScenes(scene({ lecture: 'Short line', say: "It's access, then access again.", fx: [{ w: 'access', nth: 2, show: ['#a'] }, { w: 'again', draw: ['#arr .dr'] }] })), []);
});

test('checkScenes: catches a missing cue word, a missing nth, a missing element and a long lecture line', () => {
  const problems = checkScenes(scene({ lecture: 'one two three four five six seven eight nine ten eleven', say: 'Goods change owner.', fx: [{ w: 'access', show: ['#a'] }, { w: 'goods', nth: 2, pop: ['#a'] }, { w: 'owner', show: ['#nope'] }] }));
  assert.equal(problems.length, 4);
  assert.match(problems.join('\n'), /11 words/);
  assert.match(problems.join('\n'), /"access" not in narration/);
  assert.match(problems.join('\n'), /"goods" #2/);
  assert.match(problems.join('\n'), /no element #nope/);
});
