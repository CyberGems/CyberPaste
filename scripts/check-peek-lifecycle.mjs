import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Execute the real hook with deterministic React effect phases and native events.
const slots = [];
let cursor = 0;
const layout = [], passive = [];
const listeners = new Map();
const visibility = new Set();
const same = (a, b) => a?.length === b.length && a.every((value, i) => Object.is(value, b[i]));
const memo = (factory, deps) => {
  const index = cursor++;
  if (!slots[index] || !same(slots[index].deps, deps)) slots[index] = { deps, value: factory() };
  return slots[index].value;
};
const effect = (queue) => (run, deps) => {
  const index = cursor++;
  if (!slots[index] || !same(slots[index].deps, deps)) queue.push(() => {
    slots[index]?.cleanup?.();
    slots[index] = { deps, cleanup: run() };
  });
};
const react = {
  useRef: value => memo(() => ({ current: value }), []),
  useCallback: (callback, deps) => memo(() => callback, deps),
  useLayoutEffect: effect(layout),
  useEffect: effect(passive),
};
const compile = path => ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
function moduleAt(path, require = () => ({})) {
  const exports = {};
  vm.runInNewContext(compile(path), { exports, require, window: {
    addEventListener: (event, handler) => listeners.set(event, handler),
    removeEventListener: (event, handler) => { if (listeners.get(event) === handler) listeners.delete(event); },
  } });
  return exports;
}
const { usePeekPointerArm } = moduleAt('frontend/src/hooks/usePeekPointerArm.ts', name => {
  if (name === 'react') return react;
  if (name === '@tauri-apps/api/event') return { listen: async (event, handler) => {
    assert.equal(event, 'window-visibility');
    visibility.add(handler);
    return () => visibility.delete(handler);
  } };
  throw new Error('Unexpected dependency: ' + name);
});
const { createPeekContentLoader } = moduleAt('frontend/src/utils/peekContent.ts');
let resolveRead, pendingTimer, shown = null, closes = 0;
const loader = createPeekContentLoader(() => new Promise(resolve => { resolveRead = resolve; }));
const cancel = () => { loader.cancel(); pendingTimer = null; };
const close = () => { cancel(); shown = null; closes++; };
const render = context => {
  cursor = 0;
  const result = usePeekPointerArm(close, cancel, context);
  while (layout.length) layout.shift()();
  while (passive.length) passive.shift()();
  return result;
};
const move = (x, y) => listeners.get('mousemove')({ screenX: x, screenY: y });
const arm = hook => { hook.notePointer(10, 10); move(30, 10); assert.equal(hook.armedRef.current, true); };
const item = { id: 'previous', clip_type: 'text', content: '', preview: 'short', content_length: 1000 };
async function delayedPeek() {
  const full = await loader.load(item);
  if (full) shown = full;
}
let hook = render('initial');
assert.equal(hook.armedRef.current, false);
hook.notePointer(10, 10); move(14, 10);
assert.equal(hook.armedRef.current, false, 'Pointer jitter cannot open a peek');
arm(hook);
for (const context of ['folder', 'search', 'clear-search', 'type-filter', 'source-filter', 'mode-transition']) {
  shown = { id: 'previous', clip_type: 'image' };
  pendingTimer = () => { shown = item; };
  const read = delayedPeek();
  hook = render(context);
  assert.equal(shown, null, context + ': closes the visible peek before paint');
  assert.equal(pendingTimer, null, context + ': cancels a hover timer');
  assert.equal(hook.armedRef.current, false, context + ': requires a fresh pointer move');
  resolveRead({ ...item, content: 'late complete text' });
  await read;
  assert.equal(shown, null, context + ': a late read cannot reopen the previous clip');
  hook.notePointer(10, 10); move(14, 10);
  assert.equal(hook.armedRef.current, false);
  arm(hook);
  shown = item;
  const before = closes;
  render(context);
  assert.equal(shown, item, 'Unrelated clip/metadata refreshes do not interrupt reading');
  assert.equal(closes, before);
}
for (const handler of visibility) handler({ payload: false });
assert.equal(shown, null, 'Hiding the window closes the peek');
assert.equal(hook.armedRef.current, false);
arm(hook);
pendingTimer = () => { shown = item; };
const read = delayedPeek();
for (const slot of slots) slot?.cleanup?.();
await Promise.resolve();
assert.equal(pendingTimer, null, 'Unmount cancels timers before the next view mounts');
resolveRead({ ...item, content: 'late unmounted read' });
await read;
assert.equal(shown, null, 'Unmount invalidates a pending content read');
assert.equal(listeners.size, 0);
assert.equal(visibility.size, 0, 'Unmount removes native visibility listeners');
console.log('Peek lifecycle checks passed (navigation, search, filters, mode changes, late reads, timers, arming and unmount)');
