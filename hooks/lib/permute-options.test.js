'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { permuted, permuteOptions } = require('./permute-options');

test('three samples put each of three options first once', () => {
  const firsts = [0, 1, 2].map((i) => permuted(['bug', 'feature', 'question'], i)[0]);
  assert.deepStrictEqual(firsts.sort(), ['bug', 'feature', 'question'].sort());
});

test('the prompt list and the schema enum are reordered; nothing else changes', () => {
  const messages = [{ role: 'system', content: 'Categories: [x, y]' }, { role: 'user', content: "Categories: [bug, feature, question]. Text: 'It crashes.'" }];
  const format = { type: 'object', properties: { category: { type: 'string', enum: ['bug', 'feature', 'question'] } } };
  const { msgs, fmt } = permuteOptions(messages, format, 1);
  assert.strictEqual(msgs[0].content, 'Categories: [x, y]');
  assert.strictEqual(msgs[1].content, "Categories: [question, feature, bug]. Text: 'It crashes.'");
  assert.deepStrictEqual(fmt.properties.category.enum, ['question', 'feature', 'bug']);
  assert.deepStrictEqual(format.properties.category.enum, ['bug', 'feature', 'question']);
  assert.strictEqual(permuteOptions(messages, null, 1).fmt, null);
});
