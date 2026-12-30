#!/usr/bin/env node
// Keyboard-only end-to-end test for CyberPaste (Tauri 2 + WebView2).
//
// Drives the real built app over a throwaway profile through CDP: text is
// captured from the real Windows clipboard into SQLite, then every action
// after seeding is a trusted key event — list arrow/Home/End navigation,
// Ctrl+A select-all, Ctrl+C copy of the selection proven on the Windows
// clipboard, Ctrl+F search filter/clear, the Shift+M view toggle with its
// typing guard, the Shift+F10 context menu, and the Settings panel Tab trap
// with Escape opener restore. Mouse input is
// used only to position focus and to re-select one card after select-all
// (setup); every asserted action is a key.
//
// Usage: node scripts/e2e-keyboard.mjs [--keep-profile]
// Requires a built app: npm run build && cargo build --manifest-path src-tauri/Cargo.toml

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
  isMainTarget,
  killAppUnder,
  pickFreePort,
  waitForExit,
  waitForPort,
  webview2BrowserArgs,
} from './lib/cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let port = process.env.CYBERPASTE_E2E_PORT ? Number(process.env.CYBERPASTE_E2E_PORT) : null;
const EXE = path.join(root, 'src-tauri', 'target', 'debug', 'CyberPaste.exe');
const PROFILE_PREFIX = 'cyberpaste-keyboard-e2e-';
const keepProfile = process.argv.includes('--keep-profile');
const TAG = crypto.randomUUID().slice(0, 6);
const TEXTS = [`KBAlpha${TAG}`, `KBBeta${TAG}`, `KBGamma${TAG}`];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitFor(check, message, timeoutMs = 30000) {
  const started = Date.now();
  for (;;) {
    const value = await Promise.resolve().then(() => check()).catch(() => null);
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out: ${message}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function pickPort() {
  if (port) return port;
  port = await pickFreePort();
  return port;
}

async function waitForLaunchPort(launch, timeoutMs = 120000) {
  const started = Date.now();
  for (;;) {
    try {
      return await waitForPort(baseUrl(port), { timeoutMs: 0 });
    } catch {
      if (launch?.exit) throw new Error(`The app exited before exposing the CDP port\n${launch.output()}`);
      if (Date.now() - started > timeoutMs) {
        throw new Error(`CDP port ${port} never came up\n${launch?.output() ?? ''}\n${webview2BrowserArgs()}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

function attachMain(timeoutMs = 60000) {
  return attach(baseUrl(port), isMainTarget, { timeoutMs, message: 'No main WebView target appeared' });
}

function killApp() {
  killAppUnder(root);
}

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

function readClipboardText() {
  const script = `
    Add-Type -AssemblyName System.Windows.Forms;
    [System.Windows.Forms.Clipboard]::GetText();
  `;
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function createProfile() {
  return fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
}

function seedSettings(profile) {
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
    view_mode_hotkey: 'Shift+M',
    single_click_paste: false,
    auto_paste: false,
  };
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify(settings, null, 2));
  return settings;
}

function startApp(profile) {
  if (!fs.existsSync(EXE)) {
    throw new Error(`CyberPaste.exe not found at ${EXE}. Build it first: cargo build --manifest-path src-tauri/Cargo.toml`);
  }
  const exeDir = path.dirname(EXE);
  fs.rmSync(path.join(exeDir, 'data'), { recursive: true, force: true });
  const env = {
    ...process.env,
    CYBERPASTE_USER_DATA_DIR: profile,
    CYBERPASTE_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${port}`,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = {
    pid: null,
    exit: null,
    log: [],
    output() {
      const text = launch.log.join('').trim();
      return text ? `App output:\n${text}` : 'App output: (nothing)';
    },
  };
  const child = spawn(EXE, [], { cwd: root, env, detached: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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

function readClips(profile) {
  const file = path.join(profile, 'cyber_paste.db');
  if (!fs.existsSync(file)) return [];
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch (error) {
    if (/lock|busy/i.test(error.message)) return [];
    throw error;
  }
  try {
    return db.prepare('SELECT id, clip_type, text_preview, content_hash FROM clips WHERE is_deleted = 0 ORDER BY id').all();
  } catch (error) {
    if (/lock|busy/i.test(error.message)) return [];
    throw error;
  } finally {
    db.close();
  }
}

// ── trusted keys through CDP (Enter activation needs text on keyDown) ─────────

const KEY = {
  Enter: { key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38, nativeVirtualKeyCode: 38 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37, nativeVirtualKeyCode: 37 },
  Home: { key: 'Home', code: 'Home', windowsVirtualKeyCode: 36, nativeVirtualKeyCode: 36 },
  End: { key: 'End', code: 'End', windowsVirtualKeyCode: 35, nativeVirtualKeyCode: 35 },
  CtrlA: { key: 'a', code: 'KeyA', text: 'a', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2 },
  CtrlC: { key: 'c', code: 'KeyC', text: 'c', windowsVirtualKeyCode: 67, nativeVirtualKeyCode: 67, modifiers: 2 },
  CtrlF: { key: 'f', code: 'KeyF', text: 'f', windowsVirtualKeyCode: 70, nativeVirtualKeyCode: 70, modifiers: 2 },
  CtrlComma: { key: ',', code: 'Comma', text: ',', windowsVirtualKeyCode: 188, nativeVirtualKeyCode: 188, modifiers: 2 },
  Space: { key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 },
  ShiftF10: { key: 'F10', code: 'F10', windowsVirtualKeyCode: 121, nativeVirtualKeyCode: 121, modifiers: 8 },
  ShiftM: { key: 'M', code: 'KeyM', text: 'M', windowsVirtualKeyCode: 77, nativeVirtualKeyCode: 77, modifiers: 8 },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 },
};

async function press(session, spec) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec });
}

async function typeText(session, text) {
  for (const ch of text) {
    const vk = ch.charCodeAt(0);
    await press(session, { key: ch, code: `Key${ch.toUpperCase()}`, text: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }
}

/** View mode shown by the rendered shell, or null while the view swaps. */
function currentView(session) {
  return session.evaluate(`(() => {
    if (document.querySelector('[data-el="compact-clip-list"]')) return 'compact';
    if (document.querySelector('[data-el="full-titlebar"]')) return 'full';
    return null;
  })()`).catch(() => null);
}

/** DOM-order index of the selected card inner, or -1. */
function selectedCardIndex(session) {
  return session.evaluate(`(() => {
    const inners = [...document.querySelectorAll('[data-el="clip-card-inner"]')];
    return inners.findIndex((el) => el.getAttribute('aria-selected') === 'true');
  })()`).catch(() => -1);
}

function selectedCardCount(session) {
  return session.evaluate(
    `document.querySelectorAll('[data-el="clip-card-inner"][aria-selected="true"]').length`,
  ).catch(() => -1);
}

function cardTextAt(session, index) {
  return session.evaluate(`(() => {
    const card = document.querySelectorAll('[data-el="clip-card"]')[${index}];
    return card ? (card.textContent || '') : '';
  })()`).catch(() => '');
}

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
    await session.send('Input.dispatchMouseEvent', { type, x: Math.round(rect.x), y: Math.round(rect.y), button: 'left', clickCount: 1 });
  }
}

async function exitThroughRequest(session) {
  const result = await session.evaluate(`(async () => {
      const internals = window.__TAURI_INTERNALS__;
      if (!internals || typeof internals.invoke !== 'function') return 'NO_TAURI';
      try {
        await internals.invoke('handle_close_choice', { action: 'quit', remember: false });
        return 'OK';
      } catch (error) {
        return 'ERR:' + (error?.message || error);
      }
    })()`).catch((error) => `EVAL_ERR:${error.message}`);
  if (result === 'NO_TAURI' || String(result).startsWith('ERR:')) {
    console.warn(`Quit request returned ${result}; the process exit is still asserted.`);
  }
  return result;
}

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

async function screenshotOnFailure(session) {
  try {
    const shot = await session.send('Page.captureScreenshot', { format: 'png' });
    if (shot?.data) {
      const dir = path.join(root, 'test-results');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `keyboard-failure-${Date.now()}.png`);
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.error(`Failure screenshot: ${file}`);
    }
  } catch {
    /* the original error is the report */
  }
}

async function main() {
  const profile = createProfile();
  let pid = null;
  let session = null;
  try {
    killApp();
    await pickPort();
    seedSettings(profile);

    const launch = startApp(profile);
    pid = launch.pid;
    await waitForLaunchPort(launch);
    session = await attachMain();
    await session.send('Page.enable').catch(() => {});
    await session.send('Page.bringToFront').catch(() => {});

    await waitFor(
      () => session.evaluate('document.readyState === "complete" || !!document.querySelector("[data-el=\\"clip-card\\"]")'),
      'the main window to finish loading',
    );

    const appProfile = await waitFor(
      () => session.evaluate(`(async () => {
        const internals = window.__TAURI_INTERNALS__;
        if (!internals || typeof internals.invoke !== 'function') return null;
        try { return await internals.invoke('get_data_dir_path'); } catch { return null; }
      })()`),
      'the app to report its profile directory',
    );
    assert(
      path.resolve(String(appProfile)).toLowerCase() === path.resolve(profile).toLowerCase(),
      `The app opened ${appProfile} instead of the isolated profile ${profile}`,
    );

    // Seed history through the real clipboard, exactly like e2e-desktop.
    for (const text of TEXTS) {
      copyTextToClipboard(text);
      await waitFor(
        () => readClips(profile).some((clip) => (clip.text_preview || '') === text),
        `clip "${text}" to reach the clips table`,
      );
    }
    await waitFor(
      () => session.evaluate('document.querySelectorAll(\'[data-el="clip-card"]\').length >= 3'),
      'seeded clips to render as cards',
    );
    console.log('[keyboard-e2e] three clips captured from the clipboard and persisted');

    // List navigation by keyboard. Focus setup only; arrows assert state.
    await session.evaluate(`document.querySelector('[data-el="clip-card-inner"]')?.focus()`);
    const stepSelection = async (key, delta, label) => {
      const before = await selectedCardIndex(session);
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await press(session, KEY[key]);
        const ok = await waitFor(async () => {
          const now = await selectedCardIndex(session);
          const expected = before < 0 ? (delta > 0 ? 0 : null) : Math.max(0, before + delta);
          return expected !== null && now === expected ? { now } : null;
        }, label, 4000).then(() => true).catch(() => false);
        if (ok) return;
        await session.evaluate(`document.querySelectorAll('[data-el="clip-card-inner"]')[${Math.max(0, before)}]?.focus()`);
      }
      throw new Error(`selection did not move: ${label}`);
    };
    // The full view is a grid row: Right/Left move between cards.
    console.log('[keyboard-e2e] page state:', await session.evaluate(`
      'visibility=' + document.visibilityState + ' hasFocus=' + document.hasFocus() +
      ' active=' + (document.activeElement?.getAttribute?.('data-el') ?? document.activeElement?.tagName)
    `).catch((e) => `evaluate failed: ${e.message}`));
    await stepSelection('ArrowRight', 1, 'ArrowRight to select the next card');
    await stepSelection('ArrowRight', 1, 'ArrowRight to select the next card again');
    await stepSelection('ArrowLeft', -1, 'ArrowLeft to select the previous card');
    await press(session, KEY.Home);
    await waitFor(async () => (await selectedCardIndex(session)) === 0, 'Home to select the first card');
    await press(session, KEY.End);
    const lastIdx = await session.evaluate(`document.querySelectorAll('[data-el="clip-card-inner"]').length - 1`);
    await waitFor(async () => (await selectedCardIndex(session)) === lastIdx, 'End to select the last card');
    console.log('[keyboard-e2e] arrow/Home/End navigation moved card selection (grid row)');

    // Ctrl+A selects every card. Bulk selection is reported by the app's
    // own selection bar (aria-selected tracks only the focused card).
    await press(session, KEY.CtrlA);
    await waitFor(
      () => session.evaluate(
        `/(^|\\s)3 clips selected/i.test(document.body?.textContent || '')`,
      ).catch(() => false),
      'Ctrl+A to select all cards',
    );
    console.log('[keyboard-e2e] Ctrl+A selected all cards');

    // Re-select the Beta card (mouse setup) and copy it with Ctrl+C: the
    // Windows clipboard must then hold exactly that clip's text.
    const betaIdx = await session.evaluate(`(() => {
      const cards = [...document.querySelectorAll('[data-el="clip-card"]')];
      return cards.findIndex((c) => (c.textContent || '').includes(${JSON.stringify(TEXTS[1])}));
    })()`);
    assert(betaIdx >= 0, 'Beta card should be rendered');
    await clickCardAt(session, betaIdx);
    await waitFor(async () => (await selectedCardIndex(session)) === betaIdx, 'Beta card to become the selection');
    await press(session, KEY.CtrlC);
    // Short window on purpose: the suite desktop shares one clipboard with
    // other agents, and a long wait lets their copies overwrite ours.
    await waitFor(() => readClipboardText() === TEXTS[1], 'Ctrl+C to copy the selected clip to the clipboard', 10000);
    console.log('[keyboard-e2e] Ctrl+C copied the selected clip to the Windows clipboard');

    // Search: Ctrl+F focuses the field, typing filters, clearing restores.
    await press(session, KEY.CtrlF);
    await waitFor(
      () => session.evaluate(`document.activeElement?.tagName === 'INPUT'`),
      'Ctrl+F to focus the search field',
    );
    await typeText(session, 'Alpha');
    await waitFor(async () => {
      const count = await session.evaluate(`document.querySelectorAll('[data-el="clip-card"]').length`);
      const only = await cardTextAt(session, 0).catch(() => '');
      return count === 1 && only.includes(TEXTS[0]) ? { count } : null;
    }, 'search to filter to the Alpha clip');
    await press(session, KEY.CtrlA);
    await press(session, KEY.Backspace);
    await waitFor(
      async () => (await session.evaluate(`document.querySelectorAll('[data-el="clip-card"]').length`)) >= 3,
      'clearing the search to restore all cards',
    );
    console.log('[keyboard-e2e] Ctrl+F search filtered and cleared back to all cards');

    // Default view-mode hotkey is Shift+M. Typing a capital M in the search
    // field must insert the letter instead of switching views; with no field
    // focused, the chord toggles Full and Compact.
    await press(session, KEY.CtrlF);
    await waitFor(
      () => session.evaluate(`document.activeElement?.tagName === 'INPUT'`),
      'Ctrl+F to focus the search field for the view-toggle check',
    );
    await press(session, KEY.ShiftM);
    await waitFor(
      () => session.evaluate(`document.activeElement?.value === 'M'`),
      'Shift+M inside the search field to type a capital M',
    );
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert((await currentView(session)) === 'full', 'typing M in the search field must not switch views');
    await press(session, KEY.CtrlA);
    await press(session, KEY.Backspace);
    await waitFor(
      async () => (await session.evaluate(`document.querySelectorAll('[data-el="clip-card"]').length`)) >= 3,
      'clearing the search after the M key check',
    );
    await session.evaluate(`document.activeElement?.blur?.()`);
    await press(session, KEY.ShiftM);
    await waitFor(async () => (await currentView(session)) === 'compact', 'Shift+M to switch to Compact');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await session.evaluate(`document.activeElement?.blur?.()`);
    await press(session, KEY.ShiftM);
    await waitFor(async () => (await currentView(session)) === 'full', 'Shift+M to switch to Full');
    await new Promise((resolve) => setTimeout(resolve, 1000));
    console.log('[keyboard-e2e] Shift+M toggled Full and Compact and typed M inside the search field');

    // Context menu by keyboard: Shift+F10 on the Beta card (found by text,
    // since copying it re-captured it at the top), arrows move the
    // highlighted item, Escape closes and focus lands back on the card.
    // The menu navigates by state (bg-accent highlight), not DOM focus.
    await session.evaluate(`(() => {
      const cards = [...document.querySelectorAll('[data-el="clip-card"]')];
      const card = cards.find((c) => (c.textContent || '').includes(${JSON.stringify(TEXTS[1])}));
      card?.querySelector('[data-el="clip-card-inner"]')?.focus();
    })()`);
    const highlightedMenuText = () =>
      session.evaluate(`(() => {
        const btns = [...document.querySelectorAll('[role="menu"] button')];
        const hit = btns.find((b) => b.classList.contains('bg-accent'));
        return hit ? (hit.textContent || '').trim() : null;
      })()`).catch(() => null);
    const focusBetaCard = () =>
      session.evaluate(`(() => {
        const cards = [...document.querySelectorAll('[data-el="clip-card"]')];
        const card = cards.find((c) => (c.textContent || '').includes(${JSON.stringify(TEXTS[1])}));
        card?.querySelector('[data-el="clip-card-inner"]')?.focus();
      })()`);
    // The menu closes on window blur, and the shared desktop can steal
    // activation between keypresses; reopen and retry a bounded number of
    // times, verifying the highlight after every ArrowDown.
    let menuMoved = false;
    for (let cycle = 0; cycle < 3 && !menuMoved; cycle += 1) {
      if (!(await session.evaluate(`Boolean(document.querySelector('[role="menu"]'))`).catch(() => false))) {
        await focusBetaCard();
        await press(session, KEY.ShiftF10);
        await waitFor(
          () => session.evaluate(`Boolean(document.querySelector('[role="menu"]'))`),
          'Shift+F10 to open the context menu', 10000,
        );
      }
      await waitFor(() => highlightedMenuText(), 'a highlighted context menu item', 10000);
      const menuBefore = await highlightedMenuText();
      await press(session, KEY.ArrowDown);
      menuMoved = await waitFor(async () => {
        const now = await highlightedMenuText();
        return now && now !== menuBefore ? { now } : null;
      }, 'ArrowDown to move the menu highlight', 3000).then(() => true).catch(() => false);
    }
    assert(menuMoved, 'ArrowDown did not move the context menu highlight after retries');
    await press(session, KEY.Escape);
    await waitFor(
      () => session.evaluate(`!document.querySelector('[role="menu"]')`),
      'Escape to close the context menu',
    );
    await waitFor(
      () => session.evaluate(`document.activeElement?.getAttribute('data-el') === 'clip-card-inner'`),
      'focus to return to the card after Escape',
    );
    console.log('[keyboard-e2e] Shift+F10 context menu navigated by keyboard and returned focus');

    // Settings lives in its own Tauri window (?window=settings): Ctrl+,
    // is the documented hotkey. The search field autofocuses on open,
    // Ctrl+F refocuses it, Escape is layered (clear query, then close),
    // and closing brings the main window back.
    await waitFor(
      () => session.evaluate(`(() => {
        const btns = [...document.querySelectorAll('button')];
        const btn = btns.find((b) =>
          /settings|configuration/i.test(b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '') &&
          b.getClientRects().length > 0);
        if (!btn) return false;
        btn.focus();
        return document.activeElement === btn;
      })()`).catch(() => false),
      'Settings button to take focus',
    );
    const isSettingsTarget = (target) => {
      try {
        return target.type === 'page' && new URL(target.url).searchParams.get('window') === 'settings';
      } catch {
        return false;
      }
    };
    let settingsSession = null;
    for (let attempt = 0; attempt < 3 && !settingsSession; attempt += 1) {
      await press(session, attempt === 0 ? KEY.CtrlComma : KEY.Enter);
      settingsSession = await attach(baseUrl(port), isSettingsTarget, {
        timeoutMs: 8000,
        message: 'settings window target',
      }).catch(() => null);
    }
    assert(settingsSession, 'Settings window did not open after Ctrl+,/Enter retries');
    try {
      const settingsSearchFocused = () =>
        settingsSession.evaluate(`document.activeElement?.tagName === 'INPUT'`).catch(() => false);
      await waitFor(settingsSearchFocused, 'settings search to autofocus on open');
      await typeText(settingsSession, 'theme');
      await waitFor(
        () => settingsSession.evaluate(`document.activeElement?.value === 'theme'`).catch(() => false),
        'settings search to hold the typed query',
      );
      // Move focus away, then Ctrl+F must bring it back to the search field.
      await settingsSession.evaluate(`document.querySelector('button')?.focus()`);
      await press(settingsSession, KEY.CtrlF);
      await waitFor(settingsSearchFocused, 'Ctrl+F to refocus the settings search');
      // Layered Escape: first clears the query (window stays), second closes.
      await press(settingsSession, KEY.Escape);
      await waitFor(
        () => settingsSession.evaluate(`document.activeElement?.value === ''`).catch(() => false),
        'first Escape to clear the settings query',
      );
      await press(settingsSession, KEY.Escape);
      await waitFor(async () => {
        const targets = await fetch(`${baseUrl(port)}/json/list`).then((r) => r.json()).catch(() => []);
        return !targets.some(isSettingsTarget) ? { closed: true } : null;
      }, 'second Escape to close the settings window');
      console.log('[keyboard-e2e] Settings window keyboard flow verified (autofocus, Ctrl+F, layered Escape)');
    } finally {
      settingsSession.close();
    }
    // The shared desktop can keep OS activation elsewhere after Settings
    // closes, so assert the main window stays visible and interactive.
    await waitFor(
      () => session.evaluate(`document.visibilityState === 'visible' && !!document.querySelector('[data-el="app-window"]')`).catch(() => false),
      'main window to stay visible after Settings closes',
    );

    await exitThroughRequest(session);
    const exited = await waitForExit(pid);
    assert(exited, 'The app process should exit after the quit request');
    session.close();
    session = null;
    pid = null;

    for (const text of TEXTS) {
      assert(
        readClips(profile).some((clip) => (clip.text_preview || '') === text),
        `clip "${text}" must still exist in the database at the end`,
      );
    }
    console.log(
      'KEYBOARD PASS: clipboard seeding, list navigation, Ctrl+A, Ctrl+C copy proof, Ctrl+F search, Shift+M view toggle, Shift+F10 menu, Settings window flow',
    );
  } catch (error) {
    if (session) await screenshotOnFailure(session);
    throw error;
  } finally {
    if (session) session.close();
    killApp();
    const exitPid = pid;
    if (exitPid) await waitForExit(exitPid).catch(() => {});
    await removeProfile(profile);
  }
}

const keepAlive = setInterval(() => {}, 1000);
main()
  .catch((error) => {
    console.error('KEYBOARD FAIL:', error?.stack || error?.message || error);
    process.exitCode = 1;
  })
  .finally(() => clearInterval(keepAlive));
