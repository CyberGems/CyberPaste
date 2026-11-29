import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const source = fs.readFileSync('frontend/src/utils/compactMarquee.ts', 'utf8');
const {outputText} = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020},
});
const {compactMarqueeIds, gridMarqueeIds, sameSelection} = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const ids = Array.from({length: 100}, (_, i) => `clip-${i}`);
const sorted = value => [...value].sort();
const rect = (top, bottom, left = 0, right = 200) => ({top, bottom, left, right});
assert.deepEqual(sorted(compactMarqueeIds(ids, 40, rect(41, 119), 8, 596)), ['clip-1', 'clip-2']);
assert.equal(compactMarqueeIds(ids, 40, rect(39.2, 40.8), 8, 596).size, 0, 'The gap between rows is not a clip');
assert.equal(compactMarqueeIds(ids, 40, rect(0, 300, 0, 6), 8, 596).size, 0, 'Dragging only in the gutter does not intersect clips');
assert.deepEqual(sorted(compactMarqueeIds(ids, 40, rect(2001, 2119), 8, 596)), ['clip-50', 'clip-51', 'clip-52'], 'Offscreen virtual rows remain selectable');
assert.deepEqual(sorted(compactMarqueeIds(ids, 40, rect(41, 79), 8, 596, new Set(['clip-90']))), ['clip-1', 'clip-90'], 'Modifier dragging preserves the original selection');
assert.ok(sameSelection(new Set(['a','b']), new Set(['b','a'])));
assert.ok(!sameSelection(new Set(['a']), new Set(['b'])));

let seed = 3721;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
for (const height of [32,40,52]) {
  for (let i = 0; i < 300; i++) {
    const y1 = random() * 7000 - 1000, y2 = random() * 7000 - 1000;
    const x1 = random() * 700 - 50, x2 = random() * 700 - 50;
    const box = rect(Math.min(y1,y2), Math.max(y1,y2), Math.min(x1,x2), Math.max(x1,x2));
    const expected = ids.filter((_, index) => box.right >= 8 && box.left <= 596 && box.bottom >= index * height + 1 && box.top <= (index + 1) * height - 1);
    assert.deepEqual(sorted(compactMarqueeIds(ids, height, box, 8, 596)), sorted(expected));
  }
}
console.log('Compact marquee checks passed (900 geometry cases, virtual rows, gaps and additive selection)');

assert.deepEqual(sorted(gridMarqueeIds(ids, 3, 230, 230, 8, rect(8, 221, 16, 229))), ['clip-0']);
assert.equal(gridMarqueeIds(ids, 3, 230, 230, 8, rect(223, 237)).size, 0, 'Full grid vertical gutters are not cards');
assert.equal(gridMarqueeIds(ids, 3, 230, 230, 8, rect(20, 200, 231, 245)).size, 0, 'Full grid horizontal gutters are not cards');
assert.deepEqual(sorted(gridMarqueeIds(ids, 3, 230, 230, 8, rect(2308, 2521, 16, 229))), ['clip-30'], 'Full offscreen cards stay selected');
assert.deepEqual(sorted(gridMarqueeIds(ids, 100, 230, 180, 0, rect(8, 171, 6908, 7121), new Set(['clip-0']))), ['clip-0', 'clip-30'], 'Horizontal grids and additive selection use content coordinates');
console.log('Full grid marquee checks passed (gutters, offscreen rows and horizontal scrolling)');
