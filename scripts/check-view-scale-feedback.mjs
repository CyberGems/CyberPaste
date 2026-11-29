import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

let now = 0, nextId = 0, value = null;
const timers = new Map(), cleanups = [];
globalThis.__feedbackHooks = {
  useState: () => [null, next => { value = next; }],
  useRef: current => ({current}),
  useCallback: callback => callback,
  useEffect: effect => cleanups.push(effect()),
};
globalThis.__feedbackClock = {
  setTimeout: (callback, delay) => { const id = ++nextId; timers.set(id, {callback, time: now + delay}); return id; },
  clearTimeout: id => timers.delete(id),
};
const source = fs.readFileSync('frontend/src/hooks/useViewScaleFeedback.ts', 'utf8').replace(/^import .*;\r?\n/gm, '');
const {outputText} = ts.transpileModule(`
 const {useState, useRef, useEffect, useCallback} = globalThis.__feedbackHooks;
 const {setTimeout, clearTimeout} = globalThis.__feedbackClock;
 ${source}
`, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020}});
const {useViewScaleFeedback} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const {show, clear} = useViewScaleFeedback();
const advance = delay => {
  now += delay;
  for (const [id, timer] of [...timers]) if (timer.time <= now) { timers.delete(id); timer.callback(); }
};
show({mode:'compact', value:34});
for (let i=0;i<30;i++) {
  advance(160);
  const next = [34,40,48][i%3]; show({mode:'compact', value:next});
  assert.deepEqual(value,{mode:'compact',value:next},'Repeated input shows only the latest density');
  assert.equal(timers.size,1,'Only one expiry is pending');
}
advance(1299); assert.ok(value,'The banner stays visible until the last input expires');
advance(1); assert.equal(value,null,'The banner expires after interaction ends');
show({mode:'full',value:1.75}); advance(1000); show({mode:'full',value:1.75});
advance(1000); assert.deepEqual(value,{mode:'full',value:1.75},'Repeated input at a zoom bound renews feedback');
show({mode:'compact',value:40}); clear(); advance(2000); assert.equal(value,null); assert.equal(timers.size,0);
show({mode:'full',value:1.1}); for (const cleanup of cleanups) cleanup?.(); assert.equal(timers.size,0,'Unmount clears the pending timeout');
console.log('View scale feedback checks passed (continuous input, latest value, bounds, expiry, clear and cleanup)');
