import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {renderToStaticMarkup} from 'react-dom/server';

const source = fs.readFileSync('frontend/src/components/Tooltip.tsx', 'utf8');
let {outputText} = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX},
});
outputText = outputText.replace(/from ["']([^"']+)["']/g, (_, name) => `from ${JSON.stringify(import.meta.resolve(name))}`);
const {formatTooltipLabel} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const badges = html => [...html.matchAll(/<kbd\b[^>]*>([\s\S]*?)<\/kbd>/g)].map(match => match[1].replace(/<[^>]*>/g,''));
// Locales may localize the modifier name (German uses Strg for Ctrl), so the
// expected prefix is read from the translation itself. The check is that the
// whole combination stays in one badge and the arrows become icon spans.
const KNOWN_MODIFIERS = ['Ctrl', 'Strg', 'Control'];
// Shipped codes come from the app registry, never from a copy in this script.
const LANGUAGE_CODES = JSON.parse(
  fs.readFileSync('frontend/src/i18n/languages.json', 'utf8')
).languages.map((language) => language.code);
for (const language of LANGUAGE_CODES) {
  const common = JSON.parse(fs.readFileSync(`frontend/src/i18n/locales/${language}.json`, 'utf8')).common;
  const ctrl = KNOWN_MODIFIERS.find(modifier => common.folderNavHintFull.includes(`${modifier}+`));
  assert.ok(ctrl, `Full folder hint in ${language} must name a modifier`);
  const full = renderToStaticMarkup(formatTooltipLabel(common.folderNavHintFull));
  const compact = renderToStaticMarkup(formatTooltipLabel(common.folderNavHintCompact));
  assert.deepEqual(badges(full), [`${ctrl}+←`,`${ctrl}+→`], `Full shortcuts in ${language}`);
  assert.deepEqual(badges(compact), ['←','→',`${ctrl}+←`,`${ctrl}+→`], `Compact shortcuts in ${language}`);
  assert.match(compact, /<\/kbd><span>\/<\/span><kbd/);
  assert.equal((compact.match(/class="tooltip-shortcut-arrow"/g) || []).length, 4);
}
for (const shortcut of ['Ctrl+Z','Ctrl+Shift+Z','F6','Alt+M','Ctrl+Enter']) {
  assert.deepEqual(badges(renderToStaticMarkup(formatTooltipLabel(`Action (${shortcut})`))), [shortcut]);
}
assert.equal(formatTooltipLabel('Plain text'), 'Plain text');
console.log('Tooltip shortcut checks passed (six languages, separate arrow badges and standard shortcuts)');
