import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

// Execute the real drop handler with native IPC replaced by controlled outcomes.
const app = fs.readFileSync('frontend/src/App.tsx', 'utf8');
const start = app.indexOf('  const finishDrag = async');
const end = app.indexOf('\n  };', start) + 5;
assert.ok(start >= 0 && end > start);
const { outputText } = ts.transpileModule(app.slice(start, end), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
});
async function run({ result = false, error, folder = null, source = null, targetFolder, cancel = false } = {}) {
  const notices = [], calls = [], toasts = [];
  const state = { clipId: 'A', targetFolderId: targetFolder, reorderTargetClipId: 'B', reorderTargetPosition: 'after', sourceFolderId: source };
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
console.log('Clip drop checks passed (IPC, banner, rollback errors, folders and cancellation)');
