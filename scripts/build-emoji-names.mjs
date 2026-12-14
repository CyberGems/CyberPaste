/**
 * Regenerates `frontend/src/data/emoji-names.json` (de/fr/it/pt display names).
 *
 * Maintenance script, not part of the build: the names file is committed so a
 * checkout builds without network access. The source of truth is the CLDR
 * emoji annotations (`type="tts"` display names) for each language; the few
 * hundred glyphs CLDR has not translated yet (newer emoji, most flags, and
 * the ZWJ family variants) come from `scripts/emoji-name-overrides.json`,
 * keyed by character. Comparing characters ignores U+FE0F, because the
 * catalog and CLDR do not always spell the same emoji with a variation
 * selector. English and Spanish names stay in the catalog itself.
 *
 * Usage (from the CyberPaste root):
 *   node scripts/build-emoji-names.mjs [--dir <folder-with-de-xml-files>]
 *
 * Without `--dir` the four annotation files are fetched from unicode-org/cldr.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const LANGS = ['de', 'fr', 'it', 'pt'];
const SOURCE = 'https://raw.githubusercontent.com/unicode-org/cldr/main/common/annotations';

const args = process.argv.slice(2);
let localDir = null;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--dir' && args[i + 1]) localDir = args[++i];
  else throw new Error(`Unknown or incomplete argument: ${args[i]}`);
}

const stripVariationSelector = (value) => value.replace(/\uFE0F/g, '');

async function loadAnnotations(lang) {
  const xml = localDir
    ? fs.readFileSync(path.join(localDir, `${lang}.xml`), 'utf8')
    : await (await fetch(`${SOURCE}/${lang}.xml`)).text();
  const names = new Map();
  for (const match of xml.matchAll(/<annotation cp="([^"]*)" type="tts">([^<]*)<\/annotation>/g)) {
    names.set(stripVariationSelector(match[1]), match[2]);
  }
  return names;
}

const catalog = JSON.parse(
  fs.readFileSync(path.join(root, 'frontend/src/data/emoji-catalog.json'), 'utf8')
);
const overrides = JSON.parse(
  fs.readFileSync(path.join(here, 'emoji-name-overrides.json'), 'utf8')
);

const names = { de: {}, fr: {}, it: {}, pt: {} };
const missing = [];
let fromOverrides = 0;
for (const lang of LANGS) {
  const cldr = await loadAnnotations(lang);
  for (const row of catalog.rows) {
    const fromCldr = cldr.get(stripVariationSelector(row.char));
    const fromOverride = overrides[row.char]?.[lang] ?? overrides[stripVariationSelector(row.char)]?.[lang];
    const value = fromCldr ?? fromOverride;
    if (!value) {
      missing.push(`${lang}: ${row.char} (${row.name})`);
      continue;
    }
    if (!fromCldr) fromOverrides += 1;
    names[lang][row.char] = value;
  }
}

if (missing.length) {
  console.error(`No ${missing.length} localized name(s); add them to emoji-name-overrides.json:`);
  for (const line of missing.slice(0, 40)) console.error(`  - ${line}`);
  process.exit(1);
}

const output = {
  version: catalog.version,
  license: catalog.license,
  source: 'unicode-org/cldr common/annotations (tts), plus scripts/emoji-name-overrides.json',
  names,
};
const target = path.join(root, 'frontend/src/data/emoji-names.json');
fs.writeFileSync(target, JSON.stringify(output));
console.log(`rows: ${catalog.rows.length} x ${LANGS.length} languages (${fromOverrides} from overrides)`);
console.log(`written: ${path.relative(root, target)} (${(fs.statSync(target).size / 1024).toFixed(0)} KB)`);
