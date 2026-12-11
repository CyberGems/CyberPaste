import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createElement } from 'react';

// Run the real Tooltip with controlled hooks, DOM events and timers. The
// observer and every hover/timer guard remain production code.
const hooks = [], effects = [], timers = new Map(), observers = [];
let hookIndex = 0, nextTimer = 0, childEnters = 0, childMoves = 0;
const events = new EventTarget();
const classes = new Set();
class Element {
  dataset = {};
  classList = { contains: name => classes.has(name) };
  closest() { return null; }
  hasAttribute() { return false; }
}
const body = new Element(), anchor = new Element();
globalThis.window = events;
globalThis.document = { body, readyState: 'complete', querySelector: () => null };
globalThis.HTMLElement = Element;
globalThis.MutationObserver = class {
  constructor(callback) { this.callback = callback; observers.push(this); }
  observe(target, options) { this.target = target; this.options = options; }
};
globalThis.__tooltipHooks = {
  useState(initial) {
    const index = hookIndex++;
    if (!(index in hooks)) hooks[index] = initial;
    return [hooks[index], value => { hooks[index] = value; }];
  },
  useRef(initial) {
    const index = hookIndex++;
    return hooks[index] ??= { current: initial };
  },
  useEffect(callback, deps) {
    const index = hookIndex++;
    const previous = effects[index];
    if (previous && deps?.every((value, i) => Object.is(value, previous.deps[i]))) return;
    previous?.cleanup?.();
    effects[index] = { deps, cleanup: callback() };
  },
};
globalThis.__tooltipHooks.useLayoutEffect = globalThis.__tooltipHooks.useEffect;
globalThis.__tooltipClock = {
  setTimeout(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
  clearTimeout(id) { timers.delete(id); },
};
let source = fs.readFileSync('frontend/src/components/Tooltip.tsx', 'utf8').replace(
  /^import \{ useState, useEffect, useLayoutEffect, useRef, cloneElement, isValidElement \} from 'react';/m,
  `import {cloneElement, isValidElement} from 'react';
   const {useState, useEffect, useLayoutEffect, useRef} = globalThis.__tooltipHooks;
   const {setTimeout, clearTimeout} = globalThis.__tooltipClock;`
);
let { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});
outputText = outputText.replace(/from ["']([^"']+)["']/g, (_, name) => `from ${JSON.stringify(import.meta.resolve(name))}`);
const { default: Tooltip, dismissAllTooltips } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const dragObserver = observers.find(observer => observer.target === body && observer.options.attributeFilter?.includes('class'));
assert.ok(dragObserver, 'Drag observation is shared and limited to body classes');
assert.equal(dragObserver.options.subtree, undefined, 'Moving between controls must not add subtree observers');
const child = createElement('button', { onMouseEnter: () => childEnters++, onMouseMove: () => childMoves++ });
const event = { target: anchor, currentTarget: anchor };
function render() {
  hookIndex = 0;
  return Tooltip({ label: 'Useful help', children: child, delay: 300 }).props.children[0];
}
function enter() { render().props.onMouseEnter(event); }
function move() { render().props.onMouseMove(event); }
function flush() { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } }
function notify() { dragObserver.callback([{ type: 'attributes', attributeName: 'class' }]); }

for (const dragClass of ['is-dragging', 'is-dragging-folder']) {
  dismissAllTooltips();
  enter(); flush();
  assert.equal(hooks[0], anchor, 'Hover opens help normally');
  classes.add(dragClass); notify();
  assert.equal(hooks[0], null, `${dragClass} closes visible help`);
  enter(); move(); flush();
  assert.equal(timers.size, 0, 'Hovering a folder or control during drag schedules no tooltip');
  assert.equal(hooks[0], null);
  classes.delete(dragClass); notify();
  assert.equal(timers.size, 0, 'Finishing a drag does not reopen help by itself');
  move(); flush();
  assert.equal(hooks[0], anchor, 'A fresh pointer move restores normal help');

  dismissAllTooltips(); enter();
  assert.equal(timers.size, 1);
  classes.add(dragClass); notify();
  assert.equal(timers.size, 0, 'Starting drag cancels a pending hover delay');
  flush(); assert.equal(hooks[0], null);
  classes.delete(dragClass); notify();

  enter();
  classes.add(dragClass); // Simulate a timer already queued before the observer runs.
  flush();
  assert.equal(hooks[0], null, 'The delayed callback independently refuses to open during drag');
  notify(); classes.delete(dragClass); notify();
}
assert.ok(childEnters >= 6 && childMoves >= 4, 'Tooltip suppression preserves child hover handlers');
for (const effect of effects) effect?.cleanup?.();
assert.equal(timers.size, 0);
console.log('Tooltip drag checks passed (clips, folders, visible tips, pending delays, timer races, recovery and child handlers)');
