import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Runtime regression check for the measured titlebar overflow
 * (frontend/src/hooks/useTitlebarNarrow.ts, PR #55).
 *
 * The old media-query collapse hid secondary actions (including Settings)
 * at the default window size while plenty of space was free. The measured
 * hook must hide them only when the expanded leading/trailing groups
 * genuinely overflow the bar. This script launches the portable-feature
 * dev build over CDP (the pattern of capture-shots.mjs), sweeps the window
 * from wide down to the native minimum in Full and COMPACT, and asserts:
 *
 *   - while expanded, needed (padding + both groups) fits the bar and every
 *     secondary action stays visible;
 *   - the narrow state engages only on genuine overflow, where the
 *     secondary actions hide together.
 *
 * Both modes floor at the 600px native minWidth, above the expanded need,
 * so the sweep alone may never engage the narrow state. A temporary spacer
 * appended to the trailing group forces genuine overflow to exercise that
 * branch too; the page is reloaded afterwards to reset the hook's
 * remembered widths (by design it does not unlearn on shrink).
 *
 * GUI-only: never runs in CI. Opt in locally with
 *   CYBERPASTE_GUI_CHECKS=1 node scripts/smoke.mjs
 * or directly:
 *   node scripts/check-titlebar-overflow.mjs
 * A throwaway portable profile is seeded and removed afterwards.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'CyberPaste.exe');
const dataDir = path.join(path.dirname(exePath), 'data');
const PORT = 9231;
const PAD = 24; // bar horizontal padding (px-3 both sides), matches the hook
const FULL_WIDTHS = [1520, 1400, 1280, 1160, 1040, 920, 800, 700, 640, 600];
const COMPACT_WIDTHS = [640, 600, 560];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** One CDP session over the page websocket (mirrors capture-shots.mjs). */
class Session {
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
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, 15000);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed');
    }
    return result.result.value;
  }
}

async function endpoint(route, method = 'GET') {
  const response = await fetch(`http://127.0.0.1:${PORT}${route}`, { method });
  if (!response.ok) throw new Error(`CDP ${route} -> ${response.status}`);
  return response.json();
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error(`cannot open ${url}`)), { once: true });
  });
  return new Session(socket);
}

// The portable feature forces a one-time Rust compile under tauri dev; the
// wait covers it without failing fast on the first launch.
async function waitVersion(timeoutMs = 300000) {
  const started = Date.now();
  for (;;) {
    try {
      return await endpoint('/json/version');
    } catch {
      if (Date.now() - started > timeoutMs) throw new Error('CDP port never came up');
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

async function attach(match, timeoutMs = 30000) {
  const started = Date.now();
  for (;;) {
    const targets = await endpoint('/json/list').catch(() => []);
    const target = targets.find((item) => item.type === 'page' && match(item.url));
    if (target) {
      try {
        const session = await connect(target.webSocketDebuggerUrl);
        await session.send('Page.enable');
        await session.send('Runtime.enable');
        return session;
      } catch {
        // The target navigated mid-handshake; re-list.
      }
    }
    if (Date.now() - started > timeoutMs) throw new Error('No CDP target matching the predicate');
    await new Promise((r) => setTimeout(r, 250));
  }
}

const isMainUrl = (url) => {
  const parsed = new URL(url);
  return (
    (parsed.pathname === '/' || parsed.pathname.endsWith('index.html')) &&
    !parsed.search.includes('window=')
  );
};

let devChild = null;

function killApp() {
  try {
    execFileSync('taskkill', ['/IM', 'CyberPaste.exe', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    });
  } catch {
    /* nothing was running */
  }
  // The dev tree (cmd -> npm -> tauri -> cargo) does not always die with the
  // wrapper PID; a surviving cargo holds the target lock and a surviving app
  // holds the single-instance mutex, so clear both by image name. On this
  // machine cargo only serves the CyberPaste dev build.
  try {
    execFileSync('taskkill', ['/IM', 'cargo.exe', '/F'], { stdio: 'ignore', windowsHide: true });
  } catch {
    /* nothing was running */
  }
  if (devChild) {
    try {
      execFileSync('taskkill', ['/PID', String(devChild.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch {
      /* already gone */
    }
    devChild = null;
  }
}

function launch() {
  const env = {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  };
  devChild = spawn('cmd.exe', ['/c', 'npm run tauri -- dev --features portable'], {
    cwd: root,
    detached: true,
    stdio: 'ignore',
    env,
  });
  devChild.unref();
  return devChild;
}

function seedProfile() {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const settings = {
    onboarding_completed: true,
    onboarding_step: 3,
    language: 'en',
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'full',
    startup_with_windows: false,
    auto_check_updates: false,
    hide_on_blur: false,
    compact_window_width: 640,
    compact_window_height: 460,
  };
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(settings, null, 2), 'utf-8');
}

/**
 * In-page measurement. Full locates its bar by data-el and both hook groups
 * by their shrink-0 classes; COMPACT has no data-el, so it walks up from the
 * COMPACT badge (leading = brand button, trailing = bar's last child).
 */
function probeTitlebar(mode) {
  let bar = null;
  let leading = null;
  let trailing = null;
  if (mode === 'full') {
    bar = document.querySelector('[data-el="full-titlebar"]');
    if (bar) {
      const groups = [...bar.querySelectorAll(':scope > div.z-10.shrink-0')];
      leading = groups[0] ?? null;
      trailing = groups[1] ?? null;
    }
  } else {
    const badge = document.querySelector('.titlebar-brand-badge');
    const brandButton = badge?.closest('button');
    bar = brandButton?.parentElement?.parentElement ?? null;
    leading = brandButton ?? null;
    trailing = bar?.lastElementChild ?? null;
  }
  if (!bar || !leading || !trailing) return { ok: false, why: `${mode} titlebar groups missing` };
  const visible = (el) => {
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  };
  const secondary = [...bar.querySelectorAll('.titlebar-secondary-action')];
  const brandLabel = bar.querySelector('.titlebar-brand-label');
  const badgeEl = bar.querySelector('.titlebar-brand-badge');
  return {
    ok: true,
    narrow: bar.classList.contains('titlebar-narrow'),
    barWidth: bar.clientWidth,
    leadingWidth: leading.offsetWidth,
    trailingWidth: trailing.offsetWidth,
    needed: 24 + leading.offsetWidth + trailing.offsetWidth,
    secondaryTotal: secondary.length,
    secondaryVisible: secondary.filter(visible).length,
    brandLabelVisible: brandLabel ? visible(brandLabel) : null,
    badgeVisible: badgeEl ? visible(badgeEl) : null,
  };
}

async function probe(session, mode) {
  return session.evaluate(`(${probeTitlebar.toString()})(${JSON.stringify(mode)})`);
}

async function waitFor(session, expression, what, timeoutMs = 20000) {
  const started = Date.now();
  for (;;) {
    const ok = await session.evaluate(expression).catch(() => false);
    if (ok) return;
    if (Date.now() - started > timeoutMs) throw new Error(`${what} never appeared`);
    await delay(250);
  }
}

async function setWindowSize(session, width, height) {
  const ok = await session.evaluate(`(async () => {
    try {
      await window.__TAURI__.core.invoke('debug_set_window_size', { width: ${width}, height: ${height} });
      return true;
    } catch { return false; }
  })()`);
  if (!ok) throw new Error('debug_set_window_size unavailable; this check needs a debug build');
  await delay(500);
}

function checkProbe(mode, requestedWidth, row, expandedNeeded, failures) {
  const label = `${mode} @${requestedWidth}px (bar ${row.barWidth}px, needed ${row.needed}px)`;
  console.log(
    `${label}: narrow=${row.narrow} secondary=${row.secondaryVisible}/${row.secondaryTotal}` +
      ` brandLabel=${row.brandLabelVisible} badge=${row.badgeVisible}`
  );
  if (!row.ok) {
    failures.push(`${label}: ${row.why}`);
    return;
  }
  if (row.secondaryTotal < 2) {
    failures.push(`${label}: expected at least 2 secondary actions, found ${row.secondaryTotal}`);
  }
  if (!row.narrow) {
    if (row.needed > row.barWidth + 2) {
      failures.push(`${label}: groups overflow the bar but the titlebar did not collapse`);
    }
    if (row.secondaryVisible !== row.secondaryTotal) {
      failures.push(
        `${label}: secondary actions hidden while the expanded groups fit (the reported regression)`
      );
    }
    if (row.brandLabelVisible === false) {
      failures.push(`${label}: brand label hidden while the expanded groups fit`);
    }
  } else {
    if (expandedNeeded !== null && expandedNeeded <= row.barWidth + 2) {
      failures.push(
        `${label}: collapsed although the expanded groups fit (needed ${expandedNeeded}px)`
      );
    }
    if (row.secondaryVisible !== 0) {
      failures.push(`${label}: narrow titlebar still shows secondary actions`);
    }
  }
}

async function sweep(session, mode, widths, height, failures) {
  let expandedNeeded = null;
  let lastAcceptedBar = Infinity;
  for (const width of widths) {
    await setWindowSize(session, width, height);
    // set_size can land late or at an intermediate size while the app
    // settles its own window state, so the contract is checked against the
    // actual bar width: accept the step once the bar reaches the requested
    // width, shrinks well below the previous step, or sits stable for ~1s.
    // Fail only if the window stays stuck near the previous width, which
    // would make the step vacuous.
    let row = await probe(session, mode);
    let settled = false;
    let stablePolls = 0;
    let previousBar = null;
    const started = Date.now();
    while (row.ok && !settled && Date.now() - started < 8000) {
      if (row.barWidth === previousBar) stablePolls += 1;
      else stablePolls = 0;
      previousBar = row.barWidth;
      settled =
        row.barWidth <= width + 6 || row.barWidth <= lastAcceptedBar - 80 || stablePolls >= 4;
      if (!settled) {
        await delay(250);
        row = await probe(session, mode);
      }
    }
    if (row.ok && !settled) {
      failures.push(
        `${mode} @${width}px: window stuck at ${row.barWidth}px (previous step ${lastAcceptedBar}px)`
      );
    }
    if (row.ok) lastAcceptedBar = row.barWidth;
    if (row.ok && !row.narrow) expandedNeeded = Math.max(expandedNeeded ?? 0, row.needed);
    checkProbe(mode, width, row, expandedNeeded, failures);
  }
  console.log(
    `${mode}: sweep done (expanded need ${expandedNeeded}px` +
      `${expandedNeeded === null ? ', narrow from the first step' : ''})`
  );
  return expandedNeeded;
}

async function injectSpacer(session, mode, spacerWidth) {
  await session.evaluate(`(() => {
    const mode = ${JSON.stringify(mode)};
    let trailing = null;
    if (mode === 'full') {
      const bar = document.querySelector('[data-el="full-titlebar"]');
      trailing = bar?.querySelectorAll(':scope > div.z-10.shrink-0')[1] ?? null;
    } else {
      const badge = document.querySelector('.titlebar-brand-badge');
      trailing = badge?.closest('button')?.parentElement?.parentElement?.lastElementChild ?? null;
    }
    if (!trailing) return false;
    document.getElementById('titlebar-overflow-spacer')?.remove();
    const spacer = document.createElement('div');
    spacer.id = 'titlebar-overflow-spacer';
    spacer.style.width = '${spacerWidth}px';
    spacer.style.height = '1px';
    spacer.style.flexShrink = '0';
    trailing.appendChild(spacer);
    return true;
  })()`);
}

async function waitForNarrow(session, mode, failures, what) {
  const started = Date.now();
  for (;;) {
    const row = await probe(session, mode);
    if (row.ok && row.narrow) return row;
    if (Date.now() - started > 6000) {
      failures.push(`${what}: titlebar never collapsed under forced overflow`);
      return row;
    }
    await delay(250);
  }
}

async function forcedOverflow(session, mode, spacerWidth, failures) {
  await injectSpacer(session, mode, spacerWidth);
  const row = await waitForNarrow(session, mode, failures, mode);
  if (row.ok) {
    console.log(
      `${mode} forced overflow: narrow=${row.narrow} bar=${row.barWidth}px needed=${row.needed}px` +
        ` secondary=${row.secondaryVisible}/${row.secondaryTotal}`
    );
    if (row.needed <= row.barWidth + 2) {
      failures.push(`${mode}: collapsed without genuine overflow (needed ${row.needed}px)`);
    }
    if (row.secondaryVisible !== 0) {
      failures.push(`${mode}: forced overflow left secondary actions visible`);
    }
  }
}

async function toggleView(session) {
  await session.evaluate(`window.__TAURI__.core.invoke('toggle_view_mode')`);
  await delay(1600);
}

async function main() {
  const failures = [];
  killApp();
  seedProfile();
  launch();
  const session = await attach(isMainUrl, 120000).catch(async () => {
    await waitVersion();
    return attach(isMainUrl, 120000);
  });
  await waitFor(
    session,
    '!!document.querySelector(\'[data-el="full-titlebar"]\')',
    'the Full titlebar',
    60000
  );
  await delay(800);

  await setWindowSize(session, 1520, 800);
  await sweep(session, 'full', FULL_WIDTHS, 800, failures);

  await toggleView(session);
  await waitFor(session, '!!document.querySelector(".titlebar-brand-badge")', 'the COMPACT bar');
  await setWindowSize(session, 640, 460);
  await sweep(session, 'compact', COMPACT_WIDTHS, 460, failures);
  await forcedOverflow(session, 'compact', 700, failures);

  await toggleView(session);
  await waitFor(
    session,
    '!!document.querySelector(\'[data-el="full-titlebar"]\')',
    'the Full titlebar (return)',
    60000
  );
  await setWindowSize(session, 1520, 800);
  await forcedOverflow(session, 'full', 1400, failures);

  // The hook by design remembers expanded widths, so the forced spacer's
  // width would poison later measurements. Reload resets it; the restored
  // titlebar must come back expanded with every secondary action visible.
  await session.evaluate(`document.getElementById('titlebar-overflow-spacer')?.remove()`);
  await session.send('Page.reload');
  await waitFor(
    session,
    '!!document.querySelector(\'[data-el="full-titlebar"]\')',
    'the Full titlebar (after reload)',
    60000
  );
  await delay(800);
  const restored = await probe(session, 'full');
  if (restored.ok) {
    console.log(
      `full after reload: narrow=${restored.narrow} secondary=${restored.secondaryVisible}/${restored.secondaryTotal}`
    );
    if (restored.narrow || restored.secondaryVisible !== restored.secondaryTotal) {
      failures.push('full after reload: titlebar did not restore its expanded actions');
    }
  } else {
    failures.push(`full after reload: ${restored.why}`);
  }

  if (failures.length) {
    console.error(`TITLEBAR OVERFLOW FAIL (${failures.length})`);
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log('TITLEBAR OVERFLOW PASS');
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main()
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => {
      killApp();
      fs.rmSync(dataDir, { recursive: true, force: true });
    });
}
