#!/usr/bin/env node
// Tests for the shared CDP helpers. Only the pure logic is exercised here;
// attaching needs a running WebView2 and belongs to the desktop E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Session,
  isMainWindowUrl,
  isMainTarget,
  isPathUnder,
  pickFreePort,
  waitFor,
} from './lib/cdp.mjs';

test('isMainWindowUrl accepts the document target and rejects auxiliaries', () => {
  assert.equal(isMainWindowUrl('http://localhost:1420/'), true);
  assert.equal(isMainWindowUrl('http://tauri.localhost/index.html'), true);
  assert.equal(isMainWindowUrl('http://localhost:1420/?window=toast'), false);
  assert.equal(isMainWindowUrl('http://localhost:1420/index.html?window=tray_menu'), false);
  assert.equal(isMainWindowUrl('about:blank'), false);
  assert.equal(isMainWindowUrl('not a url'), false);
});

test('isMainTarget keeps only main page targets', () => {
  const main = { type: 'page', url: 'http://localhost:1420/' };
  assert.equal(isMainTarget(main), true);
  assert.equal(isMainTarget({ ...main, type: 'service_worker' }), false);
  assert.equal(isMainTarget({ ...main, url: 'http://localhost:1420/?window=toast' }), false);
});

/** A fake socket that records sends and lets a test emit replies. */
function fakeSocket() {
  const listeners = new Map();
  return {
    readyState: 1,
    sent: [],
    send(text) {
      this.sent.push(JSON.parse(text));
    },
    close() {
      this.readyState = 3;
      for (const listener of listeners.get('close') ?? []) listener({});
    },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(listener);
    },
    removeEventListener(type, listener) {
      const list = listeners.get(type) ?? [];
      const index = list.indexOf(listener);
      if (index >= 0) list.splice(index, 1);
    },
    emit(message) {
      for (const listener of listeners.get('message') ?? []) {
        listener({ data: JSON.stringify(message) });
      }
    },
    emitRaw(type, event) {
      for (const listener of listeners.get(type) ?? []) listener(event);
    },
  };
}

test('Session resolves a reply and rejects a protocol error', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);

  const ok = session.send('Page.enable');
  const idOk = socket.sent.at(-1).id;
  socket.emit({ id: idOk, result: { ok: true } });
  assert.deepEqual(await ok, { ok: true });

  const failing = session.send('Runtime.evaluate', { expression: '1' });
  const idFail = socket.sent.at(-1).id;
  socket.emit({ id: idFail, error: { message: 'Cannot find context' } });
  await assert.rejects(failing, /Cannot find context/);
});

test('Session refuses to send on a closed socket instead of hanging', async () => {
  const socket = fakeSocket();
  socket.readyState = 3;
  const session = new Session(socket);
  await assert.rejects(session.send('Page.enable'), /websocket is not open/);
});

test('a dropped connection fails in-flight calls immediately', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);
  const pending = session.send('Runtime.evaluate');
  socket.emitRaw('close', {});
  await assert.rejects(pending, /CDP connection closed/);
});

test('close() rejects anything still pending', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);
  const pending = session.send('Page.enable');
  session.close();
  await assert.rejects(pending, /CDP session closed/);
});

test('once() resolves on the requested event and ignores others', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);
  const next = session.once('Runtime.exceptionThrown');
  socket.emit({ method: 'Page.loadEventFired', params: {} });
  socket.emit({ method: 'Runtime.exceptionThrown', params: { text: 'boom' } });
  assert.deepEqual(await next, { text: 'boom' });
});

test('pickFreePort returns a usable, distinct port', async () => {
  const first = await pickFreePort();
  const second = await pickFreePort();
  assert.ok(Number.isInteger(first) && first > 0);
  assert.notEqual(first, second);
});

test('evaluate awaits a promise by default', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);
  const value = session.evaluate('invoke()');
  const sent = socket.sent.at(-1);
  // The request must carry awaitPromise, or a Tauri invoke comes back as a
  // promise object instead of its value.
  assert.equal(sent.params.awaitPromise, true);
  socket.emit({ id: sent.id, result: { result: { value: 'done' } } });
  assert.equal(await value, 'done');
});

test('evaluate can opt out of awaitPromise', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);
  const value = session.evaluate('1 + 1', false);
  const sent = socket.sent.at(-1);
  assert.equal(sent.params.awaitPromise, false);
  socket.emit({ id: sent.id, result: { result: { value: 2 } } });
  assert.equal(await value, 2);
});

test('evaluate surfaces a page exception', async () => {
  const socket = fakeSocket();
  const session = new Session(socket);
  const value = session.evaluate('boom()');
  const sent = socket.sent.at(-1);
  socket.emit({
    id: sent.id,
    result: { exceptionDetails: { exception: { description: 'ReferenceError: boom' } } },
  });
  await assert.rejects(value, /ReferenceError: boom/);
});

test('waitFor returns the first truthy value', async () => {
  const seen = [];
  const value = await waitFor(
    () => {
      seen.push(seen.length);
      return seen.length >= 3 ? { hit: true } : null;
    },
    'three passes',
    { pollMs: 1 }
  );
  assert.deepEqual(value, { hit: true });
  assert.equal(seen.length, 3);
});

test('waitFor reports the last error when it times out', async () => {
  await assert.rejects(
    waitFor(
      () => {
        throw new Error('element is not laid out');
      },
      'the card',
      { timeoutMs: 30, pollMs: 5 }
    ),
    /Timed out waiting for the card: element is not laid out/
  );
});

test('waitFor treats a rejection as "not yet" and keeps polling', async () => {
  let calls = 0;
  const value = await waitFor(
    () => {
      calls += 1;
      if (calls === 1) throw new Error('detached node');
      return 'ok';
    },
    'recovery',
    { pollMs: 1 }
  );
  assert.equal(value, 'ok');
  assert.equal(calls, 2);
});

test('isPathUnder accepts this checkout and rejects a sibling worktree', () => {
  const root = 'C:\\CyberGems\\wt\\CyberPaste';
  const exe = '\\src-tauri\\target\\debug\\CyberPaste.exe';
  assert.equal(isPathUnder(`${root}${exe}`, root), true);
  // PowerShell reports the same path with forward slashes.
  assert.equal(
    isPathUnder('C:/CyberGems/wt/CyberPaste/src-tauri/target/debug/CyberPaste.exe', root),
    true
  );
  // A trailing separator on the root is equivalent.
  assert.equal(isPathUnder(`${root}${exe}`, `${root}\\`), true);
  // The comparison is case-insensitive, as Windows paths are.
  assert.equal(isPathUnder('c:\\cybergems\\wt\\cyberpaste\\CyberPaste.exe', root), true);
  // A sibling worktree of the same repository is NOT this checkout.
  assert.equal(isPathUnder(`C:\\CyberGems\\CyberPaste${exe}`, root), false);
  // A prefix that is not a path boundary must not match either.
  assert.equal(isPathUnder('C:\\CyberGems\\wt\\CyberPaste-old\\CyberPaste.exe', root), false);
  assert.equal(isPathUnder(null, root), false);
  assert.equal(isPathUnder('C:\\anything.exe', ''), false);
});
