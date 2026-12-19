#!/usr/bin/env node
// Desktop onboarding end-to-end test for CyberPaste (Tauri 2 + WebView2).
//
// Drives the real built app through CDP over throwaway profiles and verifies:
//   - first-run onboarding is a three-step dialog with one-row languages,
//     fixed footer, live theme/language, layout at 787x544 and 640x480 in all
//     shipped languages and themes;
//   - keyboard flow: heading focus, trapped Tab/Shift+Tab, Enter advances only
//     from non-interactive focus, checkbox Space toggle, Esc completes;
//   - save and completion failures keep the window open with a localized
//     error and a working Retry;
//   - Skip, Esc, close button and native close all persist completion with no
//     sample clips; a relaunch does not reopen onboarding;
//   - Settings > General > Welcome guide reopens onboarding with current values
//     and closing it leaves clips and settings untouched.
//
// Usage: node scripts/e2e-onboarding.mjs [--keep-profile]
// Requires a built app: npm run build && cargo build --manifest-path src-tauri/Cargo.toml

import { spawn } from 'node:child_process';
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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let port = process.env.CYBERPASTE_E2E_PORT ? Number(process.env.CYBERPASTE_E2E_PORT) : null;
const EXE = path.join(root, 'src-tauri', 'target', 'debug', 'CyberPaste.exe');
const PROFILE_PREFIX = 'cyberpaste-onboarding-e2e-';
const keepProfile = process.argv.includes('--keep-profile');
const LANGS = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português (Brasil)' },
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function pickPort() {
  if (port) return port;
  port = await pickFreePort();
  return port;
}

async function waitFor(check, message, timeoutMs = 30000) {
  const started = Date.now();
  let lastError = null;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out: ${message}${lastError ? ` (${lastError.message})` : ''}`);
    }
    await delay(100);
  }
}

function attachOnboarding(timeoutMs = 30000) {
  return attach(baseUrl(port), (target) => target.url.includes('window=onboarding'), {
    timeoutMs,
    message: 'No onboarding WebView target appeared',
  });
}

function attachSettings(timeoutMs = 30000) {
  return attach(baseUrl(port), (target) => target.url.includes('window=settings'), {
    timeoutMs,
    message: 'No Settings WebView target appeared',
  });
}

function attachMain(timeoutMs = 60000) {
  return attach(baseUrl(port), isMainTarget, {
    timeoutMs,
    message: 'No main WebView target appeared',
  });
}

async function waitForNoOnboardingTarget(timeoutMs = 15000) {
  await waitFor(
    async () => {
      const targets = await endpoint(baseUrl(port), '/json/list').catch(() => []);
      return !targets.some((target) => target.url.includes('window=onboarding'));
    },
    'the onboarding window to close',
    timeoutMs
  );
}

function createProfile() {
  return fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_PREFIX));
}

function pendingSettings(extra = {}) {
  return {
    onboarding_completed: false,
    onboarding_step: 0,
    onboarding_samples: true,
    onboarding_revision: 1,
    language: 'en',
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'full',
    startup_with_windows: false,
    auto_check_updates: false,
    hide_on_blur: false,
    hotkey: 'Ctrl+Shift+V',
    view_mode_hotkey: 'Ctrl+M',
    auto_paste: false,
    compact_window_width: 640,
    compact_window_height: 460,
    ...extra,
  };
}

function seedSettings(profile, extra = {}) {
  fs.writeFileSync(
    path.join(profile, 'settings.json'),
    JSON.stringify(pendingSettings(extra), null, 2),
    'utf8'
  );
}

function readSettings(profile) {
  const file = path.join(profile, 'settings.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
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
    return db.prepare('SELECT id, clip_type, text_preview FROM clips WHERE is_deleted = 0 ORDER BY id').all();
  } catch (error) {
    if (/lock|busy/i.test(error.message)) return [];
    throw error;
  } finally {
    db.close();
  }
}

async function waitForLaunchPort(launch, timeoutMs = 120000) {
  const started = Date.now();
  for (;;) {
    try {
      return await waitForPort(baseUrl(port), { timeoutMs: 0 });
    } catch {
      if (launch?.exit) throw new Error(`The app exited before exposing the CDP port\n${launch.output()}`);
      if (Date.now() - started > timeoutMs) {
        throw new Error(
          `CDP port ${port} never came up after ${timeoutMs} ms\n${launch?.output() ?? ''}\n${webview2BrowserArgs()}`
        );
      }
      await delay(250);
    }
  }
}

function startApp(profile) {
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
  const child = spawn(EXE, [], {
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

async function stopApp(pid) {
  killAppUnder(root);
  if (pid) await waitForExit(pid).catch(() => {});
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
      await delay(250);
    }
  }
}

async function exitThroughRequest(session) {
  await session
    .evaluate(`(async () => {
      const internals = window.__TAURI_INTERNALS__;
      if (!internals || typeof internals.invoke !== 'function') return 'NO_TAURI';
      try {
        await internals.invoke('handle_close_choice', { action: 'quit', remember: false });
        return 'OK';
      } catch (error) {
        return 'ERR:' + (error?.message || error);
      }
    })()`)
    .catch(() => undefined);
}

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 },
  Space: { key: ' ', code: 'Space', text: ' ', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 },
};

async function press(session, name, modifiers = 0) {
  const spec = { ...KEYS[name], modifiers };
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', ...spec });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', ...spec });
}

async function waitForShell(session) {
  await waitFor(
    () =>
      session.evaluate(
        `!!document.querySelector('.onboarding-shell[data-onboarding-step]') && !!document.querySelector('#onboarding-title')`
      ),
    'the onboarding shell to render'
  );
  await delay(350);
}

async function headingText(session) {
  return session.evaluate(`document.querySelector('#onboarding-title')?.textContent?.trim() ?? ''`);
}

async function activeProbe(session) {
  return session.evaluate(`(() => {
    const el = document.activeElement;
    return {
      tag: el?.tagName ?? '',
      id: el?.id ?? '',
      className: typeof el?.className === 'string' ? el.className : '',
      text: (el?.textContent || '').trim().slice(0, 120),
      inside: !!el?.closest?.('.onboarding-shell'),
    };
  })()`);
}

async function setViewport(session, width, height) {
  await session.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await delay(150);
}

async function clearViewport(session) {
  await session.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
  await delay(100);
}

async function measureLayout(session) {
  return session.evaluate(`(() => {
    const shell = document.querySelector('.onboarding-shell');
    const content = document.querySelector('.onboarding-content');
    const footer = document.querySelector('.onboarding-footer');
    const lang = [...document.querySelectorAll('.onboarding-language-grid .onboarding-choice')];
    const shellRect = shell.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    const tops = lang.map((el) => Math.round(el.getBoundingClientRect().top));
    return {
      langCount: lang.length,
      oneRow: tops.length === 6 && new Set(tops).size === 1,
      langInside: lang.every((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= contentRect.left - 1 && r.right <= contentRect.right + 1;
      }),
      langClipped: lang.some((el) => el.scrollWidth > el.clientWidth + 1),
      horizontalOverflow:
        shell.scrollWidth > shell.clientWidth + 1 ||
        content.scrollWidth > content.clientWidth + 1 ||
        document.documentElement.scrollWidth > window.innerWidth + 1,
      footerVisible:
        footerRect.top >= shellRect.top - 0.5 &&
        footerRect.bottom <= shellRect.bottom + 0.5 &&
        footerRect.left >= shellRect.left - 0.5 &&
        footerRect.right <= shellRect.right + 0.5,
      step: shell.dataset.onboardingStep,
    };
  })()`);
}

async function clickText(session, selector, text) {
  const result = await session.evaluate(`(() => {
    const target = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find((el) => (el.textContent || '').includes(${JSON.stringify(text)}));
    if (!target) return false;
    target.click();
    return true;
  })()`);
  assert(result, `Could not click ${selector} containing ${text}`);
}

async function waitForStep(session, step) {
  await waitFor(
    () => session.evaluate(`document.querySelector('.onboarding-shell')?.dataset.onboardingStep === '${step}'`),
    `onboarding step ${step}`
  );
  await delay(150);
}

async function clickNext(session) {
  const clicked = await session.evaluate(`(() => {
    const button = document.querySelector('.onboarding-next');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  assert(clicked, 'Next/primary button was not clickable');
}

async function testLayoutAndThemes(session) {
  // Native request size. One row of six language cards, no clipped footer.
  await setViewport(session, 920, 640);
  await clickText(session, '.onboarding-language-grid .onboarding-choice', 'English');
  await delay(200);
  let layout = await measureLayout(session);
  assert(layout.langCount === 6 && layout.oneRow, `language cards are not one row at 920px: ${JSON.stringify(layout)}`);
  assert(layout.langInside && !layout.langClipped, `language cards overflow at 920px: ${JSON.stringify(layout)}`);
  assert(!layout.horizontalOverflow, `horizontal overflow at 920px: ${JSON.stringify(layout)}`);
  assert(layout.footerVisible, `footer clipped at 920px: ${JSON.stringify(layout)}`);

  // 1024x768 at 125% scaling leaves about 819x614 DIPs; the window clamps to
  // 787x544 with the 16 px margin. Check every shipped language.
  await setViewport(session, 787, 544);
  for (const language of LANGS) {
    await clickText(session, '.onboarding-language-grid .onboarding-choice', language.label);
    await delay(220);
    layout = await measureLayout(session);
    assert(layout.oneRow && layout.langInside && !layout.langClipped, `${language.code}: language row layout broke: ${JSON.stringify(layout)}`);
    assert(!layout.horizontalOverflow, `${language.code}: horizontal overflow: ${JSON.stringify(layout)}`);
    assert(layout.footerVisible, `${language.code}: footer clipped: ${JSON.stringify(layout)}`);
  }

  // Every theme applies live without horizontal overflow. Restore English and
  // leave Light selected for the finish assertions.
  await clickText(session, '.onboarding-language-grid .onboarding-choice', 'English');
  await delay(200);
  const themeCount = await session.evaluate(`document.querySelectorAll('.onboarding-themes [role="radio"]').length`);
  assert(themeCount === 4, `expected 4 theme cards, found ${themeCount}`);
  for (let index = 0; index < themeCount; index++) {
    await session.evaluate(`document.querySelectorAll('.onboarding-themes [role="radio"]')[${index}]?.click()`);
    await delay(160);
    layout = await measureLayout(session);
    assert(!layout.horizontalOverflow && layout.footerVisible, `theme ${index} broke layout: ${JSON.stringify(layout)}`);
  }
  await session.evaluate(`document.querySelectorAll('.onboarding-themes [role="radio"]')[2]?.click()`);
  await delay(200);
  const lightActive = await session.evaluate(`document.documentElement.classList.contains('light')`);
  assert(lightActive, 'selecting the Light theme did not update the live theme');

  // Smallest supported fallback window: German is the longest translation.
  await setViewport(session, 640, 480);
  await clickText(session, '.onboarding-language-grid .onboarding-choice', 'Deutsch');
  await delay(220);
  layout = await measureLayout(session);
  assert(!layout.horizontalOverflow, `640x480 German horizontal overflow: ${JSON.stringify(layout)}`);
  assert(layout.footerVisible, `640x480 German footer clipped: ${JSON.stringify(layout)}`);
  await clickText(session, '.onboarding-language-grid .onboarding-choice', 'English');
  await delay(220);
  await clearViewport(session);
}

async function lockSettingsFile(profile) {
  fs.chmodSync(path.join(profile, 'settings.json'), 0o444);
}

async function unlockSettingsFile(profile) {
  try {
    fs.chmodSync(path.join(profile, 'settings.json'), 0o666);
  } catch {
    /* already writable or removed */
  }
}

async function scenarioFinishAndReplay() {
  const profile = createProfile();
  let pid = null;
  let onboarding = null;
  let main = null;
  let settings = null;
  try {
    killAppUnder(root);
    await pickPort();
    seedSettings(profile);
    const launch = startApp(profile);
    pid = launch.pid;
    await waitForLaunchPort(launch);
    onboarding = await attachOnboarding();
    await waitForShell(onboarding);

    const pageErrors = [];
    onboarding.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') {
        pageErrors.push(message.params?.exceptionDetails?.text ?? 'exception');
      }
    });

    // Dialog semantics, three-step chrome, labels and action badges.
    const chrome = await onboarding.evaluate(`(() => {
      const shell = document.querySelector('.onboarding-shell');
      const title = document.querySelector('#onboarding-title');
      const progress = [...document.querySelectorAll('.onboarding-progress-step')];
      const next = document.querySelector('.onboarding-next');
      const skip = document.querySelector('.onboarding-skip');
      return {
        role: shell.getAttribute('role'),
        modal: shell.getAttribute('aria-modal'),
        labelledby: shell.getAttribute('aria-labelledby'),
        titleId: title?.id,
        title: title?.textContent?.trim(),
        steps: progress.length,
        current: progress.filter((b) => b.getAttribute('aria-current') === 'step').length,
        stepText: document.querySelector('.onboarding-progress-text')?.textContent?.trim(),
        nextText: next?.textContent?.trim(),
        nextDisabled: next?.disabled,
        nextHasGlyph: !!next?.querySelector('svg'),
        skipText: skip?.textContent?.trim(),
        skipHasEsc: (skip?.textContent || '').includes('Esc'),
        backDisabled: document.querySelector('.onboarding-back')?.disabled,
      };
    })()`);
    assert(chrome.role === 'dialog' && chrome.modal === 'true', `dialog semantics missing: ${JSON.stringify(chrome)}`);
    assert(chrome.labelledby === 'onboarding-title' && chrome.titleId === 'onboarding-title', 'dialog is not labelled by its heading');
    assert(chrome.title === 'Welcome to CyberPaste', `unexpected first heading: ${chrome.title}`);
    assert(chrome.steps === 3 && chrome.current === 1, `expected three steps with one current: ${JSON.stringify(chrome)}`);
    assert(chrome.stepText === 'Step 1 of 3', `step counter wrong: ${chrome.stepText}`);
    assert(chrome.nextText.includes('Next') && chrome.nextHasGlyph, `Next action/badge wrong: ${JSON.stringify(chrome)}`);
    assert(chrome.skipText.includes('Skip') && chrome.skipHasEsc, `Skip badge wrong: ${JSON.stringify(chrome)}`);
    assert(chrome.backDisabled === true, 'Back must be disabled on the first step');

    // Initial focus is the step heading, never close/skip.
    await waitFor(
      async () => {
        const probe = await activeProbe(onboarding);
        return probe.id === 'onboarding-title' && probe.inside;
      },
      'initial focus on the step heading'
    );

    // Tab is trapped inside the dialog and wraps both ways.
    await onboarding.evaluate(`document.querySelector('.onboarding-next').focus()`);
    await press(onboarding, 'Tab');
    let probe = await activeProbe(onboarding);
    assert(probe.inside && probe.className.includes('onboarding-close'), `Tab did not wrap to close: ${JSON.stringify(probe)}`);
    await press(onboarding, 'Tab', 8);
    probe = await activeProbe(onboarding);
    assert(probe.inside && probe.className.includes('onboarding-next'), `Shift+Tab did not wrap to primary: ${JSON.stringify(probe)}`);

    // Language switches live and the dialog heading follows it.
    await clickText(onboarding, '.onboarding-language-grid .onboarding-choice', 'Español');
    await waitFor(
      async () => (await headingText(onboarding)).startsWith('Te damos la bienvenida'),
      'Spanish heading after choosing Español'
    );
    await clickText(onboarding, '.onboarding-language-grid .onboarding-choice', 'English');
    await waitFor(
      async () => (await headingText(onboarding)) === 'Welcome to CyberPaste',
      'English heading after choosing English'
    );
    await testLayoutAndThemes(onboarding);

    // Enter on the heading advances; focus moves to the new heading.
    await onboarding.evaluate(`document.querySelector('#onboarding-title').focus()`);
    await press(onboarding, 'Enter');
    await waitForStep(onboarding, 1);
    assert((await headingText(onboarding)) === 'View and sample clips', 'step 2 heading did not appear');
    await waitFor(
      async () => (await activeProbe(onboarding)).id === 'onboarding-title',
      'focus on the step 2 heading'
    );

    // Checkbox defaults on, handles Space itself, and Enter does not advance.
    const initialSamples = await onboarding.evaluate(
      `document.querySelector('label.onboarding-samples input')?.checked`
    );
    assert(initialSamples === true, 'sample clips must default to enabled');
    await onboarding.evaluate(`document.querySelector('label.onboarding-samples input').focus()`);
    await press(onboarding, 'Enter');
    await delay(150);
    assert(
      (await onboarding.evaluate(`document.querySelector('.onboarding-shell').dataset.onboardingStep`)) === '1',
      'Enter on the checkbox advanced the step'
    );
    await press(onboarding, 'Space');
    await waitFor(
      () => onboarding.evaluate(`document.querySelector('label.onboarding-samples input')?.checked === false`),
      'Space to uncheck sample clips'
    );
    await press(onboarding, 'Space');
    await waitFor(
      () => onboarding.evaluate(`document.querySelector('label.onboarding-samples input')?.checked === true`),
      'Space to re-check sample clips'
    );

    // Failed draft save keeps the flow open; Retry writes the choice. A
    // read-only settings.json makes the real persistence layer fail.
    await lockSettingsFile(profile);
    await onboarding.evaluate(`document.querySelectorAll('.onboarding-view-choice')[0]?.click()`);
    await waitFor(
      () => onboarding.evaluate(`!!document.querySelector('.onboarding-error[role="alert"]')`),
      'the save error banner'
    );
    assert(
      readSettings(profile)?.view_mode === 'full',
      'a failed draft save must not mark the choice saved on disk'
    );
    await unlockSettingsFile(profile);
    const retryClicked = await onboarding.evaluate(`(() => {
      const button = document.querySelector('.onboarding-error button');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    assert(retryClicked, 'Retry button missing from the save error banner');
    await waitFor(
      () => onboarding.evaluate(`!document.querySelector('.onboarding-error')`),
      'the save error banner to clear after Retry'
    );
    await waitFor(
      () => readSettings(profile)?.view_mode === 'compact',
      'the retried draft save to reach disk'
    );

    // Finish failure keeps the window open; Retry completes it. Lock the file
    // only after step 2 is saved so the completion write is what fails.
    await clickNext(onboarding);
    await waitForStep(onboarding, 2);
    await waitFor(
      () => readSettings(profile)?.onboarding_step === 2,
      'the saved ready step before completion'
    );
    const ready = await onboarding.evaluate(`(() => {
      const next = document.querySelector('.onboarding-next');
      return {
        title: document.querySelector('#onboarding-title')?.textContent?.trim(),
        nextText: next?.textContent?.trim(),
        samplesPresent: !!document.querySelector('label.onboarding-samples'),
      };
    })()`);
    assert(ready.title === 'CyberPaste is ready', `ready heading wrong: ${ready.title}`);
    assert(ready.nextText.includes('Get started'), `final action label wrong: ${ready.nextText}`);
    assert(!ready.samplesPresent, 'sample clips belong on step 2, not the ready step');
    await lockSettingsFile(profile);
    await clickNext(onboarding);
    await waitFor(
      () => onboarding.evaluate(`!!document.querySelector('.onboarding-error[role="alert"]')`),
      'the completion error banner'
    );
    assert(readSettings(profile)?.onboarding_completed === false, 'failed completion must stay pending');
    await unlockSettingsFile(profile);
    await onboarding.evaluate(`document.querySelector('.onboarding-error button')?.click()`);
    await waitForNoOnboardingTarget();
    await waitFor(
      () => {
        const settingsNow = readSettings(profile);
        return settingsNow?.onboarding_completed === true;
      },
      'completion to persist in settings.json'
    );
    await waitFor(() => readClips(profile).length === 5, 'five localized sample clips in the database');
    const saved = readSettings(profile);
    assert(saved.language === 'en', `chosen language was not saved: ${saved.language}`);
    assert(saved.theme === 'light', `chosen theme was not saved: ${saved.theme}`);
    assert(saved.tint === 'cyan', `chosen tint was not saved: ${saved.tint}`);
    assert(saved.view_mode === 'compact', `chosen view mode was not saved: ${saved.view_mode}`);
    assert(saved.onboarding_samples === true, 'sample-clips choice was not saved');
    assert(saved.startup_with_windows === false, 'fresh install/onboarding must not enable startup');
    onboarding.close();
    onboarding = null;

    // Main window and Settings replay.
    main = await attachMain();
    await waitFor(
      () => main.evaluate(`!!document.querySelector('[data-el="app-window"]')`),
      'the main window shell after onboarding'
    );
    const opened = await main.evaluate(`(async () => {
      try { await window.__TAURI_INTERNALS__.invoke('open_settings'); return true; }
      catch { return false; }
    })()`);
    assert(opened, 'could not open the Settings window');
    settings = await attachSettings();
    await waitFor(
      () =>
        settings.evaluate(
          `[...document.querySelectorAll('button')].some((b) => (b.textContent || '').includes('Show welcome guide'))`
        ),
      'the Settings Welcome guide row'
    );
    await clickText(settings, 'button', 'Show welcome guide');
    const replay = await attachOnboarding();
    await waitForShell(replay);
    const replayStart = await replay.evaluate(`(() => ({
      step: document.querySelector('.onboarding-shell')?.dataset.onboardingStep,
      lang: document.querySelector('.onboarding-language-grid [role="radio"][aria-checked="true"]')?.textContent?.trim(),
      theme: document.querySelector('.onboarding-themes [role="radio"][aria-checked="true"]')?.textContent?.trim(),
      samples: !!document.querySelector('label.onboarding-samples'),
    }))()`);
    assert(replayStart.step === '0', `replay must start at step 1: ${JSON.stringify(replayStart)}`);
    assert(replayStart.lang === 'English', `replay language wrong: ${JSON.stringify(replayStart)}`);
    assert(replayStart.theme?.includes('Light'), `replay theme wrong: ${JSON.stringify(replayStart)}`);
    assert(!replayStart.samples, 'replay must not offer sample-clip insertion on step 1');
    await clickNext(replay);
    await waitForStep(replay, 1);
    const replayView = await replay.evaluate(`(() => ({
      compact: document.querySelectorAll('.onboarding-view-choice')[0]?.getAttribute('aria-checked'),
      samples: !!document.querySelector('label.onboarding-samples'),
    }))()`);
    assert(replayView.compact === 'true', `replay view was not compact: ${JSON.stringify(replayView)}`);
    assert(!replayView.samples, 'replay must not show the sample-clips checkbox');
    await clickNext(replay);
    await waitForStep(replay, 2);
    const replayCloseLabel = await replay.evaluate(
      `document.querySelector('.onboarding-next')?.textContent?.trim()`
    );
    assert(replayCloseLabel.includes('Close'), `replay final action should read Close, got ${replayCloseLabel}`);
    const clipsBeforeReplayClose = readClips(profile).length;
    await replay.evaluate(`document.querySelector('.onboarding-next')?.click()`);
    await waitForNoOnboardingTarget();
    replay.close();
    await delay(400);
    assert(readClips(profile).length === clipsBeforeReplayClose, 'replay changed the clip history');
    const afterReplay = readSettings(profile);
    assert(afterReplay.language === saved.language, 'replay changed the language');
    assert(afterReplay.theme === saved.theme, 'replay changed the theme');
    assert(afterReplay.tint === saved.tint, 'replay changed the tint');
    assert(afterReplay.view_mode === saved.view_mode, 'replay changed the view');
    assert(afterReplay.onboarding_completed === true, 'replay changed completion');
    await waitFor(
      () => settings.evaluate(`document.hasFocus()`),
      'focus to return to the Settings window after replay'
    );
    assert(pageErrors.length === 0, `onboarding renderer errors: ${pageErrors.join('; ')}`);

    settings.close();
    settings = null;
    await exitThroughRequest(main);
    await waitForExit(pid, 15000);
    main.close();
    main = null;
    pid = null;
    console.log('PASS onboarding finish, failure retry, layout, keyboard and replay');
  } finally {
    if (onboarding) onboarding.close();
    if (settings) settings.close();
    if (main) main.close();
    await unlockSettingsFile(profile);
    await stopApp(pid);
    await removeProfile(profile);
  }
}

async function runExitScenario(name, trigger, { relaunchCheck = false } = {}) {
  const profile = createProfile();
  let pid = null;
  let onboarding = null;
  let main = null;
  try {
    killAppUnder(root);
    await pickPort();
    seedSettings(profile);
    let launch = startApp(profile);
    pid = launch.pid;
    await waitForLaunchPort(launch);
    onboarding = await attachOnboarding();
    await waitForShell(onboarding);
    if (trigger === 'skip') {
      await onboarding.evaluate(`document.querySelector('.onboarding-skip')?.click()`);
    } else if (trigger === 'escape') {
      await press(onboarding, 'Escape');
    } else if (trigger === 'close') {
      await onboarding.evaluate(`document.querySelector('.onboarding-close')?.click()`);
    } else if (trigger === 'native-close') {
      const closed = await onboarding.evaluate(`(async () => {
        try {
          await window.__TAURI__.window.getCurrentWindow().close();
          return true;
        } catch {
          return false;
        }
      })()`);
      assert(closed, 'native window close API was unavailable');
    } else {
      throw new Error(`Unknown exit trigger ${trigger}`);
    }
    await waitForNoOnboardingTarget();
    await waitFor(
      () => readSettings(profile)?.onboarding_completed === true,
      `${name}: completion persisted after exit`
    );
    assert(readClips(profile).length === 0, `${name}: skipping/early exit must not seed sample clips`);
    const saved = readSettings(profile);
    assert(saved.onboarding_samples === true, `${name}: sample preference was not preserved`);
    assert(saved.startup_with_windows === false, `${name}: exit must not enable startup`);
    onboarding.close();
    onboarding = null;

    await exitThroughRequest(await attachMain().then((s) => {
      main = s;
      return s;
    }));
    await waitForExit(pid, 15000);
    main.close();
    main = null;
    pid = null;

    if (relaunchCheck) {
      launch = startApp(profile);
      pid = launch.pid;
      await waitForLaunchPort(launch);
      main = await attachMain();
      await waitFor(
        () => main.evaluate(`!!document.querySelector('[data-el="app-window"]')`),
        `${name}: main window after relaunch`
      );
      const targets = await endpoint(baseUrl(port), '/json/list');
      assert(!targets.some((target) => target.url.includes('window=onboarding')), 'onboarding reopened after completion');
      await exitThroughRequest(main);
      await waitForExit(pid, 15000);
      main.close();
      main = null;
      pid = null;
    }
    console.log(`PASS onboarding exit path: ${name}`);
  } finally {
    if (onboarding) onboarding.close();
    if (main) main.close();
    await unlockSettingsFile(profile);
    await stopApp(pid);
    await removeProfile(profile);
  }
}

async function main() {
  await scenarioFinishAndReplay();
  await runExitScenario('skip', 'skip', { relaunchCheck: true });
  await runExitScenario('escape', 'escape');
  await runExitScenario('close button', 'close');
  await runExitScenario('native close', 'native-close');
  console.log('E2E PASS: CyberPaste onboarding standard');
}

const keepAlive = setInterval(() => {}, 1000);
main()
  .catch((error) => {
    console.error('E2E FAIL:', error?.stack || error?.message || error);
    process.exitCode = 1;
  })
  .finally(() => clearInterval(keepAlive));
