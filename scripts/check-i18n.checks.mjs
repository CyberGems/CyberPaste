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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  placeholders,
  singleBraceTokens,
  pluralBase,
  isExtraPluralForm,
  pluralReference,
  scanJsxText,
  flatten,
  flattenValues,
  typographyProblems,
  inlineLanguageMapProblems,
} = require('./check-i18n.cjs');
const { findUnreachableKeys } = require('./lib/key-reachability.cjs');
const ts = require('typescript');

test('placeholders keeps {{double}} and {single} forms, sorted', () => {
  assert.equal(placeholders('{{count}} of {total}'), 'count,total');
  assert.equal(placeholders('{b} then {a}'), 'a,b');
  assert.equal(placeholders('no tokens'), '');
});

test('placeholders ignores prose braces that are not tokens', () => {
  assert.equal(placeholders('use { } carefully'), '');
});

test('singleBraceTokens flags single-brace interpolation tokens', () => {
  assert.deepEqual(singleBraceTokens('Press {hotkey} to open this sheet'), ['hotkey']);
  assert.deepEqual(singleBraceTokens('{b} then {a}'), ['a', 'b']);
});

test('singleBraceTokens accepts i18next double-brace tokens', () => {
  assert.deepEqual(singleBraceTokens('Press {{hotkey}} to open this sheet'), []);
  assert.deepEqual(singleBraceTokens('{{count}} of {{total}}'), []);
  assert.deepEqual(singleBraceTokens('{{val, number}} ready'), []);
});

test('singleBraceTokens ignores prose braces that are not tokens', () => {
  assert.deepEqual(singleBraceTokens('use { } carefully'), []);
  assert.deepEqual(singleBraceTokens('no tokens'), []);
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

// The unused-key scan. It parses each file instead of grepping a concatenated
// corpus: backticks used to pair across file boundaries, and the suffix rule it
// used to compensate with kept every `*.title` key alive, including two that no
// window read. These pin the constructions that must keep a key, and the one
// that must not.

/** Build a temp tree, run the scan against `catalog`, and clean up. */
function scan(files, catalog, allow = new Set()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyberpaste-reach-'));
  try {
    for (const [name, contents] of Object.entries(files)) {
      const target = path.join(dir, 'src', name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    return findUnreachableKeys({ dir: path.join(dir, 'src'), catalog, allow, ts });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('a call with a literal argument reaches the key', () => {
  const result = scan(
    { 'a.tsx': "const x = t('folders.newFolder')" },
    new Map([
      ['folders.newFolder', 'New folder'],
      ['folders.other', 'Other'],
    ])
  );
  assert.deepEqual(result.unreachable, ['folders.other']);
});

test('a data-table labelKey reaches the key', () => {
  const result = scan(
    { 'a.tsx': "const chips = [{ labelKey: 'compact.filterAll', icon: Layers }]" },
    new Map([
      ['compact.filterAll', 'All'],
      ['compact.filterCode', 'Code'],
    ])
  );
  assert.deepEqual(result.unreachable, ['compact.filterCode']);
});

test('a template pattern reaches the keys it can build', () => {
  // onboarding.theme_${theme} builds theme_dark, theme_light and theme_system.
  const result = scan(
    { 'a.tsx': 'const x = t(`onboarding.theme_${theme}`)' },
    new Map([
      ['onboarding.theme_dark', 'Dark'],
      ['onboarding.theme_light', 'Light'],
      ['onboarding.view_compact', 'Compact'],
    ])
  );
  assert.deepEqual(result.unreachable, ['onboarding.view_compact']);
});

test('a template with static text on both sides reaches only that shape', () => {
  // settings.achievement.${id}.title must not excuse settings.editor.title.
  const result = scan(
    { 'a.tsx': 'const x = t(`settings.achievement.${id}.title`)' },
    new Map([
      ['settings.achievement.first_clip.title', 'First clip'],
      ['settings.achievement.first_clip.desc', 'Desc'],
      ['settings.editor.title', 'Text Editor'],
    ])
  );
  assert.deepEqual(result.unreachable.sort(), [
    'settings.achievement.first_clip.desc',
    'settings.editor.title',
  ]);
});

test('a template whose first segment is empty is not a key pattern', () => {
  // `${prefix}` could be anything; treating it as a pattern would excuse the
  // whole catalog, which is what the old suffix rule effectively did.
  const result = scan(
    { 'a.tsx': 'const x = t(`${someKey}`)' },
    new Map([
      ['editor.title', 'Text Editor'],
      ['viewer.title', 'Clip Viewer'],
    ])
  );
  assert.equal(result.unreachable.length, 2);
});

test('a template returned by a helper is a pattern even without a t() call', () => {
  // suiteShortKey returns `suite.${slug}.short`; AboutWindow calls t() on the
  // result in another file.
  const result = scan(
    { 'a.ts': 'export function suiteShortKey(slug: string) { return `suite.${slug}.short` }' },
    new Map([
      ['suite.cyberclock.short', 'Clock'],
      ['suite.cyberclock.tagline', 'Tagline'],
    ])
  );
  assert.deepEqual(result.unreachable, ['suite.cyberclock.tagline']);
});

test('a bare string that spells a key counts as a reference', () => {
  const result = scan(
    { 'a.ts': "export const KEY = 'welcome.greeting'" },
    new Map([
      ['welcome.greeting', 'Hello'],
      ['welcome.bye', 'Bye'],
    ])
  );
  assert.deepEqual(result.unreachable, ['welcome.bye']);
});

test('a plural family is reached through its base', () => {
  const result = scan(
    { 'a.tsx': "const x = t('common.more', { count: 3 })" },
    new Map([
      ['common.more_one', 'One more'],
      ['common.more_other', '{{count}} more'],
    ])
  );
  assert.deepEqual(result.unreachable, []);
});

test('a common last segment does not keep an orphan alive', () => {
  // The exact regression the removed suffix rule allowed: `.title` matched
  // anywhere, so `editor.title` and `viewer.title` survived with no caller.
  const result = scan(
    { 'a.tsx': "const x = t('settings.title')" },
    new Map([
      ['settings.title', 'Settings'],
      ['editor.title', 'Text Editor'],
      ['viewer.title', 'Clip Viewer'],
    ])
  );
  assert.deepEqual(result.unreachable.sort(), ['editor.title', 'viewer.title']);
});

test('backticks in separate files do not pair across the boundary', () => {
  // Concatenating the sources let a template in one file swallow a quote in the
  // next, which is how a real key could go unseen.
  const result = scan(
    {
      'a.ts': 'const a = `unpaired opening',
      'b.ts': "const b = t('folders.newFolder')",
    },
    new Map([['folders.newFolder', 'New folder']])
  );
  assert.deepEqual(result.unreachable, []);
});

test('an allowed key is not reported', () => {
  const result = scan(
    { 'a.ts': 'export const x = 1' },
    new Map([['staged.key', 'Staged']]),
    new Set(['staged.key'])
  );
  assert.deepEqual(result.unreachable, []);
});

test('the scan throws when there is no source, instead of reporting clean', () => {
  assert.throws(
    () => scan({ 'a.d.ts': 'export type X = 1' }, new Map([['a.b', 'B']])),
    /no source file/
  );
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

test('typography flags a translated COMPACT mode name in every language', () => {
  // f20d808 localized the title-bar badge and shipped "Compacta" in Spanish.
  // The mode name is a product surface, not prose, so it must not be translated.
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    const found = typography(locale, [['compact.badge', 'Compacta']]);
    assert.equal(found.length, 1, `${locale} should flag the translated badge`);
    assert.equal(found[0].rule, 'translated product name');
    assert.match(found[0].hint, /COMPACT/);
  }
});

test('typography accepts COMPACT as the mode name in every language', () => {
  for (const locale of ['en', 'es', 'de', 'fr', 'it', 'pt']) {
    assert.deepEqual(
      typography(locale, [['compact.badge', 'COMPACT']]),
      [],
      `${locale} should accept the fixed name`
    );
  }
});

test('the fixed-name rule keys on the full path, not on any badge', () => {
  // A different badge elsewhere is free to be translated.
  assert.deepEqual(typography('es', [['viewer.badge', 'VISOR']]), []);
  assert.deepEqual(typography('es', [['settings.badge', 'Compacta']]), []);
});

// Per-language tables. CyberPaste shipped one in its suite list and read it with
// a language index, so the four other languages got undefined. No key is
// involved, which is why no other check sees it. The rule counts languages
// rather than matching a shape: a correct six-language table still writes
// `en, es` on one line.
const LOCALES = ['en', 'es', 'de', 'fr', 'it', 'pt'];
const table = (body) => `const TABLE = {
${body}
};
`;
const entry = (name, value) => `  ${name}: { ${value} },`;
const tableProblems = (code) => inlineLanguageMapProblems(code, LOCALES);
const SIX = "en: 'Clock', es: 'Reloj', de: 'Uhr', fr: 'Horloge', it: 'Orologio', pt: 'Relógio'";

test('a two-language entry is reported with the codes it lacks', () => {
  const found = tableProblems(table(entry('cyberpaste', "es: 'Pegar', en: 'Paste'")));
  assert.equal(found.length, 1);
  assert.equal(found[0].entry, 'cyberpaste');
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('a correct six-language table passes', () => {
  assert.deepEqual(tableProblems(table(entry('cyberpaste', SIX))), []);
});

test('a partial revert is reported even when a sibling entry is complete', () => {
  const source = `${table(entry('cyberpaste', SIX))}
${table(entry('cyberwall', "en: 'Wall', es: 'Muro'"))}`;
  const found = tableProblems(source);
  assert.equal(found.length, 1);
  assert.equal(found[0].entry, 'cyberwall');
});

test('a single shipped code on its own is reported too', () => {
  // Stricter than the pair match this replaced: `{ en: 'Clock' }` works in one
  // language out of six, which is the same defect as `{ es, en }`.
  const found = tableProblems(table(entry('label', "en: 'Clock'")));
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['es', 'de', 'fr', 'it', 'pt']);
});

test('a catalog lookup is not a per-language table', () => {
  // Moving the text into the catalog is the fix, so the check must accept it.
  assert.deepEqual(tableProblems(table(entry('x', 't.suite.apps[slug]'))), []);
});

test('a typed declaration is read through its annotation', () => {
  // `: Record<…>` between the name and the initializer is how emojiKeywords.ts
  // declares its table; missing it would hide every entry.
  const source = `const TABLE: Record<string, Record<Lang, string>> = {
  x: { en: 'A', es: 'B' },
};
`;
  const found = tableProblems(source);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].missing, ['de', 'fr', 'it', 'pt']);
});

test('an entry nested two levels deep is still found', () => {
  assert.deepEqual(tableProblems(`const TABLE = {
  x: { short: { ${SIX} } },
};
`), []);
  const partial = `const TABLE = {
  x: { short: { en: 'A', es: 'B' } },
};
`;
  assert.equal(tableProblems(partial).length, 1);
});
