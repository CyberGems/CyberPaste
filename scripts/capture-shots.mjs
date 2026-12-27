import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  attach,
  baseUrl,
  isMainTarget,
  killAppUnder,
  killProcessTree,
  waitForPort,
} from './lib/cdp.mjs';

/**
 * CyberPaste capture script (SUITE-CAPTURES "Per-app capture tooling").
 *
 * CyberPaste is a Tauri app with a transparent main window, so the script
 * launches the portable-feature dev build over CDP (the pattern of
 * check-wheel-scroll.mjs), seeds a snake_case throwaway profile, drives the
 * onboarding wizard once per language so the app seeds its own localized
 * sample clips (no fake content), asserts the promised content before every
 * screenshot and publishes lossless WebP with --webp <dir> at the logged
 * dimensions (main 1520x876, main-light 1520x876, compact 640x460).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exePath = path.join(root, 'src-tauri', 'target', 'debug', 'CyberPaste.exe');
const exeDir = path.dirname(exePath);
const dataDir = path.join(exeDir, 'data');
const settingsPath = path.join(dataDir, 'settings.json');
const dbPath = path.join(dataDir, 'cyber_paste.db');
const PORT = 9231;
/** Languages the gallery publishes, taken from the shipped locale registry. */
const SHIPPED_LANGS = JSON.parse(
  fs.readFileSync(new URL('../frontend/src/i18n/languages.json', import.meta.url), 'utf8')
).languages.map((language) => language.code);
const LANGS = ['en', 'es'];
const LANG_LABELS = { en: 'English', es: 'Español' };
/**
 * Published gallery dimensions. Full mode fills the capture machine's work
 * area and Tauri capabilities forbid resizing from the frontend, so the main
 * pairs publish at their captured size; compact is seeded and publishes at
 * the logged 640x460, and the tray-menu pair composites the real popup over
 * the gallery backdrop at 1060x680.
 */
export const PUBLISH = {
  main: { width: 1520, height: 876 },
  'main-light': { width: 1520, height: 876 },
  compact: { width: 640, height: 460 },
  'tray-menu': { width: 1060, height: 680 },
};
/** Title block of the tray-menu gallery composite, per capture language. */
const TRAY_TEXTS = {
  en: {
    title: 'CyberPaste System Tray Menu',
    subtitle:
      'Pause capture, quick lock, scheduled notification silencing, and global shortcut (Alt+Shift+V)',
  },
  es: {
    title: 'Menú en la bandeja del sistema de CyberPaste',
    subtitle:
      'Pausa de captura, bloqueo rápido, silenciado programado de avisos y acceso directo (Alt+Shift+V)',
  },
};
/** Transparent windows flatten over the app's own backdrop tokens. */
const CANVAS_DARK = '#0d0f17';
const CANVAS_LIGHT = '#dfe2ea';

/**
 * Parses the capture arguments.
 *
 * `--langs` is validated against the shipped locale registry and against the
 * languages the gallery actually labels: a typo would otherwise capture a
 * window whose onboarding label never matches, and the run would only fail much
 * later with a confusing "language grid never appeared".
 */
export function parseArgs(argv, available = SHIPPED_LANGS, labelled = Object.keys(LANG_LABELS)) {
  const opts = { out: 'test-results/shots', langs: LANGS, webp: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--langs' && argv[i + 1]) {
      const requested = argv[++i]
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (!requested.length) throw new Error('--langs needs at least one language code');
      const unknown = requested.filter((code) => !available.includes(code));
      if (unknown.length) {
        throw new Error(
          `--langs has unknown language(s): ${unknown.join(', ')}. Shipped: ${available.join(', ')}`
        );
      }
      const unlabelled = requested.filter((code) => !labelled.includes(code));
      if (unlabelled.length) {
        throw new Error(
          `--langs has no gallery label for: ${unlabelled.join(', ')}. Available: ${labelled.join(', ')}`
        );
      }
      opts.langs = requested;
    } else if (arg === '--webp' && argv[i + 1]) opts.webp = argv[++i];
  }
  return opts;
}

// The portable feature forces a one-time Rust compile under tauri dev; the
// wait covers it without failing fast on the first launch.
function waitVersion(timeoutMs = 300000) {
  return waitForPort(baseUrl(PORT), { timeoutMs, pollMs: 300 });
}

/** Attaches to the first page target the predicate accepts. */
function attachTarget(match, timeoutMs = 30000) {
  return attach(baseUrl(PORT), match, { timeoutMs });
}

let devChild = null;

function killApp() {
  // Only the app whose executable lives in this checkout is stopped: another
  // worktree of this repository may be running its own build. The dev tree it
  // left behind is cleared through the wrapper PID instead of every cargo.exe.
  killAppUnder(root);
  if (devChild) {
    killProcessTree(devChild.pid);
    devChild = null;
  }
}

function launch() {
  const env = {
    ...process.env,
    // The builder hook is the one that works on every host (a GitHub runner
    // ignores the WebView2 variable); the debug build accepts both.
    CYBERPASTE_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${PORT}`,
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

function seedSettings(patch) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(patch, null, 2), 'utf-8');
}

function baseSettings(lang, extra = {}) {
  return {
    onboarding_completed: false,
    onboarding_step: 0,
    language: lang,
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'full',
    startup_with_windows: false,
    auto_check_updates: false,
    hide_on_blur: false,
    compact_window_width: PUBLISH.compact.width,
    compact_window_height: PUBLISH.compact.height,
    ...extra,
  };
}

/** Refuses to publish pixels whose content does not match the running app. */
async function assertScene(session, check, what, args = []) {
  const result = await session.evaluate(
    `(${check.toString()})(${args.map((a) => JSON.stringify(a)).join(', ')})`
  );
  if (!result?.ok) throw new Error(`Capture assertion failed: ${result?.why || what}.`);
}

async function waitForDocument(session, expression, what, timeoutMs = 20000) {
  const started = Date.now();
  for (;;) {
    const ok = await session.evaluate(expression).catch(() => false);
    if (ok) return;
    if (Date.now() - started > timeoutMs)
      throw new Error(`Capture assertion failed: ${what} never appeared.`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function captureWindow(session, file, canvasColor) {
  const sharp = (await import('sharp')).default;
  const { data } = await session.send('Page.captureScreenshot', { format: 'png' });
  const alphaPath = `${file}.alpha.png`;
  fs.writeFileSync(alphaPath, Buffer.from(data, 'base64'));
  await sharp(alphaPath).flatten({ background: canvasColor }).png().toFile(file);
  fs.rmSync(alphaPath, { force: true });
  const stat = fs.statSync(file);
  return stat.size;
}

async function exportWebsiteWebp(pngPath, webpOut, view, lang) {
  const sharp = (await import('sharp')).default;
  fs.mkdirSync(webpOut, { recursive: true });
  const target = PUBLISH[view];
  let image = sharp(pngPath);
  const meta = await image.metadata();
  if (target && (meta.width !== target.width || meta.height !== target.height)) {
    image = image.resize(target.width, target.height, { kernel: 'lanczos3' });
  }
  const outPath = path.join(webpOut, `${view}-${lang}.webp`);
  await image.webp({ lossless: true, effort: 6 }).toFile(outPath);
  const stat = fs.statSync(outPath);
  const published = target || meta;
  console.log(
    `WebP ${path.basename(outPath)} (${published.width}x${published.height}, ${Math.round(stat.size / 1024)} KB)`
  );
}

/** Drives the onboarding wizard so the app seeds its own sample clips. */
async function driveOnboarding(lang) {
  const session = await attachTarget((target) => target.url.includes('window=onboarding'));
  // The dev server compiles the lazy locale chunk on first request; the grid
  // can appear well after the window attaches, especially outside English.
  await waitForDocument(
    session,
    '!!document.querySelector(".onboarding-language-grid")',
    'the onboarding language grid',
    60000
  );
  await session.evaluate(`(() => {
    const label = ${JSON.stringify(LANG_LABELS[lang])};
    const buttons = [...document.querySelectorAll('.onboarding-language-grid .onboarding-choice')];
    const target = buttons.find((b) => (b.textContent || '').includes(label));
    if (target) target.click();
    return true;
  })()`);
  const clickNext = async () => {
    await session.evaluate(`(() => {
      const next = document.querySelector('.onboarding-next');
      if (next) next.click();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 600));
  };
  // Step 0 (welcome) -> step 1 (view and samples).
  await clickNext();
  await waitForDocument(
    session,
    '!!document.querySelector("label.onboarding-samples input")',
    'the sample-clips checkbox'
  );
  await session.evaluate(`(() => {
    const input = document.querySelector('label.onboarding-samples input');
    if (input && !input.checked) input.click();
    return true;
  })()`);
  // Step 1 -> step 2 (ready) -> finish; the last click invokes finish_onboarding,
  // which commits the profile and seeds the localized sample clips.
  await clickNext();
  await clickNext();
  await new Promise((r) => setTimeout(r, 1200));
}

async function captureFullView(lang, outDir, manifest, webpOut, theme, view, canvasColor) {
  const session = await attachTarget(isMainTarget);
  await waitForDocument(
    session,
    '!!document.querySelector(\'[data-el="app-window"]\')',
    'the main window shell'
  );
  // Relaunches hydrate after the shell appears; wait for the list itself so
  // the assertion never races React.
  await waitForDocument(
    session,
    '!!document.querySelector(\'[data-el="clip-list"]\')',
    'the clip list'
  );
  // The debug-only set-size command fixes the published size across capture
  // machines; release builds lack it and keep the work-area size.
  const target = PUBLISH[view];
  if (target) {
    const resized = await session.evaluate(`(async () => {
      try {
        await window.__TAURI__.core.invoke('debug_set_window_size', { width: ${target.width}, height: ${target.height} });
        return 'debug';
      } catch {
        return 'none';
      }
    })()`);
    if (resized === 'none')
      console.warn(`  debug_set_window_size unavailable; publishing the work-area size`);
    await new Promise((r) => setTimeout(r, 900));
  }
  // The onboarding seed writes five localized sample clips and the grid
  // virtualizes, so the assertion checks the visible subset, not nine.
  await assertScene(
    session,
    (minCards) => {
      const cards = document.querySelectorAll('[data-el="clip-card-content"]').length;
      const list = document.querySelector('[data-el="clip-list"]');
      const filters = document.querySelector('[data-el="type-filter-row"]');
      if (!list) return { ok: false, why: 'the clip list is missing' };
      if (cards < minCards)
        return {
          ok: false,
          why: `the clip grid shows ${cards} cards, expected at least ${minCards}`,
        };
      if (!filters) return { ok: false, why: 'the type filter row is missing' };
      return { ok: true };
    },
    'full clip grid',
    [4]
  );
  const file = path.join(outDir, `${view}-${lang}.png`);
  const bytes = await captureWindow(session, file, canvasColor);
  manifest.push({ file: `${view}-${lang}.png`, lang, view, bytes });
  console.log(`Captured ${view}-${lang}.png (${Math.round(bytes / 1024)} KB)`);
  if (webpOut) await exportWebsiteWebp(file, webpOut, view, lang);
  return session;
}

/** Captures the keyboard shortcuts sheet over the seeded clip grid. */
async function captureShortcutsView(lang, outDir, manifest, webpOut, session, canvasColor, view = 'shortcuts-modal') {
  const locale = JSON.parse(
    fs.readFileSync(path.join(root, 'frontend', 'src', 'i18n', 'locales', `${lang}.json`), 'utf8')
  );
  const copy = locale.shortcutsSheet;
  const closeLabel = locale.common.close;
  await session.evaluate(
    `document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true }))`
  );
  await waitForDocument(
    session,
    `!!document.querySelector('[data-shortcuts-sheet="true"]')`,
    'the keyboard shortcuts sheet'
  );
  // The sheet enters with a 200ms fade/zoom-in animation; wait for the panel to
  // settle at full opacity and scale, or the capture lands mid-flight and the
  // clip grid shows through the panel.
  await waitForDocument(
    session,
    `(() => {
      const dialog = document.querySelector('[data-shortcuts-sheet="true"]');
      if (!dialog) return false;
      const styles = getComputedStyle(dialog);
      return styles.opacity === '1' && styles.transform === 'none';
    })()`,
    'the keyboard shortcuts sheet to finish opening'
  );
  await assertScene(
    session,
    (title, placeholder) => {
      const dialog = document.querySelector('[data-shortcuts-sheet="true"]');
      if (!dialog) return { ok: false, why: 'the shortcuts sheet is not open' };
      const heading = dialog.querySelector('h2')?.textContent?.trim();
      const input = dialog.querySelector('input[type="search"]');
      const groups = dialog.querySelectorAll('section').length;
      if (heading !== title)
        return { ok: false, why: `the shortcuts title is "${heading}", expected "${title}"` };
      if (input?.placeholder !== placeholder)
        return {
          ok: false,
          why: `the search placeholder is "${input?.placeholder}", expected "${placeholder}"`,
        };
      if (groups < 3)
        return { ok: false, why: `the shortcuts sheet shows only ${groups} groups` };
      return { ok: true };
    },
    'shortcuts sheet scene',
    [copy.title, copy.searchPlaceholder]
  );
  const file = path.join(outDir, `${view}-${lang}.png`);
  const bytes = await captureWindow(session, file, canvasColor);
  manifest.push({ file: `${view}-${lang}.png`, lang, view, bytes });
  console.log(`Captured ${view}-${lang}.png (${Math.round(bytes / 1024)} KB)`);
  if (webpOut) await exportWebsiteWebp(file, webpOut, view, lang);
  await session.evaluate(`(() => {
    const dialog = document.querySelector('[data-shortcuts-sheet="true"]');
    const close = dialog && [...dialog.querySelectorAll('button')].find(
      (button) => button.getAttribute('aria-label') === ${JSON.stringify(closeLabel)}
    );
    if (close) close.click();
    return true;
  })()`);
  await waitForDocument(
    session,
    `!document.querySelector('[data-shortcuts-sheet="true"]')`,
    'the keyboard shortcuts sheet to close'
  );
}

async function captureCompactView(lang, outDir, manifest, webpOut) {
  const session = await attachTarget(isMainTarget);
  await waitForDocument(
    session,
    '!!document.querySelector(\'[data-el="compact-clip-list"]\')',
    'the compact clip list'
  );
  await assertScene(
    session,
    (minRows) => {
      const rows = document.querySelectorAll('[data-clip-id]').length;
      if (rows < minRows)
        return {
          ok: false,
          why: `the compact list shows ${rows} rows, expected at least ${minRows}`,
        };
      return { ok: true };
    },
    'compact clip rows',
    [4]
  );
  const file = path.join(outDir, `compact-${lang}.png`);
  const bytes = await captureWindow(session, file, CANVAS_DARK);
  manifest.push({ file: `compact-${lang}.png`, lang, view: 'compact', bytes });
  console.log(`Captured compact-${lang}.png (${Math.round(bytes / 1024)} KB)`);
  if (webpOut) await exportWebsiteWebp(file, webpOut, 'compact', lang);
}

async function captureTrayView(lang, outDir, manifest, webpOut) {
  const sharp = (await import('sharp')).default;
  const host = await attachTarget(isMainTarget);
  // The gallery shot shows the marketed Alt+Shift+V badge; the seeded
  // profile defaults to Ctrl+Shift+V, so set it before opening the tray.
  await host.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.hotkey = 'Alt+Shift+V';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 800));
  await host.evaluate(`(async () => {
    try { await window.__TAURI__.core.invoke('hide_tray_menu'); } catch {}
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 300));
  // Anchor left of center so the placement puts the flyout right of the card.
  const anchor = await host.evaluate(`(() => {
    const dpr = window.devicePixelRatio || 1;
    return {
      x: Math.round(window.screen.availWidth * 0.25 * dpr),
      y: Math.round(window.screen.availHeight * 0.45 * dpr),
    };
  })()`);
  const opened = await host.evaluate(`(async () => {
    try {
      await window.__TAURI__.core.invoke('debug_show_tray_menu', { anchorX: ${anchor.x}, anchorY: ${anchor.y} });
      return 'ok';
    } catch (error) {
      return String(error && error.message ? error.message : error);
    }
  })()`);
  if (opened !== 'ok')
    throw new Error(`Capture assertion failed: debug_show_tray_menu refused (${opened}).`);
  const tray = await attachTarget((target) => target.url.includes('window=tray_menu'));
  await waitForDocument(tray, 'document.readyState === "complete"', 'the tray menu load');
  await waitForDocument(
    tray,
    `!!document.querySelector('[data-flyout-trigger="pauseNotifications"]')`,
    'the tray menu rows'
  );
  // The stage stays invisible until the ready handshake reveals it; hover
  // only lands once the rows are actually hit-testable.
  await waitForDocument(
    tray,
    `(() => {
    const t = document.querySelector('[data-flyout-trigger="pauseNotifications"]');
    if (!t) return false;
    const r = t.getBoundingClientRect();
    return r.width > 0 && getComputedStyle(t).visibility !== 'hidden';
  })()`,
    'the tray stage reveal'
  );
  const point = await tray.evaluate(`(() => {
    const r = document.querySelector('[data-flyout-trigger="pauseNotifications"]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await tray.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  // React synthesizes mouseenter from mouseover at the root; dispatch too in
  // case the synthetic input path does not reach the mounted tree.
  await tray.evaluate(
    `document.querySelector('[data-flyout-trigger="pauseNotifications"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`
  );
  // The first hover can race the tray ready handshake, so re-dispatch until
  // the flyout actually opens instead of trusting a single mouseover.
  let flyoutOpen = false;
  for (let attempt = 0; attempt < 20 && !flyoutOpen; attempt++) {
    await tray.evaluate(
      `document.querySelector('[data-flyout-trigger="pauseNotifications"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`
    );
    await new Promise((r) => setTimeout(r, 500));
    flyoutOpen = await tray
      .evaluate(`document.querySelector('[role="menu"][aria-hidden="false"]') !== null`)
      .catch(() => false);
  }
  if (!flyoutOpen) {
    const dump = await tray
      .evaluate(
        `(() => {
      const trigger = document.querySelector('[data-flyout-trigger="pauseNotifications"]');
      const r = trigger.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const panels = [...document.querySelectorAll('[role="menu"]')].map((p) => p.getAttribute('aria-hidden') + ':' + String(p.className).slice(0, 40));
      return {
        href: location.href,
        visibility: document.visibilityState,
        hovered: trigger?.matches(':hover') ?? null,
        hit: hit ? (hit.getAttribute('data-flyout-trigger') || hit.tagName) : null,
        expanded: trigger?.getAttribute('aria-expanded') ?? null,
        panels,
      };
    })()`
      )
      .catch(() => null);
    throw new Error(
      `Capture assertion failed: the Pause Notifications tray flyout never appeared (diagnostics: ${JSON.stringify(dump)}).`
    );
  }
  await new Promise((r) => setTimeout(r, 450));
  // SUITE-CAPTURES: the flyout must sit aligned with the row that opened it
  // (clamped inside its slot), never floating at the card edge. Measured on
  // the same basis the app positions with: its inline top and offsetHeight.
  await assertScene(
    tray,
    () => {
      const trigger = document.querySelector('[data-flyout-trigger="pauseNotifications"]');
      const panel = document.querySelector('[role="menu"][aria-hidden="false"]');
      if (!trigger || !panel || !panel.parentElement)
        return { ok: false, why: 'the Pause Notifications flyout or its trigger is missing' };
      const slotRect = panel.parentElement.getBoundingClientRect();
      const triggerRect = trigger.getBoundingClientRect();
      const maxTop = Math.max(0, slotRect.height - panel.offsetHeight);
      const expected = Math.min(Math.max(triggerRect.top - slotRect.top, 0), maxTop);
      const actual = panel.style.top ? parseFloat(panel.style.top) : null;
      if (actual === null)
        return { ok: false, why: 'the flyout was not positioned at its trigger row' };
      if (Math.abs(actual - expected) > 2)
        return {
          ok: false,
          why: `the Pause Notifications flyout top is ${actual}px, expected ${expected}px`,
        };
      return { ok: true };
    },
    'tray flyout alignment'
  );
  const { data } = await tray.send('Page.captureScreenshot', {
    format: 'png',
    omitBackground: true,
  });
  const shot = Buffer.from(data, 'base64');
  const target = PUBLISH['tray-menu'];
  const trimmed = await sharp(shot).trim().png().toBuffer({ resolveWithObject: true });
  const scale = Math.min(900 / trimmed.info.width, 545 / trimmed.info.height, 1);
  let layer = sharp(trimmed.data);
  if (scale < 1) {
    layer = layer.resize(
      Math.round(trimmed.info.width * scale),
      Math.round(trimmed.info.height * scale),
      { kernel: 'lanczos3' }
    );
  }
  const layerBuffer = await layer.png().toBuffer({ resolveWithObject: true });
  const { title, subtitle } = TRAY_TEXTS[lang];
  const backdrop = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${target.width}" height="${target.height}" viewBox="0 0 ${target.width} ${target.height}">` +
      `<defs><pattern id="grid" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M26 0H0V26" fill="none" stroke="rgba(126,166,255,0.05)" stroke-width="1"/></pattern>` +
      `<radialGradient id="glow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgba(38,140,165,0.20)"/><stop offset="100%" stop-color="rgba(38,140,165,0)"/></radialGradient></defs>` +
      `<rect width="${target.width}" height="${target.height}" fill="#070b13"/>` +
      `<rect width="${target.width}" height="${target.height}" fill="url(#grid)"/>` +
      `<ellipse cx="${target.width * 0.68}" cy="${target.height * 0.44}" rx="340" ry="240" fill="url(#glow)"/>` +
      `<text x="${target.width / 2}" y="60" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="29" font-weight="700" fill="#eef3fa">${title}</text>` +
      `<text x="${target.width / 2}" y="88" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#8fa0b3">${subtitle}</text>` +
      `</svg>`,
    'utf-8'
  );
  const png = path.join(outDir, `tray-menu-${lang}.png`);
  await sharp(backdrop)
    .composite([
      {
        input: layerBuffer.data,
        left: Math.round((target.width - layerBuffer.info.width) / 2),
        top: 108,
      },
    ])
    .png()
    .toFile(png);
  const stat = fs.statSync(png);
  manifest.push({ file: `tray-menu-${lang}.png`, lang, view: 'tray-menu', bytes: stat.size });
  console.log(`Captured tray-menu-${lang}.png (${Math.round(stat.size / 1024)} KB)`);
  if (webpOut) await exportWebsiteWebp(png, webpOut, 'tray-menu', lang);
}

async function captureLang(lang, outDir, manifest, webpOut) {
  // One launch per language: onboarding seeds the sample clips and the app
  // lands in full mode; the Light twin and the compact bar then happen
  // in-session (save_settings accepts the theme once onboarding is complete,
  // and toggle_view_mode morphs the window), avoiding relaunch races.
  fs.rmSync(dbPath, { force: true });
  seedSettings(baseSettings(lang));
  killApp();
  launch();
  await waitVersion();
  await driveOnboarding(lang);
  await captureFullView(lang, outDir, manifest, webpOut, 'cyberpaste', 'main', CANVAS_DARK);

  const session = await attachTarget(isMainTarget);
  await captureShortcutsView(lang, outDir, manifest, webpOut, session, CANVAS_DARK);
  await session.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.theme = 'light';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 1200));
  await captureFullView(lang, outDir, manifest, webpOut, 'light', 'main-light', CANVAS_LIGHT);
  await captureShortcutsView(
    lang,
    outDir,
    manifest,
    webpOut,
    session,
    CANVAS_LIGHT,
    'shortcuts-modal-light'
  );

  // The compact bar publishes in Dark; revert the theme before the morph.
  await session.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.theme = 'cyberpaste';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 900));
  await session.evaluate(`window.__TAURI__.core.invoke('toggle_view_mode')`);
  await new Promise((r) => setTimeout(r, 1600));
  await captureCompactView(lang, outDir, manifest, webpOut);
  await captureTrayView(lang, outDir, manifest, webpOut);
  killApp();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(process.cwd(), opts.out);
  fs.mkdirSync(outDir, { recursive: true });
  const webpOut = opts.webp ? path.resolve(process.cwd(), opts.webp) : null;
  const manifest = [];
  try {
    for (const lang of opts.langs) {
      console.log(`Capturing ${lang}...`);
      await captureLang(lang, outDir, manifest, webpOut);
    }
  } finally {
    killApp();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(
      { app: 'CyberPaste', generatedAt: new Date().toISOString(), shots: manifest },
      null,
      2
    )
  );
  console.log(`Done: ${manifest.length} screenshots written to ${outDir}`);
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
