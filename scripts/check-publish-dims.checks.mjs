#!/usr/bin/env node
// Tests for the publish-dims gate helpers. The gate fetches the published log,
// so only the pure parts are exercised here; the end-to-end behaviour is
// covered by running the script against a real capture folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArgs,
  logEntries,
  logLanguages,
  expectationProblems,
} from './check-publish-dims.mjs';

const ROWS = [
  '| [main-en](https://x/public/screenshots/cyberpaste/main-en.webp) | (1520x876) | 76 KB |',
  '| [main-es](https://x/public/screenshots/cyberpaste/main-es.webp) | (1520x876) | 76 KB |',
  '| [compact-en](https://x/public/screenshots/cyberpaste/compact-en.webp) | (640x460) | 21 KB |',
  '| [compact-es](https://x/public/screenshots/cyberpaste/compact-es.webp) | (640x460) | 21 KB |',
];

test('parseArgs defaults to no language expectation', () => {
  const opts = parseArgs([]);
  assert.equal(opts.generated, null);
  assert.deepEqual(opts.expectLangs, []);
});

test('parseArgs reads --generated and --expect-langs', () => {
  const opts = parseArgs(['--generated', 'out', '--expect-langs', ' ES , en ']);
  assert.equal(opts.generated, 'out');
  assert.deepEqual(opts.expectLangs, ['es', 'en']);
});

test('parseArgs treats a blank expectation as none', () => {
  assert.deepEqual(parseArgs(['--expect-langs', ' , ']).expectLangs, []);
});

test('logEntries reads the view, language and dimensions', () => {
  const entries = logEntries(ROWS);
  assert.equal(entries.length, 4);
  assert.deepEqual(entries[0], { view: 'main', lang: 'en', dims: { width: 1520, height: 876 } });
  assert.deepEqual(entries[2], { view: 'compact', lang: 'en', dims: { width: 640, height: 460 } });
});

test('logEntries keeps a row whose dimensions are missing', () => {
  const entries = logEntries(['| [main-en](https://x/public/screenshots/cyberpaste/main-en.webp) |  |']);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].dims, null);
});

test('logLanguages lists the published codes once, sorted', () => {
  assert.deepEqual(logLanguages([...ROWS, ...ROWS]), ['en', 'es']);
});

test('a full run with every language has no problem', () => {
  assert.deepEqual(
    expectationProblems({
      expectations: ['en', 'es'],
      produced: new Set(['en', 'es']),
      available: ['en', 'es'],
    }),
    []
  );
});

test('a partial run that produced its language passes', () => {
  assert.deepEqual(
    expectationProblems({
      expectations: ['es'],
      produced: new Set(['es']),
      available: ['en', 'es'],
    }),
    []
  );
});

test('a partial run that missed its language fails', () => {
  const problems = expectationProblems({
    expectations: ['es'],
    produced: new Set(['en']),
    available: ['en', 'es'],
  });
  assert.ok(problems.some((p) => p.includes('no generated shots for es')));
});

test('a stale folder with a language nobody asked for is reported', () => {
  const problems = expectationProblems({
    expectations: ['es'],
    produced: new Set(['en', 'es']),
    available: ['en', 'es'],
  });
  assert.ok(problems.some((p) => p.includes('generated shots for en, which this run did not ask for')));
});

test('an expectation the log does not publish is reported', () => {
  const problems = expectationProblems({
    expectations: ['fr'],
    produced: new Set(['fr']),
    available: ['en', 'es'],
  });
  assert.ok(problems.some((p) => p.includes('does not list')));
});

const VIEWS = ['main', 'main-light', 'compact', 'tray-menu'];
const allFiles = (lang) => VIEWS.map((view) => `${view}-${lang}`);

test('a complete run has no per-file problem', () => {
  const expected = new Set(allFiles('es'));
  assert.deepEqual(
    expectationProblems({
      expectations: ['es'],
      produced: new Set(['es']),
      available: ['en', 'es'],
      expectedFiles: expected,
      producedFiles: new Set(expected),
    }),
    []
  );
});

test('a run that lost one view fails even though the language is present', () => {
  // The per-language check alone accepts this: `es` exists. The missing view is
  // what the per-file coverage catches.
  const expected = new Set(allFiles('es'));
  const produced = new Set([...expected].filter((file) => file !== 'tray-menu-es'));
  const problems = expectationProblems({
    expectations: ['es'],
    produced: new Set(['es']),
    available: ['en', 'es'],
    expectedFiles: expected,
    producedFiles: produced,
  });
  assert.ok(problems.some((p) => p.includes('no generated tray-menu-es.webp')));
});

test('a complete run that also left a foreign file fails', () => {
  const expected = new Set(allFiles('es'));
  const problems = expectationProblems({
    expectations: ['es'],
    produced: new Set(['en', 'es']),
    available: ['en', 'es'],
    expectedFiles: expected,
    producedFiles: new Set([...expected, 'main-en']),
  });
  assert.ok(problems.some((p) => p.includes('generated main-en.webp, which this run did not ask for')));
});

test('per-file coverage is filtered to the requested languages', () => {
  // The expectation set may list both languages; only the requested one is
  // enforced, so a partial run is not asked for files it never captured.
  const expected = new Set([...allFiles('en'), ...allFiles('es')]);
  const produced = new Set(allFiles('es'));
  assert.deepEqual(
    expectationProblems({
      expectations: ['es'],
      produced: new Set(['es']),
      available: ['en', 'es'],
      expectedFiles: expected,
      producedFiles: produced,
    }),
    []
  );
});

test('views captured by hand are not demanded from an automated run', () => {
  // The published log also lists clip-detail, captured manually. The caller
  // filters the expectation to the views the script produces; this pins the
  // consequence, so a future change cannot start demanding that file.
  const expected = new Set(allFiles('es'));
  const produced = new Set(allFiles('es'));
  const problems = expectationProblems({
    expectations: ['es'],
    produced: new Set(['es']),
    available: ['en', 'es'],
    expectedFiles: expected,
    producedFiles: produced,
  });
  assert.equal(problems.length, 0);
  assert.ok(!problems.some((p) => p.includes('clip-detail')));
});


