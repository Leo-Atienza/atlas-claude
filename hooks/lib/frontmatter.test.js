#!/usr/bin/env node
// node --test hooks/lib/frontmatter.test.js — the CRLF regression that F35 found, plus the shapes the vault uses.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFrontmatter, normalizeNewlines } = require('./frontmatter');

test('LF front matter parses', () => {
  const r = parseFrontmatter('---\ntitle: A\ntopic: errors\n---\n\n# A\n');
  assert.equal(r.found, true);
  assert.deepEqual(r.data, { title: 'A', topic: 'errors' });
  assert.equal(r.body, '\n# A\n');
});

test('CRLF front matter parses identically (F35)', () => {
  const lf = parseFrontmatter('---\ntitle: A\nupdated: \'2026-06-22\'\n---\nbody\n');
  const crlf = parseFrontmatter('---\r\ntitle: A\r\nupdated: \'2026-06-22\'\r\n---\r\nbody\r\n');
  assert.equal(crlf.found, true);
  assert.deepEqual(crlf.data, lf.data);
  assert.equal(crlf.data.updated, '2026-06-22');
  assert.equal(crlf.body, lf.body);
});

test('mixed endings and a BOM still parse', () => {
  const r = parseFrontmatter('﻿---\r\ntitle: A\n---\r\nx');
  assert.equal(r.found, true);
  assert.equal(r.data.title, 'A');
  assert.equal(r.body, 'x');
});

test('folded multi-line scalar is joined with spaces', () => {
  const r = parseFrontmatter('---\nsummary: first line\n  second line\n---\n');
  assert.equal(r.data.summary, 'first line second line');
});

test('no front matter → found=false, data empty, body untouched', () => {
  const r = parseFrontmatter('# Just a heading\r\ntext');
  assert.equal(r.found, false);
  assert.deepEqual(r.data, {});
  assert.equal(r.body, '# Just a heading\ntext');
});

test('unterminated fence → found=false', () => {
  assert.equal(parseFrontmatter('---\ntitle: A\nno close').found, false);
});

test('a `----` rule is not a closing fence', () => {
  const r = parseFrontmatter('---\ntitle: A\n----\nstill: inside\n---\nbody');
  assert.equal(r.data.still, 'inside');
});

test('lists stay raw for the caller', () => {
  assert.equal(parseFrontmatter('---\ntags: []\nsources: ["a", "b"]\n---\n').data.sources, '["a", "b"]');
});

test('normalizeNewlines handles null and lone CR', () => {
  assert.equal(normalizeNewlines(null), '');
  assert.equal(normalizeNewlines('a\rb\r\nc'), 'a\nb\nc');
});

test('block scalar indicator is syntax, not text (audit 2026-11-06 F10)', () => {
  const r = parseFrontmatter('---\ndescription: >-\n  Selects and compares\n  AWS storage.\nname: x\n---\n');
  assert.equal(r.data.description, 'Selects and compares AWS storage.');
  assert.equal(r.data.name, 'x');
  assert.equal(parseFrontmatter('---\nd: |\n  "kept"\n---\n').data.d, '"kept"'); // block lines are literal
  assert.equal(parseFrontmatter('---\nd: ">"\n---\n').data.d, '>');              // a quoted ">" is text
});
