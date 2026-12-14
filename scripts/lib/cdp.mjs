// Shared WebView2 (Chrome DevTools Protocol) client for the CyberPaste scripts.
//
// capture-shots.mjs, check-titlebar-overflow.mjs, check-wheel-scroll.mjs and
// e2e-desktop.mjs all drive the same remote debugging port, and each one had
// grown its own copy. Those copies had drifted in ways that matter: some
// unref'd the in-flight timer (a lost response then let Node exit 0 while the
// script was still waiting) and some matched the target by `?window=` text, so
// the toast window could be attached before the main one. This module keeps a
// single, tested implementation.
import { execFileSync } from 'node:child_process';
import net from 'node:net';

/** Base URL of the debugging endpoint for a port. */
export const baseUrl = (port) => `http://127.0.0.1:${port}`;

/** One CDP session over a page websocket. */
export class Session {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
    // A connection that drops mid-call must not wait for the timeout: the
    // caller gets the real reason as soon as the socket closes.
    socket.addEventListener('close', () => this.rejectPending(new Error('CDP connection closed')));
    socket.addEventListener('error', () => this.rejectPending(new Error('CDP connection failed')));
  }

  rejectPending(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  send(method, params = {}) {
    const id = this.nextId++;
    if (this.socket.readyState !== 1) {
      return Promise.reject(new Error(`${method}: websocket is not open`));
    }
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      // Intentionally NOT unref'd: while a call is in flight this timer is what
      // keeps the process alive, so a lost response fails with a timeout
      // instead of letting Node drain the loop and exit 0 mid-run.
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  /**
   * Evaluates an expression in the page and returns its value by value.
   *
   * `awaitPromise` defaults to true, which is what a caller wants when the
   * expression returns a promise (a Tauri `invoke`, for instance). Passing
   * false makes the protocol answer with the promise object itself instead of
   * its result, which is only useful to inspect the pending state.
   */
  async evaluate(expression, awaitPromise = true) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed');
    }
    return result.result.value;
  }

  /** Resolves on the next matching protocol event, for state changes. */
  once(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.socket.removeEventListener('message', onMessage);
        reject(new Error(`${method} event timed out`));
      }, timeoutMs);
      const onMessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.method !== method) return;
        clearTimeout(timer);
        this.socket.removeEventListener('message', onMessage);
        resolve(message.params);
      };
      this.socket.addEventListener('message', onMessage);
    });
  }

  close() {
    this.rejectPending(new Error('CDP session closed'));
    try {
      this.socket.close();
    } catch {
      /* already closed */
    }
  }
}

/** Fetches a debugging endpoint route from a base URL. */
export async function endpoint(base, route) {
  const response = await fetch(`${base}${route}`);
  if (!response.ok) throw new Error(`CDP ${route} -> ${response.status}`);
  return response.json();
}

/** Opens a session over a page websocket URL. */
export async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error(`cannot open ${url}`)), { once: true });
  });
  return new Session(socket);
}

/**
 * The main window among the debugging targets.
 *
 * Auxiliary windows carry `?window=toast`, `?window=tray_menu` and so on. The
 * main window is the document without that parameter; checking the parsed
 * parameter instead of the raw `search` text is what keeps the toast window
 * from being picked first.
 */
export const isMainWindowUrl = (url) => {
  try {
    const parsed = new URL(url);
    const isDocument = parsed.pathname === '/' || parsed.pathname.endsWith('index.html');
    return isDocument && !parsed.searchParams.has('window');
  } catch {
    return false;
  }
};

/** A debugging target that is the app's main window. */
export const isMainTarget = (target) => target.type === 'page' && isMainWindowUrl(target.url);

/**
 * Waits for a target matching `match` and attaches to it.
 *
 * `match` receives the whole target, so a caller can filter on its title as
 * well as its URL. The page and runtime domains are enabled before returning,
 * which is what lets `Runtime.exceptionThrown` and `Page.*` events arrive.
 */
export async function attach(
  base,
  match,
  { timeoutMs = 30000, pollMs = 250, message = 'No CDP target matching the predicate' } = {}
) {
  const started = Date.now();
  for (;;) {
    const targets = await endpoint(base, '/json/list').catch(() => []);
    const target = targets.find((item) => item.type === 'page' && match(item));
    if (target) {
      try {
        const session = await connect(target.webSocketDebuggerUrl);
        await session.send('Page.enable');
        await session.send('Runtime.enable');
        return session;
      } catch {
        // The target navigated mid-handshake (about:blank first); re-list.
      }
    }
    if (Date.now() - started > timeoutMs) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/**
 * Polls `read` until it returns a truthy value.
 *
 * A rejected read is treated as "not yet" and remembered, so the timeout can
 * report why the last attempt failed instead of a bare message. That is what a
 * DOM check against a page that is still rendering needs.
 */
export async function waitFor(read, description, { timeoutMs = 8000, pollMs = 50 } = {}) {
  const started = Date.now();
  let lastError = null;
  for (;;) {
    try {
      const value = await read();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started > timeoutMs) {
      const detail = lastError ? `: ${lastError.message}` : '';
      throw new Error(`Timed out waiting for ${description}${detail}`);
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/** Reserves a free loopback port and releases it for the app to bind. */
export async function pickFreePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Waits until the debugging endpoint answers.
 *
 * `failureDetail` is called only on timeout, so a caller that keeps the app's
 * own output can report why the port never came up instead of an opaque
 * message.
 */
export async function waitForPort(
  base,
  { timeoutMs = 120000, pollMs = 250, failureDetail = null } = {}
) {
  const started = Date.now();
  for (;;) {
    try {
      return await endpoint(base, '/json/version');
    } catch {
      if (Date.now() - started > timeoutMs) {
        const detail = failureDetail ? `\n${failureDetail()}` : '';
        throw new Error(`CDP port never came up after ${timeoutMs} ms${detail}`);
      }
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
}

/** True once the process is gone; false when it outlived the timeout. */
export async function waitForExit(pid, timeoutMs = 20000) {
  const started = Date.now();
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    if (Date.now() - started > timeoutMs) return false;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/**
 * Stops the app instances whose executable lives inside `root`.
 *
 * `taskkill /IM CyberPaste.exe` would also kill a build running from another
 * worktree of this repository, which the suite forbids. The executable path is
 * the identity the workflow rules name, so it is the one used here.
 *
 * The path comes from `Win32_Process.ExecutablePath`, not from `Get-Process`:
 * on Windows the latter returned an empty `Path` for this app, so a filter on it
 * silently matched nothing. Returns the stopped PIDs.
 */
export function killAppUnder(root, exeName = 'CyberPaste') {
  let pids = [];
  try {
    const output = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='${exeName}.exe'" | Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress`,
      ],
      { encoding: 'utf8', windowsHide: true }
    ).trim();
    if (!output) return [];
    const parsed = JSON.parse(output);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    pids = rows
      .filter((row) => isPathUnder(row.ExecutablePath, root))
      .map((row) => Number(row.ProcessId))
      .filter((value) => Number.isInteger(value) && value > 0);
  } catch {
    return [];
  }
  for (const pid of pids) killProcessTree(pid);
  return pids;
}

/**
 * True when `processPath` is the app's executable inside `root`.
 *
 * Kept as a predicate so the rule can be tested without a live process: a
 * sibling worktree of the same repository must not match.
 *
 * The comparison is textual on purpose. `path.resolve` and `path.sep` are
 * platform-specific, and this module's tests also run on the Linux CI runner,
 * where Windows paths must still compare the way Windows compares them. Both
 * separators are accepted and the check runs on a segment boundary, so
 * `...\CyberPaste-old` never matches `...\CyberPaste`.
 */
export function isPathUnder(processPath, root) {
  if (!processPath || !root) return false;
  const normalize = (value) => value.trim().replace(/\//g, '\\').toLowerCase();
  const target = normalize(root).replace(/\\+$/, '');
  const candidate = normalize(processPath);
  return candidate.startsWith(`${target}\\`);
}

/** Stops one process and its children. */
export function killProcessTree(pid) {
  try {
    execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } catch {
    /* already gone */
  }
}

/**
 * The WebView2 browser command line of the app's own processes.
 *
 * A missing `--remote-debugging-port` means the arguments never reached the
 * browser; a present flag with a closed port points at a bind failure.
 */
export function webview2BrowserArgs(exeName = 'CyberPaste') {
  try {
    const output = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*${exeName}*' } | Select-Object -First 1 -ExpandProperty CommandLine)`,
      ],
      { encoding: 'utf8', windowsHide: true }
    ).trim();
    if (!output) return 'WebView2 browser process: not found';
    const flag = /--remote-debugging-port=\S+/.exec(output);
    return `WebView2 browser process: ${flag ? flag[0] : 'no --remote-debugging-port argument'}`;
  } catch (error) {
    return `WebView2 browser process: could not be inspected (${error.message})`;
  }
}
