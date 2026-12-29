import { execFileSync } from 'node:child_process';
// Minimal deterministic smoke check for CyberPaste.
// Verifies that the repo still has its entry points and the core domain vocabulary.
import fs from 'node:fs';
import path from 'node:path';

// Release workflow hardening (SUITE-SECURITY.md section 6): pinned actions,
// build provenance, SBOM and reusable-workflow pins must stay in place.
execFileSync(process.execPath, ['scripts/check-release-workflow.mjs'], { stdio: 'inherit' });

const APP = path.basename(process.cwd());
// Shipped codes come from the app registry (see frontend/src/i18n/languages.json).
const LANGUAGE_REGISTRY = JSON.parse(fs.readFileSync('frontend/src/i18n/languages.json', 'utf8'));
const LANGUAGE_CODES = LANGUAGE_REGISTRY.languages.map((language) => language.code);
const CHECKS = {
  CyberClock: {
    files: ['src-tauri/tauri.conf.json', 'src'],
    keywords: ['clock', 'timer', 'calendar'],
  },
  CyberFeeds: {
    files: ['package.json', 'src'],
    keywords: ['rss', 'feed', 'youtube'],
  },
  CyberFiles: {
    files: ['src-tauri/tauri.conf.json', 'src'],
    keywords: ['dual', 'pane', 'file'],
  },
  CyberGo: {
    files: ['package.json', 'src'],
    keywords: ['reminder', 'agenda', 'task'],
  },
  CyberLauncher: {
    files: ['package.json', 'src'],
    keywords: ['hotkey', 'launcher', 'terminal'],
  },
  CyberManager: {
    files: ['Directory.Build.props', 'src'],
    keywords: ['process', 'task manager', 'compact'],
  },
  CyberNotes: {
    files: ['package.json', 'src'],
    keywords: ['note', 'folder', 'floating'],
  },
  CyberPaste: {
    files: ['src-tauri/tauri.conf.json', 'frontend'],
    keywords: ['clipboard', 'history', 'local'],
    walk: ['frontend', 'src-tauri', 'scripts'],
  },
  CyberSnap: {
    files: ['Directory.Build.props', 'tests/CyberSnap.ResultTabs.Smoke'],
    keywords: ['capture', 'annotation', 'ocr'],
  },
  CyberTray: {
    files: ['package.json', 'src'],
    keywords: ['hotspot', 'tray', 'shortcut'],
  },
  CyberViewer: {
    files: ['package.json', 'main.js'],
    keywords: ['viewer', 'video', 'audio'],
    walk: ['.'],
  },
  CyberWall: {
    files: ['Directory.Build.props', 'src'],
    keywords: ['firewall', 'mode', 'connection'],
  },
};
const cfg = CHECKS[APP];
if (!cfg) {
  console.error(`No smoke config for ${APP}`);
  process.exit(1);
}

const problems = [];
for (const rel of cfg.files) {
  if (!fs.existsSync(path.resolve(rel))) problems.push(`missing: ${rel}`);
}

if (APP === 'CyberPaste') {
  const appSource = fs.readFileSync('frontend/src/App.tsx', 'utf8');
  const modelsSource = fs.readFileSync('src-tauri/src/models.rs', 'utf8');
  const nativeSource = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');
  const clipboardSource = fs.readFileSync('src-tauri/src/clipboard.rs', 'utf8');
  if (
    !/full_detail_panel_open:\s*true/.test(modelsSource) ||
    /full_detail_panel_open\s*\?\?\s*false/.test(appSource)
  ) {
    problems.push(
      'Full-mode details must open by default and preserve an explicit closed preference'
    );
  }
  if (
    !/pinned:\s*false/.test(modelsSource) ||
    !/CLIPBOARD_MONITORING_PAUSED: AtomicBool = AtomicBool::new\(false\)/.test(clipboardSource)
  ) {
    problems.push('startup must leave capture active and the window unpinned');
  }
  const fullSettingsUi = fs.readFileSync('frontend/src/components/SettingsPanel.tsx', 'utf8');
  const fullGridSource = fs.readFileSync('frontend/src/components/ClipList.tsx', 'utf8');
  if (
    /pub full_scroll_direction:/.test(modelsSource) ||
    /full_scroll_direction/.test(appSource + fullSettingsUi) ||
    /scrollDirection/.test(fullGridSource)
  ) {
    problems.push('retired Full horizontal scrolling must not be exposed or consumed');
  }
  const settingsIndex = fs.readFileSync('frontend/src/components/settingsSearchIndex.ts', 'utf8');
  if (
    !/tab: 'general',\s*labelKey: 'settings.windowPosition'/.test(settingsIndex) ||
    /settings.compactViewPosition/.test(fullSettingsUi + settingsIndex)
  ) {
    problems.push('shared window positioning must be reachable in General settings and search');
  }
  const commandSource = fs.readFileSync('src-tauri/src/commands.rs', 'utf8');
  const settingsWindowOpen = commandSource.slice(commandSource.indexOf('fn open_settings_window'));
  if (
    !/min_inner_size\(MIN_WIDTH, MIN_HEIGHT\)/.test(settingsWindowOpen) ||
    !/saved_width\.clamp\(MIN_WIDTH, max_width\)/.test(settingsWindowOpen)
  ) {
    problems.push(
      'the settings window must enforce a minimum size and clamp the saved size to the monitor'
    );
  }
  const preloaderComponent = fs.readFileSync('frontend/src/windows/PreloaderWindow.tsx', 'utf8');
  const preloaderEntry = fs.readFileSync('frontend/src/preloader.tsx', 'utf8');
  const preloaderBuilder = commandSource.slice(
    commandSource.indexOf('fn create_window_preloader_window('),
    commandSource.indexOf('fn show_window_preloader(')
  );
  const preloaderLifecycle = commandSource.slice(
    commandSource.indexOf('fn close_window_preloader('),
    commandSource.indexOf('/// Called by Settings, About and the Viewer')
  );
  const mainReadyWarm = nativeSource.slice(
    nativeSource.indexOf('pub(crate) fn mark_main_window_ready('),
    nativeSource.indexOf('/// Place a compact window inside the monitor work area')
  );
  if (
    !/WebviewWindowBuilder::new\(\s*app,\s*"preloader"/.test(preloaderBuilder) ||
    !preloaderBuilder.includes('.decorations(false)') ||
    !preloaderBuilder.includes('.transparent(true)') ||
    !preloaderBuilder.includes('.skip_taskbar(true)') ||
    !preloaderBuilder.includes('.always_on_top(true)') ||
    !preloaderBuilder.includes('.focusable(false)') ||
    !preloaderBuilder.includes('.focused(false)') ||
    !preloaderLifecycle.includes('let _ = win.hide();') ||
    !preloaderLifecycle.includes('window_preloader_ready') ||
    !preloaderLifecycle.includes('window_preloader_mounted') ||
    !preloaderLifecycle.includes('preloader-update') ||
    !commandSource.includes('pub async fn warm_window_preloader') ||
    !commandSource.includes('pub async fn show_startup_window_preloader') ||
    !commandSource.includes('async fn wait_for_window_preloader_show') ||
    !nativeSource.includes('commands::warm_window_preloader') ||
    !mainReadyWarm.includes('commands::warm_window_preloader') ||
    !nativeSource.includes('commands::show_startup_window_preloader') ||
    !nativeSource.includes('commands::window_preloader_mounted') ||
    !nativeSource.includes('commands::window_preloader_ready') ||
    (nativeSource.match(/hide_window_preloader_before_main_shows\(&window\);/g) ?? []).length < 3 ||
    !preloaderEntry.includes('applyThemeToDocument(') ||
    !preloaderEntry.includes("classList.add('preloader-window')")
  ) {
    problems.push('the window preloader must be a themed borderless card that never activates');
  }
  if (
    !preloaderComponent.includes("t('preloader.starting'") ||
    !preloaderComponent.includes("t('preloader.preparing'") ||
    !preloaderComponent.includes("t('preloader.windowMain')") ||
    !preloaderComponent.includes("t('preloader.windowSettings')") ||
    !preloaderComponent.includes("t('preloader.windowViewer')") ||
    !preloaderComponent.includes("t('preloader.windowAbout')") ||
    !preloaderComponent.includes('brand-wordmark') ||
    !preloaderComponent.includes('BrandIcon') ||
    !preloaderComponent.includes('flushSync') ||
    !preloaderComponent.includes('window_preloader_ready') ||
    !preloaderComponent.includes('window_preloader_mounted')
  ) {
    problems.push('the window preloader must use the branded footer and localized copy');
  }
  const preloaderKeys = [
    'starting',
    'preparing',
    'windowMain',
    'windowSettings',
    'windowViewer',
    'windowAbout',
  ];
  for (const language of LANGUAGE_CODES) {
    const translated = JSON.parse(
      fs.readFileSync(`frontend/src/i18n/locales/${language}.json`, 'utf8')
    ).preloader;
    if (!translated || preloaderKeys.some((key) => !translated[key])) {
      problems.push(`window preloader translations incomplete: ${language}`);
    }
  }
  for (const [file, target] of [
    ['SettingsWindow.tsx', 'settings'],
    ['AboutWindow.tsx', 'about'],
    ['ImageViewerWindow.tsx', 'image_viewer'],
  ]) {
    const source = fs.readFileSync(path.join('frontend/src/windows', file), 'utf8');
    if (!source.includes(`dismiss_window_preloader', { target: '${target}' }`)) {
      problems.push(`${file} must dismiss the window preloader once its window is visible`);
    }
  }
  const achievementUi = fs.readFileSync(
    'frontend/src/components/AchievementProgressPanel.tsx',
    'utf8'
  );
  if (/text-\[(?:9|10(?:\.5)?)px\]/.test(fullSettingsUi + achievementUi)) {
    problems.push('settings surfaces must keep auxiliary text at 11px or larger');
  }
  const sampleImage = fs.readFileSync('frontend/src/assets/sample-collection.png');
  const sampleCatalog = JSON.parse(fs.readFileSync('frontend/src/data/sampleClips.json', 'utf8'));
  if (
    sampleImage.readUInt32BE(16) !== sampleCatalog.image.width ||
    sampleImage.readUInt32BE(20) !== sampleCatalog.image.height ||
    sampleImage.length !== sampleCatalog.image.size_bytes
  ) {
    problems.push('bundled sample image must match its size and dimensions');
  }
  if (sampleImage.length > 200 * 1024) {
    problems.push('bundled welcome artwork must stay within its 200 KiB budget');
  }
  for (const language of LANGUAGE_CODES) {
    if (!sampleCatalog.locales[language]?.welcome.includes('{hotkey}')) {
      problems.push(`missing localized starter clips: ${language}`);
    }
  }
  const onboardingSource = fs.readFileSync('src-tauri/src/onboarding.rs', 'utf8');
  const databaseSource = fs.readFileSync('src-tauri/src/database.rs', 'utf8');
  const sampleWriter = databaseSource.slice(
    databaseSource.indexOf('pub(crate) async fn write_sample_clips('),
    databaseSource.indexOf('\nasync fn add_column_if_missing')
  );
  if (sampleWriter.includes("'CyberPaste.exe'") || !sampleWriter.includes("'CyberPaste'")) {
    problems.push('generated samples must use the app display name, not an executable name');
  }
  const trayTipSource = fs.readFileSync('src-tauri/src/tray_pin_tip.rs', 'utf8');
  if (
    !trayTipSource.includes('show_pin_tip(&app, false).await') ||
    !trayTipSource.includes('.focusable(request_focus)') ||
    !trayTipSource.includes('win.set_focusable(request_focus)') ||
    !trayTipSource.includes('SW_SHOWNOACTIVATE') ||
    !trayTipSource.includes('present(&win, FOCUS_REQUESTED.load(Ordering::SeqCst))') ||
    !trayTipSource.includes('.focused(false)') ||
    trayTipSource.includes('.focused(true)')
  ) {
    problems.push('automatic tray guidance must not activate its window or steal focus');
  }
  if (
    !trayTipSource.includes('!settings.onboarding_completed') ||
    !trayTipSource.includes('app.get_webview_window("onboarding").is_some()') ||
    !onboardingSource.includes('onboarding.tray-pin-tip')
  ) {
    problems.push('automatic tray guidance must wait until onboarding has finished');
  }
  const onboardingUi = fs.readFileSync('frontend/src/windows/OnboardingWindow.tsx', 'utf8');
  if (
    !/onboarding_samples:\s*true/.test(modelsSource) ||
    !onboardingUi.includes('include_samples: settings.onboarding_samples !== false')
  ) {
    problems.push('onboarding examples must default to enabled and preserve an explicit opt-out');
  }
  if (
    !clipboardSource.includes('onboarding::capture_allowed(&app_clone)') ||
    !nativeSource.includes('onboarding::request_open(app.handle())') ||
    !onboardingSource.includes("INSERT INTO settings (key, value) VALUES ('onboarding_result', ?)")
  ) {
    problems.push('onboarding must gate first-run capture and persist completion with its samples');
  }
  if (
    !/useTheme\(\s*draft\?\.theme/.test(onboardingUi) ||
    !onboardingUi.includes('setDraft(next)') ||
    !onboardingUi.includes("invoke<void>('save_onboarding_draft'")
  ) {
    problems.push('onboarding must apply the selected theme locally and persist its draft');
  }
  const settingsCommands = fs.readFileSync('src-tauri/src/settings_commands.rs', 'utf8');
  const tauriConf = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const installerNsi = fs.readFileSync('src-tauri/installer.nsi', 'utf8');
  const installerNsh = fs.readFileSync('src-tauri/installer.nsh', 'utf8');
  const autostartGuard =
    nativeSource.match(/fn autostart_isolated\(\) -> bool \{[\s\S]*?\n\}/)?.[0] ?? '';
  if (
    !autostartGuard.includes('cfg!(debug_assertions)') ||
    !autostartGuard.includes('user_data_dir_override().is_some()')
  ) {
    problems.push(
      'development builds and test profiles must never read or write the user startup entry'
    );
  }
  if (
    !/startup_with_windows:\s*false/.test(modelsSource) ||
    onboardingSource.includes('apply_autostart') ||
    !nativeSource.includes('reconcile_autostart(app.handle())') ||
    !settingsCommands.includes('crate::reconcile_autostart(&app)') ||
    !settingsCommands.includes('crate::apply_autostart(&app, requested)')
  ) {
    problems.push('startup must default off, never start from onboarding, and reconcile OS state');
  }
  if (
    tauriConf.bundle?.windows?.nsis?.template !== 'installer.nsi' ||
    !installerNsi.includes('!insertmacro CYBERPASTE_STARTUP_PAGE') ||
    !installerNsh.includes('!macro CYBERPASTE_STARTUP_PAGE') ||
    !installerNsh.includes('--autostart') ||
    !installerNsh.includes('DeleteRegValue HKCU "${CYBERPASTE_RUN_KEY}" "${CYBERPASTE_RUN_VALUE}"')
  ) {
    problems.push(
      'the installer must offer the startup page, write the shared command and clean it on uninstall'
    );
  }
  const step1Start = onboardingUi.indexOf('draft.step === 1');
  const step2Start = onboardingUi.indexOf('draft.step === 2');
  if (
    !onboardingSource.includes('settings.onboarding_step != 2') ||
    !onboardingSource.includes('mark_skipped') ||
    !onboardingUi.includes('const LAST_STEP = 2;') ||
    !onboardingUi.includes('useDialogFocusTrap(') ||
    !onboardingUi.includes('role="dialog"') ||
    !onboardingUi.includes('aria-modal="true"') ||
    !onboardingUi.includes("invoke('dismiss_onboarding')") ||
    !onboardingUi.includes('onboarding-skip') ||
    step1Start < 0 ||
    step2Start <= step1Start ||
    !onboardingUi.slice(step1Start, step2Start).includes('onboarding-samples')
  ) {
    problems.push(
      'onboarding must use three steps, a modal dialog shell, every skip path and samples on step 2'
    );
  }
  const onboardingKeys = Object.keys(
    JSON.parse(fs.readFileSync('frontend/src/i18n/locales/en.json', 'utf8')).onboarding
  );
  for (const language of LANGUAGE_CODES) {
    const translated = JSON.parse(
      fs.readFileSync(`frontend/src/i18n/locales/${language}.json`, 'utf8')
    ).onboarding;
    if (!translated || onboardingKeys.some((key) => !translated[key])) {
      problems.push(`onboarding translations incomplete: ${language}`);
    }
  }
  const resetFunction = appSource.match(
    /const resetViewBeforeWindowShow = useCallback\(\(\) => \{([\s\S]*?)\n  \}, \[\]\);/
  );
  const prepareListener = appSource.match(
    /listen<string>\('prepare-window-show', \(event\) => \{([\s\S]*?)\n    \}\);/
  );
  if (
    !prepareListener?.[1].includes('resetViewBeforeWindowShow()') ||
    !prepareListener[1].includes('flushSync')
  ) {
    problems.push('search/view reset must commit while the native window is still hidden');
  }
  const nativeShow = nativeSource.slice(nativeSource.indexOf('pub fn animate_window_show('));
  const prepareIndex = nativeShow.indexOf('if !prepare_main_window_show(&window)');
  if (
    prepareIndex < 0 ||
    prepareIndex > nativeShow.indexOf('window.show()') ||
    !nativeSource.includes('receiver.recv_timeout') ||
    !nativeSource.includes('"window-show-prepared"')
  ) {
    problems.push('native show must wait for the prepared-view acknowledgement');
  }
  if (
    !appSource.includes('if (windowShowRequest) setWindowShowReady(windowShowRequest)') ||
    !appSource.includes("emit('window-show-prepared', windowShowReady)")
  ) {
    problems.push('show acknowledgement must follow the unfiltered clipboard load');
  }
  if (
    !resetFunction?.[1].includes('settingsRef.current?.reset_view_on_paste') ||
    !resetFunction[1].includes("setSearchQuery('')") ||
    !resetFunction[1].includes('setShowSearch(false)') ||
    !resetFunction[1].includes('document.activeElement.blur()') ||
    !resetFunction[1].includes('++latestLoadRequestRef.current')
  ) {
    problems.push('search/view reset must honor its setting and clear the search UI');
  }
  if (!/reset_view_on_paste:\s*true/.test(modelsSource)) {
    problems.push('search/view reset must be enabled by default');
  }
  const titlebarHook = fs.readFileSync('frontend/src/hooks/useTitlebarNarrow.ts', 'utf8');
  const controlBarSource = fs.readFileSync('frontend/src/components/ControlBar.tsx', 'utf8');
  const compactViewSource = fs.readFileSync('frontend/src/components/CompactView.tsx', 'utf8');
  const titlebarCss = fs.readFileSync('frontend/src/index.css', 'utf8');
  if (!titlebarHook.includes('needed > bar.clientWidth') || !titlebarHook.includes('hysteresis')) {
    problems.push('titlebar collapse must stay measured against the bar width, with hysteresis');
  }
  if (
    !controlBarSource.includes('useTitlebarNarrow(') ||
    !compactViewSource.includes('useTitlebarNarrow(')
  ) {
    problems.push('both titlebars must use the measured overflow hook');
  }
  if (!/\.titlebar-narrow \.titlebar-secondary-action/.test(titlebarCss)) {
    problems.push('narrow titlebars must keep hiding only the secondary actions');
  }
  const settingsPanelSource = fs.readFileSync('frontend/src/components/SettingsPanel.tsx', 'utf8');
  const tabOrderStart = settingsPanelSource.indexOf('const TAB_ORDER: Tab[] = [');
  const tabOrderEnd = tabOrderStart < 0 ? -1 : settingsPanelSource.indexOf('];', tabOrderStart);
  const tabOrder =
    tabOrderStart < 0 || tabOrderEnd < 0
      ? []
      : Array.from(
          settingsPanelSource.slice(tabOrderStart, tabOrderEnd).matchAll(/'([a-z]+)'/g),
          (m) => m[1]
        );
  for (const tab of [
    'general',
    'clipboard',
    'security',
    'folders',
    'full',
    'achievements',
    'compact',
    'ai',
    'notifications',
    'maintenance',
  ]) {
    const component = tab.charAt(0).toUpperCase() + tab.slice(1) + 'Tab';
    if (
      !tabOrder.includes(tab) ||
      !settingsPanelSource.includes(`${tab}: ${component},`) ||
      !fs.existsSync(`frontend/src/components/settings/${component}.tsx`)
    ) {
      problems.push(`settings tab ${tab} must have its own component and tabpanel`);
    }
  }
  if (
    !settingsPanelSource.includes('aria-controls={`settings-panel-${tab}`}') ||
    !settingsPanelSource.includes('<SettingsTabPanel tab={tab}') ||
    !settingsPanelSource.includes('role="tabpanel"') ||
    !settingsPanelSource.includes('id={`settings-panel-${tab}`}') ||
    !settingsPanelSource.includes('aria-labelledby={`settings-tab-${tab}`}')
  ) {
    problems.push('settings tabs must render one tabpanel per tab (APG pattern)');
  }
  const achievementsHelpKeys = [
    'settings.achievementsLocalOnly',
    'settings.achievementsLocalOnlyDesc',
  ];
  if (
    !settingsPanelSource.includes("tab === 'achievements'") ||
    !settingsPanelSource.includes("t('settings.achievementsLocalOnly')") ||
    !settingsPanelSource.includes("t('settings.achievementsLocalOnlyDesc')") ||
    !settingsPanelSource.includes('<HelpCircle') ||
    !settingsPanelSource.includes('aria-label={headerHelp.title}')
  ) {
    problems.push('achievements header help must expose its accessible button and tooltip keys');
  }
  for (const language of LANGUAGE_CODES) {
    const catalog = JSON.parse(
      fs.readFileSync(`frontend/src/i18n/locales/${language}.json`, 'utf8')
    );
    for (const key of achievementsHelpKeys) {
      const value = key.split('.').reduce((node, part) => node?.[part], catalog);
      if (typeof value !== 'string' || !value.trim()) {
        problems.push(`achievements header help translation missing: ${language} ${key}`);
      }
    }
  }
}

const skip = new Set(['node_modules', 'dist', 'target', 'bin', 'obj', '.git', 'artifacts']);
const exts = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.cs',
  '.rs',
  '.json',
  '.html',
  '.css',
]);
const chunks = [];
function walk(dir, depth = 0) {
  if (depth > 8 || !fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, depth + 1);
    else if (exts.has(path.extname(entry.name))) {
      try {
        chunks.push(fs.readFileSync(full, 'utf8'));
      } catch {}
    }
  }
}
for (const dir of cfg.walk ?? ['src', 'tests', 'src-tauri']) walk(dir);
const corpus = chunks.join('\n').toLowerCase();

for (const kw of cfg.keywords) {
  if (!corpus.includes(kw.toLowerCase())) problems.push(`missing keyword: ${kw}`);
}

if (fs.existsSync('package.json')) {
  try {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    if (!pkg.scripts?.build && !pkg.scripts?.dev && !pkg.scripts?.start)
      problems.push('package.json has no build/dev/start script');
  } catch (err) {
    problems.push(`invalid package.json: ${err.message}`);
  }
}

if (fs.existsSync('src-tauri/Cargo.toml')) {
  const cargo = fs.readFileSync('src-tauri/Cargo.toml', 'utf8');
  if (!cargo.includes('[package]')) problems.push('src-tauri/Cargo.toml has no [package] section');
}

if (!fs.existsSync('LICENSE')) problems.push('missing: LICENSE');

// A file that is both ignored and tracked is always a mistake: the ignore rule
// says it is generated, and git keeps shipping it anyway. Tracking
// `src-tauri/gen/schemas` was undone twice in this suite that way, so this asks
// git for the whole class instead of naming one folder.
if (fs.existsSync(path.join('src-tauri', 'gen'))) {
  const trackedIgnored = execFileSync('git', ['ls-files', '-ci', '--exclude-standard'], {
    encoding: 'utf8',
  })
    .split(/\r?\n/)
    .filter(Boolean);
  for (const file of trackedIgnored) {
    problems.push(`file is ignored but still tracked: ${file} (run git rm -r --cached ${file})`);
  }
}

// The file the query above depends on: if it disappears while nothing is
// tracked, the query stays clean and the next build reintroduces the problem.
if (
  fs.existsSync(path.join('src-tauri', 'Cargo.toml')) &&
  !fs.existsSync(path.join('src-tauri', '.gitignore'))
) {
  problems.push(
    'src-tauri/.gitignore is missing, so gen/schemas is not ignored (restore /target/ and /gen/schemas)'
  );
}

if (problems.length) {
  console.error(`SMOKE FAIL ${APP}`);
  for (const problem of problems) console.error(` - ${problem}`);
  process.exit(1);
}
console.log(`SMOKE PASS ${APP} (${cfg.files.length} paths, ${cfg.keywords.length} keywords)`);

execFileSync(process.execPath, ['scripts/check-github-star.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-help.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-light-theme.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-tints.mjs'], { stdio: 'inherit' });

execFileSync(process.execPath, ['scripts/check-zoom-shortcuts.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-compact-marquee.mjs'], { stdio: 'inherit' });

execFileSync(process.execPath, ['scripts/check-view-scale-feedback.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-search-history-focus.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-search-highlight.mjs'], { stdio: 'inherit' });

execFileSync(process.execPath, ['scripts/check-peek-interaction.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-peek-content.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-peek-lifecycle.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-peek-target.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-card-preview.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-card-interaction.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-clipboard-image-intent.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-clip-drop.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/check-tooltip-drag.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['--test', 'scripts/keyboard-inventory.checks.mjs'], {
  stdio: 'inherit',
});

if (APP === 'CyberPaste') {
  // Renderer isolation: the CSP must stay set and the opener must stay scoped.
  // `csp: null` and `opener:default` both meant any compromised renderer could
  // open any URL, so a regression back to either fails here instead of at the
  // next security audit. The check reads the config it guards: an empty CSP or
  // a missing capability file is a failure, not a pass.
  const securityProblems = [];
  const tauriConfig = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const csp = tauriConfig.app?.security?.csp;
  if (typeof csp !== 'string' || !csp.trim()) {
    securityProblems.push('src-tauri/tauri.conf.json app.security.csp is missing or empty');
  } else {
    if (!/default-src\s+'self'/.test(csp)) securityProblems.push("CSP has no default-src 'self'");
    if (!/script-src\s+'self'/.test(csp)) securityProblems.push("CSP has no script-src 'self'");
    if (/'unsafe-eval'/.test(csp)) securityProblems.push("CSP allows 'unsafe-eval'");
    if (!/asset:\s+http:\/\/asset\.localhost/.test(csp))
      securityProblems.push('CSP does not allow the asset protocol for clip images');
    if (!/connect-src[^;]*api\.github\.com/.test(csp))
      securityProblems.push('CSP connect-src does not allow api.github.com for release notes');
  }
  if (!fs.existsSync('src-tauri/capabilities/default.json')) {
    securityProblems.push('src-tauri/capabilities/default.json is missing');
  } else {
    const capability = JSON.parse(fs.readFileSync('src-tauri/capabilities/default.json', 'utf8'));
    if (capability.windows?.includes('*'))
      securityProblems.push('capabilities/default.json grants all windows');
    // Every window label the Rust side can create must be named here. A label
    // missing from the capability gets no permissions, so its renderer never
    // mounts: the onboarding window failed exactly that way.
    const rustSources = [
      'src-tauri/src/lib.rs',
      'src-tauri/src/commands.rs',
      'src-tauri/src/onboarding.rs',
    ];
    const createdLabels = new Set();
    for (const source of rustSources) {
      const text = fs.readFileSync(source, 'utf8');
      for (const match of text.matchAll(
        /WebviewWindowBuilder::new\(\s*(?:&app|app),?\s*"(\w+)"/g
      )) {
        createdLabels.add(match[1]);
      }
      for (const match of text.matchAll(/let window_label = "(\w+)"/g)) createdLabels.add(match[1]);
    }
    for (const label of (tauriConfig.app?.windows ?? []).map((window) => window.label)) {
      if (label && !capability.windows?.includes(label)) {
        securityProblems.push(
          `capabilities/default.json does not name the "${label}" window from tauri.conf.json`
        );
      }
    }
    for (const label of createdLabels) {
      if (!capability.windows?.includes(label)) {
        securityProblems.push(
          `capabilities/default.json does not name the "${label}" window created in Rust`
        );
      }
    }
    if ((capability.permissions ?? []).includes('opener:default')) {
      securityProblems.push(
        'capabilities/default.json still grants opener:default, which allows any URL'
      );
    }
    const opener = (capability.permissions ?? []).find(
      (permission) =>
        permission &&
        typeof permission === 'object' &&
        permission.identifier === 'opener:allow-open-url'
    );
    if (!opener || !Array.isArray(opener.allow) || opener.allow.length === 0) {
      securityProblems.push(
        'capabilities/default.json has no scoped opener:allow-open-url permission'
      );
    } else {
      for (const entry of opener.allow) {
        if (typeof entry?.url !== 'string' || !entry.url.startsWith('https://')) {
          securityProblems.push(`opener scope entry is not an https URL: ${JSON.stringify(entry)}`);
        }
      }
    }
  }
  if (securityProblems.length) {
    console.error('SMOKE FAIL CyberPaste renderer isolation (CSP / opener scope):');
    for (const problem of securityProblems) console.error(` - ${problem}`);
    process.exit(1);
  }
  console.log('SMOKE PASS CSP is set and the opener is scoped to the app hosts');

  // Release gate: no long-lived token and a signature check. A `GH_PAT`
  // secret in the release workflow outlives the run and can publish
  // without this job's permissions; the scoped `GITHUB_TOKEN` cannot.
  // The .sig check runs right after tauri-action, before any release
  // mutation, so an unsigned build fails instead of shipping.
  const releaseProblems = [];
  const releaseWorkflow = fs.readFileSync('.github/workflows/release.yml', 'utf8');
  if (releaseWorkflow.includes('GH_PAT')) {
    releaseProblems.push('the release workflow still references the long-lived GH_PAT secret');
  }
  const buildIndex = releaseWorkflow.indexOf('- uses: tauri-apps/tauri-action@');
  const sigIndex = releaseWorkflow.indexOf('- name: Verify the updater signature was published');
  const checksumsIndex = releaseWorkflow.indexOf('- name: Publish checksums in release notes');
  if (sigIndex === -1) {
    releaseProblems.push('the release workflow has no updater signature check');
  } else if (buildIndex === -1 || sigIndex < buildIndex || sigIndex > checksumsIndex) {
    releaseProblems.push(
      'the updater signature check must run after tauri-action and before the release notes update'
    );
  }
  if (releaseProblems.length) {
    console.error('SMOKE FAIL release gate (token / signature):');
    for (const problem of releaseProblems) console.error(` - ${problem}`);
    process.exit(1);
  }
  console.log('SMOKE PASS release uses only GITHUB_TOKEN and verifies the updater signature');

  // A window that follows settings must follow the interface language too. The
  // image viewer used to listen for theme changes only and kept its old text.
  const windowsDir = path.resolve('frontend/src/windows');
  for (const name of fs.readdirSync(windowsDir).filter((entry) => entry.endsWith('.tsx'))) {
    const source = fs.readFileSync(path.join(windowsDir, name), 'utf8');
    if (source.includes("'settings-changed'") && !source.includes('useLanguage(')) {
      console.error(`SMOKE FAIL CyberPaste - ${name} follows settings but not language changes`);
      process.exit(1);
    }
  }
  console.log('SMOKE PASS CyberPaste windows follow runtime language changes');

  // Toast monitor must default to "active", capture the active monitor point on dispatch,
  // load friendly monitor names via get_monitors, and disable the selector on single-monitor setups.
  const modelsSource = fs.readFileSync('src-tauri/src/models.rs', 'utf8');
  const notificationsTabSource = fs.readFileSync(
    'frontend/src/components/settings/NotificationsTab.tsx',
    'utf8'
  );
  const commandsSource = fs.readFileSync('src-tauri/src/commands.rs', 'utf8');
  const libSourceForMonitors = fs.readFileSync('src-tauri/src/lib.rs', 'utf8');
  const settingsPanelSourceForMonitors = fs.readFileSync(
    'frontend/src/components/SettingsPanel.tsx',
    'utf8'
  );
  const toastMonitorProblems = [];
  if (!modelsSource.includes('toast_monitor: "active".to_string()')) {
    toastMonitorProblems.push('src-tauri/src/models.rs must default toast_monitor to "active"');
  }
  if (
    !notificationsTabSource.includes("settings.toast_monitor || 'active'") ||
    !notificationsTabSource.includes("t('settings.toastMonitorActive')") ||
    !notificationsTabSource.includes('disabled={isSingleMonitor}') ||
    !notificationsTabSource.includes("t('settings.toastMonitorSingleDesc')") ||
    !notificationsTabSource.includes("t('settings.toastMonitorFallback'")
  ) {
    toastMonitorProblems.push(
      'NotificationsTab.tsx must default to active, render friendly/fallback labels, and disable on single-monitor setups'
    );
  }
  if (
    !commandsSource.includes('parse_toast_monitor_setting') ||
    !commandsSource.includes('TOAST_ACTIVE_MONITOR_POINT') ||
    !commandsSource.includes('pub fn get_monitors(')
  ) {
    toastMonitorProblems.push(
      'src-tauri/src/commands.rs must use parse_toast_monitor_setting, TOAST_ACTIVE_MONITOR_POINT, and expose get_monitors'
    );
  }
  if (!libSourceForMonitors.includes('commands::get_monitors')) {
    toastMonitorProblems.push('src-tauri/src/lib.rs must register commands::get_monitors');
  }
  if (!settingsPanelSourceForMonitors.includes("invoke<MonitorChoice[]>('get_monitors')")) {
    toastMonitorProblems.push(
      "SettingsPanel.tsx must load monitors through invoke<MonitorChoice[]>('get_monitors')"
    );
  }
  if (toastMonitorProblems.length) {
    console.error('SMOKE FAIL toast active monitor:');
    for (const problem of toastMonitorProblems) console.error(` - ${problem}`);
    process.exit(1);
  }
  console.log('SMOKE PASS toast notifications default to active monitor with friendly names');

  // Runtime GUI regression (scripts/check-titlebar-overflow.mjs) launches a
  // window over CDP, so it never runs in headless CI. Opt in locally with
  // CYBERPASTE_GUI_CHECKS=1; the static guards above always run.
  if (process.env.CYBERPASTE_GUI_CHECKS) {
    execFileSync(process.execPath, ['scripts/check-titlebar-overflow.mjs'], { stdio: 'inherit' });
    execFileSync(process.execPath, ['scripts/check-peek-cdp.mjs'], { stdio: 'inherit' });
  } else {
    console.log(
      'Skipping GUI checks (titlebar overflow, peek over CDP; set CYBERPASTE_GUI_CHECKS=1 to run them).'
    );
  }
}
