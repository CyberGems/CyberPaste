#!/usr/bin/env node
/**
 * Runtime regression check for the hover-only Full peek (over CDP).
 *
 * The Full peek must open only when the pointer rests inside the card preview:
 * selecting/focusing a card, clicking its header, or toggling selection with
 * Ctrl+Space must never open it.
 * The peek text must also stay larger than the card text, and the Copy/Paste
 * hover actions must keep their icons still (no extra opacity/backdrop layer).
 *
 * GUI-only and opt-in, so it never runs in headless CI:
 *   node scripts/check-peek-cdp.mjs
 *   npm run test:peek-cdp
 *   CYBERPASTE_GUI_CHECKS=1 node scripts/smoke.mjs
 *
 * It stops the running dev app of this checkout and starts a throwaway QA
 * profile in %TEMP%/cyberpaste-peek-cdp (reusing the dev server on 1420 when
 * it is up). Restart `npm run tauri dev` afterwards. The check writes long
 * test text to the system clipboard and restores the previous text clipboard
 * when it finishes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  attach,
  baseUrl,
  isMainTarget,
  killAppUnder,
  killProcessTree,
  waitFor,
  waitForPort,
} from './lib/cdp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'CyberPaste.exe');
const dataDir = path.join(os.tmpdir(), 'cyberpaste-peek-cdp');
const PORT = 9231;
const DEV_URL = 'http://127.0.0.1:1420/';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let child = null;
let previousClipboard = '';

function powershell(command) {
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function readClipboardText() {
  try {
    return powershell(
      'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::GetText()'
    );
  } catch {
    return '';
  }
}

function writeClipboardText(text) {
  const encoded = Buffer.from(text, 'utf8').toString('base64');
  powershell(
    "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::SetText([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" +
      encoded +
      "')))"
  );
}

function seedProfile() {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const settings = {
    onboarding_completed: true,
    onboarding_step: 3,
    onboarding_samples: false,
    language: 'es',
    theme: 'cyberpaste',
    view_mode: 'full',
    startup_with_windows: false,
    auto_check_updates: false,
    hide_on_blur: false,
    hotkey: 'disabled',
    view_mode_hotkey: 'disabled',
    auto_paste: false,
    pinned: true,
    single_click_paste: false,
    full_peek_enabled: true,
  };
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(settings, null, 2), 'utf8');
}

async function devServerRunning() {
  try {
    const response = await fetch(DEV_URL);
    return response.ok;
  } catch {
    return false;
  }
}

async function launch() {
  const env = {
    ...process.env,
    CYBERPASTE_USER_DATA_DIR: dataDir,
    CYBERPASTE_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${PORT}`,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  };
  if ((await devServerRunning()) && fs.existsSync(exePath)) {
    // Reuse the running Vite server: only the app process is replaced.
    child = spawn(exePath, [], { cwd: root, detached: true, stdio: 'ignore', env });
  } else {
    child = spawn('cmd.exe', ['/c', 'npm run tauri -- dev'], {
      cwd: root,
      detached: true,
      stdio: 'ignore',
      env,
    });
  }
  child.unref();
}

function cleanup() {
  killAppUnder(root);
  if (child) {
    killProcessTree(child.pid);
    child = null;
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
  if (previousClipboard) {
    try {
      writeClipboardText(previousClipboard);
    } catch {
      /* best effort: the previous clipboard text may be gone */
    }
  }
}

const same = (a, b) => a.every((value, index) => Math.abs(value - b[index]) < 0.01);

async function main() {
  const failures = [];
  const fail = (message) => {
    failures.push(message);
    console.log('FAIL', message);
  };

  killAppUnder(root);
  seedProfile();
  previousClipboard = readClipboardText();
  await launch();
  const base = baseUrl(PORT);
  await waitForPort(base, { timeoutMs: 300000, pollMs: 300 });
  const session = await attach(base, isMainTarget, { timeoutMs: 120000 });
  const evaluate = (expression) => session.evaluate(expression);

  const move = (x, y) =>
    session.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      screenX: x,
      screenY: y,
      button: 'none',
    });
  const click = async (x, y, modifiers = 0) => {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await session.send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        screenX: x,
        screenY: y,
        button: 'left',
        clickCount: 1,
        modifiers,
      });
    }
  };
  const pressCtrlSpace = async () => {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await session.send('Input.dispatchKeyEvent', {
        type,
        key: ' ',
        code: 'Space',
        windowsVirtualKeyCode: 32,
        nativeVirtualKeyCode: 32,
        modifiers: 2,
      });
    }
  };
  const neutral = async () => {
    const point = await evaluate('({ x: Math.round(window.innerWidth / 2), y: 16 })');
    await move(point.x, point.y);
    await delay(120);
  };

  try {
    await waitFor(
      () => evaluate(`!!document.querySelector('[data-clip-list="true"]')`),
      'the Full list',
      {
        timeoutMs: 60000,
        pollMs: 250,
      }
    );

    const longText =
      'CDP peek check, texto largo para desbordar la card y abrir el peek flotante. ';
    for (let i = 0; i < 3; i++) {
      writeClipboardText(`CDP peek ${i + 1} — ${longText.repeat(8)}`);
      await delay(900);
    }
    await waitFor(
      () =>
        evaluate(
          `document.querySelectorAll('[data-el="clip-card"] [data-el="clip-card-text"]').length >= 3`
        ),
      'three captured text cards',
      { timeoutMs: 20000, pollMs: 250 }
    );
    await delay(800);

    const target = await evaluate(`(() => {
      for (const card of document.querySelectorAll('[data-el="clip-card"]')) {
        const content = card.querySelector('[data-el="clip-card-content"]');
        const text = card.querySelector('[data-el="clip-card-text"]');
        const header = card.querySelector('[data-el="clip-card-header"]');
        const wrapper = text ? text.parentElement : null;
        if (!content || !text || !header || !wrapper) continue;
        if (wrapper.scrollHeight <= wrapper.clientHeight + 1) continue;
        const cr = content.getBoundingClientRect();
        const hr = header.getBoundingClientRect();
        if (cr.top < 80 || cr.bottom > window.innerHeight - 20) continue;
        return {
          id: card.getAttribute('data-clip-id'),
          content: { x: cr.x, y: cr.y, w: cr.width, h: cr.height },
          header: { x: hr.x, y: hr.y, w: hr.width, h: hr.height },
        };
      }
      return null;
    })()`);
    if (!target) throw new Error('No overflowing text card found');

    // 1. Selecting/focusing the card (pointer away from the preview) must not peek.
    await neutral();
    await click(target.content.x + target.content.w / 2, target.content.y + target.content.h / 2);
    await delay(150);
    await neutral();
    await delay(950);
    const focused = await evaluate(`(() => {
      const inner = document.querySelector('[data-el="clip-card-inner"][tabindex="0"]');
      if (!inner) return false;
      inner.focus();
      return document.activeElement === inner;
    })()`);
    await delay(1100);
    const peekAfterFocus = await evaluate(`!!document.querySelector('[data-el="full-peek"]')`);
    if (!focused) fail('The selected card did not take keyboard focus');
    if (peekAfterFocus)
      fail('Focus/selection opened the peek without pointer hover in the preview');
    else console.log('ok focus/selection with pointer outside the preview: no peek');

    // 2. Clicking the card header (pointer on a control, not the preview) must
    //    not peek, and the header icons must stay visible on hover.
    const headerX = target.header.x + target.header.w - 12;
    const headerY = target.header.y + target.header.h / 2;
    await move(headerX, headerY);
    await delay(250);
    const headerIconOpacity = await evaluate(`(() => {
      const card = document.querySelector('[data-clip-id=${JSON.stringify(target.id)}]');
      const header = card?.querySelector('[data-el="clip-card-header"]');
      if (!header) return null;
      return [...header.querySelectorAll('img')].map((icon) => {
        let el = icon;
        let opacity = 1;
        while (el && el !== header) {
          opacity = Math.min(opacity, parseFloat(getComputedStyle(el).opacity));
          el = el.parentElement;
        }
        return opacity;
      });
    })()`);
    if (!headerIconOpacity || headerIconOpacity.length === 0) {
      fail('No header source icon found on the card');
    } else if (headerIconOpacity.some((opacity) => opacity < 0.99)) {
      fail(`Header icons are hidden on hover (${headerIconOpacity.join(', ')})`);
    } else {
      console.log('ok header icons stay visible on hover');
    }
    await click(headerX, headerY);
    await delay(1100);
    const overHeader = await evaluate(
      `!!document.elementFromPoint(${headerX}, ${headerY})?.closest('[data-el="clip-card-header"]')`
    );
    const peekAfterHeader = await evaluate(`!!document.querySelector('[data-el="full-peek"]')`);
    if (!overHeader) fail('The pointer was not over the card header after the click');
    if (peekAfterHeader)
      fail('Clicking the card header opened the peek with the pointer on the control');
    else console.log('ok card header click with pointer on the control: no peek');

    // 2b. Hovering the source app icon shows its filter tooltip.
    const sourcePoint = await evaluate(`(() => {
      const card = document.querySelector('[data-clip-id=${JSON.stringify(target.id)}]');
      const img = card?.querySelector('[data-el="clip-card-header"] button img');
      if (!img) return null;
      const r = img.closest('button').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!sourcePoint) {
      fail('No source app icon button found in the header');
    } else {
      await move(sourcePoint.x, sourcePoint.y);
      await delay(150);
      await move(sourcePoint.x + 2, sourcePoint.y);
      await delay(500);
      const tooltip = await evaluate(
        `document.querySelector('[role="tooltip"]')?.textContent?.trim() || ''`
      );
      if (!tooltip) fail('Hovering the source app icon did not show its tooltip');
      else console.log(`ok source icon tooltip: ${tooltip}`);
    }

    // 3. Ctrl+Space toggles the current card's selection and shows its small indicator.
    await neutral();
    await delay(200);
    const indicatorSelector = `[data-clip-id=${JSON.stringify(target.id)}] [data-el="clip-card-selected-indicator"]`;
    await pressCtrlSpace();
    await delay(300);
    const selectedByShortcut = await evaluate(`!!document.querySelector('${indicatorSelector}')`);
    const peekAfterShortcut = await evaluate(`!!document.querySelector('[data-el="full-peek"]')`);
    if (!selectedByShortcut) fail('Ctrl+Space did not show the selected indicator on the card');
    else console.log('ok Ctrl+Space selects the current card');
    if (peekAfterShortcut) fail('Ctrl+Space opened the peek without pointer hover');
    await pressCtrlSpace();
    await delay(300);
    const deselectedByShortcut = await evaluate(`!!document.querySelector('${indicatorSelector}')`);
    if (deselectedByShortcut) fail('Ctrl+Space did not toggle the selection off');
    else console.log('ok Ctrl+Space deselects the current card');

    // 3b. Clicking a card's selected indicator removes only that card from the set.
    await neutral();
    const other = await evaluate(`(() => {
      for (const card of document.querySelectorAll('[data-el="clip-card"]')) {
        if (card.getAttribute('data-clip-id') === ${JSON.stringify(target.id)}) continue;
        const content = card.querySelector('[data-el="clip-card-content"]');
        if (!content) continue;
        const r = content.getBoundingClientRect();
        if (r.top < 80 || r.bottom > window.innerHeight - 20 || r.width < 20) continue;
        return {
          id: card.getAttribute('data-clip-id'),
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
        };
      }
      return null;
    })()`);
    if (!other) {
      fail('No second card found to test the selected indicator click');
    } else {
      await pressCtrlSpace();
      await delay(250);
      await click(other.x, other.y, 2);
      await delay(250);
      const otherIndicatorSelector = `[data-clip-id=${JSON.stringify(other.id)}] [data-el="clip-card-selected-indicator"]`;
      const indicatorPoint = await evaluate(`(() => {
        const el = document.querySelector('${indicatorSelector}');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (!indicatorPoint) {
        fail('The selected indicator was not visible before clicking it');
      } else {
        await click(indicatorPoint.x, indicatorPoint.y);
        await delay(250);
        const afterClick = await evaluate(`({
          targetSelected: !!document.querySelector('${indicatorSelector}'),
          otherSelected: !!document.querySelector(${JSON.stringify(otherIndicatorSelector)}),
        })`);
        if (afterClick.targetSelected) fail('Clicking the indicator did not deselect its card');
        if (!afterClick.otherSelected)
          fail('Clicking the indicator deselected more than its own card');
        if (!afterClick.targetSelected && afterClick.otherSelected) {
          console.log('ok clicking a selected indicator removes only that card');
        }
      }
      // Clear the remaining selection so later steps start clean.
      const otherPoint = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(otherIndicatorSelector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (otherPoint) {
        await click(otherPoint.x, otherPoint.y);
        await delay(250);
      }
    }

    // 4. Resting the pointer inside the preview opens the peek, with larger text.
    await neutral();
    await delay(200);
    const previewX = target.content.x + Math.min(48, target.content.w / 2);
    const previewY = target.content.y + Math.min(32, target.content.h / 2);
    await move(previewX, previewY);
    await delay(80);
    // A second move arms the hover after the window opens or the view resets.
    await move(previewX + 2, previewY + 2);
    await delay(1300);
    const peek = await evaluate(`(() => {
      const rootEl = document.querySelector('[data-el="full-peek"]');
      if (!rootEl) return null;
      const peekPre = rootEl.querySelector('[data-el="full-peek-text"] pre');
      const cardPre = document.querySelector('[data-el="clip-card-text"]');
      return {
        peekText: peekPre ? parseFloat(getComputedStyle(peekPre).fontSize) : 0,
        cardText: cardPre ? parseFloat(getComputedStyle(cardPre).fontSize) : 0,
      };
    })()`);
    if (!peek) fail('Hovering the card preview did not open the peek');
    else {
      console.log(
        `ok preview hover opens the peek (peek ${peek.peekText}px > card ${peek.cardText}px)`
      );
      if (!(peek.peekText > peek.cardText)) {
        fail(`Peek text (${peek.peekText}px) is not larger than card text (${peek.cardText}px)`);
      }
    }
    await neutral();
    await delay(450);
    const peekAfterLeave = await evaluate(`!!document.querySelector('[data-el="full-peek"]')`);
    if (peekAfterLeave) fail('Moving the pointer off the card did not close the peek');
    else console.log('ok moving the pointer off the card closes the peek');

    // 5. The Copy/Paste hover action icons must not shift or gain a paint layer on hover.
    await neutral();
    await move(target.header.x + target.header.w - 12, target.header.y + target.header.h / 2);
    await delay(350);
    const buttons = await evaluate(`(() => {
      const card = document.querySelector('[data-clip-id=${JSON.stringify(target.id)}]');
      const actions = card?.querySelector('[data-el="clip-card-hover-actions"]');
      if (!actions) return null;
      return [...actions.querySelectorAll(':scope > button')].slice(0, 2).map((button) => {
        const r = button.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
    })()`);
    if (!buttons || buttons.length < 2) {
      fail('The Copy/Paste hover actions did not appear on the card');
    } else {
      const measureButton = (index) =>
        evaluate(`(() => {
          const card = document.querySelector('[data-clip-id=${JSON.stringify(target.id)}]');
          const actions = card?.querySelector('[data-el="clip-card-hover-actions"]');
          const button = actions ? [...actions.querySelectorAll(':scope > button')][${index}] : null;
          if (!button) return null;
          const icon = button.querySelector('svg');
          const text = button.querySelector('span');
          const br = button.getBoundingClientRect();
          const ir = icon.getBoundingClientRect();
          const tr = text.getBoundingClientRect();
          const bs = getComputedStyle(button);
          const is = getComputedStyle(icon);
          return {
            button: [br.x, br.y, br.width, br.height],
            icon: [ir.x, ir.y, ir.width, ir.height],
            text: [tr.x, tr.y, tr.width, tr.height],
            iconOpacity: is.opacity,
            iconTransform: is.transform,
            buttonTransform: bs.transform,
            backdropFilter: bs.backdropFilter,
          };
        })()`);

      for (const [index, name] of [
        [0, 'Copy'],
        [1, 'Paste'],
      ]) {
        await neutral();
        await move(target.header.x + target.header.w - 12, target.header.y + target.header.h / 2);
        await delay(250);
        const before = await measureButton(index);
        await move(buttons[index].x, buttons[index].y);
        await delay(350);
        const after = await measureButton(index);
        if (!before || !after) {
          fail(`${name}: could not measure the hover action`);
          continue;
        }
        if (!same(before.button, after.button)) fail(`${name}: the button moved on hover`);
        if (!same(before.icon, after.icon)) fail(`${name}: the icon moved on hover`);
        if (!same(before.text, after.text)) fail(`${name}: the label moved on hover`);
        if (after.iconOpacity !== '1')
          fail(`${name}: the icon still renders at opacity ${after.iconOpacity}`);
        if (after.iconTransform !== 'none' || after.buttonTransform !== 'none') {
          fail(`${name}: the hover action has a transform on hover`);
        }
        if (after.backdropFilter !== 'none') {
          fail(`${name}: the hover action still uses backdrop-filter (${after.backdropFilter})`);
        }
        if (
          same(before.button, after.button) &&
          same(before.icon, after.icon) &&
          same(before.text, after.text)
        ) {
          console.log(`ok ${name} hover: icon and label stay still`);
        }
      }
    }
  } finally {
    session.close();
  }

  if (failures.length) {
    console.error(`PEEK CDP FAIL (${failures.length})`);
    for (const failure of failures) console.error(` - ${failure}`);
    process.exitCode = 1;
    return;
  }
  console.log('PEEK CDP PASS');
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(cleanup);
}
