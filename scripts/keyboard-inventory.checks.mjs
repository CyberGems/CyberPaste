// Static keyboard inventory guard (suite Keyboard Everywhere, layer 1).
// Pins the documented local shortcuts to their dispatch sites, scans for
// same-line two-positive-modifier chords (reserved for system-wide hotkeys;
// negated guards are the compliant shape and are stripped), and enumerates
// the global shortcut registration wiring. Runtime behaviour is covered by
// scripts/e2e-keyboard.mjs. Run directly: node --test scripts/keyboard-inventory.checks.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const keyboard = read('frontend/src/hooks/useKeyboard.ts');
const modalActions = read('frontend/src/components/ModalActions.tsx');
const contextMenu = read('frontend/src/components/ContextMenu.tsx');
const settingsPanel = read('frontend/src/components/SettingsPanel.tsx');
const commandsRs = read('src-tauri/src/commands.rs');
const libRs = read('src-tauri/src/lib.rs');

const INVENTORY = [
  { chord: 'Ctrl+F', scope: 'focus main search', source: keyboard, anchors: [`e.key === 'f' && options.onSearch`] },
  { chord: 'Ctrl+,', scope: 'open Settings window', source: keyboard, anchors: [`settings: 'Ctrl+,'`, `options.settingsHotkey`] },
  { chord: 'Arrows/Home/End', scope: 'card list navigation', source: keyboard, anchors: [`options.onNavigateNext({ shiftKey: e.shiftKey })`, `options.onNavigateFirst({ shiftKey: e.shiftKey })`] },
  { chord: 'Ctrl+A', scope: 'select all clips', source: keyboard, anchors: [`e.key.toLowerCase() === 'a' && options.onSelectAll`] },
  { chord: 'Ctrl+Space', scope: 'toggle current clip selection', source: keyboard, anchors: [`e.key === ' ' && options.onToggleSelect`] },
  { chord: 'Ctrl+C', scope: 'copy selected clip', source: keyboard, anchors: [`(e.key === 'c' || e.key === 'C') && options.onCopy`] },
  { chord: 'Enter', scope: 'paste selected clip', source: keyboard, anchors: [`e.key === 'Enter' && options.onPaste`] },
  { chord: 'Shift+F10', scope: 'open context menu from keyboard', source: keyboard, anchors: [`e.key === 'F10' && e.shiftKey`] },
  { chord: 'Tab trap', scope: 'dialog focus trap and opener restore', source: modalActions, anchors: [`previouslyFocused.isConnected`, `items[items.length - 1].focus({ preventScroll: true })`] },
  { chord: 'Arrows/Escape', scope: 'context menu keyboard navigation', source: contextMenu, anchors: [`setActiveIndex(next)`, `close();`] },
  { chord: 'Ctrl+F', scope: 'focus settings search', source: settingsPanel, anchors: [`e.key.toLowerCase() === 'f'`, `searchInputRef.current?.focus()`] },
  { chord: 'Escape', scope: 'layered settings Escape (clear query, then close)', source: settingsPanel, anchors: [`Esc closes the settings window (suite standard)`] },
];

test('every documented local shortcut still exists at its dispatch site', () => {
  const missing = [];
  for (const entry of INVENTORY) {
    for (const anchor of entry.anchors) {
      if (!entry.source.includes(anchor)) {
        missing.push(`${entry.chord} (${entry.scope}): missing anchor "${anchor}"`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('no local handler requires two positive modifiers on one line', () => {
  const violations = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        fs.readFileSync(full, 'utf8')
          .split(/\r?\n/)
          .forEach((line, index) => {
            const positives = line.replace(/!(?:event|e)\.(?:ctrlKey|altKey|shiftKey|metaKey)/g, '');
            if (/(?:ctrlKey|altKey|metaKey|shiftKey)\s*&&\s*(?:ctrlKey|altKey|metaKey|shiftKey)/.test(positives)) {
              violations.push(`${path.relative(root, full)}:${index + 1}: ${line.trim()}`);
            }
          });
      }
    }
  };
  walk(path.join(root, 'frontend/src'));
  assert.deepEqual(violations, []);
});

test('global shortcut registration wiring stays enumerated', () => {
  for (const anchor of [
    'pub async fn register_global_shortcut(',
    'unregister_all()',
    '.global_shortcut()',
  ]) {
    assert.ok(commandsRs.includes(anchor) || libRs.includes(anchor), `missing global shortcut anchor "${anchor}"`);
  }
  assert.ok(libRs.includes('tauri_plugin_global_shortcut::Builder::new().build()'), 'global shortcut plugin builder missing');
});

// Keyboard shortcuts sheet: single source entries, modal semantics, Help and
// tray entry points. Pins the static wiring; runtime keys stay in e2e-keyboard.
const shortcutsModal = read('frontend/src/components/ShortcutsModal.tsx');
const shortcutsSheet = read('frontend/src/lib/shortcutsSheet.ts');
const titleBarMenu = read('frontend/src/components/TitleBarMenu.tsx');
const trayMenuWindow = read('frontend/src/windows/TrayMenuWindow.tsx');
const appSource = read('frontend/src/App.tsx');

test('keyboard shortcuts sheet wiring stays pinned', () => {
  const anchors = [
    ['Ctrl+/ open shortcut', keyboard, ['shortcuts: \'Ctrl+/\'']],
    ['open shortcut handler', keyboard, ['options.onOpenShortcuts', 'matchesHotkey(TITLEBAR_HOTKEYS.shortcuts)']],
    ['modal semantics and shared trap', shortcutsModal, [
      'role="dialog"',
      'aria-modal="true"',
      'useDialogFocusTrap(panelRef',
      "initialFocus: 'none'",
      'onEscape: handleEscape',
      'event.target === event.currentTarget',
      "t('common.close')",
      'useTextFieldContextMenu(searchInputRef',
      'onContextMenu={onContextMenu}',
    ]],
    ['Help submenu entry', titleBarMenu, ["t('common.keyboardShortcuts')", "TITLEBAR_HOTKEYS.shortcuts", 'moreButtonRef.current?.focus()', 'onOpenShortcuts()']],
    ['tray menu entry', trayMenuWindow, ["label={t('common.keyboardShortcuts')}", "runAction('shortcuts')"]],
    ['tray restores window then opens sheet', commandsRs, ['"shortcuts" =>', 'position_window_at_bottom(&win)', 'win.emit("open-shortcuts", ())']],
    ['renderer listens for tray request', appSource, ["listen('open-shortcuts'", 'setShowShortcutsSheet(true)']],
  ];
  for (const [label, source, needles] of anchors) {
    for (const needle of needles) {
      assert.ok(source.includes(needle), `${label} missing anchor "${needle}"`);
    }
  }
  assert.ok(shortcutsSheet.includes('OPEN_SHORTCUTS_CHORD = TITLEBAR_HOTKEYS.shortcuts'));
});

test('shortcuts sheet labels exist in every shipped catalog and placeholders match', () => {
  const registry = JSON.parse(read('frontend/src/i18n/languages.json'));
  const codes = (registry.languages ?? registry).map?.((language) => language.code) ?? Object.keys(registry.languages ?? registry);
  const labelKeys = [...new Set([...shortcutsSheet.matchAll(/labelKey: '([^']+)'/g)].map((match) => match[1]))];
  const entryKeys = [...shortcutsSheet.matchAll(/labelKey: 'shortcutsSheet\.items\.([^']+)'/g)].map((match) => match[1]);
  const groupKeys = [...shortcutsSheet.matchAll(/labelKey: 'shortcutsSheet\.groups\.([^']+)'/g)].map((match) => match[1]);
  assert.ok(entryKeys.length > 30, `expected the sheet to declare entries, found ${entryKeys.length}`);
  assert.ok(groupKeys.length >= 8, `expected the sheet to declare groups, found ${groupKeys.length}`);
  assert.deepEqual(new Set(entryKeys).size, entryKeys.length, 'shortcut sheet has duplicate item keys');
  assert.deepEqual(new Set(groupKeys).size, groupKeys.length, 'shortcut sheet has duplicate group keys');
  const lookup = (catalog, dotted) => dotted.split('.').reduce((value, part) => value?.[part], catalog);
  const catalogs = Object.fromEntries(codes.map((code) => [code, JSON.parse(read(`frontend/src/i18n/locales/${code}.json`))]));
  const reference = catalogs.en;
  for (const code of codes) {
    const catalog = catalogs[code];
    assert.ok(typeof catalog.common?.keyboardShortcuts === 'string' && catalog.common.keyboardShortcuts.trim(), `${code}.json missing common.keyboardShortcuts`);
    assert.ok(catalog.shortcutsSheet, `${code}.json missing shortcutsSheet`);
    for (const key of labelKeys) {
      const value = lookup(catalog, key);
      assert.ok(typeof value === 'string' && value.trim(), `${code}.json missing ${key}`);
      assert.equal(
        (value.match(/\{[a-zA-Z]+\}/g) ?? []).sort().join(','),
        (String(lookup(reference, key)).match(/\{[a-zA-Z]+\}/g) ?? []).sort().join(','),
        `${code}.json placeholder mismatch for ${key}`
      );
      if (code !== 'en' && ['shortcutsSheet.title', 'shortcutsSheet.subtitle', 'shortcutsSheet.searchPlaceholder', 'shortcutsSheet.searchLabel', 'shortcutsSheet.noResults'].includes(key)) {
        assert.notEqual(value, lookup(reference, key), `${code}.json leaves ${key} in English`);
      }
    }
  }
});
