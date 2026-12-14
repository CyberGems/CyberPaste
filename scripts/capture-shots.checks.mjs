#!/usr/bin/env node
// Tests for the capture argument parser. Importing the capture script is safe:
// it only runs its scenario when it is the entry point.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from './capture-shots.mjs';

test('parseArgs defaults to the published gallery languages', () => {
  const opts = parseArgs([]);
  assert.deepEqual(opts.langs, ['en', 'es']);
  assert.equal(opts.out, 'test-results/shots');
  assert.equal(opts.webp, null);
});

test('parseArgs accepts a subset used by a single-language run', () => {
  assert.deepEqual(parseArgs(['--langs', 'en']).langs, ['en']);
  assert.deepEqual(parseArgs(['--langs', 'en,es']).langs, ['en', 'es']);
  // Case and spacing are normalised, so a dispatch input is forgiving.
  assert.deepEqual(parseArgs(['--langs', ' ES , en ']).langs, ['es', 'en']);
});

test('parseArgs keeps the other options', () => {
  const opts = parseArgs(['--out', 'tmp/shots', '--webp', 'tmp/webp', '--langs', 'es']);
  assert.equal(opts.out, 'tmp/shots');
  assert.equal(opts.webp, 'tmp/webp');
  assert.deepEqual(opts.langs, ['es']);
});

test('parseArgs rejects an unknown language instead of capturing nothing', () => {
  assert.throws(
    () => parseArgs(['--langs', 'en,fr'], ['en', 'es'], ['en', 'es']),
    /unknown language\(s\): fr\. Shipped: en, es/
  );
});

test('parseArgs rejects a language the gallery has no label for', () => {
  // Shipped but not published in the gallery: the onboarding click could never
  // find its label, so the run must fail fast rather than time out later.
  assert.throws(
    () => parseArgs(['--langs', 'de'], ['en', 'es', 'de'], ['en', 'es']),
    /no gallery label for: de/
  );
});

test('parseArgs rejects an empty language list', () => {
  assert.throws(() => parseArgs(['--langs', ' , ']), /needs at least one language code/);
});
