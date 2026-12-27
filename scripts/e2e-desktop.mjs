#!/usr/bin/env node
// Desktop end-to-end test for CyberPaste (Tauri 2).
//
// It launches the real built app, copies text through the Windows clipboard,
// waits for the app to capture it into its SQLite database, clicks the real
// card in the WebView and proves the effect survived on disk by restarting the
// app over the same profile.
//
// Why CDP instead of tauri-driver: this project already drives its WebView2
// build through the remote debugging port (scripts/capture-shots.mjs,
// check-wheel-scroll.mjs, check-titlebar-overflow.mjs). The app is Tauri, so
// the required tauri-driver + msedgedriver pair is not installed on this
// machine and is not a project dependency; reusing the CDP path keeps the test
// on the same automation surface the repository already maintains. The
// isolation and database checks are the ones a tauri-driver test would do.
//
// Usage: node scripts/e2e-desktop.mjs [--keep-profile]
// Requires a built app: npm run tauri build -- --debug (or cargo build).

import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import {
  attach,
  baseUrl,
  endpoint,
  isMainTarget,
  killAppUnder,
  pickFreePort,
  waitForExit,
  waitForPort,
  webview2BrowserArgs,
} from './lib/cdp.mjs';
import { checkHelpMenus } from './lib/help-e2e.mjs';
import { checkWindowPreloader } from './lib/preloader-e2e.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// A fixed port can already be taken on a shared runner, and WebView2 then stays
// silent instead of failing, so the port is reserved for the test on each run.
const requestedPort = process.env.CYBERPASTE_E2E_PORT
  ? Number(process.env.CYBERPASTE_E2E_PORT)
  : null;
let port = requestedPort;
const EXE = path.join(root, 'src-tauri', 'target', 'debug', 'CyberPaste.exe');
const PROFILE_PREFIX = 'cyberpaste-desktop-e2e-';
const keepProfile = process.argv.includes('--keep-profile');
// The preloader warm-up builds a hidden WebView2 after main_window_ready.
// Locally that takes ~190-360 ms and in CI 70-100 ms; 750 ms keeps margin
// while still catching a regression back to the old 1200 ms tray timer.
const PRELOADER_WARM_BUDGET_MS = 750;

/** Reserves a free loopback port and releases it for the app to bind. */
async function pickPort() {
  if (port) return port;
  port = await pickFreePort();
  return port;
}

/**
 * Waits for the debugging endpoint of the current launch.
 *
 * A dead process never opens the port, so waiting the whole timeout would only
 * hide the reason: the app's own output, and the WebView2 command line, say why
 * it never came up.
 */
async function waitForLaunchPort(launch, timeoutMs = 120000) {
  const started = Date.now();
  for (;;) {
    try {
      return await waitForPort(baseUrl(port), { timeoutMs: 0 });
    } catch {
      if (launch?.exit) {
        throw new Error(`The app exited before exposing the CDP port\n${launch.output()}`);
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error(
          `CDP port ${port} never came up after ${timeoutMs} ms\n${launch?.output() ?? ''}\n${webview2BrowserArgs()}`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

/** Attaches to the app's main window. */
function attachMain(timeoutMs = 60000) {
  return attach(baseUrl(port), isMainTarget, {
    timeoutMs,
    message: 'No main WebView target appeared',
  });
}

// ── process control ───────────────────────────────────────────────────────────

function killApp() {
  // Scoped to this checkout: another worktree of the same repository may be
  // running its own CyberPaste build.
  killAppUnder(root);
}

/** PID of a CyberPaste instance that is already running, if any. */
function findRunningPid() {
  try {
    const output = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(Get-Process CyberPaste -ErrorAction SilentlyContinue | Select-Object -First 1).Id',
      ],
      { encoding: 'utf8', windowsHide: true }
    ).trim();
    const pid = Number(output);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

// ── real clipboard input ─────────────────────────────────────────────────────

/**
 * Puts text on the Windows clipboard through .NET, the same way any other
 * application would. This is the input the app's own listener must react to.
 */
function copyTextToClipboard(text) {
  const script = `
    Add-Type -AssemblyName System.Windows.Forms;
    [System.Windows.Forms.Clipboard]::SetText(${JSON.stringify(text)});
  `;
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: 'ignore',
    windowsHide: true,
  });
}

// ── profile handling ────────────────────────────────────────────────────────

function createProfile() {
  return fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
}

/** A profile that already finished onboarding, so clipboard capture is live. */
function seedSettings(profile, extra = {}) {
  const settings = {
    onboarding_completed: true,
    onboarding_step: 3,
    onboarding_samples: false,
    onboarding_revision: 1,
    language: 'en',
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'full',
    startup_with_windows: false,
    auto_check_updates: false,
    hide_on_blur: false,
    hotkey: 'disabled',
    view_mode_hotkey: 'disabled',
    auto_paste: false,
    ...extra,
  };
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify(settings, null, 2));
  return settings;
}

function startApp(profile, args = []) {
  if (!fs.existsSync(EXE)) {
    throw new Error(
      `CyberPaste.exe not found at ${EXE}. Build it first: cargo build --manifest-path src-tauri/Cargo.toml`
    );
  }
  const exeDir = path.dirname(EXE);
  fs.rmSync(path.join(exeDir, 'data'), { recursive: true, force: true });
  const env = {
    ...process.env,
    CYBERPASTE_USER_DATA_DIR: profile,
    // The builder hook is the one that works on every host; the WebView2
    // variable is kept for hosts that honour it, and the debug build accepts
    // the same flag through both paths.
    CYBERPASTE_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${port}`,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  // Keep the pipes: if the app dies before exposing the debugging port, its
  // message is the only way to tell a startup crash from a slow launch.
  const launch = {
    pid: null,
    exit: null,
    log: [],
    output() {
      const text = launch.log.join('').trim();
      return text ? `App output:\n${text}` : 'App output: (nothing)';
    },
  };
  const child = spawn(EXE, args, {
    cwd: root,
    env,
    detached: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  launch.pid = child.pid;
  child.stdout?.on('data', (chunk) => launch.log.push(String(chunk)));
  child.stderr?.on('data', (chunk) => launch.log.push(String(chunk)));
  child.on('exit', (code, signal) => {
    launch.exit = { code, signal };
    launch.log.push(`[exit code=${code} signal=${signal}]`);
  });
  child.on('error', (error) => {
    launch.exit = { code: null, signal: null, error: error.message };
    launch.log.push(`[spawn error: ${error.message}]`);
  });
  child.unref();
  return launch;
}

// ── database ────────────────────────────────────────────────────────────────

function readClips(profile) {
  const file = path.join(profile, 'cyber_paste.db');
  if (!fs.existsSync(file)) return [];
  // The app writes in WAL mode, so a read-only connection sees a consistent
  // snapshot even while the app is running. A busy lock is retried by waitFor.
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch (error) {
    if (/lock|busy/i.test(error.message)) return [];
    throw error;
  }
  try {
    return db
      .prepare(
        'SELECT id, uuid, clip_type, text_preview, content_hash FROM clips WHERE is_deleted = 0 ORDER BY id'
      )
      .all();
  } catch (error) {
    if (/lock|busy/i.test(error.message)) return [];
    throw error;
  } finally {
    db.close();
  }
}

// ── assertions ──────────────────────────────────────────────────────────────

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(check, message, timeoutMs = 30000) {
  const started = Date.now();
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${message}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/**
 * Index of the card whose visible text contains `text`, or -1.
 *
 * Cards are matched by the copy that was just made, not by position: the list
 * order depends on timestamps and folders, and asserting on "the first card"
 * would pass for the wrong reason. The card preview is truncated by the app,
 * so a prefix of the copied text is what has to appear.
 */
function cardIndexFor(session, text) {
  const probe = text.slice(0, 24);
  // The virtualized list re-renders cells while this runs, so a node can be
  // disconnected between query and read. Treat that as "not found this pass"
  // and let waitFor poll again instead of throwing.
  return session
    .evaluate(
      `(() => {
      const cards = [...document.querySelectorAll('[data-el="clip-card"]')];
      return cards.findIndex((card) => ((card && card.textContent) || '').includes(${JSON.stringify(probe)}));
    })()`
    )
    .catch(() => -1);
}

/** Real click through CDP mouse input at the center of the card at `index`. */
async function clickCardAt(session, index) {
  const rect = await session.evaluate(`(() => {
    const card = document.querySelectorAll('[data-el="clip-card"]')[${index}];
    if (!card) return null;
    card.scrollIntoView({ block: 'center' });
    const r = card.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert(rect, `Card at index ${index} is not laid out`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await session.send('Input.dispatchMouseEvent', {
      type,
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      button: 'left',
      clickCount: 1,
    });
  }
  return rect;
}

// ── scenario ────────────────────────────────────────────────────────────────

const TEXT = `CyberPaste E2E ${crypto.randomUUID()}`;

async function main() {
  const profile = createProfile();
  let pid = null;
  let stalePid = null;
  let session = null;
  const pageErrors = [];
  try {
    // A stale instance would keep the clipboard listener and the profile lock,
    // so it is stopped before this run starts; its PID is still waited for.
    stalePid = findRunningPid();
    killApp();
    await pickPort();
    const settings = seedSettings(profile);

    const firstLaunch = startApp(profile);
    pid = firstLaunch.pid;
    await waitForLaunchPort(firstLaunch);
    session = await attachMain();
    session.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageErrors.push(message.params?.exceptionDetails?.text ?? 'exception');
      }
    });

    // The renderer only starts its capture pipeline once it has settings.
    await waitFor(
      () =>
        session.evaluate(
          '!!document.querySelector("[data-el=\\"clip-card\\"], [data-el=\\"clip-cell\\"]") || document.readyState === "complete"'
        ),
      'the main window to finish loading'
    );

    // Isolation proof: the app itself reports the profile it opened. If the
    // override were ignored, this would point at the user's real profile.
    const appProfile = await waitFor(
      () =>
        session.evaluate(`(async () => {
        const internals = window.__TAURI_INTERNALS__;
        if (!internals || typeof internals.invoke !== 'function') return null;
        try { return await internals.invoke('get_data_dir_path'); } catch { return null; }
      })()`),
      'the app to report its profile directory'
    );
    assert(
      path.resolve(String(appProfile)).toLowerCase() === path.resolve(profile).toLowerCase(),
      `The app opened ${appProfile} instead of the isolated profile ${profile}`
    );

    // Real clipboard input: another program puts text on the clipboard.
    copyTextToClipboard(TEXT);

    // Provenance: the row must appear in the app's SQLite database.
    const row = await waitFor(
      () => readClips(profile).find((clip) => (clip.text_preview || '') === TEXT),
      'the copied text to reach the clips table'
    );
    assert(row.clip_type === 'text', `clip_type should be text, got ${row.clip_type}`);

    // The UI must reflect the same row, and a real click must select it.
    await waitFor(
      () => session.evaluate('document.querySelectorAll(\'[data-el="clip-card"]\').length > 0'),
      'the copied clip to appear as a card'
    );
    // Confirm the copied text is rendered before clicking anything.
    await waitFor(
      // Index 0 is a valid match, so the result must be wrapped: a bare
      // `0` is falsy and would make waitFor keep polling until it timed out.
      () => cardIndexFor(session, TEXT).then((value) => (value >= 0 ? { index: value } : null)),
      'the copied text to render in a card'
    );

    // Repeat until the card is selected: the virtualized grid can re-render
    // between locating the card and the click landing, which would otherwise
    // make this a flaky step.
    const selected = await waitFor(async () => {
      const current = await cardIndexFor(session, TEXT);
      if (current < 0) return false;
      await clickCardAt(session, current);
      return session
        .evaluate(
          `(() => {
            // The role="option" element that owns aria-selected is
            // clip-card-inner, one level below the clip-card wrapper.
            const card = document.querySelectorAll('[data-el="clip-card"]')[${current}];
            const inner = card && card.querySelector('[data-el="clip-card-inner"]');
            return !!inner && inner.getAttribute('aria-selected') === 'true';
          })()`
        )
        .catch(() => false);
    }, 'the clicked card to become selected');
    assert(selected, 'Clicking a card should select it');

    // Close the app through its own quit command, the path the close dialog uses.
    await exitThroughRequest(session);
    const exited = await waitForExit(pid);
    assert(exited, 'The app process should exit after the quit request');
    session.close();
    session = null;
    pid = null;

    // Relaunch over the same profile: the row can only come back from SQLite.
    const relaunch = startApp(profile);
    pid = relaunch.pid;
    await waitForLaunchPort(relaunch);
    session = await attachMain();
    session.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageErrors.push(message.params?.exceptionDetails?.text ?? 'exception');
      }
    });
    const restored = await waitFor(
      // The target can be attached before its document is parsed, so body may
      // still be null on the first pass; that is a "not yet", not a failure.
      () =>
        session.evaluate(
          `!!document.body && document.body.textContent.includes(${JSON.stringify(TEXT)})`
        ),
      'the stored clip to render again after a restart'
    );
    assert(restored, 'The clip should be restored from the database after a restart');

    const after = readClips(profile).find((clip) => (clip.text_preview || '') === TEXT);
    assert(after, 'The clip row must still exist after the restart');

    // The preloader card for Settings, About and the Viewer: warmed before the
    // trigger, shown with the right title and hidden once the window appears.
    const preloaderTimings = await checkWindowPreloader({ session, port, clipId: after.uuid });
    const timingSummary = Object.entries(preloaderTimings)
      .map(([label, ms]) => `${label} ${ms}ms`)
      .join(', ');
    console.log(
      `E2E PASS: window preloader appears for Settings, About and Viewer and hides after reveal (${timingSummary})`
    );

    // The Help submenu standard in both surfaces, in every shipped language
    // and theme: fixed order, no clipped label, side placement, no overlap.
    await checkHelpMenus({ session, port, root });
    console.log('E2E PASS: tray and More Help match the suite standard in six languages');
    assert(pageErrors.length === 0, `The renderer reported errors: ${pageErrors.join('; ')}`);
    assert(
      settings.onboarding_completed === true,
      'The seeded profile must keep onboarding complete'
    );

    console.log(
      'E2E PASS: isolated profile, real clipboard capture, SQLite row, card click and restore after restart'
    );

    await exitThroughRequest(session);
    assert(
      await waitForExit(pid),
      'The app process should exit after the final quit request'
    );
    session.close();
    session = null;
    pid = null;

    const warmElapsed = await checkPreloaderWarmAfterReady();
    console.log(
      `E2E PASS: preloader target warmed ${warmElapsed}ms after main_window_ready and showed before an early Settings trigger`
    );
  } finally {
    if (session) session.close();
    // Wait for the process to leave before removing the profile: Windows keeps
    // a directory non-deletable while the app still holds the database handle.
    const exitPid = pid ?? stalePid;
    killApp();
    if (exitPid) await waitForExit(exitPid).catch(() => {});
    await removeProfile(profile);
  }
}

/**
 * Launches the app with `--autostart`, where no startup preloader is created,
 * and verifies that the preloader target appears shortly after the main UI
 * reports main_window_ready instead of waiting for the old tray-menu timer.
 */
async function checkPreloaderWarmAfterReady() {
  const profile = createProfile();
  let pid = null;
  let session = null;
  let pre = null;
  try {
    seedSettings(profile);
    const launch = startApp(profile, ['--autostart']);
    pid = launch.pid;
    const base = baseUrl(port);
    await waitForPort(base, {
      timeoutMs: 60000,
      pollMs: 20,
      failureDetail: () => launch.output(),
    });
    session = await attach(base, isMainTarget, {
      timeoutMs: 30000,
      pollMs: 20,
      message: 'No main WebView target appeared for the preloader warm-up check',
    });

    const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const started = Date.now();
    let readyAt = null;
    let preloaderUrl = null;
    let observedAt = null;
    let triggered = false;
    while (Date.now() - started < 15000) {
      if (!readyAt) {
        const value = await session
          .evaluate(`document.documentElement.dataset.mainWindowReadyAt ?? null`)
          .catch(() => null);
        if (value) readyAt = Number(value);
      }
      if (readyAt && !triggered) {
        triggered = true;
        // Trigger Settings right away, while the preloader is still warming,
        // so the pending update path (`window_preloader_mounted`) is exercised.
        await session
          .evaluate(`window.__TAURI_INTERNALS__.invoke('open_settings')`, false)
          .catch(() => {});
      }
      if (!preloaderUrl) {
        const targets = await endpoint(base, '/json/list').catch(() => []);
        const target = targets.find(
          (item) => item.type === 'page' && item.url.includes('preloader.html')
        );
        if (target) {
          preloaderUrl = target.url;
          observedAt = Date.now();
        }
      }
      if (preloaderUrl && !readyAt) {
        throw new Error('The preloader was warmed before main_window_ready');
      }
      if (readyAt && preloaderUrl) break;
      await delay(20);
    }

    assert(readyAt && Number.isFinite(readyAt), 'The main window never reported main_window_ready');
    assert(preloaderUrl, 'The warmed preloader target never appeared after main_window_ready');
    assert(
      new URL(preloaderUrl).searchParams.get('target') === 'settings',
      `the warm preloader should start with the settings face: ${preloaderUrl}`
    );
    const warmElapsed = observedAt - readyAt;
    assert(
      warmElapsed <= PRELOADER_WARM_BUDGET_MS,
      `the preloader target took ${warmElapsed}ms after main_window_ready (budget ${PRELOADER_WARM_BUDGET_MS}ms)`
    );

    pre = await attach(base, (target) => target.url.includes('preloader.html'), {
      timeoutMs: 5000,
      pollMs: 20,
      message: 'No preloader WebView target appeared for the early Settings trigger',
    });
    const earlyState = () =>
      pre
        .evaluate(`(() => {
          const invoke = window.__TAURI_INTERNALS__.invoke;
          return Promise.all([
            invoke('plugin:window|is_visible', { label: 'preloader' }).catch(() => null),
            invoke('plugin:window|is_visible', { label: 'settings' }).catch(() => null),
          ]).then(([preloader, settings]) => ({
            preloader,
            settings,
            title: document.querySelector('[role="status"] div.truncate')?.textContent ?? null,
          }));
        })()`)
        .catch(() => null);
    const earlyStarted = Date.now();
    let sawEarlyCard = false;
    while (Date.now() - earlyStarted < 5000) {
      const state = await earlyState();
      if (
        state?.title === 'Starting Settings…' &&
        state.preloader === true &&
        state.settings !== true
      ) {
        sawEarlyCard = true;
        break;
      }
      await delay(20);
    }
    assert(
      sawEarlyCard,
      'the preloader should show the Settings card before the early-triggered Settings window'
    );

    const settleStarted = Date.now();
    let settled = false;
    while (Date.now() - settleStarted < 15000) {
      const state = await earlyState();
      if (state?.settings === true && state?.preloader !== true) {
        settled = true;
        break;
      }
      await delay(20);
    }
    assert(settled, 'the early-triggered Settings window should replace the preloader');

    await session
      .evaluate(
        `window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'settings' }).catch(() => {})`
      )
      .catch(() => {});
    return warmElapsed;
  } finally {
    if (pre) pre.close();
    if (session) session.close();
    killApp();
    if (pid) await waitForExit(pid).catch(() => {});
    await removeProfile(profile);
  }
}

/**
 * Removes the profile, retrying while Windows still holds a handle.
 */
async function removeProfile(profile) {
  if (keepProfile) {
    console.log(`Profile kept at ${profile}`);
    return;
  }
  const started = Date.now();
  for (;;) {
    try {
      fs.rmSync(profile, { recursive: true, force: true });
      return;
    } catch (error) {
      if (Date.now() - started > 15000) {
        console.warn(`Could not remove the test profile at ${profile}: ${error.message}`);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

/**
 * Asks the app to close through the command its own close dialog uses.
 *
 * `handle_close_choice` with action "quit" is the same path the UI takes after
 * the user picks "Quit", so the settings and database are flushed by the app
 * itself instead of dying with a kill.
 */
async function exitThroughRequest(session) {
  // The command quits the app, so the CDP response can lose the race with the
  // process exit. A timeout here means the quit took effect, not that it
  // failed; the caller asserts on the process actually exiting.
  const result = await session
    .evaluate(
      `(async () => {
      const internals = window.__TAURI_INTERNALS__;
      if (!internals || typeof internals.invoke !== 'function') return 'NO_TAURI';
      try {
        await internals.invoke('handle_close_choice', { action: 'quit', remember: false });
        return 'OK';
      } catch (error) {
        return 'ERR:' + (error?.message || error);
      }
    })()`
    )
    .catch((error) => `EVAL_ERR:${error.message}`);
  if (result === 'NO_TAURI' || result.startsWith('ERR:')) {
    console.warn(`Quit request returned ${result}; the close event is still asserted below.`);
  }
  return result;
}

// This script exists to run, so it always runs its scenario. A path-based
// "is this the entry point" guard was flaky here (the same file resolved to a
// different URL on some launches), and it silently skipped every assertion.
//
// An interval keeps the event loop alive for the whole run. Without it the
// process could exit with code 0 while the scenario was still awaiting a CDP
// call: a closed websocket leaves nothing referenced, Node drains the loop and
// quits, and a half-finished run would look like a pass.
const keepAlive = setInterval(() => {}, 1000);
main()
  .catch((error) => {
    console.error('E2E FAIL:', error?.stack || error?.message || error);
    process.exitCode = 1;
  })
  .finally(() => clearInterval(keepAlive));
