import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const reorderSource = fs.readFileSync('frontend/src/utils/clipReorder.ts', 'utf8');
const reorderModule = ts.transpileModule(reorderSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const { isReorderTargetBlocked } = await import(`data:text/javascript;base64,${Buffer.from(reorderModule).toString('base64')}`);

// Execute the real drop handler with native IPC replaced by controlled outcomes.
const app = fs.readFileSync('frontend/src/App.tsx', 'utf8');
const start = app.indexOf('  const finishDrag = async');
const end = app.indexOf('\n  };', start) + 5;
assert.ok(start >= 0 && end > start);
const { outputText } = ts.transpileModule(app.slice(start, end), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
});
async function run({ result = false, error, folder = null, source = null, targetFolder, cancel = false, blocked = false } = {}) {
  const notices = [], calls = [], toasts = [];
  const state = { clipId: 'A', targetFolderId: targetFolder, reorderTargetClipId: 'B', reorderTargetPosition: 'after', reorderTargetBlocked: blocked, sourceFolderId: source };
  const noop = () => {};
  const env = {
    autoScrollRef: { current: { rafId: null } },
    dragStateRef: { current: state },
    dragHoverTimerRef: { current: null },
    dragIndicatorRef: { current: null },
    dropPendingRef: { current: false },
    selectedFolderRef: { current: folder },
    document: { body: { classList: { remove: noop }, style: {} } },
    setDraggingClipId: noop, setDragTargetFolderId: noop,
    setReorderTargetClipId: noop, setReorderTargetPosition: noop,
    setReorderTargetBlocked: noop,
    clearDropNotice: noop, setDropNotice: value => notices.push(value),
    invoke: async (command, args) => { calls.push({ command, args }); if (error) throw error; return result; },
    triggerFolderFlash: noop, loadFolders: async () => [],
    refreshCurrentFolder: noop, refreshTotalCount: noop,
    t: key => key, toast: { success: message => toasts.push(message) },
    isDuplicateClipError: value => value === 'duplicate_clip_in_folder',
    console: { error: noop },
  };
  const handler = new Function(...Object.keys(env), `${outputText}; return finishDrag;`)(...Object.values(env));
  await handler(cancel);
  assert.equal(env.dropPendingRef.current, false);
  assert.equal(env.dragStateRef.current.reorderTargetBlocked, false);
  return { notices, calls, toasts };
}
let outcome = await run({ result: true });
assert.equal(outcome.notices[0].key, 'clipDrop.copied');
assert.deepEqual(outcome.toasts, [], 'Automatic copies use the banner exclusively');
assert.equal(outcome.calls[0].command, 'drop_clip');
assert.equal(outcome.calls[0].args.copy, false);
assert.equal((await run()).notices.length, 0, 'Unchanged head stays silent');
for (const [error, key] of [
  ['drop_clipboard_copy_failed', 'clipDrop.copyFailed'],
  ['drop_rollback_failed', 'clipDrop.rollbackFailed'],
  ['unexpected failure', 'clipDrop.failed'],
]) {
  outcome = await run({ error });
  assert.equal(outcome.notices[0].key, key);
  assert.equal(outcome.notices[0].error, true);
  assert.deepEqual(outcome.toasts, []);
}
outcome = await run({ targetFolder: '1' });
assert.equal(outcome.calls[0].args.copy, true, 'First clip remains draggable into folders');
assert.equal(outcome.calls[0].args.targetUuid, null);
outcome = await run({ folder: null, source: '1', result: true });
assert.equal(outcome.calls[0].args.copy, true, 'Cross-folder drags copy the destination UUID');
assert.equal((await run({ cancel: true })).calls.length, 0, 'Cancel never writes');
assert.equal((await run({ blocked: true })).calls.length, 0, 'A red target never writes or reorders');
assert.equal((await run({ blocked: true })).notices.length, 0, 'A forbidden drop is cancelled silently');
assert.equal((await run({ blocked: true, targetFolder: '1' })).calls.length, 1, 'Folder drops override the previous list target');

// Exercise the actual pointer target calculation, without a browser or native IPC.
const targetStart = app.indexOf('    const updateReorderTarget = (');
const targetEnd = app.indexOf('\n    };', targetStart) + 7;
assert.ok(targetStart >= 0 && targetEnd > targetStart);
const targetCode = ts.transpileModule(app.slice(targetStart, targetEnd), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
function pointerFixture({ full = false, dragged = 'A', folder = null, source = folder, clips = [
  { id: 'A' }, { id: 'P', is_pinned: true }, { id: 'B' }, { id: 'C' },
] } = {}) {
  const state = { clipId: dragged, sourceFolderId: source, reorderTargetClipId: null, reorderTargetPosition: null, reorderTargetBlocked: false };
  const rect = index => full
    ? { left: index * 100, right: index * 100 + 98, top: 0, bottom: 98, width: 98, height: 98 }
    : { left: 0, right: 100, top: index * 40, bottom: index * 40 + 38, width: 100, height: 38 };
  const cards = clips.map((clip, index) => ({ getAttribute: () => clip.id, getBoundingClientRect: () => rect(index) }));
  const style = {};
  const rendered = {};
  const env = {
    document: { body: { style }, querySelector: () => ({
      getBoundingClientRect: () => ({ left: 0, right: full ? 400 : 100, top: 0, bottom: full ? 100 : 160 }),
      querySelectorAll: () => cards,
    }) },
    dragStateRef: { current: state }, clipsRef: { current: clips },
    settingsRef: { current: { view_mode: full ? 'full' : 'compact' } },
    selectedFolderRef: { current: folder }, isReorderTargetBlocked,
    setReorderTargetClipId: value => { rendered.id = value; },
    setReorderTargetPosition: value => { rendered.position = value; },
    setReorderTargetBlocked: value => { rendered.blocked = value; },
  };
  const move = new Function(...Object.keys(env), `${targetCode}; return updateReorderTarget;`)(...Object.values(env));
  return { move, state, style, rendered };
}
for (const full of [false, true]) {
  let fixture = pointerFixture({ full });
  const point = (index, after) => full ? [index * 100 + (after ? 90 : 10), 20] : [50, index * 40 + (after ? 30 : 10)];
  for (const after of [false, true]) {
    fixture.move(...point(1, after));
    assert.deepEqual(fixture.rendered, { id: 'P', position: after ? 'after' : 'before', blocked: true }, 'Both forbidden edges stay visible under the pointer');
    assert.equal(fixture.style.cursor, 'not-allowed');
  }
  fixture.move(...point(2, false));
  assert.deepEqual(fixture.rendered, { id: 'B', position: 'before', blocked: false });
  assert.equal(fixture.style.cursor, 'grabbing');
  fixture.move(-10, -10);
  assert.deepEqual(fixture.rendered, { id: null, position: null, blocked: false }, 'Leaving the list clears the invalid state');
  assert.equal(fixture.style.cursor, 'grabbing', 'The forbidden cursor clears outside the list');

  fixture = pointerFixture({ full, dragged: 'B' });
  fixture.move(...point(1, true));
  assert.equal(fixture.rendered.position, 'after', 'The adjacent previous card does not force a double jump');

  fixture = pointerFixture({ full, clips: [{ id: 'A' }, { id: 'B' }, { id: 'C' }] });
  fixture.move(...point(1, false));
  assert.equal(fixture.rendered.position, 'before', 'The adjacent next card keeps its near edge');

  fixture = pointerFixture({ full, dragged: 'P' });
  fixture.move(...point(0, false));
  assert.equal(fixture.rendered.blocked, true, 'A pin cannot occupy the live slot');
  fixture = pointerFixture({ full, dragged: 'P', folder: '1' });
  fixture.move(...point(0, false));
  assert.equal(fixture.rendered.blocked, false, 'Folder slot 1 supports pin anchors');
}
const clips = [{ id: 'A' }, { id: 'P', is_pinned: true }];
assert.equal(isReorderTargetBlocked(clips, 'external', 'P', 'before', true, true), true);
assert.equal(isReorderTargetBlocked(clips, 'external', 'A', 'before', true, true), false);
assert.equal(isReorderTargetBlocked(clips, 'external', 'A', 'before', true, false), true);
console.log('Clip drop checks passed (IPC, banners, rollback, visible forbidden edges, adjacent slots, folders and cancellation)');
