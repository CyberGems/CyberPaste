import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the shared menu's actual focus/input handlers without a browser or profile.
const source = fs.readFileSync('frontend/src/components/SearchHistoryMenu.tsx', 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
});
const effects = [], states = [], refs = [];
let stateIndex = 0, refIndex = 0;
const hooks = {
  useState(initial) {
    const index = stateIndex++;
    if (!(index in states)) states[index] = initial;
    return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
  },
  useRef(initial) {
    const index = refIndex++;
    return refs[index] ??= { current: initial };
  },
  useEffect: effect => effects.push(effect),
  useLayoutEffect() {},
  useCallback: fn => fn,
};
const exports = {};
vm.runInNewContext(outputText, {
  exports,
  require: name => name === 'react' ? hooks : name === 'react-i18next' ? { useTranslation: () => ({ t: key => key }) } : {},
  document: { activeElement: null },
});
const listeners = new Map();
const input = {
  value: '',
  addEventListener: (name, handler) => listeners.set(name, handler),
  removeEventListener: name => listeners.delete(name),
};
const props = { history: ['previous query'], focusRef: { current: input }, onSelect() {}, onClear() {} };
exports.SearchHistoryMenu(props);
const cleanup = effects[1]();
listeners.get('focus')();
assert.equal(states[0], true, 'An empty search offers history on focus');
input.value = 'active query';
listeners.get('input')();
assert.equal(states[0], false, 'Typing closes history');
for (let i = 0; i < 3; i++) {
  listeners.get('focus')();
  assert.equal(states[0], false, 'Returning from results must not reopen history for an active query');
}
stateIndex = refIndex = 0;
effects.length = 0;
exports.SearchHistoryMenu({ ...props, toggleToken: 1 });
effects[0]();
assert.equal(states[0], true, 'The explicit history shortcut still opens history during a query');
listeners.get('input')();
input.value = '';
listeners.get('input')();
assert.equal(states[0], false, 'Clearing text does not interrupt editing with history');
listeners.get('focus')();
assert.equal(states[0], true, 'A later focus on an empty search offers history again');
cleanup();
assert.equal(listeners.size, 0, 'Unmount removes input listeners');
console.log('Search history focus checks passed (empty search, typing, return from results, explicit shortcut and cleanup)');
