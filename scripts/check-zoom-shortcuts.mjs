import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

let handler;
class Element {
  closest() { return null; }
}
class Input extends Element {}
class Textarea extends Element {}
globalThis.HTMLElement = Element;
globalThis.HTMLInputElement = Input;
globalThis.HTMLTextAreaElement = Textarea;
globalThis.document = {
  body: {classList: {contains: () => false}},
  addEventListener: (_name, callback) => { handler = callback; },
  removeEventListener() {},
};
globalThis.window = {getSelection: () => null};
const source = fs.readFileSync('frontend/src/hooks/useKeyboard.ts', 'utf8')
  .replace(/^import .*;\r?\n/gm, '');
const {outputText} = ts.transpileModule(`
  const useEffect = callback => callback();
  const useRef = current => ({current});
  const lockListHover = () => {};
  ${source}
`, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020}});
const {useKeyboard} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const directions = [];
let navigations = 0;
useKeyboard({onZoom: direction => directions.push(direction), onNavigatePrev: () => navigations++, onNavigateNext: () => navigations++});
const event = (key, target = new Element(), modifiers = {}) => ({
  key, code: key, target, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false,
  preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...modifiers,
});
for (const key of ['ArrowUp', 'ArrowDown']) {
  const e = event(key); handler(e);
  assert.ok(e.prevented && e.stopped, 'Zoom consumes the shortcut before clip navigation');
}
assert.deepEqual(directions, [1, -1]);
assert.equal(navigations, 0);
for (const target of [new Input(), new Textarea(), Object.assign(new Element(), {isContentEditable: true})]) {
  handler(event('ArrowUp', target));
}
assert.deepEqual(directions, [1, -1], 'Editable fields preserve Ctrl+Up/Down');
for (const target of [Object.assign(new Element(), {closest: selector => selector.includes('menu') ? {} : null}), Object.assign(new Element(), {closest: selector => selector.includes('dialog') ? {} : null})]) handler(event('ArrowUp', target));
assert.deepEqual(directions, [1, -1], 'Menus and dialogs do not zoom the background grid');
navigations = 0;
handler(event('ArrowUp', new Element(), {ctrlKey: false}));
assert.equal(navigations, 1, 'Plain Up retains clip navigation');
useKeyboard({onNavigatePrev: () => navigations++});
handler(event('ArrowUp'));
assert.deepEqual(directions, [1, -1], 'Views without a zoom action never zoom');
console.log('Zoom keyboard checks passed (direction, event ownership, editing, menus, dialogs and view scope)');
