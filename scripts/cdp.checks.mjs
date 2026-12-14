#!/usr/bin/env node
// Tests for the shared CDP helpers. Only the pure logic is exercised here;
// attaching needs a running WebView2 and belongs to the desktop E2E.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Session, isMainWindowUrl, isMainTarget, pickFreePort } from './lib/cdp.mjs';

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
