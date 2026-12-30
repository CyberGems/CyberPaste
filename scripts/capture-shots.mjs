import crypto from 'node:crypto';
import fs from 'node:fs';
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
  waitForPort,
} from './lib/cdp.mjs';

/**
 * CyberPaste capture script (SUITE-CAPTURES "Per-app capture tooling").
 *
 * Launches the portable-feature debug build over CDP (port 9231), seeds a
 * throwaway data/ directory via the real import_backup command with 18 rich
 * localized CyberGems clips across 4 folders (12 in Main clipboard covering
 * Text, Code, Image, URL, and File + 6 across 3 colorful custom folders),
 * asserts every promised scene element before each screenshot, and writes raw
 * PNGs ready for scripts/captures.mjs stage/publish.
 *
 * Transparent windows flatten over CyberPaste's exact native host backdrops
 * (#0d0f17 Dark, #dfe2ea Light). tray-menu emits a trimmed transparent popup
 * (zero baked poster chrome) while keeping the flyout alignment assertion.
 */

const root = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const suiteRoot = path.resolve(root, '..');
const wallpapersDir = path.join(suiteRoot, '_Branding', 'capture-wallpapers');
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

/** Raw unframed window capture sizes. */
const FULL_WINDOW = { width: 1520, height: 814 };
const COMPACT_WINDOW = { width: 640, height: 460 };
const COMPACT_SIDEBAR_WINDOW = { width: 820, height: 520 };
const VIEWER_WINDOW = { width: 1220, height: 700 };
const SETTINGS_WINDOW = { width: 880, height: 700 };

/**
 * Published gallery dimensions. All seven views publish as 1600x900 desktop
 * scenes staged by scripts/captures.mjs stage (desktop-maximized for main and
 * main-light so they include the Windows 11 taskbar).
 */
export const PUBLISH = {
  main: { width: 1600, height: 900 },
  'main-light': { width: 1600, height: 900 },
  compact: { width: 1600, height: 900 },
  'compact-sidebar': { width: 1600, height: 900 },
  'clip-detail': { width: 1600, height: 900 },
  'tray-menu': { width: 1600, height: 900 },
  settings: { width: 1600, height: 900 },
};

/** Transparent windows flatten over the app's own backdrop tokens. */
const CANVAS_DARK = '#0d0f17';
const CANVAS_LIGHT = '#dfe2ea';

export function parseArgs(argv, available = SHIPPED_LANGS, labelled = Object.keys(LANG_LABELS)) {
  const opts = { out: 'test-results/shots', langs: LANGS, webp: null, skipBuild: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) opts.out = argv[++i];
    else if (arg === '--skip-build') opts.skipBuild = true;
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

function waitVersion(timeoutMs = 300000) {
  return waitForPort(baseUrl(PORT), { timeoutMs, pollMs: 300 });
}

function attachTarget(match, timeoutMs = 30000) {
  return attach(baseUrl(PORT), match, { timeoutMs });
}

let devChild = null;

function killApp() {
  killAppUnder(root);
  if (devChild) {
    killProcessTree(devChild.pid);
    devChild = null;
  }
}

function buildProductionPortableDebug() {
  console.log('Building production frontend (npm run build)...');
  execFileSync('cmd.exe', ['/c', 'npm run build'], {
    cwd: root,
    stdio: 'inherit',
  });
  console.log('Building portable debug binary (cargo build --features portable)...');
  execFileSync('cargo', ['build', '--manifest-path', 'src-tauri/Cargo.toml', '--features', 'portable'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (!fs.existsSync(exePath)) {
    throw new Error(`Expected built binary at ${exePath}`);
  }
}

function launch() {
  if (!fs.existsSync(exePath)) {
    throw new Error(`Binary not found at ${exePath} (run without --skip-build first)`);
  }
  const env = {
    ...process.env,
    CYBERPASTE_TEST_WEBVIEW2_ARGS: `--remote-debugging-port=${PORT}`,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  };
  devChild = spawn(exePath, [], {
    cwd: exeDir,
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
    onboarding_completed: true,
    onboarding_step: 2,
    language: lang,
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'full',
    hotkey: 'Alt+Shift+V',
    startup_with_windows: false,
    auto_check_updates: false,
    hide_on_blur: false,
    achievement_notifications_enabled: false,
    full_detail_panel_open: true,
    compact_window_width: COMPACT_WINDOW.width,
    compact_window_height: COMPACT_WINDOW.height,
    viewer_window_width: VIEWER_WINDOW.width,
    viewer_window_height: VIEWER_WINDOW.height,
    viewer_window_maximized: false,
    settings_window_width: SETTINGS_WINDOW.width,
    settings_window_height: SETTINGS_WINDOW.height,
    ...extra,
  };
}

async function assertScene(session, check, what, args = []) {
  const result = await session.evaluate(
    `(${check.toString()})(${args.map((a) => JSON.stringify(a)).join(', ')})`
  );
  if (!result?.ok) throw new Error(`Capture assertion failed: ${result?.why || what}.`);
}

async function waitForDocument(session, expression, what, timeoutMs = 20000) {
  const started = Date.now();
  for (;;) {
    if (session.socket && session.socket.readyState !== 1) {
      throw new Error(`CDP websocket closed while waiting for ${what}.`);
    }
    const ok = await session.evaluate(expression).catch((err) => {
      if (session.socket && session.socket.readyState !== 1) throw err;
      return false;
    });
    if (ok) return;
    if (Date.now() - started > timeoutMs)
      throw new Error(`Capture assertion failed: ${what} never appeared.`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function clearHoverAndFocus(session) {
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -10, y: -10 }).catch(() => {});
  await session.evaluate(`(() => {
    const el = document.activeElement;
    if (el && typeof el.blur === 'function') el.blur();
  })()`).catch(() => {});
  await new Promise((r) => setTimeout(r, 200));
}

async function captureWindow(session, file, canvasColor) {
  const sharp = (await import('sharp')).default;
  const { data } = await session.send('Page.captureScreenshot', { format: 'png' });
  const alphaPath = `${file}.alpha.png`;
  fs.writeFileSync(alphaPath, Buffer.from(data, 'base64'));
  await sharp(alphaPath).flatten({ background: canvasColor }).png().toFile(file);
  fs.rmSync(alphaPath, { force: true });
  return fs.statSync(file).size;
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isoMinutesAgo(mins) {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

function makeUuid(tag) {
  const h = crypto.createHash('sha256').update(tag).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function renderDiagramCard(lang) {
  const sharp = (await import('sharp')).default;
  const copy =
    lang === 'es'
      ? {
          title: 'CYBERGEMS STUDIO · MOTOR LOCAL DE PORTAPAPELES',
          sub: 'Captura rápida, búsqueda instantánea y OCR sin conexión',
          c1Title: 'SQLite WAL',
          c1Sub: 'Historial local cifrable',
          c2Title: 'OCR local',
          c2Sub: 'Texto extraído en el equipo',
          c3Title: 'Cero telemetría',
          c3Sub: 'Sin nube ni cuentas',
          f1Title: 'Latencia p95: 3,8 ms',
          f1Sub: 'Índice FTS5 en disco',
          f2Title: 'Memoria activa: 34 MB',
          f2Sub: 'WebView2 nativo + Rust',
          f3Title: 'Copia diaria JSON',
          f3Sub: 'Retención configurable',
          ocrText:
            'CYBERGEMS STUDIO · MOTOR LOCAL DE PORTAPAPELES\n' +
            'Captura rápida, búsqueda instantánea y OCR sin conexión\n\n' +
            'SQLite WAL — Historial local cifrable\n' +
            'OCR local — Texto extraído en el equipo\n' +
            'Cero telemetría — Sin nube ni cuentas\n\n' +
            '01 · Latencia p95: 3,8 ms\n' +
            '02 · Memoria activa: 34 MB\n' +
            '03 · Copia diaria JSON',
        }
      : {
          title: 'CYBERGEMS STUDIO · LOCAL CLIPBOARD ENGINE',
          sub: 'Fast capture, instant search, and offline OCR extraction',
          c1Title: 'SQLite WAL',
          c1Sub: 'Fast local clip history',
          c2Title: 'Local OCR',
          c2Sub: 'Text extracted on device',
          c3Title: 'Zero Telemetry',
          c3Sub: 'No cloud or accounts',
          f1Title: 'p95 Latency: 3.8 ms',
          f1Sub: 'On-disk FTS5 indexing',
          f2Title: 'Working Set: 34 MB',
          f2Sub: 'Native WebView2 + Rust',
          f3Title: 'Daily JSON Backup',
          f3Sub: 'Configurable retention',
          ocrText:
            'CYBERGEMS STUDIO · LOCAL CLIPBOARD ENGINE\n' +
            'Fast capture, instant search, and offline OCR extraction\n\n' +
            'SQLite WAL — Fast local clip history\n' +
            'Local OCR — Text extracted on device\n' +
            'Zero Telemetry — No cloud or accounts\n\n' +
            '01 · p95 Latency: 3.8 ms\n' +
            '02 · Working Set: 34 MB\n' +
            '03 · Daily JSON Backup',
        };

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0b1120" />
        <stop offset="100%" stop-color="#111d33" />
      </linearGradient>
      <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#00f2ff" />
        <stop offset="100%" stop-color="#7a5cff" />
      </linearGradient>
    </defs>
    <rect width="960" height="540" fill="url(#bg)" />
    <rect x="28" y="28" width="904" height="484" rx="20" fill="#0d1424" stroke="#1e3a4c" stroke-width="2" />
    <rect x="28" y="28" width="904" height="6" rx="3" fill="url(#accent)" />
    <text x="64" y="96" font-family="Segoe UI, Arial, sans-serif" font-size="25" font-weight="700" fill="#f1f5f9">${copy.title}</text>
    <text x="64" y="128" font-family="Segoe UI, Arial, sans-serif" font-size="16" fill="#38bdf8">${copy.sub}</text>

    <line x1="316" y1="242" x2="352" y2="242" stroke="#22d3ee" stroke-width="3" />
    <line x1="608" y1="242" x2="644" y2="242" stroke="#7a5cff" stroke-width="3" />

    <rect x="64" y="182" width="252" height="120" rx="14" fill="#111c30" stroke="#22d3ee" stroke-width="2" />
    <text x="190" y="232" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="21" font-weight="700" fill="#e2e8f0">${copy.c1Title}</text>
    <text x="190" y="264" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#67e8f9">${copy.c1Sub}</text>

    <rect x="352" y="182" width="256" height="120" rx="14" fill="#111c30" stroke="#38bdf8" stroke-width="2" />
    <text x="480" y="232" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="21" font-weight="700" fill="#e2e8f0">${copy.c2Title}</text>
    <text x="480" y="264" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#7dd3fc">${copy.c2Sub}</text>

    <rect x="644" y="182" width="252" height="120" rx="14" fill="#111c30" stroke="#7a5cff" stroke-width="2" />
    <text x="770" y="232" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="21" font-weight="700" fill="#e2e8f0">${copy.c3Title}</text>
    <text x="770" y="264" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#c4b5fd">${copy.c3Sub}</text>

    <rect x="64" y="348" width="252" height="114" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1.5" />
    <text x="88" y="394" font-family="Consolas, monospace" font-size="15" font-weight="700" fill="#22d3ee">${copy.f1Title}</text>
    <text x="88" y="426" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#94a3b8">${copy.f1Sub}</text>

    <rect x="352" y="348" width="256" height="114" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1.5" />
    <text x="376" y="394" font-family="Consolas, monospace" font-size="15" font-weight="700" fill="#34d399">${copy.f2Title}</text>
    <text x="376" y="426" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#94a3b8">${copy.f2Sub}</text>

    <rect x="644" y="348" width="252" height="114" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1.5" />
    <text x="668" y="394" font-family="Consolas, monospace" font-size="15" font-weight="700" fill="#a78bfa">${copy.f3Title}</text>
    <text x="668" y="426" font-family="Segoe UI, Arial, sans-serif" font-size="14" fill="#94a3b8">${copy.f3Sub}</text>
  </svg>`;

  const fullBuf = await sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toBuffer();
  const thumbBuf = await sharp(fullBuf).resize(480, 270, { kernel: 'lanczos3' }).png({ compressionLevel: 9, palette: true }).toBuffer();
  return { fullBuf, thumbBuf, width: 960, height: 540, ocrText: copy.ocrText };
}

async function loadWallpaperPair(fileName) {
  const sharp = (await import('sharp')).default;
  const src = path.join(wallpapersDir, fileName);
  if (!fs.existsSync(src)) throw new Error(`Missing wallpaper asset: ${src}`);
  const fullBuf = await sharp(src).resize(960, 540, { fit: 'cover', kernel: 'lanczos3' }).jpeg({ quality: 88 }).toBuffer();
  const thumbBuf = await sharp(fullBuf).resize(480, 270, { kernel: 'lanczos3' }).jpeg({ quality: 85 }).toBuffer();
  return { fullBuf, thumbBuf, width: 960, height: 540, mime: 'image/jpeg' };
}

function makeTextClip({ id, key, type, text, preview, folderId, app, minsAgo, pinned = false, slot = null, metadata = null }) {
  const content = Buffer.from(text, 'utf-8');
  const created = isoMinutesAgo(minsAgo);
  return {
    id,
    uuid: makeUuid(key),
    clip_type: type,
    content: Array.from(content),
    text_preview: preview || text.slice(0, 120),
    content_hash: sha256Hex(content),
    folder_id: folderId,
    is_deleted: false,
    is_thumbnail: false,
    source_app: app,
    source_icon: null,
    metadata,
    sort_order: 1000 - id,
    is_pinned: pinned,
    pinned_at: pinned ? created : null,
    pinned_slot: slot,
    created_at: created,
    last_accessed: created,
  };
}

function makeImageClip({ id, key, title, asset, ocrText = null, folderId, app, minsAgo, pinned = false, slot = null }) {
  const created = isoMinutesAgo(minsAgo);
  const uuid = makeUuid(key);
  const meta = {
    width: asset.width,
    height: asset.height,
    size_bytes: asset.fullBuf.length,
    ...(ocrText ? { ocr_text: ocrText } : {}),
  };
  return {
    clip: {
      id,
      uuid,
      clip_type: 'image',
      content: Array.from(asset.thumbBuf),
      text_preview: title,
      content_hash: sha256Hex(asset.fullBuf),
      folder_id: folderId,
      is_deleted: false,
      is_thumbnail: true,
      source_app: app,
      source_icon: null,
      metadata: JSON.stringify(meta),
      sort_order: 1000 - id,
      is_pinned: pinned,
      pinned_at: pinned ? created : null,
      pinned_slot: slot,
      created_at: created,
      last_accessed: created,
    },
    image: {
      clip_uuid: uuid,
      full_content: Array.from(asset.fullBuf),
      file_path: null,
      file_size: asset.fullBuf.length,
      storage_kind: 'file',
      mime_type: asset.mime || 'image/png',
      created_at: created,
    },
  };
}

async function buildSeedBackup(lang, currentSettings, { extraSidebarFolders = false } = {}) {
  const diagram = await renderDiagramCard(lang);
  const wpCobalt = await loadWallpaperPair('wave-cobalt.png');
  const wpAurora = await loadWallpaperPair('landscape-aurora.png');
  const wpCoast = await loadWallpaperPair('landscape-coast.png');
  const isEs = lang === 'es';
  const now = isoMinutesAgo(1);

  const folders = [
    { id: 2, name: isEs ? 'Trabajo' : 'Work', icon: 'Briefcase', color: '#38bdf8', is_system: false, sort_order: 1, created_at: now },
    { id: 3, name: isEs ? 'Código' : 'Code', icon: 'Code', color: '#a78bfa', is_system: false, sort_order: 2, created_at: now },
    { id: 4, name: isEs ? 'Diseño' : 'Design', icon: 'Layers', color: '#34d399', is_system: false, sort_order: 3, created_at: now },
  ];
  if (extraSidebarFolders) {
    folders.push(
      { id: 5, name: 'Prompts', icon: 'Cpu', color: '#4ade80', is_system: false, sort_order: 4, created_at: now },
      { id: 6, name: isEs ? 'Comandos' : 'Commands', icon: 'Terminal', color: '#f472b6', is_system: false, sort_order: 5, created_at: now },
      { id: 7, name: isEs ? 'Enlaces' : 'Links', icon: 'Globe', color: '#fbbf24', is_system: false, sort_order: 6, created_at: now },
      { id: 8, name: isEs ? 'Notas' : 'Notes', icon: 'Bookmark', color: '#f87171', is_system: false, sort_order: 7, created_at: now }
    );
  }

  const diagImg = makeImageClip({
    id: 2,
    key: `cp-${lang}-diag`,
    title: isEs ? 'CyberGems-Studio-Arquitectura.png' : 'CyberGems-Studio-Architecture.png',
    asset: diagram,
    ocrText: diagram.ocrText,
    folderId: null,
    app: 'CyberSnap',
    minsAgo: 5,
    pinned: true,
    slot: 2,
  });

  const cobaltImg = makeImageClip({
    id: 6,
    key: `cp-${lang}-cobalt`,
    title: isEs ? 'Ondas-Cobalto-Fondo.png' : 'Cobalt-Wave-Wallpaper.png',
    asset: wpCobalt,
    folderId: null,
    app: 'CyberSnap',
    minsAgo: 28,
  });

  const auroraImg = makeImageClip({
    id: 10,
    key: `cp-${lang}-aurora`,
    title: isEs ? 'Aurora-Nordica-Referencia.png' : 'Nordic-Aurora-Reference.png',
    asset: wpAurora,
    folderId: null,
    app: 'CyberViewer',
    minsAgo: 92,
  });

  const coastImg = makeImageClip({
    id: 18,
    key: `cp-${lang}-coast`,
    title: isEs ? 'Paleta-Costera-Estudio.png' : 'Coastal-Palette-Study.png',
    asset: wpCoast,
    folderId: 4,
    app: 'CyberViewer',
    minsAgo: 180,
  });

  const clips = [
    // ── Main clipboard (folder_id: null — 12 varied clips across all 5 types) ──
    makeTextClip({
      id: 1,
      key: `cp-${lang}-1`,
      type: 'text',
      text: isEs
        ? 'Lista de publicación · CyberGems Studio\n\n- Revisar contraste en temas oscuro y claro\n- Verificar atajos globales y bandeja\n- Exportar capturas en formato WebP\n- Confirmar copia de seguridad diaria JSON'
        : 'Release checklist · CyberGems Studio\n\n- Review contrast across dark and light themes\n- Verify global hotkeys and tray menu\n- Export crisp gallery shots as WebP\n- Confirm daily local JSON backup',
      preview: isEs ? 'Lista de publicación · CyberGems Studio' : 'Release checklist · CyberGems Studio',
      folderId: null,
      app: 'CyberNotes',
      minsAgo: 2,
      pinned: true,
      slot: 1,
    }),
    diagImg.clip,
    makeTextClip({
      id: 3,
      key: `cp-${lang}-3`,
      type: 'code',
      text: isEs
        ? '// Filtrado rápido de clips locales\nexport function filterClips(items: Clip[], query: string) {\n  const needle = query.trim().toLowerCase();\n  if (!needle) return items;\n  return items.filter((clip) =>\n    clip.preview.toLowerCase().includes(needle)\n  );\n}'
        : '// Fast local clipboard filtering\nexport function filterClips(items: Clip[], query: string) {\n  const needle = query.trim().toLowerCase();\n  if (!needle) return items;\n  return items.filter((clip) =>\n    clip.preview.toLowerCase().includes(needle)\n  );\n}',
      preview: isEs ? '// Filtrado rápido de clips locales' : '// Fast local clipboard filtering',
      folderId: null,
      app: 'Visual Studio Code',
      minsAgo: 9,
      pinned: true,
      slot: 3,
    }),
    makeTextClip({
      id: 4,
      key: `cp-${lang}-4`,
      type: 'url',
      text: 'https://cybergems.org/apps/cyberpaste/',
      preview: 'https://cybergems.org/apps/cyberpaste/',
      folderId: null,
      app: 'Chrome',
      minsAgo: 14,
    }),
    makeTextClip({
      id: 5,
      key: `cp-${lang}-5`,
      type: 'code',
      text: isEs
        ? '/* Paleta de acento CyberGems */\n:root {\n  --cg-bg: #0d0f17;\n  --cg-surface: #151824;\n  --cg-accent: #00f2ff;\n  --cg-secondary: #7a5cff;\n}'
        : '/* CyberGems accent tokens */\n:root {\n  --cg-bg: #0d0f17;\n  --cg-surface: #151824;\n  --cg-accent: #00f2ff;\n  --cg-secondary: #7a5cff;\n}',
      preview: isEs ? '/* Paleta de acento CyberGems */' : '/* CyberGems accent tokens */',
      folderId: null,
      app: 'Visual Studio Code',
      minsAgo: 21,
    }),
    cobaltImg.clip,
    makeTextClip({
      id: 7,
      key: `cp-${lang}-7`,
      type: 'file',
      text: JSON.stringify(
        isEs
          ? ['C:\\CyberGems\\Recursos\\Kit-Marca-CyberGems.zip', 'C:\\CyberGems\\Recursos\\Tokens-Color.json']
          : ['C:\\CyberGems\\Assets\\CyberGems-Brand-Kit.zip', 'C:\\CyberGems\\Assets\\Color-Tokens.json']
      ),
      preview: isEs ? 'Kit-Marca-CyberGems.zip (+1)' : 'CyberGems-Brand-Kit.zip (+1)',
      folderId: null,
      app: 'Explorer',
      minsAgo: 42,
    }),
    makeTextClip({
      id: 8,
      key: `cp-${lang}-8`,
      type: 'text',
      text: isEs
        ? 'Resumen de reunión de diseño:\nPriorizar espaciado respirable, jerarquía tipográfica clara y contraste alto en las tarjetas de historial.'
        : 'Design sync notes:\nPrioritize breathable spacing, clear typographic hierarchy, and strong contrast across clip cards.',
      preview: isEs ? 'Resumen de reunión de diseño' : 'Design sync notes',
      folderId: null,
      app: 'CyberNotes',
      minsAgo: 58,
    }),
    makeTextClip({
      id: 9,
      key: `cp-${lang}-9`,
      type: 'url',
      text: 'https://github.com/CyberGems/CyberPaste/wiki',
      preview: 'https://github.com/CyberGems/CyberPaste/wiki',
      folderId: null,
      app: 'Chrome',
      minsAgo: 74,
    }),
    auroraImg.clip,
    makeTextClip({
      id: 11,
      key: `cp-${lang}-11`,
      type: 'code',
      text: isEs
        ? 'SELECT clip_type, COUNT(*) AS total\nFROM clips\nWHERE is_deleted = 0\nGROUP BY clip_type\nORDER BY total DESC;'
        : 'SELECT clip_type, COUNT(*) AS total\nFROM clips\nWHERE is_deleted = 0\nGROUP BY clip_type\nORDER BY total DESC;',
      preview: 'SELECT clip_type, COUNT(*) AS total',
      folderId: null,
      app: 'Windows Terminal',
      minsAgo: 118,
    }),
    makeTextClip({
      id: 12,
      key: `cp-${lang}-12`,
      type: 'text',
      text: isEs
        ? 'Atajos rápidos diarios:\n• Alt+Shift+V: abrir historial\n• Shift+M: cambiar entre Full y COMPACT\n• Ctrl+F: buscar al instante\n• Alt+E: selector de emojis'
        : 'Daily quick shortcuts:\n• Alt+Shift+V: open clipboard history\n• Shift+M: switch Full and COMPACT\n• Ctrl+F: instant search\n• Alt+E: emoji picker',
      preview: isEs ? 'Atajos rápidos diarios' : 'Daily quick shortcuts',
      folderId: null,
      app: 'CyberNotes',
      minsAgo: 145,
    }),
    {
      ...coastImg.clip,
      id: 19,
      uuid: makeUuid(`cp-${lang}-coast-main`),
      folder_id: null,
      sort_order: 1000 - 19,
      created_at: isoMinutesAgo(148),
      last_accessed: isoMinutesAgo(148),
    },
    makeTextClip({
      id: 20,
      key: `cp-${lang}-20`,
      type: 'url',
      text: isEs ? 'https://cybergems.org/es/changelog/' : 'https://cybergems.org/changelog/',
      preview: isEs ? 'https://cybergems.org/es/changelog/' : 'https://cybergems.org/changelog/',
      folderId: null,
      app: 'Chrome',
      minsAgo: 151,
    }),
    makeTextClip({
      id: 21,
      key: `cp-${lang}-21`,
      type: 'code',
      text: isEs
        ? '{\n  "theme": "cyberpaste",\n  "tint": "cyan",\n  "auto_backup_enabled": true,\n  "hotkey": "Alt+Shift+V"\n}'
        : '{\n  "theme": "cyberpaste",\n  "tint": "cyan",\n  "auto_backup_enabled": true,\n  "hotkey": "Alt+Shift+V"\n}',
      preview: '"theme": "cyberpaste", "tint": "cyan"',
      folderId: null,
      app: 'Visual Studio Code',
      minsAgo: 153,
    }),

    // ── Folder 2: Work (2 clips) ──
    makeTextClip({
      id: 13,
      key: `cp-${lang}-13`,
      type: 'text',
      text: isEs
        ? 'Guion breve para notas de versión:\nDestacar mejoras de búsqueda, rendimiento local y accesibilidad con teclado.'
        : 'Release notes outline:\nHighlight search improvements, local performance, and full keyboard accessibility.',
      preview: isEs ? 'Guion breve para notas de versión' : 'Release notes outline',
      folderId: 2,
      app: 'CyberNotes',
      minsAgo: 155,
    }),
    makeTextClip({
      id: 14,
      key: `cp-${lang}-14`,
      type: 'url',
      text: 'https://cybergems.org/docs/',
      preview: 'https://cybergems.org/docs/',
      folderId: 2,
      app: 'Chrome',
      minsAgo: 162,
    }),

    // ── Folder 3: Code (2 clips) ──
    makeTextClip({
      id: 15,
      key: `cp-${lang}-15`,
      type: 'code',
      text: 'cargo test --features portable -- --nocapture',
      preview: 'cargo test --features portable',
      folderId: 3,
      app: 'Windows Terminal',
      minsAgo: 168,
    }),
    makeTextClip({
      id: 16,
      key: `cp-${lang}-16`,
      type: 'code',
      text: 'node scripts/captures.mjs audit --app CyberPaste --strict',
      preview: 'node scripts/captures.mjs audit --app CyberPaste',
      folderId: 3,
      app: 'Windows Terminal',
      minsAgo: 172,
    }),

    // ── Folder 4: Design (2 clips) ──
    makeTextClip({
      id: 17,
      key: `cp-${lang}-17`,
      type: 'text',
      text: isEs
        ? 'Tokens de tema claro:\nFondo cálido #dfe2ea, superficie #f8fafc, acento cian oscuro para contraste AA.'
        : 'Light theme tokens:\nWarm backdrop #dfe2ea, surface #f8fafc, deep cyan accent tuned for AA contrast.',
      preview: isEs ? 'Tokens de tema claro' : 'Light theme tokens',
      folderId: 4,
      app: 'Figma',
      minsAgo: 176,
    }),
    coastImg.clip,
  ];

  if (extraSidebarFolders) {
    clips.push(
      // ── Folder 5: Prompts (3 clips) ──
      makeTextClip({
        id: 22,
        key: `cp-${lang}-22`,
        type: 'text',
        text: isEs
          ? 'Resume los cambios clave de esta versión en tres viñetas breves para el registro de cambios.'
          : 'Summarize the key changes in this release as three concise bullet points for the changelog.',
        preview: isEs ? 'Resume los cambios clave de esta versión' : 'Summarize the key changes in this release',
        folderId: 5,
        app: 'CyberNotes',
        minsAgo: 185,
      }),
      makeTextClip({
        id: 23,
        key: `cp-${lang}-23`,
        type: 'text',
        text: isEs
          ? 'Revisa la accesibilidad por teclado y el contraste AA en esta tabla de ajustes.'
          : 'Review keyboard accessibility and AA contrast across this settings panel.',
        preview: isEs ? 'Revisa accesibilidad por teclado y contraste' : 'Review keyboard accessibility and AA contrast',
        folderId: 5,
        app: 'CyberNotes',
        minsAgo: 190,
      }),
      makeTextClip({
        id: 24,
        key: `cp-${lang}-24`,
        type: 'text',
        text: isEs
          ? 'Traduce estas etiquetas de interfaz manteniendo el tono técnico conciso y neutro.'
          : 'Translate these UI labels while keeping the concise, neutral technical tone.',
        preview: isEs ? 'Traduce estas etiquetas de interfaz' : 'Translate these UI labels concisely',
        folderId: 5,
        app: 'CyberNotes',
        minsAgo: 195,
      }),

      // ── Folder 6: Commands (3 clips) ──
      makeTextClip({
        id: 25,
        key: `cp-${lang}-25`,
        type: 'code',
        text: 'npm run build && npm run preview',
        preview: 'npm run build && npm run preview',
        folderId: 6,
        app: 'Windows Terminal',
        minsAgo: 200,
      }),
      makeTextClip({
        id: 26,
        key: `cp-${lang}-26`,
        type: 'code',
        text: 'cargo build --manifest-path src-tauri/Cargo.toml --features portable',
        preview: 'cargo build --features portable',
        folderId: 6,
        app: 'Windows Terminal',
        minsAgo: 205,
      }),
      makeTextClip({
        id: 27,
        key: `cp-${lang}-27`,
        type: 'code',
        text: 'git status --short --branch',
        preview: 'git status --short --branch',
        folderId: 6,
        app: 'Windows Terminal',
        minsAgo: 210,
      }),

      // ── Folder 7: Links (2 clips) ──
      makeTextClip({
        id: 28,
        key: `cp-${lang}-28`,
        type: 'url',
        text: 'https://github.com/CyberGems/CyberPaste/releases/latest',
        preview: 'https://github.com/CyberGems/CyberPaste/releases/latest',
        folderId: 7,
        app: 'Chrome',
        minsAgo: 215,
      }),
      makeTextClip({
        id: 29,
        key: `cp-${lang}-29`,
        type: 'url',
        text: isEs ? 'https://cybergems.org/es/apps/cyberpaste/' : 'https://cybergems.org/apps/cyberpaste/',
        preview: isEs ? 'https://cybergems.org/es/apps/cyberpaste/' : 'https://cybergems.org/apps/cyberpaste/',
        folderId: 7,
        app: 'Chrome',
        minsAgo: 220,
      }),

      // ── Folder 8: Notes (2 clips) ──
      makeTextClip({
        id: 30,
        key: `cp-${lang}-30`,
        type: 'text',
        text: isEs
          ? 'Recordatorio: revisar las traducciones de la galería antes de publicar la siguiente versión.'
          : 'Reminder: review gallery translations before publishing the next release.',
        preview: isEs ? 'Revisar traducciones de la galería' : 'Review gallery translations before release',
        folderId: 8,
        app: 'CyberNotes',
        minsAgo: 225,
      }),
      makeTextClip({
        id: 31,
        key: `cp-${lang}-31`,
        type: 'text',
        text: isEs
          ? 'Mantener copias locales diarias con retención de 3 archivos en la carpeta de respaldo.'
          : 'Keep daily local JSON backups with a retention of 3 copies in the backup folder.',
        preview: isEs ? 'Copias locales diarias con retención' : 'Daily local JSON backup retention',
        folderId: 8,
        app: 'CyberNotes',
        minsAgo: 230,
      })
    );
  }

  const clip_images = [
    diagImg.image,
    cobaltImg.image,
    auroraImg.image,
    coastImg.image,
    { ...coastImg.image, clip_uuid: makeUuid(`cp-${lang}-coast-main`) },
  ];

  return {
    backup: {
      version: '1.0',
      clips,
      folders,
      clip_images,
      settings: currentSettings,
      progress: null,
    },
    ocrClipUuid: diagImg.clip.uuid,
  };
}

async function seedRichProfile(lang) {
  let session = null;
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      session = await attachTarget(isMainTarget);
      await waitForDocument(
        session,
        '!!document.querySelector(\'[data-el="app-window"]\')',
        'the main window shell',
        25000
      );
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      try {
        session?.close();
      } catch {}
      session = null;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!session) throw lastErr || new Error('Could not attach to the main window shell.');
  const currentSettings = await session.evaluate(`window.__TAURI__.core.invoke('get_settings')`);
  const { backup, ocrClipUuid } = await buildSeedBackup(lang, {
    ...currentSettings,
    language: lang,
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'full',
    hotkey: 'Alt+Shift+V',
    achievement_notifications_enabled: false,
    full_detail_panel_open: true,
    compact_window_width: COMPACT_WINDOW.width,
    compact_window_height: COMPACT_WINDOW.height,
    viewer_window_width: VIEWER_WINDOW.width,
    viewer_window_height: VIEWER_WINDOW.height,
    viewer_window_maximized: false,
    settings_window_width: SETTINGS_WINDOW.width,
    settings_window_height: SETTINGS_WINDOW.height,
  });

  const payloadJson = JSON.stringify(backup);
  console.log(`Importing seed backup (${Math.round(payloadJson.length / 1024)} KB, ${backup.clips.length} clips, ${backup.folders.length} folders)...`);
  const importRes = await session.evaluate(
    `(async (data) => {
      try {
        await window.__TAURI__.core.invoke('import_backup', { data });
        const got = await window.__TAURI__.core.invoke('get_clips', { limit: 30, offset: 0 });
        return { ok: true, count: Array.isArray(got) ? got.length : -1 };
      } catch (err) {
        return { ok: false, err: String(err && err.message ? err.message : err) };
      }
    })(${payloadJson})`
  );
  if (!importRes?.ok) {
    throw new Error(`import_backup failed: ${importRes?.err || JSON.stringify(importRes)}`);
  }
  console.log(`import_backup OK -> DB returned ${importRes.count} clips`);
  await new Promise((r) => setTimeout(r, 1500));
  return { session, ocrClipUuid };
}

async function captureFullView(lang, outDir, manifest, view, canvasColor, session, expectedFirstRect = null) {
  await waitForDocument(
    session,
    '!!document.querySelector(\'[data-el="clip-list"]\')',
    'the clip list'
  );
  await session.evaluate(`(async () => {
    try {
      await window.__TAURI__.core.invoke('debug_set_window_size', { width: ${FULL_WINDOW.width}, height: ${FULL_WINDOW.height} });
    } catch {}
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 900));

  await assertScene(
    session,
    (minCards) => {
      const cards = document.querySelectorAll('[data-el="clip-card-content"]').length;
      const list = document.querySelector('[data-el="clip-list"]');
      const filters = document.querySelector('[data-el="type-filter-row"]');
      const bodyText = document.body.innerText || '';
      if (!list) return { ok: false, why: 'the clip list is missing' };
      if (cards < minCards)
        return {
          ok: false,
          why: `the clip grid shows ${cards} cards, expected at least ${minCards}`,
        };
      if (!filters) return { ok: false, why: 'the type filter row is missing' };
      if (bodyText.includes('Achievement unlocked') || bodyText.includes('Logro desbloqueado'))
        return { ok: false, why: 'an Achievement unlocked toast is covering the grid' };
      return { ok: true };
    },
    'full clip grid',
    [12]
  );

  // Ensure the first clip is selected so the integrated Details panel is populated.
  await session.evaluate(`(() => {
    const firstCard = document.querySelector('[data-el="clip-card-content"]');
    if (firstCard) firstCard.click();
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 450));

  const firstRect = await session.evaluate(`(() => {
    const r = document.querySelector('[data-el="clip-card-content"]')?.getBoundingClientRect();
    return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
  })()`);

  if (expectedFirstRect && firstRect) {
    const dx = Math.abs(firstRect.x - expectedFirstRect.x);
    const dy = Math.abs(firstRect.y - expectedFirstRect.y);
    const dw = Math.abs(firstRect.w - expectedFirstRect.w);
    const dh = Math.abs(firstRect.h - expectedFirstRect.h);
    if (Math.max(dx, dy, dw, dh) >= 0.5) {
      throw new Error(
        `Pixel-lock failed between main and ${view}: delta=(${dx.toFixed(2)}, ${dy.toFixed(2)}, ${dw.toFixed(2)}, ${dh.toFixed(2)})`
      );
    }
    console.log(`Pixel-lock OK for ${view}-${lang}: maxDelta=${Math.max(dx, dy, dw, dh).toFixed(3)}px`);
  }

  await clearHoverAndFocus(session);
  const file = path.join(outDir, `${view}-${lang}.png`);
  const bytes = await captureWindow(session, file, canvasColor);
  manifest.push({ file: `${view}-${lang}.png`, lang, view, bytes });
  console.log(`Captured ${view}-${lang}.png (${Math.round(bytes / 1024)} KB)`);
  return firstRect;
}

async function captureCompactView(lang, outDir, manifest, session) {
  await waitForDocument(
    session,
    '!!document.querySelector(\'[data-el="compact-clip-list"]\')',
    'the compact clip list'
  );
  await new Promise((r) => setTimeout(r, 600));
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
    [8]
  );
  await clearHoverAndFocus(session);
  const file = path.join(outDir, `compact-${lang}.png`);
  const bytes = await captureWindow(session, file, CANVAS_DARK);
  manifest.push({ file: `compact-${lang}.png`, lang, view: 'compact', bytes });
  console.log(`Captured compact-${lang}.png (${Math.round(bytes / 1024)} KB)`);
}

async function captureCompactSidebarView(lang, outDir, manifest, session) {
  const currentSettings = await session.evaluate(`window.__TAURI__.core.invoke('get_settings')`);
  const sidebarSettings = {
    ...currentSettings,
    language: lang,
    theme: 'cyberpaste',
    tint: 'cyan',
    view_mode: 'compact',
    compact_folder_layout: 'vertical',
    compact_sidebar_collapsed: false,
    compact_window_width: COMPACT_SIDEBAR_WINDOW.width,
    compact_window_height: COMPACT_SIDEBAR_WINDOW.height,
    achievement_notifications_enabled: false,
  };
  const { backup } = await buildSeedBackup(lang, sidebarSettings, { extraSidebarFolders: true });
  const importRes = await session.evaluate(
    `(async (data) => {
      try {
        await window.__TAURI__.core.invoke('import_backup', { data });
        return { ok: true };
      } catch (err) {
        return { ok: false, err: String(err && err.message ? err.message : err) };
      }
    })(${JSON.stringify(backup)})`
  );
  if (!importRes?.ok) {
    throw new Error(`import_backup (compact-sidebar) failed: ${importRes?.err || JSON.stringify(importRes)}`);
  }

  await session.evaluate(
    `(async (settings) => {
      try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
      catch { await window.__TAURI__.core.invoke('save_settings', settings); }
      return true;
    })(${JSON.stringify(sidebarSettings)})`
  );
  await new Promise((r) => setTimeout(r, 800));

  const folderCount = await session.evaluate(`document.querySelectorAll('[data-folder-id]').length`).catch(() => 0);
  if (folderCount < 7) {
    await session.evaluate(`location.reload()`).catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
    await waitForDocument(
      session,
      '!!document.querySelector(\'[data-el="compact-clip-list"]\')',
      'the compact clip list after reload',
      25000
    );
    await new Promise((r) => setTimeout(r, 600));
  }

  // Ensure vertical sidebar layout is active via the titlebar toggle if horizontal is still showing.
  const toggledVertical = await session.evaluate(`(() => {
    const svg = document.querySelector('svg.lucide-panel-left-open');
    const btn = svg ? svg.closest('button') : null;
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  if (toggledVertical) {
    await new Promise((r) => setTimeout(r, 500));
  }

  await session.evaluate(`(async () => {
    try {
      await window.__TAURI__.core.invoke('debug_set_window_size', { width: ${COMPACT_SIDEBAR_WINDOW.width}, height: ${COMPACT_SIDEBAR_WINDOW.height} });
    } catch {}
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 400));

  // Expand the sidebar if the collapsed rail button is rendered.
  const expanded = await session.evaluate(`(() => {
    const btns = [...document.querySelectorAll('button[aria-label]')];
    const expandBtn = btns.find((b) => /expand|desplegar|ampliar/i.test(b.getAttribute('aria-label') || '') && /sidebar|barra/i.test(b.getAttribute('aria-label') || ''));
    if (!expandBtn) return false;
    expandBtn.click();
    return true;
  })()`);
  if (expanded) {
    await new Promise((r) => setTimeout(r, 450));
  }
  await new Promise((r) => setTimeout(r, 700));

  // Park pointer at top-left so no hover tooltip obscures the titlebar or sidebar.
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  await new Promise((r) => setTimeout(r, 250));

  await assertScene(
    session,
    (minRows, minFolders) => {
      const list = document.querySelector('[data-el="compact-clip-list"]');
      if (!list) return { ok: false, why: 'the compact clip list is missing' };
      const rows = list.querySelectorAll('[data-clip-id]').length;
      if (rows < minRows)
        return { ok: false, why: `the compact sidebar list shows ${rows} rows, expected at least ${minRows}` };
      const folderEls = [...document.querySelectorAll('[data-folder-id]')];
      if (folderEls.length < minFolders)
        return { ok: false, why: `the vertical sidebar shows ${folderEls.length} custom folders, expected at least ${minFolders}` };
      const rects = folderEls.map((el) => el.getBoundingClientRect());
      if (rects[0].width < 100)
        return { ok: false, why: `sidebar folder item width is ${Math.round(rects[0].width)}px, expected >= 100px (sidebar may be collapsed)` };
      if (rects[1].top <= rects[0].top + 12)
        return { ok: false, why: `folders are not stacked vertically (top0=${Math.round(rects[0].top)}, top1=${Math.round(rects[1].top)})` };
      if (!(document.body.innerText || '').includes('COMPACT'))
        return { ok: false, why: 'COMPACT badge is missing from the titlebar' };
      return { ok: true };
    },
    'compact vertical sidebar layout',
    [8, 7]
  );

  await clearHoverAndFocus(session);
  const file = path.join(outDir, `compact-sidebar-${lang}.png`);
  const bytes = await captureWindow(session, file, CANVAS_DARK);
  manifest.push({ file: `compact-sidebar-${lang}.png`, lang, view: 'compact-sidebar', bytes });
  console.log(`Captured compact-sidebar-${lang}.png (${Math.round(bytes / 1024)} KB)`);

  // Restore default horizontal folder layout for clean hygiene.
  await session.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.compact_folder_layout = 'horizontal';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 400));
}

async function captureClipDetailView(lang, outDir, manifest, host, ocrClipUuid) {
  await host.evaluate(
    `(async (id) => { await window.__TAURI__.core.invoke('open_image_viewer', { clipId: id }); return true; })(${JSON.stringify(ocrClipUuid)})`
  );
  const viewer = await attachTarget((t) => t.url.includes('clip_id='));
  await waitForDocument(
    viewer,
    `(() => {
      const img = document.querySelector('img');
      return !!img && img.complete && img.naturalWidth > 0;
    })()`,
    'the viewer image to load',
    25000
  );
  await new Promise((r) => setTimeout(r, 500));

  // Open the OCR side drawer using the ScanText toolbar button.
  await waitForDocument(
    viewer,
    "!!document.querySelector('svg.lucide-scan-text')",
    'the OCR toggle button (lucide-scan-text)',
    10000
  );
  const clicked = await viewer.evaluate(`(() => {
    const svg = document.querySelector('svg.lucide-scan-text');
    const btn = svg ? svg.closest('button') : null;
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  if (!clicked) throw new Error('Capture assertion failed: OCR toggle button (lucide-scan-text) not found in viewer.');

  await waitForDocument(
    viewer,
    `(() => {
      const txt = document.body.innerText || '';
      return txt.includes('CYBERGEMS STUDIO');
    })()`,
    'the OCR drawer text',
    15000
  );
  await new Promise((r) => setTimeout(r, 500));

  // Zoom out and pan the image cleanly left of the OCR drawer so nothing is cropped behind it.
  const layout = await viewer.evaluate(`(() => {
    const img = [...document.querySelectorAll('img')].find((i) => i.naturalWidth >= 500) || null;
    if (!img) return { error: 'main viewer image (naturalWidth >= 500) not found' };
    const all = [...document.querySelectorAll('div, aside, section')];
    const drawer = all
      .filter((el) => {
        const t = (el.textContent || '').toUpperCase();
        const r = el.getBoundingClientRect();
        return (t.includes('OCR TEXT') || t.includes('TEXTO DETECTADO')) && r.width >= 260 && r.width <= 480 && r.height >= 400 && r.left >= 400;
      })
      .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0] || null;
    if (!drawer) return { error: 'OCR drawer element not found' };
    const zoomBtn = document.querySelector('svg.lucide-zoom-out')?.closest('button') || null;
    return {
      drawerLeft: drawer.getBoundingClientRect().left,
      imgWidth: img.getBoundingClientRect().width,
      hasZoomBtn: Boolean(zoomBtn),
    };
  })()`);

  if (layout?.error) {
    throw new Error(`Capture assertion failed: ${layout.error}`);
  }
  if (!layout.hasZoomBtn) {
    throw new Error('Capture assertion failed: zoom-out button (lucide-zoom-out) not found in viewer.');
  }

  for (let step = 0; step < 8; step++) {
    const info = await viewer.evaluate(`(() => {
      const img = [...document.querySelectorAll('img')].find((i) => i.naturalWidth >= 500);
      return img ? img.getBoundingClientRect().width : 0;
    })()`);
    if (info <= layout.drawerLeft - 48) break;
    await viewer.evaluate(`document.querySelector('svg.lucide-zoom-out')?.closest('button')?.click()`);
    await new Promise((r) => setTimeout(r, 180));
  }

  const dragInfo = await viewer.evaluate(`(() => {
    const img = [...document.querySelectorAll('img')].find((i) => i.naturalWidth >= 500);
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return {
      startX: Math.round(r.left + r.width / 2),
      startY: Math.round(r.top + r.height / 2),
      width: r.width,
      left: r.left,
      right: r.right,
    };
  })()`);

  if (!dragInfo) {
    throw new Error('Capture assertion failed: viewer main image disappeared before pan.');
  }
  const desiredCenterX = Math.round(layout.drawerLeft / 2);
  const dx = desiredCenterX - dragInfo.startX;
  if (Math.abs(dx) > 4) {
    await viewer.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragInfo.startX, y: dragInfo.startY, button: 'left', clickCount: 1 });
    const steps = 12;
    for (let s = 1; s <= steps; s++) {
      const curX = Math.round(dragInfo.startX + (dx * s) / steps);
      await viewer.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: curX, y: dragInfo.startY, buttons: 1 });
      await new Promise((r) => setTimeout(r, 25));
    }
    await viewer.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragInfo.startX + dx, y: dragInfo.startY, button: 'left', clickCount: 1 });
    await new Promise((r) => setTimeout(r, 350));
  }

  await assertScene(
    viewer,
    () => {
      const txt = document.body.innerText || '';
      if (!txt.includes('CYBERGEMS STUDIO'))
        return { ok: false, why: 'OCR drawer does not display CYBERGEMS STUDIO text' };
      if (/orion/i.test(txt))
        return { ok: false, why: 'viewer contains retired Orion text' };
      const img = [...document.querySelectorAll('img')].find((i) => i.naturalWidth >= 500) || null;
      const all = [...document.querySelectorAll('div, aside, section')];
      const drawer = all
        .filter((el) => {
          const t = (el.textContent || '').toUpperCase();
          const r = el.getBoundingClientRect();
          return (t.includes('OCR TEXT') || t.includes('TEXTO DETECTADO')) && r.width >= 260 && r.width <= 480 && r.height >= 400 && r.left >= 400;
        })
        .sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width)[0] || null;
      if (!img) return { ok: false, why: 'main viewer image missing during final assertion' };
      if (!drawer) return { ok: false, why: 'OCR drawer missing during final assertion' };
      const ir = img.getBoundingClientRect();
      const dr = drawer.getBoundingClientRect();
      if (ir.left < 8 || ir.right > dr.left - 8) {
        return {
          ok: false,
          why: `diagram overlaps OCR drawer or edge (img=${Math.round(ir.left)}..${Math.round(ir.right)}, drawerLeft=${Math.round(dr.left)})`,
        };
      }
      return { ok: true };
    },
    'clip-detail OCR content and non-overlapping image'
  );

  const file = path.join(outDir, `clip-detail-${lang}.png`);
  const bytes = await captureWindow(viewer, file, CANVAS_DARK);
  manifest.push({ file: `clip-detail-${lang}.png`, lang, view: 'clip-detail', bytes });
  console.log(`Captured clip-detail-${lang}.png (${Math.round(bytes / 1024)} KB)`);

  await viewer.evaluate(`window.__TAURI__.window.getCurrentWindow().close()`).catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
}

async function captureSettingsView(lang, outDir, manifest, host) {
  await host.evaluate(`(async () => {
    await window.__TAURI__.core.invoke('open_settings', { tab: 'general' });
    return true;
  })()`);
  const settingsWin = await attachTarget((t) => t.url.includes('window=settings'));
  await waitForDocument(settingsWin, 'document.readyState === "complete"', 'the settings window load');
  // Park pointer at top-left corner so no swatch hover tooltip leaks into Settings.
  await settingsWin.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  await new Promise((r) => setTimeout(r, 1100));

  await assertScene(
    settingsWin,
    () => {
      const text = document.body.innerText || '';
      if (!text.includes('CyberPaste') || text.length < 120)
        return { ok: false, why: 'Settings General tab did not finish rendering' };
      return { ok: true };
    },
    'settings General tab'
  );

  await clearHoverAndFocus(settingsWin);
  const file = path.join(outDir, `settings-${lang}.png`);
  const bytes = await captureWindow(settingsWin, file, CANVAS_DARK);
  manifest.push({ file: `settings-${lang}.png`, lang, view: 'settings', bytes });
  console.log(`Captured settings-${lang}.png (${Math.round(bytes / 1024)} KB)`);

  await settingsWin.evaluate(`window.__TAURI__.window.getCurrentWindow().close()`).catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
}

async function captureTrayView(lang, outDir, manifest, host) {
  const sharp = (await import('sharp')).default;
  await host.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.hotkey = 'Alt+Shift+V';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 700));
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
    throw new Error('Capture assertion failed: the Pause Notifications tray flyout never appeared.');
  }
  await new Promise((r) => setTimeout(r, 450));

  // SUITE-CAPTURES: the flyout must sit aligned with the row that opened it.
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
      if (/\bDev\b/.test(document.body.innerText || ''))
        return { ok: false, why: 'tray menu header displays Dev badge (must use production frontend build)' };
      return { ok: true };
    },
    'tray flyout alignment and no Dev badge'
  );

  // Capture raw transparent popup and trim outer empty space only (zero baked poster chrome).
  const { data } = await tray.send('Page.captureScreenshot', {
    format: 'png',
    omitBackground: true,
  });
  const png = path.join(outDir, `tray-menu-${lang}.png`);
  await sharp(Buffer.from(data, 'base64')).trim().png().toFile(png);
  const meta = await sharp(png).metadata();
  const stat = fs.statSync(png);
  manifest.push({ file: `tray-menu-${lang}.png`, lang, view: 'tray-menu', bytes: stat.size });
  console.log(`Captured tray-menu-${lang}.png (${meta.width}x${meta.height}, ${Math.round(stat.size / 1024)} KB)`);
}

async function captureLang(lang, outDir, manifest) {
  fs.rmSync(dbPath, { force: true });
  seedSettings(baseSettings(lang));
  killApp();
  launch();
  await waitVersion();

  const { session, ocrClipUuid } = await seedRichProfile(lang);
  const mainFirstRect = await captureFullView(lang, outDir, manifest, 'main', CANVAS_DARK, session);

  // Switch to Light theme for the pixel-locked main-light twin.
  await session.evaluate(`(async () => {
    const settings = await window.__TAURI__.core.invoke('get_settings');
    settings.theme = 'light';
    try { await window.__TAURI__.core.invoke('save_settings', { settings }); }
    catch { await window.__TAURI__.core.invoke('save_settings', settings); }
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 1200));
  await captureFullView(lang, outDir, manifest, 'main-light', CANVAS_LIGHT, session, mainFirstRect);

  // Revert to cyberpaste Dark theme for COMPACT, Viewer, Settings, and Tray Menu.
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
  await captureCompactView(lang, outDir, manifest, session);

  await captureClipDetailView(lang, outDir, manifest, session, ocrClipUuid);
  await captureSettingsView(lang, outDir, manifest, session);
  await captureCompactSidebarView(lang, outDir, manifest, session);
  await captureTrayView(lang, outDir, manifest, session);
  killApp();
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(process.cwd(), opts.out);
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = [];
  if (!opts.skipBuild) {
    killApp();
    buildProductionPortableDebug();
  }
  try {
    for (const lang of opts.langs) {
      console.log(`Capturing ${lang}...`);
      await captureLang(lang, outDir, manifest);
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

const isDirectRun =
  Boolean(process.argv[1]) &&
  fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
