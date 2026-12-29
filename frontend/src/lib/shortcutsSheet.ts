import { TITLEBAR_HOTKEYS } from '../hooks/useKeyboard';

/**
 * Single source for the in-app keyboard shortcuts sheet. Every entry points to
 * a label under `shortcutsSheet.items` in the six shipped catalogs, and the
 * chords match the handlers that actually fire them (see the keyboard
 * inventory test, which pins the sheet to its dispatch sites).
 */
export interface ShortcutSheetEntry {
  id: string;
  /** Catalog key under `shortcutsSheet.items`. */
  labelKey: string;
  /** Static chords for the action, rendered as key chips. */
  chords?: string[];
  /** Chord read from the current settings when the sheet opens. */
  configurable?: 'showHide' | 'toggleView';
}

export interface ShortcutSheetGroup {
  id: string;
  /** Catalog key under `shortcutsSheet.groups`. */
  labelKey: string;
  entries: ShortcutSheetEntry[];
}

export interface ResolvedShortcutSheetEntry {
  id: string;
  labelKey: string;
  chords: string[];
}

export interface ResolvedShortcutSheetGroup {
  id: string;
  labelKey: string;
  entries: ResolvedShortcutSheetEntry[];
}

/** Default values matching `AppSettings::default()` in src-tauri/src/models.rs. */
export const DEFAULT_SHOW_HIDE_HOTKEY = 'Ctrl+Shift+V';
export const DEFAULT_TOGGLE_VIEW_HOTKEY = TITLEBAR_HOTKEYS.mode;

export const OPEN_SHORTCUTS_CHORD = TITLEBAR_HOTKEYS.shortcuts;

export const SHORTCUTS_SHEET: ShortcutSheetGroup[] = [
  {
    id: 'general',
    labelKey: 'shortcutsSheet.groups.general',
    entries: [
      {
        id: 'openSheet',
        labelKey: 'shortcutsSheet.items.openSheet',
        chords: [OPEN_SHORTCUTS_CHORD],
      },
      {
        id: 'moreMenu',
        labelKey: 'shortcutsSheet.items.moreMenu',
        chords: [TITLEBAR_HOTKEYS.more],
      },
      {
        id: 'settings',
        labelKey: 'shortcutsSheet.items.settings',
        chords: [TITLEBAR_HOTKEYS.settings],
      },
      {
        id: 'about',
        labelKey: 'shortcutsSheet.items.about',
        chords: [TITLEBAR_HOTKEYS.about],
      },
      {
        id: 'closeLayer',
        labelKey: 'shortcutsSheet.items.closeLayer',
        chords: ['Esc'],
      },
      {
        id: 'exit',
        labelKey: 'shortcutsSheet.items.exit',
        chords: ['Alt+F4'],
      },
    ],
  },
  {
    id: 'global',
    labelKey: 'shortcutsSheet.groups.global',
    entries: [
      {
        id: 'showHide',
        labelKey: 'shortcutsSheet.items.showHide',
        configurable: 'showHide',
      },
      {
        id: 'toggleView',
        labelKey: 'shortcutsSheet.items.toggleView',
        configurable: 'toggleView',
      },
    ],
  },
  {
    id: 'navigation',
    labelKey: 'shortcutsSheet.groups.navigation',
    entries: [
      {
        id: 'navigateClips',
        labelKey: 'shortcutsSheet.items.navigateClips',
        chords: ['↑', '↓'],
      },
      {
        id: 'navigateAcross',
        labelKey: 'shortcutsSheet.items.navigateAcross',
        chords: ['←', '→'],
      },
      {
        id: 'jumpClips',
        labelKey: 'shortcutsSheet.items.jumpClips',
        chords: ['Home', 'End'],
      },
      {
        id: 'pageScroll',
        labelKey: 'shortcutsSheet.items.pageScroll',
        chords: ['Page Up', 'Page Down'],
      },
      {
        id: 'extendSelection',
        labelKey: 'shortcutsSheet.items.extendSelection',
        chords: ['Shift+↑', 'Shift+↓', 'Shift+←', 'Shift+→'],
      },
      {
        id: 'switchFolder',
        labelKey: 'shortcutsSheet.items.switchFolder',
        chords: ['Ctrl+←', 'Ctrl+→'],
      },
    ],
  },
  {
    id: 'actions',
    labelKey: 'shortcutsSheet.groups.actions',
    entries: [
      {
        id: 'paste',
        labelKey: 'shortcutsSheet.items.paste',
        chords: ['Enter'],
      },
      {
        id: 'copy',
        labelKey: 'shortcutsSheet.items.copy',
        chords: ['Ctrl+C'],
      },
      {
        id: 'copyPlain',
        labelKey: 'shortcutsSheet.items.copyPlain',
        chords: ['Ctrl+Enter'],
      },
      {
        id: 'preview',
        labelKey: 'shortcutsSheet.items.preview',
        chords: ['Shift+Enter'],
      },
      {
        id: 'delete',
        labelKey: 'shortcutsSheet.items.delete',
        chords: ['Delete'],
      },
      {
        id: 'undo',
        labelKey: 'shortcutsSheet.items.undo',
        chords: ['Ctrl+Z'],
      },
      {
        id: 'selectAll',
        labelKey: 'shortcutsSheet.items.selectAll',
        chords: ['Ctrl+A'],
      },
      {
        id: 'toggleSelect',
        labelKey: 'shortcutsSheet.items.toggleSelect',
        chords: ['Ctrl+Space'],
      },
      {
        id: 'selectToggleClick',
        labelKey: 'shortcutsSheet.items.selectToggleClick',
        chords: ['Ctrl+Click'],
      },
      {
        id: 'selectRangeClick',
        labelKey: 'shortcutsSheet.items.selectRangeClick',
        chords: ['Shift+Click'],
      },
      {
        id: 'pinClip',
        labelKey: 'shortcutsSheet.items.pinClip',
        chords: [TITLEBAR_HOTKEYS.pin],
      },
      {
        id: 'pinWindow',
        labelKey: 'shortcutsSheet.items.pinWindow',
        chords: [TITLEBAR_HOTKEYS.windowPin],
      },
      {
        id: 'details',
        labelKey: 'shortcutsSheet.items.details',
        chords: ['I'],
      },
      {
        id: 'clipMenu',
        labelKey: 'shortcutsSheet.items.clipMenu',
        chords: ['Shift+F10', 'Context Menu', 'Space'],
      },
      {
        id: 'pasteByIndex',
        labelKey: 'shortcutsSheet.items.pasteByIndex',
        chords: ['Ctrl+1…9'],
      },
      {
        id: 'pauseMonitoring',
        labelKey: 'shortcutsSheet.items.pauseMonitoring',
        chords: [TITLEBAR_HOTKEYS.pauseMonitoring],
      },
      {
        id: 'lockNow',
        labelKey: 'shortcutsSheet.items.lockNow',
        chords: [TITLEBAR_HOTKEYS.lock],
      },
      {
        id: 'emojiMode',
        labelKey: 'shortcutsSheet.items.emojiMode',
        chords: [TITLEBAR_HOTKEYS.emoji],
      },
      {
        id: 'peek',
        labelKey: 'shortcutsSheet.items.peek',
        chords: [TITLEBAR_HOTKEYS.peek],
      },
    ],
  },
  {
    id: 'search',
    labelKey: 'shortcutsSheet.groups.search',
    entries: [
      {
        id: 'focusSearch',
        labelKey: 'shortcutsSheet.items.focusSearch',
        chords: ['Ctrl+F'],
      },
      {
        id: 'clearSearchField',
        labelKey: 'shortcutsSheet.items.clearSearchField',
        chords: ['Ctrl+Backspace'],
      },
      {
        id: 'searchHistory',
        labelKey: 'shortcutsSheet.items.searchHistory',
        chords: [TITLEBAR_HOTKEYS.searchHistory],
      },
    ],
  },
  {
    id: 'view',
    labelKey: 'shortcutsSheet.groups.view',
    entries: [
      {
        id: 'zoomWheel',
        labelKey: 'shortcutsSheet.items.zoomWheel',
        chords: ['Ctrl+Wheel'],
      },
      {
        id: 'zoomAdjust',
        labelKey: 'shortcutsSheet.items.zoomAdjust',
        chords: ['Ctrl+↑', 'Ctrl+↓'],
      },
      {
        id: 'compactLayout',
        labelKey: 'shortcutsSheet.items.compactLayout',
        chords: [TITLEBAR_HOTKEYS.compactLayout],
      },
      {
        id: 'resetSize',
        labelKey: 'shortcutsSheet.items.resetSize',
        chords: [TITLEBAR_HOTKEYS.resetSize],
      },
      {
        id: 'windowGestures',
        labelKey: 'shortcutsSheet.items.windowGestures',
        chords: [TITLEBAR_HOTKEYS.maximize, TITLEBAR_HOTKEYS.restore],
      },
    ],
  },
  {
    id: 'emoji',
    labelKey: 'shortcutsSheet.groups.emoji',
    entries: [
      {
        id: 'emojiNavigate',
        labelKey: 'shortcutsSheet.items.emojiNavigate',
        chords: ['←', '→', '↑', '↓'],
      },
      {
        id: 'emojiInsert',
        labelKey: 'shortcutsSheet.items.emojiInsert',
        chords: ['Enter'],
      },
    ],
  },
  {
    id: 'settings',
    labelKey: 'shortcutsSheet.groups.settings',
    entries: [
      {
        id: 'settingsSearch',
        labelKey: 'shortcutsSheet.items.settingsSearch',
        chords: ['Ctrl+F'],
      },
      {
        id: 'settingsResults',
        labelKey: 'shortcutsSheet.items.settingsResults',
        chords: ['↑', '↓', 'Enter'],
      },
      {
        id: 'settingsTabs',
        labelKey: 'shortcutsSheet.items.settingsTabs',
        chords: ['←', '→', '↑', '↓', 'Home', 'End'],
      },
      {
        id: 'settingsClose',
        labelKey: 'shortcutsSheet.items.settingsClose',
        chords: ['Esc'],
      },
    ],
  },
  {
    id: 'editor',
    labelKey: 'shortcutsSheet.groups.editor',
    entries: [
      {
        id: 'editorSave',
        labelKey: 'shortcutsSheet.items.editorSave',
        chords: ['Ctrl+S', 'Ctrl+Enter'],
      },
      {
        id: 'editorIndent',
        labelKey: 'shortcutsSheet.items.editorIndent',
        chords: ['Tab'],
      },
      {
        id: 'editorCancel',
        labelKey: 'shortcutsSheet.items.editorCancel',
        chords: ['Esc'],
      },
    ],
  },
];

/**
 * Resolve configurable entries against the current settings. An `undefined`
 * value means the settings have not loaded yet, so the app default is shown;
 * an empty string means the user cleared the binding and "Not set" is shown.
 */
export function resolveShortcutSheet(
  settings: { hotkey?: string; viewModeHotkey?: string } | null | undefined
): ResolvedShortcutSheetGroup[] {
  const showHideChord =
    settings?.hotkey === undefined ? DEFAULT_SHOW_HIDE_HOTKEY : settings.hotkey.trim();
  const toggleViewChord =
    settings?.viewModeHotkey === undefined
      ? DEFAULT_TOGGLE_VIEW_HOTKEY
      : settings.viewModeHotkey.trim();

  return SHORTCUTS_SHEET.map((group) => ({
    id: group.id,
    labelKey: group.labelKey,
    entries: group.entries.map((entry) => {
      let chords = entry.chords ?? [];
      if (entry.configurable === 'showHide') {
        chords = showHideChord ? [showHideChord] : [];
      } else if (entry.configurable === 'toggleView') {
        chords = toggleViewChord ? [toggleViewChord] : [];
      }
      return { id: entry.id, labelKey: entry.labelKey, chords };
    }),
  }));
}
