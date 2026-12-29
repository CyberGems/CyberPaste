#!/usr/bin/env node
/**
 * i18n guard: fails when a translation key referenced by the frontend is
 * missing from any shipped locale.
 *
 * Covered sources:
 *  - Every static `t('key')` / `t("key")` call in frontend/src.
 *  - Every labelKey/descKey/sectionKey/extraKeys entry in
 *    settingsSearchIndex.ts (the Settings search index resolves labels
 *    through i18n without going through t()).
 *  - The sidebar tab labels map (SETTINGS_TAB_LABEL_KEYS values).
 *
 * Dynamic keys built at runtime (achievement ids, clip types, theme names)
 * are not enumerable here; they are validated manually.
 *
 * All six shipped locales are kept at full coverage, and the check also
 * fails on orphaned keys (present in a locale but no longer in en.json),
 * so a removed feature cannot leave dead strings behind.
 * The script only reads files; run it with `npm run i18n:check`.
 */

const fs = require('fs');
const path = require('path');
const { findUnreachableKeys, readAllowList } = require('./lib/key-reachability.cjs');

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'frontend', 'src');
const localesDir = path.join(root, 'frontend', 'src', 'i18n', 'locales');
// The shipped codes come from the app's own registry, so this guard and the
// runtime cannot disagree about which languages exist.
const REGISTRY = JSON.parse(fs.readFileSync(path.join(srcDir, 'i18n', 'languages.json'), 'utf8'));
const LOCALES = REGISTRY.languages.map((language) => language.code);
const DEFAULT_LOCALE = REGISTRY.defaultLanguage;

const STATIC_KEY_RE = /\bt\(\s*['"]([a-zA-Z][a-zA-Z0-9_.-]*)['"]\s*[,)]/g;
const INDEX_ENTRY_RE = /(?:labelKey|descKey|sectionKey):\s*'([^']+)'/g;
const INDEX_EXTRA_RE = /extraKeys:\s*\[([^\]]*)\]/g;
const TAB_LABEL_RE =
  /(?:general|clipboard|notifications|compact|full|security|folders|ai|maintenance|achievements):\s*'([^']+)'/g;

/**
 * Per-category failure counts. Each check records what it found, so the run
 * ends with one summary instead of a dozen scattered messages. The exit code
 * is still driven by the checks themselves, never by this table.
 *
 * Shared contract with CyberSnap's scripts/Test-Localization.ps1, which prints
 * the same block: "Localization: N problem(s) found:" followed by
 * "  <category padded to 32> N", most frequent first. Keep both identical in
 * shape when editing either one.
 */
const failures = new Map();

function recordFailure(category, count = 1) {
  if (count <= 0) return;
  failures.set(category, (failures.get(category) ?? 0) + count);
}

function printFailureSummary() {
  if (failures.size === 0) return;
  const total = [...failures.values()].reduce((sum, count) => sum + count, 0);
  console.error(`\nLocalization: ${total} problem(s) found:`);
  for (const [category, count] of [...failures.entries()].sort((a, b) => b[1] - a[1])) {
    console.error(`  ${category.padEnd(32)} ${count}`);
  }
}

function flatten(value, prefix = '', acc = new Set()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') {
      flatten(child, `${prefix}${key}.`, acc);
    } else {
      acc.add(`${prefix}${key}`);
    }
  }
  return acc;
}

function flattenValues(value, prefix = '', acc = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    if (child && typeof child === 'object') {
      flattenValues(child, `${prefix}${key}.`, acc);
    } else {
      acc.set(`${prefix}${key}`, String(child));
    }
  }
  return acc;
}

const PLACEHOLDER_RE = /\{\{?\s*([a-zA-Z0-9_.]+)(?:\s*,[^{}]*)?\s*\}?\}/g;

function placeholders(value) {
  return [...String(value).matchAll(PLACEHOLDER_RE)]
    .map((match) => match[1])
    .sort()
    .join(',');
}

/**
 * Interpolation tokens written with a single pair of braces, like `{name}`.
 *
 * i18next only interpolates `{{name}}`; a single-brace token is rendered on
 * screen as literal text. `placeholders()` accepts both forms on purpose so it
 * can compare catalogs, which let a single-brace slip shared by all six
 * locales pass the guard and ship as "{hotkey}" in the shortcuts sheet footer.
 */
function singleBraceTokens(value) {
  return [
    ...new Set(
      [
        ...String(value).matchAll(
          /(?<!\{)\{\s*([a-zA-Z_][a-zA-Z0-9_.]*)(?:\s*,[^{}]*)?\s*\}(?!\})/g
        ),
      ].map((match) => match[1])
    ),
  ].sort();
}

// CLDR plural categories. i18next splits a counted string into `<key>_<category>`
// files, and the number of categories is a property of the target language, not
// of English: German needs one/other, Russian needs one/few/many/other, Arabic
// needs all six. A locale may therefore ship plural forms that en.json does not
// have, and those must not be reported as orphaned strings.
const PLURAL_SUFFIX_RE = /^(.*)_(zero|one|two|few|many|other)$/;

/** Base key of a plural form, or null when the key is not a plural form. */
function pluralBase(key) {
  const match = PLURAL_SUFFIX_RE.exec(key);
  return match ? match[1] : null;
}

/**
 * True when `key` is a plural form whose base family exists in the reference,
 * so the extra category is legitimate target-language grammar rather than a
 * leftover from a renamed or removed feature.
 */
function isExtraPluralForm(key, reference) {
  const base = pluralBase(key);
  if (base === null) return false;
  return [...reference.keys()].some((referenceKey) => pluralBase(referenceKey) === base);
}

/**
 * True when the catalog ships `key` as a plural family instead of a flat key.
 *
 * i18next resolves `t('folders.itemCount', { count })` to `folders.itemCount_one`
 * or `_other`, so a catalog that has the family and not the bare key is complete.
 * The source keeps calling the base name because that is how i18next is asked
 * for the counted form.
 */
function hasPluralFamily(key, available) {
  for (const category of ['zero', 'one', 'two', 'few', 'many', 'other']) {
    if (available.has(`${key}_${category}`)) return true;
  }
  return false;
}

/**
 * Reference value for the same placeholder comparison.
 *
 * The matching category wins, because `_one` and `_other` can legitimately carry
 * different placeholders ("1 selected" vs "{{count}} selected"). Falling back to
 * `_other` keeps the comparison meaningful when English lacks the exact form.
 */
function pluralReference(reference, base, category) {
  const sameFamily = [...reference.entries()].filter(([key]) => pluralBase(key) === base);
  if (sameFamily.length === 0) return undefined;
  const exact = sameFamily.find(([key]) => key.endsWith(`_${category}`));
  if (exact) return exact[1];
  const other = sameFamily.find(([key]) => key.endsWith('_other'));
  if (other) return other[1];
  return sameFamily[0][1];
}

/**
 * Typographic defects the automatic translation passes left behind. They pass
 * every key and placeholder check and only show up when the interface is read
 * in the app, so each one is spelled out as a rule scoped to its language.
 *
 * Italian: a space after an elision ("un' istanza", "l' elenco"), or an ASCII
 * "e'" standing in for "è". Ported from CyberFiles' guard.
 */
const TYPOGRAPHY_RULES = [
  {
    codes: ['it'],
    rule: 'space after an apostrophe',
    // Only elided particles take an apostrophe directly before a word. The
    // list is explicit because a bare match also hits the apocope "un po' e",
    // which is correct Italian.
    re: /\b(?:l|un|una|uno|all|dall|nell|sull|coll|dell|quest|quell|anch|dov|com|n|m|t|s|c|v|gl)' [A-Za-zÀ-ÿ]/i,
    hint: "Italian elides without a space: un'istanza, All'avvio.",
  },
  {
    codes: ['it'],
    rule: 'ASCII "e\'" for "è"',
    re: /\b[EAea]'(?=\s|$|[.,;:!?])/,
    hint: 'Write è (or the correct accented vowel), not an apostrophe.',
  },
];

/** The sort menu's two labels, identical in every shipped language. */
const SORT_LABELS = { quickAccessSortName: 'A–Z', quickAccessSortNameDescending: 'Z–A' };

/**
 * Fixed words that name a product surface, identical in every shipped language.
 * Translating one turns a mode name into prose: the title-bar badge read
 * "Compacta" in Spanish after a guard-driven sweep localized it, which broke
 * the product's own naming. Describing the window in prose is still localized;
 * the name itself is not. The key is the full flattened path, so a different
 * `badge` elsewhere is unaffected.
 */
const FIXED_LABELS = { 'compact.badge': 'COMPACT' };

/** Every typographic defect in one catalog, as {key, rule, hint, value}. */
function typographyProblems(locale, values) {
  const problems = [];
  // `values` is the flattened [key, value] map main() already built, so a
  // nested catalog and a flat one reach this the same way.
  for (const [key, value] of values) {
    if (typeof value !== 'string') continue;
    for (const rule of TYPOGRAPHY_RULES) {
      if (!rule.codes.includes(locale)) continue;
      if (rule.re.test(value)) {
        problems.push({ key, rule: rule.rule, hint: rule.hint, value });
      }
    }
    const leaf = key.split('.').pop();
    if (leaf in SORT_LABELS && value !== SORT_LABELS[leaf]) {
      // The separator is an en dash, not a hyphen: `A-Z` reads as a range of
      // three characters next to the app's typography, so it is reported
      // separately instead of as a garbage label.
      const ascii = /^[A-Za-z]-[A-Za-z]$/.test(value);
      problems.push({
        key,
        rule: ascii ? 'ASCII hyphen in a sort label' : 'corrupted sort label',
        hint: ascii
          ? `Use an en dash: ${SORT_LABELS[leaf]}, not ${value}.`
          : `The sort buttons read ${SORT_LABELS[leaf]} in every language.`,
        value,
      });
    }
    if (key in FIXED_LABELS && value !== FIXED_LABELS[key]) {
      problems.push({
        key,
        rule: 'translated product name',
        hint: `The mode name reads ${FIXED_LABELS[key]} in every language; describe the window in prose instead.`,
        value,
      });
    }
  }
  return problems;
}

function* sourceFiles(dir, extensions) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* sourceFiles(full, extensions);
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      yield full;
    }
  }
}

function collectUsedKeys() {
  const used = new Set();
  for (const file of sourceFiles(srcDir, ['.ts', '.tsx'])) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(STATIC_KEY_RE)) {
      used.add(match[1]);
    }
    if (file.endsWith('settingsSearchIndex.ts')) {
      for (const match of source.matchAll(INDEX_ENTRY_RE)) {
        used.add(match[1]);
      }
      for (const match of source.matchAll(INDEX_EXTRA_RE)) {
        for (const extra of match[1].matchAll(/'([^']+)'/g)) {
          used.add(extra[1]);
        }
      }
      for (const match of source.matchAll(TAB_LABEL_RE)) {
        used.add(match[1]);
      }
    }
  }
  return used;
}

function main() {
  const used = collectUsedKeys();
  // A scan that finds no key at all means the source tree moved or the call
  // pattern changed, not that every locale is complete: each of the six files
  // would report "covers all 0 referenced keys" and the run would exit 0,
  // hiding the fact that nothing was checked. Fail loudly instead.
  if (used.size === 0) {
    console.error(
      `i18n:check: no t() key was found under ${path.relative(root, srcDir)}. ` +
        'The renderer moved or the call pattern changed, so the guard checked nothing.'
    );
    process.exitCode = 1;
    return;
  }
  const referenceFile = path.join(localesDir, `${DEFAULT_LOCALE}.json`);
  let reference;
  try {
    reference = flattenValues(JSON.parse(fs.readFileSync(referenceFile, 'utf8')));
  } catch (error) {
    console.error(`i18n:check: cannot parse ${DEFAULT_LOCALE}.json: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  let failed = false;
  for (const locale of LOCALES) {
    const file = path.join(localesDir, `${locale}.json`);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      console.error(`i18n:check: cannot parse ${locale}.json: ${error.message}`);
      failed = true;
      continue;
    }
    const available = flatten(parsed);
    const values = flattenValues(parsed);

    // A counted string resolves through its plural family: i18next picks
    // `<key>_one`, `<key>_other` and so on. The source still calls it as
    // `t('folders.itemCount', { count })`, so requiring the unsuffixed key
    // would fail every catalog that replaced it with a family.
    const missing = [...used]
      .filter((key) => !available.has(key) && !hasPluralFamily(key, available))
      .sort();
    if (missing.length > 0) {
      console.error(`i18n:check: ${missing.length} key(s) missing in ${locale}.json:`);
      for (const key of missing) {
        console.error(`  - ${key}`);
      }
      recordFailure('Missing keys', missing.length);
      failed = true;
    } else {
      console.log(`i18n:check: ${locale}.json covers all ${used.size} referenced keys`);
    }

    // Keys that no longer exist in en.json are dead weight: they either hide a
    // renamed feature or keep translating something users never see. Extra
    // plural forms of a family that still exists are the exception, since the
    // target language may need categories English does not use.
    const orphaned = [...available]
      .filter((key) => !reference.has(key) && !isExtraPluralForm(key, reference))
      .sort();
    if (orphaned.length > 0) {
      console.error(
        `i18n:check: ${orphaned.length} orphaned key(s) in ${locale}.json (not in en.json):`
      );
      for (const key of orphaned) {
        console.error(`  - ${key}`);
      }
      recordFailure('Orphaned keys', orphaned.length);
      failed = true;
    }

    // A translation that drops or renames an interpolation token renders a
    // literal {{placeholder}} or loses the value entirely. Extra plural forms
    // are compared against a sibling of their own family.
    const brokenPlaceholders = [...values.keys()]
      .map((key) => {
        if (reference.has(key)) {
          return { key, expected: reference.get(key) };
        }
        const base = pluralBase(key);
        if (base !== null) {
          const category = key.slice(base.length + 1);
          const sibling = pluralReference(reference, base, category);
          if (sibling !== undefined) return { key, expected: sibling };
        }
        return null;
      })
      .filter((entry) => entry !== null)
      .filter((entry) => placeholders(entry.expected) !== placeholders(values.get(entry.key)))
      .map((entry) => ({
        key: entry.key,
        expected: placeholders(entry.expected),
        actual: placeholders(values.get(entry.key)),
      }))
      .sort((a, b) => a.key.localeCompare(b.key));
    if (brokenPlaceholders.length > 0) {
      console.error(
        `i18n:check: ${brokenPlaceholders.length} placeholder mismatch(es) in ${locale}.json:`
      );
      for (const entry of brokenPlaceholders) {
        console.error(
          `  - ${entry.key}: en has [${entry.expected}], ${locale} has [${entry.actual}]`
        );
      }
      recordFailure('Placeholder mismatches', brokenPlaceholders.length);
      failed = true;
    }

    const singleBrace = [...values.entries()]
      .map(([key, value]) => ({ key, tokens: singleBraceTokens(value) }))
      .filter((entry) => entry.tokens.length > 0)
      .sort((a, b) => a.key.localeCompare(b.key));
    if (singleBrace.length > 0) {
      console.error(
        `i18n:check: ${singleBrace.length} single-brace placeholder(s) in ${locale}.json (i18next needs {{double}} braces):`
      );
      for (const entry of singleBrace) {
        const tokens = entry.tokens
          .map((token) => `{${token}} -> {{${token}}}`)
          .join(', ');
        console.error(`  - ${entry.key}: ${tokens}`);
      }
      recordFailure('Single-brace placeholders', singleBrace.length);
      failed = true;
    }

    const typographic = typographyProblems(locale, values);
    if (typographic.length > 0) {
      console.error(`i18n:check: ${typographic.length} typographic defect(s) in ${locale}.json:`);
      for (const { key, rule, hint, value } of typographic) {
        console.error(`  - ${key} [${rule}] ${JSON.stringify(value)}`);
        console.error(`      ${hint}`);
      }
      recordFailure('Typography', typographic.length);
      failed = true;
    }
  }
  if (failed) {
    process.exitCode = 1;
  }
  checkInstallerLanguages();
  checkErrorCodes();
  checkEmojiKeywords();
  checkEmojiNames();
  checkPluralCategories();
  checkInlineUiText();
  checkInlineJsxText();
  checkUnusedKeys();
  checkInlineLanguageMaps();
  printFailureSummary();
}

/**
 * A per-language table that misses a language the app ships.
 *
 * Two apps in the suite shipped one, and both read it with a language index:
 * the other four shipped languages got undefined and rendered nothing. No
 * catalog key is involved, so no other check can see it.
 *
 * The rule counts languages, it does not match a shape. A correct six-language
 * table still writes `en: '…', es: '…'` on one line, so a pair match would fail
 * the fix along with the bug. Each entry is checked on its own: reading the
 * codes for a whole block passes as soon as one entry names them all, which is
 * how a partial revert slips through.
 *
 * `emojiKeywords.ts` lists de/fr/it/pt and the search reads them together with
 * the English row it already carries, so the four are deliberate rather than a
 * missing pair. That is a data table, so it goes in the skip map with the reason
 * here instead of being reported 238 times.
 */
const INLINE_LANGUAGE_MAP_SKIP = new Map([
  [
    'frontend/src/data/emojiKeywords.ts',
    'Emoji search terms for the non-English catalogs; English rows are already searched.',
  ],
]);
// A typed table writes `: Record<…>` between the name and the initializer, so
// the annotation is skipped instead of requiring a bare `NAME = {`.
const DESC_BLOCK_RE = /\bconst\s+([A-Z_]+)\s*(?::\s*[^=\n]+)?=\s*\{/g;
const ENTRY_HEAD_RE = /([A-Za-z][\w]*)\s*:\s*\{/g;
const LANGUAGE_KEY_RE = /(?:^|[\s{,])([a-z]{2})\s*:\s*['"`]/g;

/** Index of the `}` that closes the `{` at `open`, or -1 when unbalanced. */
function closingBrace(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function inlineLanguageMapProblems(source, locales = LOCALES) {
  const problems = [];
  const shipped = new Set(locales);
  for (const block of source.matchAll(DESC_BLOCK_RE)) {
    const [, name] = block;
    const open = block.index + block[0].length - 1;
    const close = closingBrace(source, open);
    if (close === -1) continue;
    const body = source.slice(open + 1, close);
    for (const entry of body.matchAll(ENTRY_HEAD_RE)) {
      const entryOpen = entry.index + entry[0].length - 1;
      const entryClose = closingBrace(body, entryOpen);
      const entryBody =
        entryClose === -1 ? body.slice(entryOpen + 1) : body.slice(entryOpen + 1, entryClose);
      const present = new Set([...entryBody.matchAll(LANGUAGE_KEY_RE)].map((m) => m[1]));
      // A per-language entry names a shipped code anywhere inside it.
      if (![...present].some((code) => shipped.has(code))) continue;
      const missing = locales.filter((code) => !present.has(code));
      if (missing.length === 0) continue;
      const line = source.slice(0, open + 1 + entry.index).split('\n').length;
      // A nested entry repeats what its parent already carries; report the
      // outermost one only.
      if (problems.some((problem) => problem.line === line)) continue;
      problems.push({ name, entry: entry[1], missing, line });
    }
  }
  return problems;
}

function checkInlineLanguageMaps() {
  const files = [...sourceFiles(srcDir, ['.ts', '.tsx'])].filter(
    (file) => !/\.test\.tsx?$/.test(file)
  );
  const problems = [];
  for (const file of files) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (INLINE_LANGUAGE_MAP_SKIP.has(relative)) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const problem of inlineLanguageMapProblems(source)) {
      problems.push(
        `${relative}:${problem.line}  ${problem.name}.${problem.entry} lacks ${problem.missing.join(', ')}`
      );
    }
  }
  if (problems.length === 0) return;
  console.error(`i18n:check: ${problems.length} per-language table(s) miss a shipped language:`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error('  Add the missing languages, or move the text into every shipped catalog.');
  recordFailure('Inline language maps', problems.length);
  process.exitCode = 1;
}

/**
 * The renderer matches stable error tokens that Rust returns. They live in two
 * files, so a rename on one side would silently turn a handled error into a
 * generic toast: fail here instead.
 */
const ERROR_CODE_PAIRS = [
  [
    'frontend/src/utils/errors.ts',
    'DUPLICATE_CLIP_ERROR',
    'src-tauri/src/commands.rs',
    'DUPLICATE_CLIP_ERROR',
  ],
  [
    'frontend/src/utils/errors.ts',
    'EXPORT_CANCELLED_ERROR',
    'src-tauri/src/commands.rs',
    'EXPORT_CANCELLED_ERROR',
  ],
  [
    'frontend/src/utils/errors.ts',
    'IMPORT_CANCELLED_ERROR',
    'src-tauri/src/commands.rs',
    'IMPORT_CANCELLED_ERROR',
  ],
  [
    'frontend/src/utils/errors.ts',
    'BACKUP_IN_PROGRESS_ERROR',
    'src-tauri/src/backup.rs',
    'BACKUP_IN_PROGRESS_ERROR',
  ],
];

function checkErrorCodes() {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const valueOf = (source, name) => {
    // Accepts single or double quotes, TypeScript's `export const`, and Rust's
    // `pub const NAME: &str = "..."`.
    const pattern = new RegExp(
      '(?:export\\s+)?(?:pub\\s+)?const\\s+' + name + '\\s*(?::[^=]+)?=\\s*[\'"]([^\'"]+)[\'"]'
    );
    const match = source.match(pattern);
    return match ? match[1] : null;
  };
  let failed = false;
  for (const [uiFile, uiName, rustFile, rustName] of ERROR_CODE_PAIRS) {
    const ui = valueOf(read(uiFile), uiName);
    const rust = valueOf(read(rustFile), rustName);
    if (ui === null) {
      console.error(`i18n:check: ${uiName} is not defined in ${uiFile}`);
      recordFailure('Error code drift');
      failed = true;
    } else if (rust === null) {
      console.error(`i18n:check: ${rustName} is not defined in ${rustFile}`);
      recordFailure('Error code drift');
      failed = true;
    } else if (ui !== rust) {
      console.error(
        `i18n:check: error code drift for ${uiName}: ui has "${ui}", rust has "${rust}"`
      );
      recordFailure('Error code drift');
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
}

/**
 * The NSIS bundle loads one language table per configured entry, and
 * `onboarding.rs` reads the same registry. Keep `tauri.conf.json` aligned so a
 * language cannot reach the UI but be missing from the installer (or vice versa).
 */
function checkInstallerLanguages() {
  const confPath = path.join(root, 'src-tauri', 'tauri.conf.json');
  let nsis;
  let configured;
  try {
    nsis = JSON.parse(fs.readFileSync(confPath, 'utf8')).bundle.windows.nsis;
    configured = nsis.languages;
  } catch (error) {
    console.error(`i18n:check: cannot read NSIS languages: ${error.message}`);
    recordFailure('Installer language drift');
    process.exitCode = 1;
    return;
  }
  // The languages are compiled in either way, but without the selector the
  // wizard silently takes the Windows language and the user never gets to pick
  // one. The option defaults to false, so losing this line is silent.
  if (nsis.displayLanguageSelector !== true) {
    console.error(
      'i18n:check: tauri.conf.json does not set displayLanguageSelector: true, so the installer never offers the shipped languages'
    );
    recordFailure('Installer language drift');
    process.exitCode = 1;
  }
  const expected = REGISTRY.languages.map((language) => language.nsisLanguage);
  const missing = expected.filter((name) => !configured.includes(name));
  const extra = configured.filter((name) => !expected.includes(name));
  if (missing.length || extra.length) {
    if (missing.length) {
      console.error(
        `i18n:check: NSIS languages missing from tauri.conf.json: ${missing.join(', ')}`
      );
    }
    if (extra.length) {
      console.error(
        `i18n:check: NSIS languages in tauri.conf.json but not shipped: ${extra.join(', ')}`
      );
    }
    recordFailure('Installer language drift', missing.length + extra.length);
    process.exitCode = 1;
  }

  // Every LangString in the hook must be shown somewhere outside its own
  // definition lines. A string added and never used keeps six translations
  // alive for text no user reads, and a rename looks like a new string.
  const hookPath = path.join(root, 'src-tauri', 'installer.nsh');
  if (fs.existsSync(hookPath)) {
    const hook = fs.readFileSync(hookPath, 'utf8');
    const withoutDefinitions = hook
      .split('\n')
      .filter((line) => !/^\s*LangString\s/.test(line))
      .join('\n');
    const definitions = new Set(
      [...hook.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+\d+/gm)].map((match) => match[1])
    );
    const references = new Set(
      [...withoutDefinitions.matchAll(/\$\(([A-Za-z_][\w]*)\)/g)].map((match) => match[1])
    );
    for (const name of definitions) {
      if (references.has(name)) continue;
      console.error(`i18n:check: installer.nsh defines LangString ${name} but never shows it`);
      recordFailure('Installer strings');
      process.exitCode = 1;
    }

    // Every LangString must cover as many LCIDs as the installer offers
    // languages. A language a string lacks falls back to English in the wizard,
    // which looks like a translation gap rather than a missing line. Comparing
    // against the configured count works even when the hook has one string.
    const configuredCount = Array.isArray(configured) ? configured.length : 0;
    const lcidsByName = new Map();
    for (const match of hook.matchAll(/^\s*LangString\s+([A-Za-z_][\w]*)\s+(\d+)/gm)) {
      if (!lcidsByName.has(match[1])) lcidsByName.set(match[1], new Set());
      lcidsByName.get(match[1]).add(match[2]);
    }
    if (configuredCount > 0) {
      for (const [name, lcids] of lcidsByName) {
        if (lcids.size >= configuredCount) continue;
        console.error(
          `i18n:check: installer.nsh has ${name} for ${lcids.size} of ${configuredCount} installer languages, so the rest fall back to English`
        );
        recordFailure('Installer strings', configuredCount - lcids.size);
        process.exitCode = 1;
      }
    }
  }
}

/**
 * Emoji search widens `emojis.ts` keywords through `emojiKeywords.ts`. Both are
 * plain source files, so a stale translation would only surface as an emoji that
 * cannot be found in one language.
 *
 * Covered: a translation that names a keyword `emojis.ts` no longer has, and an
 * entry missing one of the four languages.
 *
 * NOT covered: a brand new English keyword with no translation. `keywords`
 * mixes English and Spanish with nothing marking which is which, so a missing
 * word is indistinguishable from an already-Spanish one. Adding a keyword means
 * adding its four spellings by hand; this script cannot tell you that you forgot.
 */
function checkEmojiKeywords() {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const kwSource = read('frontend/src/data/emojiKeywords.ts');

  // The keyword lists now live in the generated catalog, one `search` string per
  // row, instead of a hand-written array per emoji.
  const catalogPath = path.join(root, 'frontend/src/data/emoji-catalog.json');
  let catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  } catch (error) {
    console.error(`i18n:check: cannot read emoji-catalog.json: ${error.message}`);
    recordFailure('Emoji keywords');
    process.exitCode = 1;
    return;
  }
  const rows = Array.isArray(catalog.rows) ? catalog.rows : [];
  if (rows.length === 0) {
    console.error('i18n:check: no emoji rows found in emoji-catalog.json');
    recordFailure('Emoji keywords');
    process.exitCode = 1;
    return;
  }

  // `search` is the pre-normalized keyword bag the picker filters on.
  const allKeywords = new Set();
  for (const row of rows) {
    for (const word of String(row.search ?? '').split(/\s+/)) {
      if (word) allKeywords.add(word.toLowerCase());
    }
  }
  if (allKeywords.size === 0) {
    console.error('i18n:check: emoji-catalog.json carries no search keywords');
    recordFailure('Emoji keywords');
    process.exitCode = 1;
    return;
  }

  // Prettier writes `word: { ... }`; an older hand-written file may quote it.
  const ENTRY_RE = /^\s*["']?([A-Za-z][A-Za-z ]*)["']?:\s*\{([^}]*)\}/gm;
  const translated = new Set([...kwSource.matchAll(ENTRY_RE)].map((m) => m[1].toLowerCase()));
  if (translated.size === 0) {
    console.error('i18n:check: no entries found in emojiKeywords.ts');
    recordFailure('Emoji keywords');
    process.exitCode = 1;
    return;
  }

  let failed = false;
  const orphaned = [...translated].filter((word) => !allKeywords.has(word)).sort();
  if (orphaned.length) {
    console.error(
      `i18n:check: ${orphaned.length} emoji translation(s) name a keyword emojis.ts no longer has:`
    );
    for (const word of orphaned.slice(0, 20)) console.error(`  - ${word}`);
    recordFailure('Emoji keywords', orphaned.length);
    failed = true;
  }
  // Each entry must carry all four languages, or one language silently loses a word.
  for (const match of kwSource.matchAll(ENTRY_RE)) {
    const [, word, body] = match;
    for (const lang of ['de', 'fr', 'it', 'pt']) {
      if (!new RegExp(`\\b${lang}:\\s*['"][^'"]+['"]`).test(body)) {
        console.error(`i18n:check: emoji keyword "${word}" has no ${lang} spelling`);
        recordFailure('Emoji keywords');
        failed = true;
      }
    }
  }
  if (failed) process.exitCode = 1;
}

/**
 * Localized emoji display names (de/fr/it/pt) in `emoji-names.json`.
 *
 * The catalog carries English and Spanish names per row; the other four
 * shipped languages read theirs from the names file, keyed by character.
 * A row missing a spelling would silently show the English name, and a
 * stale key would name an emoji the catalog no longer ships.
 */
function checkEmojiNames() {
  const readJson = (file) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    } catch {
      return null;
    }
  };
  const catalog = readJson('frontend/src/data/emoji-catalog.json');
  const namesFile = readJson('frontend/src/data/emoji-names.json');
  if (!catalog || !namesFile) {
    console.error('i18n:check: cannot read emoji catalog or emoji-names.json');
    recordFailure('Emoji names');
    process.exitCode = 1;
    return;
  }
  const rows = Array.isArray(catalog.rows) ? catalog.rows : [];
  const chars = new Set(rows.map((row) => row.char));
  const nameByChar = new Map(rows.map((row) => [row.char, row.name]));
  let failed = false;
  for (const lang of ['de', 'fr', 'it', 'pt']) {
    const localized = namesFile.names?.[lang];
    if (!localized || typeof localized !== 'object') {
      console.error(`i18n:check: emoji-names.json has no "${lang}" name map`);
      recordFailure('Emoji names');
      failed = true;
      continue;
    }
    const missing = [...chars].filter((char) => !String(localized[char] ?? '').trim());
    if (missing.length) {
      console.error(`i18n:check: ${missing.length} emoji(s) have no ${lang} name:`);
      for (const char of missing.slice(0, 20)) console.error(`  - ${char} (${nameByChar.get(char) ?? '?'})`);
      recordFailure('Emoji names', missing.length);
      failed = true;
    }
    const orphaned = Object.keys(localized).filter((char) => !chars.has(char));
    if (orphaned.length) {
      console.error(
        `i18n:check: ${orphaned.length} ${lang} emoji name(s) name a character the catalog no longer has:`
      );
      for (const char of orphaned.slice(0, 20)) console.error(`  - ${char}`);
      recordFailure('Emoji names', orphaned.length);
      failed = true;
    }
  }
  if (failed) process.exitCode = 1;
}

/**
 * Plural families must cover every category `Intl.PluralRules` can select for
 * the language. i18next resolves `key_<category>` and falls back to the plain
 * key, so a missing category silently shows the wrong form: French, Italian,
 * Portuguese and Spanish select `many` at one million, and nothing shipped it
 * until this check found it.
 *
 * The categories come from the runtime instead of a hand-written table, so they
 * stay right if a language is added.
 */
function checkPluralCategories() {
  const pluralSuffix = /_(zero|one|two|few|many|other)$/;
  let failed = false;

  for (const locale of LOCALES) {
    const file = path.join(localesDir, `${locale}.json`);
    const values = flattenValues(JSON.parse(fs.readFileSync(file, 'utf8')));
    const keys = [...values.keys()];

    // Families that declare at least one plural form, e.g. `emoji.count`.
    const families = new Set(
      keys.filter((key) => pluralSuffix.test(key)).map((key) => key.replace(pluralSuffix, ''))
    );
    if (families.size === 0) continue;

    // Categories this language can actually select for small and large counts.
    const rules = new Intl.PluralRules(locale);
    const reachable = new Set();
    for (const sample of [0, 1, 2, 5, 1000000, 2000000]) {
      reachable.add(rules.select(sample));
    }

    for (const family of families) {
      const present = new Set(
        keys
          .filter((key) => key.startsWith(`${family}_`))
          .map((key) => key.slice(family.length + 1))
      );
      // `one` and `other` are mandatory in CLDR; anything else only if reachable.
      for (const category of reachable) {
        if (!present.has(category)) {
          console.error(
            `i18n:check: ${locale}.json: ${family}_${category} is missing (the language selects it)`
          );
          recordFailure('Plural categories');
          failed = true;
        }
      }
    }
  }

  if (checkUncountedFamilies()) failed = true;
  if (failed) process.exitCode = 1;
}

/**
 * A string that interpolates `{{count}}` is counted, so it needs a plural family:
 * i18next has no other way to choose between "1 item" and "2 items". Before this
 * check, a catalog could ship a single `{{count}} items` form and English would
 * read "1 items" with nothing failing.
 *
 * English is the reference: every counted key it declares must resolve to a
 * family, either `key_one`/`key_other` directly or, for a key the source still
 * calls by name, a family that replaces it.
 */
function checkUncountedFamilies() {
  const file = path.join(localesDir, `${DEFAULT_LOCALE}.json`);
  const values = flattenValues(JSON.parse(fs.readFileSync(file, 'utf8')));
  const keys = [...values.keys()];
  const counted = /\{\{\s*count(?:\s*,[^}]*)?\s*\}\}/;

  // Bases that already carry a family, so the base itself no longer needs one.
  // `pluralBase` returns group 1; replacing the match with '' would drop the key.
  const withFamily = new Set(keys.map((key) => pluralBase(key)).filter(Boolean));

  const uncounted = keys
    .filter((key) => !PLURAL_SUFFIX_RE.test(key))
    .filter((key) => counted.test(values.get(key)))
    .filter((key) => !withFamily.has(key))
    .sort();

  if (uncounted.length === 0) return false;

  console.error(
    `i18n:check: ${uncounted.length} counted string(s) in ${DEFAULT_LOCALE}.json have no plural family:`
  );
  for (const key of uncounted) {
    console.error(`  - ${key}: "${values.get(key)}"`);
  }
  console.error(
    `  Add ${DEFAULT_LOCALE} forms for every category each language selects, e.g. "${uncounted[0]}_one".`
  );
  recordFailure('Counted strings without a family', uncounted.length);
  return true;
}

/**
 * User-facing text written inline instead of through the catalog.
 *
 * The key checks below only see strings that already have a key, so an English
 * literal in JSX ships untranslated to all six languages and nothing noticed.
 * This follows CyberSnap's Test-HardcodedUiText idea: scan only the attributes
 * that render text to the user, and accept a value when it is an expression
 * (already localized) or an exact catalog value (a translation that exists but
 * was not wired up).
 *
 * Empty `alt=""` is deliberate decoration and is skipped.
 */
function checkInlineUiText() {
  const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];
  const attributePattern = new RegExp(`\\b(${ATTRIBUTES.join('|')})="([^"]*)"`, 'g');

  // Product and brand names are not translated on purpose.
  const BRAND_ONLY = /^(CyberPaste|CyberGems)( Logo)?$/;

  // Every string value in the reference catalog, to tell "key exists but not
  // wired" apart from "no key at all".
  const referenceValues = new Set(
    flattenValues(JSON.parse(fs.readFileSync(path.join(localesDir, `${DEFAULT_LOCALE}.json`), 'utf8'))).values()
  );

  const problems = [];
  let checked = 0;
  for (const file of sourceFiles(srcDir, ['.tsx'])) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(\/\/|\*)/.test(line)) continue;
      for (const match of line.matchAll(attributePattern)) {
        const [, attribute, value] = match;
        if (value === '') continue; // decorative alt=""
        checked++;
        // A jsx expression never reaches here: it uses braces, not quotes.
        if (!/[A-Za-zÀ-ÿ]/.test(value)) continue;
        if (BRAND_ONLY.test(value)) continue;
        const key = referenceValues.has(value)
          ? 'key exists but not wired'
          : 'no catalog key';
        problems.push(`${path.relative(root, file)}:${i + 1}  ${attribute}  ${key}  "${value}"`);
      }
    }
  }

  if (problems.length) {
    console.error(
      `i18n:check: ${problems.length} inline user-facing string(s) bypass the catalog (${checked} checked):`
    );
    for (const problem of problems.slice(0, 40)) console.error(`  - ${problem}`);
    recordFailure('Inline UI strings', problems.length);
    process.exitCode = 1;
  }
}

/**
 * Visible JSX text written straight into the markup.
 *
 * `checkInlineUiText` above only sees attributes. A node such as
 * `<span>Loading...</span>` never reaches the catalog either, and ships in one
 * language to all six. This is the gap CyberClock closed first; here it needs a
 * parser, because a regex over `.tsx` cannot tell a text node from a TypeScript
 * generic (`Promise<void>`) or a comparison (`count < 5`).
 *
 * Two kinds of literal are accepted:
 *  - brand names, shortcut chips and format tokens, listed below;
 *  - nothing else. A literal whose words happen to match a catalog value is
 *    still untranslated: `Loading...` in the markup stays English in all six
 *    however many catalogs define `common.loading`. The attribute scan makes
 *    the same distinction, so both report it as "key exists but not wired".
 */
const JSX_TEXT_SKIP = new Set([
  // Product and brand names are not translated on purpose.
  'Cyber', 'Paste', 'CyberPaste', 'CyberGems',
  // Physical keys and shortcut chips rendered as glyphs.
  'Esc', 'Ctrl+Z', 'Enter', 'Space',
  // Formats and units that carry no prose.
  'UTF-8', 'HEX', 'ID', 'KB', 'MB', 'GB', 'px',
  // Fixed dev-build technical token, identical in every language.
  'Dev',
  // Brand copyright line; the product name is not translated.
  '© 2026 CyberGems'
]);

/**
 * Text nodes of one JSX/TSX source that no test can render in six languages.
 *
 * Split out from `checkInlineJsxText` so the detection can be tested with a
 * small snippet instead of the whole tree. Returns one entry per offending
 * node (`line`, `text`, `reason`), plus `checked`, the number of text nodes
 * that carried real words. `reason` separates a literal that has a catalog key
 * from one that has none, the same distinction `checkInlineUiText` draws for
 * attributes.
 *
 * Throws when the snippet does not parse, so the caller can fail the run rather
 * than report a clean file that was never inspected.
 */
function scanJsxText(source, options = {}) {
  const ts = require('typescript');
  const skip = options.skip ?? JSX_TEXT_SKIP;
  const referenceValues = options.referenceValues ?? new Set();
  const sf = ts.createSourceFile('snippet.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if ((sf.parseDiagnostics ?? []).length > 0) {
    throw new Error(`cannot parse the JSX source: ${sf.parseDiagnostics[0].messageText}`);
  }

  const problems = [];
  let checked = 0;
  (function visit(node) {
    if (node.kind === ts.SyntaxKind.JsxText) {
      const text = node
        .getText(sf)
        .replace(/&[a-z0-9#]+;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text && /[A-Za-zÀ-ÿ]{3,}/.test(text)) {
        checked++;
        if (!skip.has(text)) {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          const reason = referenceValues.has(text) ? 'key exists but not wired' : 'no catalog key';
          problems.push({ line: line + 1, text, reason });
        }
      }
    }
    ts.forEachChild(node, visit);
  })(sf);
  return { problems, checked };
}

function checkInlineJsxText() {
  const referenceValues = new Set(
    flattenValues(JSON.parse(fs.readFileSync(path.join(localesDir, `${DEFAULT_LOCALE}.json`), 'utf8'))).values()
  );

  const files = [...sourceFiles(srcDir, ['.tsx'])];
  if (files.length === 0) {
    console.error(
      `i18n:check: no .tsx file found under ${path.relative(root, srcDir)}; the inline-text scan cannot be trusted.`
    );
    recordFailure('Inline markup text');
    process.exitCode = 1;
    return;
  }

  const problems = [];
  let checked = 0;
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    let result;
    try {
      result = scanJsxText(source, { referenceValues });
    } catch (error) {
      // A file the parser cannot read would silently contribute nothing.
      console.error(`i18n:check: ${path.relative(root, file)}: ${error.message}`);
      recordFailure('Unparseable TSX');
      process.exitCode = 1;
      continue;
    }
    checked += result.checked;
    for (const problem of result.problems) {
      problems.push(
        `${path.relative(root, file)}:${problem.line}  "${problem.text}" is written in the markup and has ${problem.reason}`
      );
    }
  }

  if (problems.length) {
    console.error(
      `i18n:check: ${problems.length} inline markup text(s) bypass the catalog (${checked} checked):`
    );
    for (const problem of problems.slice(0, 40)) console.error(`  - ${problem}`);
    recordFailure('Inline markup text', problems.length);
    process.exitCode = 1;
  }
}

/**
 * Reference keys for keys that are resolved through data rather than a literal.
 *
 * This one asks a question the other checks do not: can anything in the source
 * reach this catalog key at all?
 *
 * Why it exists: a label that loses its UI keeps its key, gets translated six
 * times, and nobody notices until someone greps for it. CyberViewer shipped a
 * snooze string whose only caller had been deleted, and the same drift is
 * possible here, where the catalog is the largest in the suite.
 *
 * The scan used to be a regex over the concatenated sources. That failed in two
 * ways. Backticks pair across file boundaries, so a template in one file could
 * be swallowed by one in another and never seen. And to compensate for the
 * constructions it could not follow, it accepted any key whose last segment
 * appeared as a runtime suffix, so `.title` kept every `*.title` key alive,
 * including two that no window read.
 *
 * `scripts/lib/key-reachability.cjs` parses each file and derives wildcard
 * patterns from the templates that really exist (`settings.achievement.${id}.title`).
 * A key now matches a construction, not a fragment.
 *
 * `scripts/unused-keys.json` holds an allow list for the odd key this still
 * cannot follow; every entry there needs a reason in the same file.
 */
function checkUnusedKeys() {
  const { allow, problems } = readAllowList(root);
  let failed = false;
  for (const problem of problems) {
    console.error(`i18n:check: ${problem}`);
    recordFailure('Unused keys');
    failed = true;
  }

  const reference = flattenValues(
    JSON.parse(fs.readFileSync(path.join(localesDir, `${DEFAULT_LOCALE}.json`), 'utf8'))
  );

  let result;
  try {
    result = findUnreachableKeys({
      dir: srcDir,
      catalog: reference,
      allow,
      ts: require('typescript')
    });
  } catch (error) {
    // The module throws when no source is found: a scan that reads nothing would
    // pass every comparison below and report a clean tree.
    console.error(`i18n:check: the unused-key scan cannot be trusted: ${error.message}`);
    recordFailure('Unused keys');
    process.exitCode = 1;
    return;
  }

  if (result.unreachable.length > 0) {
    console.error(`i18n:check: ${result.unreachable.length} catalog key(s) no source can reach:`);
    for (const key of result.unreachable) console.error(`  - ${key}`);
    console.error(
      '  Remove them from every locale, or list them in scripts/unused-keys.json with a reason.'
    );
    recordFailure('Unused keys', result.unreachable.length);
    failed = true;
  }
  if (failed) process.exitCode = 1;
}

// Run only as a CLI. Importing this file to test its helpers must not scan the
// tree, print anything or set an exit code.
module.exports = {
  typographyProblems,
  TYPOGRAPHY_RULES,
  SORT_LABELS,
  FIXED_LABELS,
  placeholders,
  singleBraceTokens,
  pluralBase,
  isExtraPluralForm,
  pluralReference,
  flatten,
  flattenValues,
  collectUsedKeys,
  scanJsxText,
  recordFailure,
  printFailureSummary,
  inlineLanguageMapProblems,
};

if (require.main === module) main();
