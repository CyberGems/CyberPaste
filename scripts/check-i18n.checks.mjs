#!/usr/bin/env node
/**
 * Tests for the pure helpers behind i18n:check.
 *
 * The guard used to call main() at load time, so importing it ran the whole
 * check and no helper could be tested on its own. It now exports the helpers
 * and only runs when invoked as a script, which is what these assertions need.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  placeholders,
  pluralBase,
  isExtraPluralForm,
  pluralReference,
  isKeyReferenced,
  referencePrefixes,
  referenceSuffixes,
  scanJsxText,
  flatten,
  flattenValues,
  typographyProblems,
} = require('./check-i18n.cjs');

test('placeholders keeps {{double}} and {single} forms, sorted', () => {
  assert.equal(placeholders('{{count}} of {total}'), 'count,total');
  assert.equal(placeholders('{b} then {a}'), 'a,b');
  assert.equal(placeholders('no tokens'), '');
});

test('placeholders ignores prose braces that are not tokens', () => {
  assert.equal(placeholders('use { } carefully'), '');
});

test('pluralBase returns the base key of a plural form', () => {
  assert.equal(pluralBase('items_one'), 'items');
  assert.equal(pluralBase('items_many'), 'items');
  assert.equal(pluralBase('items'), null);
  assert.equal(pluralBase('items_seconds'), null);
});

test('isExtraPluralForm accepts a category English lacks but the family has', () => {
  // Plural forms are flat keys ending in _category, not nested objects.
  const reference = flatten({ count_one: '1 item', count_other: '{{count}} items' });
  assert.equal(isExtraPluralForm('count_many', reference), true);
  assert.equal(isExtraPluralForm('count_one', reference), true);
});

test('isExtraPluralForm rejects a family that no longer exists', () => {
  const reference = flatten({ count_one: '1 item', count_other: '{{count}} items' });
  assert.equal(isExtraPluralForm('gone_many', reference), false);
  assert.equal(isExtraPluralForm('count', reference), false);
});

test('pluralReference prefers the matching category', () => {
  const reference = flattenValues({ count_one: '1 item', count_other: '{{count}} items' });
  assert.equal(pluralReference(reference, 'count', 'one'), '1 item');
  assert.equal(pluralReference(reference, 'count', 'other'), '{{count}} items');
});

test('pluralReference falls back to _other when the target category is missing', () => {
  const reference = flattenValues({ count_one: '1 item', count_other: '{{count}} items' });
  // German needs one/other, but Russian adds few/many, which en.json lacks.
  assert.equal(pluralReference(reference, 'count', 'many'), '{{count}} items');
});

test('pluralReference returns undefined for an unknown family', () => {
  const reference = flattenValues({ count_other: 'x' });
  assert.equal(pluralReference(reference, 'gone', 'other'), undefined);
});

test('flatten nests keys with dots and keeps values in flattenValues', () => {
  const tree = { a: { b: 'one' }, c: 'two' };
  assert.deepEqual([...flatten(tree)].sort(), ['a.b', 'c']);
  assert.deepEqual([...flattenValues(tree)].sort(), [['a.b', 'one'], ['c', 'two']]);
});

test('flatten treats an empty object as no keys', () => {
  assert.equal(flatten({}).size, 0);
  assert.equal(flattenValues({}).size, 0);
});

test('importing the guard does not run the check', async () => {
  // A guard that executed on import would set exitCode or print. Import it a
  // second time from a fresh specifier and confirm the module is side-effect free.
  const before = process.exitCode;
  const path = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const specifier = `${pathToFileURL(path.resolve('scripts/check-i18n.cjs')).href}?side-effect-probe`;
  await import(specifier);
  assert.equal(process.exitCode, before, 'importing the guard must not set an exit code');
});

// The unused-key scan is heuristic on purpose: a false failure blocks every PR,
// so these pin the shapes it has to accept. If one starts reporting, the guard
// is wrong, not the catalog.
test('a key written as a literal anywhere is referenced', () => {
  const corpus = "const label = t('folders.newFolder');";
  assert.equal(isKeyReferenced('folders.newFolder', corpus, [], []), true);
});

test('a key covered by a runtime prefix is referenced', () => {
  // `settings.theme${mode}` builds themeCyberpaste, themeDark and the rest.
  const corpus = 'const label = t(`settings.theme${mode}`);';
  const { prefixes } = referencePrefixes(corpus);
  assert.equal(isKeyReferenced('settings.themeLight', corpus, prefixes, []), true);
});

test('a key covered by a runtime suffix is referenced', () => {
  // `settings.${key}` plus `Desc` builds autoDeleteNeverDesc.
  const corpus = 't(`settings.${key}`); t(`settings.${key}Desc`);';
  const { suffixes } = referenceSuffixes(corpus);
  assert.equal(isKeyReferenced('settings.autoDeleteNeverDesc', corpus, [], suffixes), true);
});

test('a key nothing reaches is reported', () => {
  const corpus = "const label = t('folders.newFolder');";
  assert.equal(isKeyReferenced('common.rename', corpus, [], []), false);
});

// Inline JSX text: the scan replaced a regex that could not tell a text node
// from a TypeScript generic, so these pin the cases the parser must separate.
test('scanJsxText reports visible text with no t() call', () => {
  const source = 'const A = () => <span>Loading clips...</span>;';
  const { problems, checked } = scanJsxText(source);
  assert.deepEqual(problems, [{ line: 1, text: 'Loading clips...', reason: 'no catalog key' }]);
  assert.equal(checked, 1);
});

test('scanJsxText keeps TypeScript generics out of the results', () => {
  // `<void>` and `<AppSettings>` sit where a text node would be in JSX; the
  // parser turns them into type arguments, not visible copy.
  const source = [
    'const f = () => invoke<void>("save");',
    'const g = async (): Promise<AppSettings> => invoke<AppSettings>("get_settings");',
    'const h = count < 5 && ok;',
  ].join('\n');
  const { problems, checked } = scanJsxText(source);
  assert.deepEqual(problems, []);
  assert.equal(checked, 0);
});

test('scanJsxText reports a nested text node that has no key', () => {
  const source = 'const A = () => <p>Please <b>restart</b> the app</p>;';
  const { problems } = scanJsxText(source);
  const texts = problems.map((problem) => problem.text);
  assert.deepEqual(texts, ['Please', 'restart', 'the app']);
});

test('scanJsxText accepts the skip list and catalog values it is given', () => {
  const source = 'const A = () => <><span>CyberPaste</span><span>Esc</span><span>Loading...</span></>;';
  // Loading... exists in en.json, which is exactly why a literal is dangerous:
  // it renders in English for every language. Only the skip list saves it.
  const { problems } = scanJsxText(source, {
    referenceValues: new Set(['Loading...']),
    skip: new Set(['CyberPaste', 'Esc']),
  });
  assert.deepEqual(problems, [
    { line: 1, text: 'Loading...', reason: 'key exists but not wired' },
  ]);
});

test('scanJsxText ignores text that is only whitespace or punctuation', () => {
  const source = 'const A = () => <><span>  </span><span>·</span><span>{t("x")}</span></>;';
  const { problems, checked } = scanJsxText(source);
  assert.deepEqual(problems, []);
  assert.equal(checked, 0);
});

test('scanJsxText throws on a snippet that does not parse', () => {
  // A guard that silently skipped an unparseable file would report a clean run
  // for a file it never inspected.
  assert.throws(() => scanJsxText('const A = () => <span>oops</span'), /cannot parse/);
});

/** `entries` becomes the flat Map the guard builds before calling the rules. */
const flat = (entries) => new Map(entries);
const typography = (locale, entries) => typographyProblems(locale, flat(entries));

test('typography flags an Italian particle separated from its word by a space', () => {
  const found = typography('it', [
    ['startup', "All' avvio"],
    ['instances', "aprire un' altra finestra"],
    ['filter', "Filtra l' elenco"],
  ]);
  assert.equal(found.length, 3);
  assert.ok(found.every((item) => item.rule === 'space after an apostrophe'));
});

test('typography accepts Italian elision written without a space', () => {
  assert.deepEqual(
    typography('it', [
      ['a', "All'avvio"],
      ['b', "un'altra finestra"],
    ]),
    []
  );
});

test("typography accepts the apocope in \"un po'\" even before a word", () => {
  // po' is a truncated "poco", not an elision, so the space is correct.
  assert.deepEqual(typography('it', [['a', "potrebbe volerci un po' e mostrare"]]), []);
});

test("typography flags \"e'\" used as a substitute for è", () => {
  const found = typography('it', [
    ['a', "La cronologia e' vuota."],
    ['b', "E' andato a buon fine"],
  ]);
  assert.equal(found.length, 2);
  assert.ok(found.every((item) => item.rule === 'ASCII "e\'" for "è"'));
});

test('typography accepts correctly accented Italian vowels', () => {
  assert.deepEqual(
    typography('it', [
      ['a', 'La cronologia è vuota.'],
      ['b', 'È andato a buon fine'],
    ]),
    []
  );
});

test('typography flags the corrupted sort labels in every language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const found = typography(locale, [
      ['sidebar.quickAccessSortName', 'Arzyz'],
      ['quickAccessSortNameDescending', 'ZILOGA'],
    ]);
    assert.equal(found.length, 2, `${locale} should flag both`);
    assert.ok(found.every((item) => item.rule === 'corrupted sort label'));
  }
});

test('typography accepts the A-Z / Z-A sort labels in every language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    assert.deepEqual(
      typography(locale, [
        ['sidebar.quickAccessSortName', 'A–Z'],
        ['quickAccessSortNameDescending', 'Z–A'],
      ]),
      [],
      `${locale} should accept the labels`
    );
  }
});

test('typography does not apply Italian rules to other languages', () => {
  assert.deepEqual(typography('fr', [['a', "l' autre"]]), []);
  assert.deepEqual(typography('pt', [['a', "d' água"]]), []);
});

test('typography ignores non-string values instead of throwing', () => {
  assert.deepEqual(typography('it', [['a', 42], ['b', null]]), []);
});

test('typography reports an ASCII hyphen in a sort label as its own defect', () => {
  const found = typography('en', [
    ['sidebar.quickAccessSortName', 'A-Z'],
    ['quickAccessSortNameDescending', 'Z-A'],
  ]);
  assert.equal(found.length, 2);
  assert.ok(found.every((item) => item.rule === 'ASCII hyphen in a sort label'));
  assert.match(found[0].hint, /en dash/);
});
