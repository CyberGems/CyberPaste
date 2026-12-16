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
