#!/usr/bin/env node
/**
 * Static guard for the CyberPaste Help submenu standard.
 *
 * The tray Help flyout, the in-app More > Help flyout and the About diagnostic
 * control must share one order, one set of destinations, one diagnostics
 * helper and six real translations. The guard reads the implementations and
 * all shipped catalogs so a later edit cannot silently reintroduce a trimmed
 * label, an old URL or a missing language.
 */
import fs from 'node:fs';

const failures = [];
const fail = (message) => failures.push(message);
const read = (file) => fs.readFileSync(file, 'utf8');
const fragments = (file, expected) => {
  const source = read(file);
  for (const fragment of expected) {
    if (!source.includes(fragment)) fail(`${file} lost ${fragment}`);
  }
};

fragments('frontend/src/utils/helpLinks.ts', [
  "export const REPO_URL = 'https://github.com/CyberGems/CyberPaste';",
  'export const WIKI_URL = `${REPO_URL}/wiki`;',
  'export const FAQ_URL = `${REPO_URL}/wiki/FAQ`;',
  'export const CHANGELOG_URL = `${REPO_URL}/blob/main/CHANGELOG.md`;',
  'export const ISSUES_URL = `${REPO_URL}/issues`;',
  "export const WEBSITE_URL = 'https://cybergems.org';",
  'export const DONATE_URL = `${REPO_URL}#%EF%B8%8F-donate`;',
  "export const SUITE_URL = 'https://cybergems.org/#apps';",
]);

fragments('frontend/src/utils/diagnostics.ts', [
  'export function formatDiagnosticInfo(',
  'export async function copyDiagnosticInfo(',
  "t('settings.aboutDiagnosticInfo'",
  "invoke('write_clipboard_text', { text: diagnosticInfo })",
]);

fragments('frontend/src/windows/AboutWindow.tsx', [
  "from '../utils/diagnostics'",
  "from '../utils/helpLinks'",
  'await copyDiagnosticInfo(t, settings, appVersion)',
  "t('settings.aboutDiagnosticTooltip')",
  'openUrl(ISSUES_URL)',
  '<Gem size={15} strokeWidth={1.5} />',
  `<Tooltip label={t('settings.aboutWebsiteTooltip')} placement="top">`,
]);
const aboutSource = read('frontend/src/windows/AboutWindow.tsx');
if (aboutSource.includes("title={t('settings.aboutWebsiteTooltip')}")) {
  fail('AboutWindow.tsx still uses a native title tooltip for the CyberGems footer branding');
}
if ((aboutSource.match(/openUrl\(WEBSITE_URL\)/g) ?? []).length < 2) {
  fail('AboutWindow.tsx footer must link to the CyberGems website from both branding and gem icon');
}

const tray = read('frontend/src/windows/TrayMenuWindow.tsx');
for (const fragment of [
  "from '../utils/diagnostics'",
  "from '../utils/helpLinks'",
  'const MENU_WIDTH = 268;',
  'const FLYOUT_WIDTH = 360;',
  'style={{ ...cardShellStyle, width: FLYOUT_WIDTH }}',
  'hideThenOpen(WIKI_URL)',
  'hideThenOpen(FAQ_URL)',
  'hideThenOpen(CHANGELOG_URL)',
  'hideThenOpen(ISSUES_URL)',
  'hideThenOpen(WEBSITE_URL)',
  'hideThenOpen(DONATE_URL)',
  'hideThenInvoke(\'star_repository\')',
  "hideThenInvoke('show_tray_pin_tip')",
  "runAction('check_updates')",
  "runAction('about')",
  'copyDiagnosticInfo(t, settings, state?.version)',
  'label={t(\'common.keyboardShortcuts\')}',
  "runAction('shortcuts')",
  '<div role="separator"',
  'noTruncate ? \'block whitespace-nowrap\' : \'block truncate\'',
  "flyoutSide === 'left' ? 'right-0' : 'left-0'",
]) {
  if (!tray.includes(fragment)) fail(`TrayMenuWindow.tsx lost ${fragment}`);
}
if (tray.includes("'absolute left-0 right-0 select-none overflow-hidden rounded-2xl")) {
  fail('TrayMenuWindow.tsx pins flyout cards to the far slot edge instead of the card-adjacent edge');
}
if (tray.includes('CyberPaste/releases')) {
  fail('TrayMenuWindow.tsx still points at releases instead of the CHANGELOG.md URL');
}
if (/const (WIKI|FAQ|CHANGELOG|WEBSITE|DONATE|SUITE)_URL =/.test(tray)) {
  fail('TrayMenuWindow.tsx redefines a Help URL instead of using helpLinks');
}

function collectTrayHelp(source) {
  const start = source.indexOf('{/* Help Flyout */}');
  const end = source.indexOf('{/* Suite Flyout */}', start);
  if (start === -1 || end === -1) {
    fail('TrayMenuWindow.tsx Help flyout section is missing');
    return { block: '', entries: [] };
  }
  const block = source.slice(start, end);
  const entries = [];
  const itemPattern = /<TrayItem\b([\s\S]*?)\n\s*\/>/g;
  const sepPattern = /<div role="separator"[^>]*\/>/g;
  const tokens = [];
  for (const match of block.matchAll(itemPattern)) {
    tokens.push({ index: match.index, kind: 'item', body: match[1] });
  }
  for (const match of block.matchAll(sepPattern)) {
    tokens.push({ index: match.index, kind: 'sep' });
  }
  tokens.sort((a, b) => a.index - b.index);
  for (const token of tokens) {
    if (token.kind === 'sep') {
      entries.push({ kind: 'sep' });
      continue;
    }
    const body = token.body;
    const action = /helpAction="([^"]+)"/.exec(body)?.[1] ?? null;
    const label = /label=\{t\('([^']+)'/.exec(body)?.[1] ?? null;
    const icon = /icon=\{<([A-Za-z0-9]+)\b/.exec(body)?.[1] ?? null;
    const noTruncate = /\bnoTruncate\b/.test(body);
    entries.push({ kind: 'item', action, label, icon, noTruncate });
  }
  return { block, entries };
}

const expectedTray = [
  ['shortcuts', 'Keyboard', 'common.keyboardShortcuts'],
  ['docs', 'Book', 'tray.docs'],
  ['faq', 'HelpCircle', 'tray.faq'],
  ['changelog', 'Tag', 'tray.changelog'],
  ['report-issue', 'Bug', 'tray.reportIssue'],
  ['copy-diagnostics', 'ClipboardCopy', 'tray.copyDiagnostics'],
  { sep: true },
  ['star', 'Star', 'githubStar.idle'],
  ['website', 'Gem', 'tray.website'],
  ['donate', 'Heart', 'tray.donate'],
  { sep: true },
  ['pin', 'Pin', 'tray.pinTrayIcon'],
  { sep: true },
  ['check-updates', 'RefreshCw', 'tray.checkUpdates'],
  ['about', 'Info', 'tray.about'],
];

function compareEntries(where, entries, expected) {
  if (entries.length !== expected.length) {
    fail(`${where} has ${entries.length} entries, expected ${expected.length}`);
  }
  expected.forEach((want, index) => {
    const got = entries[index];
    if (!got) {
      fail(`${where} entry ${index + 1} is missing`);
      return;
    }
    if (want.sep) {
      if (got.kind !== 'sep') fail(`${where} entry ${index + 1} must be a separator`);
      return;
    }
    if (got.kind !== 'item') {
      fail(`${where} entry ${index + 1} must be ${want[0]}`);
      return;
    }
    const [action, icon, label] = want;
    if (got.action !== action || got.icon !== icon || got.label !== label) {
      fail(
        `${where} entry ${index + 1} is ${got.action}/${got.icon}/${got.label}, expected ${action}/${icon}/${label}`
      );
    }
  });
}

const trayHelp = collectTrayHelp(tray);
compareEntries('Tray Help', trayHelp.entries, expectedTray);
for (const entry of trayHelp.entries) {
  if (entry.kind === 'item' && !entry.noTruncate) {
    fail(`Tray Help item ${entry.action} does not opt out of label truncation`);
  }
}
if (trayHelp.block.includes('truncate')) {
  fail('Tray Help labels still use truncate');
}
if (trayHelp.block.includes('Globe')) {
  fail('Tray Help website row still uses a globe');
}

const titleBar = read('frontend/src/components/TitleBarMenu.tsx');
for (const fragment of [
  "from '../utils/diagnostics'",
  "from '../utils/helpLinks'",
  "const helpItemClass = clsx(itemClass, 'whitespace-nowrap');",
  'w-max min-w-56',
  'const moreRect = moreMenu.getBoundingClientRect();',
  'requestAnimationFrame(updateHelpPosition)',
  'window.setTimeout(updateHelpPosition, 120)',
  'const margin = 8;',
  'const gap = 2;',
  'if (spaceLeft >= width) left = moreRect.left - gap - width;',
  'else if (spaceRight >= width) left = moreRect.right + gap;',
  'const cancelHelpClose = useCallback(() => {',
  'const scheduleHelpClose = useCallback(() => {',
  'onPointerEnter={cancelHelpClose}',
  'onPointerLeave={scheduleHelpClose}',
  'scheduleHelpClose();',
  'openUrl(WIKI_URL)',
  'openUrl(FAQ_URL)',
  'openUrl(CHANGELOG_URL)',
  'openUrl(ISSUES_URL)',
  'openUrl(WEBSITE_URL)',
  "openUrl(DONATE_URL)",
  "invoke('star_repository')",
  "invoke('show_tray_pin_tip')",
  'copyDiagnosticInfo(t, settings)',
  "invoke('tray_menu_action', { action: 'shortcuts', durationMinutes: null })",
  'moreButtonRef.current?.focus()',
  'onOpenShortcuts()',
  "invoke('tray_menu_action', {\n                        action: 'check_updates'",
  "invoke('open_about')",
  '<span>{t(\'common.donate\')}</span>',
]) {
  if (!titleBar.includes(fragment)) fail(`TitleBarMenu.tsx lost ${fragment}`);
}
if (/titleBar\.moreMenu\.(docs|website|changelog|github|about)/.test(titleBar)) {
  fail('TitleBarMenu.tsx still uses retired titleBar.moreMenu Help keys');
}
if (titleBar.includes('max-w-[calc(100vw-16px)]')) {
  fail('TitleBarMenu.tsx still caps the Help flyout width instead of using max-content');
}
if (/\bGithub\b/.test(titleBar)) {
  fail('TitleBarMenu.tsx still renders the duplicate GitHub row');
}
if (titleBar.includes('CyberPaste/releases')) {
  fail('TitleBarMenu.tsx still points at releases instead of the CHANGELOG.md URL');
}
if (/const (WIKI|FAQ|CHANGELOG|WEBSITE|DONATE)_URL =/.test(titleBar)) {
  fail('TitleBarMenu.tsx redefines a Help URL instead of using helpLinks');
}

function collectMoreHelp(source) {
  const start = source.indexOf('{helpOpen && (');
  const end = source.indexOf('\n            )}\n          </>,', start);
  if (start === -1 || end === -1) {
    fail('TitleBarMenu.tsx More Help flyout section is missing');
    return { block: '', entries: [] };
  }
  const block = source.slice(start, end);
  const entries = [];
  const tokenPattern =
    /<div role="separator"[^>]*\/>|<button\b([\s\S]*?)<\/button>/g;
  for (const match of block.matchAll(tokenPattern)) {
    const body = match[1];
    if (body === undefined) {
      entries.push({ kind: 'sep' });
      continue;
    }
    const action = /data-help-action="([^"]+)"/.exec(body)?.[1] ?? null;
    const label = /t\('([^']+)'/.exec(body)?.[1] ?? null;
    const icon = /<([A-Za-z0-9]+)\s+size=\{14\}/.exec(body)?.[1] ?? null;
    entries.push({ kind: 'item', action, label, icon });
  }
  return { block, entries };
}

const expectedMore = [
  ['shortcuts', 'Keyboard', 'common.keyboardShortcuts'],
  ['docs', 'Book', 'tray.docs'],
  ['faq', 'HelpCircle', 'tray.faq'],
  ['changelog', 'Tag', 'tray.changelog'],
  ['report-issue', 'Bug', 'tray.reportIssue'],
  ['copy-diagnostics', 'ClipboardCopy', 'tray.copyDiagnostics'],
  { sep: true },
  ['star', 'Star', 'githubStar.idle'],
  ['website', 'Gem', 'tray.website'],
  { sep: true },
  ['pin', 'Pin', 'tray.pinTrayIcon'],
  { sep: true },
  ['check-updates', 'RefreshCw', 'tray.checkUpdates'],
  ['about', 'Info', 'tray.about'],
];

const moreHelp = collectMoreHelp(titleBar);
compareEntries('More Help', moreHelp.entries, expectedMore);
if (moreHelp.entries.some((entry) => entry.action === 'donate')) {
  fail('More Help must not duplicate the top-level Donate row');
}
if (moreHelp.block.includes('truncate')) {
  fail('More Help labels still use truncate');
}
if (moreHelp.block.includes('Globe')) {
  fail('More Help website row still uses a globe');
}

const e2eDesktop = read('scripts/e2e-desktop.mjs');
if (
  !e2eDesktop.includes("from './lib/help-e2e.mjs'") ||
  !e2eDesktop.includes('await checkHelpMenus({ session, port, root })')
) {
  fail('scripts/e2e-desktop.mjs lost the runtime Help layout matrix');
}
fragments('scripts/lib/help-e2e.mjs', [
  'export async function checkHelpMenus(',
  "const THEMES = ['cyberpaste', 'dark', 'light'];",
  'overlapsMenu',
  'menuHeightBefore',
  'portalToBody',
  'common.keyboardShortcuts',
  'async function checkTrayLeftSide(',
  'await checkTrayLeftSide(session, port)',
  'slot must sit left of the card',
]);

const rustCommands = read('src-tauri/src/commands.rs');
if (!rustCommands.includes('const TRAY_MENU_FLYOUT_EXTRA_W: f64 = 364.0; // 360px Help flyout card + 4px gap')) {
  fail('commands.rs tray flyout width must reserve 360px for Help labels');
}
if (rustCommands.includes('TRAY_MENU_FLYOUT_EXTRA_W: f64 = 272.0')) {
  fail('commands.rs still reserves the old 268px flyout width');
}

const EXPECTED_LABELS = {
  en: {
    shortcuts: 'Keyboard shortcuts',
    docs: 'Online documentation',
    faq: 'FAQ',
    changelog: 'Changelog',
    reportIssue: 'Report an issue',
    copyDiagnostics: 'Copy diagnostic info',
    star: 'Star on GitHub',
    website: 'Official website',
    donate: 'Donate',
    pin: 'Keep visible in tray...',
    updates: 'Check for updates...',
    about: 'About CyberPaste...',
  },
  es: {
    shortcuts: 'Atajos de teclado',
    docs: 'Documentación online',
    faq: 'Preguntas frecuentes',
    changelog: 'Registro de cambios',
    reportIssue: 'Reportar un problema',
    copyDiagnostics: 'Copiar info de diagnóstico',
    star: 'Dar una estrella en GitHub',
    website: 'Sitio web oficial',
    donate: 'Donar',
    pin: 'Mantener visible en la bandeja...',
    updates: 'Buscar actualizaciones...',
    about: 'Acerca de CyberPaste...',
  },
  de: {
    shortcuts: 'Tastaturkürzel',
    docs: 'Online-Dokumentation',
    faq: 'FAQ',
    changelog: 'Änderungsprotokoll',
    reportIssue: 'Ein Problem melden',
    copyDiagnostics: 'Diagnoseinformationen kopieren',
    star: 'Auf GitHub mit Stern markieren',
    website: 'Offizielle Website',
    donate: 'Spenden',
    pin: 'Im Infobereich sichtbar halten...',
    updates: 'Nach Updates suchen...',
    about: 'Über CyberPaste...',
  },
  fr: {
    shortcuts: 'Raccourcis clavier',
    docs: 'Documentation en ligne',
    faq: 'FAQ',
    changelog: 'Journal des modifications',
    reportIssue: 'Signaler un problème',
    copyDiagnostics: 'Copier les informations de diagnostic',
    star: 'Ajouter une étoile sur GitHub',
    website: 'Site officiel',
    donate: 'Faire un don',
    pin: 'Garder visible dans la zone de notification...',
    updates: 'Rechercher des mises à jour...',
    about: 'À propos de CyberPaste...',
  },
  it: {
    shortcuts: 'Scorciatoie da tastiera',
    docs: 'Documentazione online',
    faq: 'FAQ',
    changelog: 'Registro modifiche',
    reportIssue: 'Segnala un problema',
    copyDiagnostics: 'Copia informazioni diagnostiche',
    star: 'Aggiungi una stella su GitHub',
    website: 'Sito ufficiale',
    donate: 'Dona',
    pin: "Mantieni visibile nell'area di notifica...",
    updates: 'Controlla aggiornamenti...',
    about: 'Informazioni su CyberPaste...',
  },
  pt: {
    shortcuts: 'Atalhos de teclado',
    docs: 'Documentação online',
    faq: 'Perguntas frequentes',
    changelog: 'Registro de alterações',
    reportIssue: 'Relatar um problema',
    copyDiagnostics: 'Copiar informações de diagnóstico',
    star: 'Dar uma estrela no GitHub',
    website: 'Site oficial',
    donate: 'Doar',
    pin: 'Manter visível na bandeja do sistema...',
    updates: 'Verificar atualizações...',
    about: 'Sobre o CyberPaste...',
  },
};

for (const [language, expected] of Object.entries(EXPECTED_LABELS)) {
  let catalog;
  try {
    catalog = JSON.parse(read(`frontend/src/i18n/locales/${language}.json`));
  } catch (error) {
    fail(`locale ${language} is not valid JSON: ${error.message}`);
    continue;
  }
  const checks = [
    ['common.keyboardShortcuts', expected.shortcuts],
    ['tray.docs', expected.docs],
    ['tray.faq', expected.faq],
    ['tray.changelog', expected.changelog],
    ['tray.reportIssue', expected.reportIssue],
    ['tray.copyDiagnostics', expected.copyDiagnostics],
    ['githubStar.idle', expected.star],
    ['tray.website', expected.website],
    ['tray.donate', expected.donate],
    ['tray.pinTrayIcon', expected.pin],
    ['tray.checkUpdates', expected.updates],
    ['tray.about', expected.about],
    ['settings.aboutDiagnosticTooltip', expected.copyDiagnostics],
  ];
  for (const [key, want] of checks) {
    const value = key.split('.').reduce((current, segment) => current?.[segment], catalog);
    if (value !== want) {
      fail(`${language} ${key} is ${JSON.stringify(value)}, expected ${JSON.stringify(want)}`);
    }
  }
  for (const removed of ['docs', 'website', 'changelog', 'github', 'about']) {
    if (Object.hasOwn(catalog.titleBar?.moreMenu ?? {}, removed)) {
      fail(`${language} still ships retired titleBar.moreMenu.${removed}`);
    }
  }
}

if (failures.length) {
  console.error('CHECK-HELP FAIL');
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log('CHECK-HELP PASS tray Help, More Help, About diagnostics and six locales match the standard');
