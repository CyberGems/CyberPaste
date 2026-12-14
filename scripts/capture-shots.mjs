import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
const LANGS = ['en', 'es'];
const LANG_LABELS = { en: 'English', es: 'Español' };
/**
 * Published gallery dimensions. Full mode fills the capture machine's work
 * area and Tauri capabilities forbid resizing from the frontend, so the main
 * pairs publish at their captured size; compact is seeded and publishes at
 * the logged 640x460.
 */
export const PUBLISH = {
  main: { width: 1520, height: 876 },
  'main-light': { width: 1520, height: 876 },
  compact: { width: 640, height: 460 },
};
/** Transparent windows flatten over the app's own backdrop tokens. */
const CANVAS_DARK = '#0d0f17';
const CANVAS_LIGHT = '#dfe2ea';

function parseArgs(argv) {
  const opts = { out: 'test-results/shots', langs: LANGS, webp: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--langs' && argv[i + 1]) {
      opts.langs = argv[++i]
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg === '--webp' && argv[i + 1]) opts.webp = argv[++i];
  }
  return opts;
}

/** One CDP session over the page websocket (mirrors check-wheel-scroll.mjs). */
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

/** Attaches to the target whose URL matches; aux windows carry ?window=... */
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
        // The target navigated mid-handshake (about:blank first); re-list.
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
  const session = await attach((url) => url.includes('window=onboarding'));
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
  await session.evaluate(`(() => {
    const input = document.querySelector('label.onboarding-samples input');
    if (input && !input.checked) input.click();
    return true;
  })()`);
  // Step 0 -> 1 -> 2 -> 3 -> finish; the last next invokes finish_onboarding,
  // which commits the profile and seeds the localized sample clips.
  for (let step = 0; step < 4; step++) {
    await session.evaluate(`(() => {
      const next = document.querySelector('.onboarding-next');
      if (next) next.click();
      return true;
    })()`);
    await new Promise((r) => setTimeout(r, 600));
  }
  await new Promise((r) => setTimeout(r, 1200));
}

async function captureFullView(lang, outDir, manifest, webpOut, theme, view, canvasColor) {
  const session = await attach(isMainUrl);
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

async function captureCompactView(lang, outDir, manifest, webpOut) {
  const session = await attach(isMainUrl);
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

  const session = await attach(isMainUrl);
  await session.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.theme = 'light';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 1200));
  await captureFullView(lang, outDir, manifest, webpOut, 'light', 'main-light', CANVAS_LIGHT);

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
