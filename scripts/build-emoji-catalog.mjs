/**
 * Regenerates `frontend/src/data/emoji-catalog.json` from the Unicode source.
 *
 * Maintenance script, not part of the build: the catalog is committed so a
 * checkout builds without network access. Run it after updating the source.
 *
 * Usage (from the CyberPaste root):
 *   node scripts/build-emoji-catalog.mjs [path-to-CyberNotes]
 *
 * The source is CyberNotes' catalog, which ships the same Unicode 18.0 data in
 * the same license (Unicode-3.0) the suite already credits. This catalog keeps
 * the English and Spanish names; the de/fr/it/pt display names live in
 * `emoji-names.json`, keyed by character (`scripts/build-emoji-names.mjs`), so
 * regenerating this file never drops them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const notesRepo = process.argv[2] ?? path.resolve(root, '..', 'CyberNotes');

const TONE_RE = /[\u{1F3FB}-\u{1F3FF}]/u;
const TONE_NAME_RE = /(?:light|medium-light|medium|medium-dark|dark) skin tone/gi;

const catalog = JSON.parse(fs.readFileSync(path.join(notesRepo, 'src/data/emoji-catalog.json'), 'utf8'));
const components = JSON.parse(fs.readFileSync(path.join(notesRepo, 'src/data/emoji-components.json'), 'utf8'));
const all = [...catalog.entries, ...components.entries];

/** The name of the family a tone variant belongs to. */
function familyName(name) {
  return name
    .replace(TONE_NAME_RE, '')
    .replace(/:\s*,/g, ':')
    .replace(/[\s,]+$/, '')
    .replace(/:\s*$/, '')
    .trim();
}

const normalize = (value) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const byName = new Map(all.map((entry) => [entry[2], entry]));
const families = new Map();
for (const entry of all) {
  const key = TONE_RE.test(entry[0]) ? familyName(entry[2]) : entry[2];
  const family = byName.get(key) ?? entry;
  const bucket = families.get(family);
  if (bucket) bucket.push(entry);
  else families.set(family, [entry]);
}

const rows = [];
let folded = 0;
for (const [family, members] of families) {
  const [char, nameEs, name, group, search] = family;
  const tones = members.filter((member) => member !== family).map((member) => member[0]);
  rows.push({ char, name, nameEs, group, search, tones });
  folded += tones.length;
}

const output = {
  version: catalog.version,
  license: catalog.license,
  groups: catalog.groups,
  rows,
};

const target = path.join(root, 'frontend/src/data/emoji-catalog.json');
fs.writeFileSync(target, JSON.stringify(output));
console.log(`rows: ${rows.length} (${folded} tone variants folded)`);
console.log(`written: ${path.relative(root, target)} (${(fs.statSync(target).size / 1024).toFixed(0)} KB)`);
console.log(`test normalize sample: ${normalize('Corazón')}`);
