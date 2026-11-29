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

const root = path.join(__dirname, '..');
const srcDir = path.join(root, 'frontend', 'src');
const localesDir = path.join(root, 'frontend', 'src', 'i18n', 'locales');
const LOCALES = ['de', 'en', 'es', 'fr', 'it', 'pt'];

const STATIC_KEY_RE = /\bt\(\s*['"]([a-zA-Z][a-zA-Z0-9_.-]*)['"]\s*[,)]/g;
const INDEX_ENTRY_RE = /(?:labelKey|descKey|sectionKey):\s*'([^']+)'/g;
const INDEX_EXTRA_RE = /extraKeys:\s*\[([^\]]*)\]/g;
const TAB_LABEL_RE = /(?:general|clipboard|notifications|compact|full|security|folders|ai|maintenance|achievements):\s*'([^']+)'/g;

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

const PLACEHOLDER_RE = /\{\{?\s*([a-zA-Z0-9_.]+)\s*\}?\}/g;

function placeholders(value) {
  return [...String(value).matchAll(PLACEHOLDER_RE)]
    .map((match) => match[1])
    .sort()
    .join(',');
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
  const referenceFile = path.join(localesDir, 'en.json');
  let reference;
  try {
    reference = flattenValues(JSON.parse(fs.readFileSync(referenceFile, 'utf8')));
  } catch (error) {
    console.error(`i18n:check: cannot parse en.json: ${error.message}`);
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

    const missing = [...used].filter((key) => !available.has(key)).sort();
    if (missing.length > 0) {
      console.error(`i18n:check: ${missing.length} key(s) missing in ${locale}.json:`);
      for (const key of missing) {
        console.error(`  - ${key}`);
      }
      failed = true;
    } else {
      console.log(`i18n:check: ${locale}.json covers all ${used.size} referenced keys`);
    }

    // Keys that no longer exist in en.json are dead weight: they either hide a
    // renamed feature or keep translating something users never see.
    const orphaned = [...available].filter((key) => !reference.has(key)).sort();
    if (orphaned.length > 0) {
      console.error(`i18n:check: ${orphaned.length} orphaned key(s) in ${locale}.json (not in en.json):`);
      for (const key of orphaned) {
        console.error(`  - ${key}`);
      }
      failed = true;
    }

    // A translation that drops or renames an interpolation token renders a
    // literal {{placeholder}} or loses the value entirely.
    const brokenPlaceholders = [...values.keys()]
      .filter((key) => reference.has(key) && placeholders(reference.get(key)) !== placeholders(values.get(key)))
      .sort();
    if (brokenPlaceholders.length > 0) {
      console.error(`i18n:check: ${brokenPlaceholders.length} placeholder mismatch(es) in ${locale}.json:`);
      for (const key of brokenPlaceholders) {
        console.error(
          `  - ${key}: en has [${placeholders(reference.get(key))}], ${locale} has [${placeholders(values.get(key))}]`
        );
      }
      failed = true;
    }
  }
  if (failed) {
    process.exitCode = 1;
  }
}

main();
