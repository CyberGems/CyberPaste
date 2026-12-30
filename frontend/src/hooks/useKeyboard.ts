import { useEffect, useRef } from 'react';
import { lockListHover } from './useListHoverLock';

export const TITLEBAR_HOTKEYS = {
  pin: 'Alt+P',
  windowPin: 'Ctrl+P',
  peek: 'Ctrl+E',
  resetSize: 'Ctrl+R',
  about: 'F1',
  settings: 'Ctrl+,',
  more: 'Alt+M',
  shortcuts: 'Ctrl+/',
  // Windows owns Win+↓ / Win+↑; the constants only feed the tooltips.
  maximize: 'Win+↑',
  restore: 'Win+↓',
  mode: 'Shift+M',
  compactLayout: 'Ctrl+L',
  searchHistory: 'Ctrl+H',
  emoji: 'Alt+E',
  lock: 'Alt+L',
  pauseMonitoring: 'Ctrl+K',
} as const;

export interface NavEventOptions {
  shiftKey?: boolean;
}

interface KeyboardOptions {
  onZoom?: (direction: 1 | -1) => void;
  onClose?: () => void;
  onSearch?: () => void;
  onToggleSearchHistory?: () => void;
  searchHistoryHotkey?: string;
  onDelete?: () => void;
  onPin?: () => void;
  onToggleWindowPin?: () => void;
  onNavigatePrev?: (e?: NavEventOptions) => void;
  onNavigateNext?: (e?: NavEventOptions) => void;
  onNavigateFirst?: (e?: NavEventOptions) => void;
  onNavigateLast?: (e?: NavEventOptions) => void;
  onNavigatePageUp?: (e?: NavEventOptions) => void;
  onNavigatePageDown?: (e?: NavEventOptions) => void;
  onNavigateLeft?: (e?: NavEventOptions) => void;
  onNavigateRight?: (e?: NavEventOptions) => void;
  onFolderPrev?: () => void;
  onFolderNext?: () => void;
  onPaste?: () => void;
  /** Ctrl/Cmd+C — copies selected clip to clipboard without pasting */
  onCopy?: () => void;
  /** Enter with Ctrl/Cmd — copies selected clip as plain text without pasting */
  onCopyPlainText?: () => void;
  /** Enter with Shift — opens the full-screen preview for the selected clip */
  onPreviewSelected?: () => void;
  /** "i" — toggles the clip detail sidebar */
  onToggleDetailPanel?: () => void;
  /** Shift+F10 / Context Menu key — opens the selected clip's context menu */
  onOpenContextMenu?: () => void;
  /** Ctrl/Cmd+A — select all clips (bulk selection) */
  onSelectAll?: () => void;
  /** Ctrl/Cmd+Space — toggle the current clip in the bulk selection */
  onToggleSelect?: () => void;
  /** Ctrl/Cmd+1..9 — paste clip #N directly (Compact) */
  onPasteByIndex?: (n: number) => void;
  /** Esc pressed while search input is focused and has text */
  onClearSearch?: () => void;
  /** Esc pressed while multiple items are selected */
  onClearSelection?: () => void;
  hasSelection?: boolean;
  /** True while the full-mode search overlay is open or a query is active. */
  searchActive?: boolean;
  /** Whether there are navigable items in the current view. */
  hasItems?: boolean;
  onToggleMode?: () => void;
  toggleModeHotkey?: string; // e.g. "Shift+M"
  onStartTypingSearch?: (char: string) => void;
  onUndo?: () => void;
  onTogglePeek?: () => void;
  peekHotkey?: string;
  onOpenAbout?: () => void;
  onOpenSettings?: () => void;
  settingsHotkey?: string;
  /** Ctrl+/ — opens the keyboard shortcuts sheet */
  onOpenShortcuts?: () => void;
  onToggleMore?: () => void;
  moreHotkey?: string;
  onResetSize?: () => void;
  resetSizeHotkey?: string;
  onToggleMaximize?: () => void;
  maximizeHotkey?: string;
  onToggleLayout?: () => void;
  layoutHotkey?: string;
  onToggleEmojiMode?: () => void;
  emojiHotkey?: string;
  isEmojiMode?: boolean;
  /** Alt+L — locks the app immediately (App Lock) */
  onLockNow?: () => void;
  lockHotkey?: string;
  /** Ctrl+K — toggles clipboard monitoring pause */
  onTogglePauseMonitoring?: () => void;
  pauseMonitoringHotkey?: string;
}

export function useKeyboard(options: KeyboardOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const lastNavTimeRef = useRef(0);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const options = optionsRef.current;

      // Alt+F4 and Win+Up / Win+Down never reach this WebView: CyberPaste is a
      // layered, borderless panel, so Windows consumes those keys first. Both
      // are handled natively in src-tauri/src/lib.rs.

      // Ignore all keyboard shortcuts when dragging
      if (document.body.classList.contains('is-dragging')) {
        return;
      }

      const isTyping =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);

      const isSearchInput = e.target instanceof HTMLInputElement && e.target.id === 'search-input';
      const isMenuItem =
        e.target instanceof HTMLElement && Boolean(e.target.closest('[role="menu"]'));
      if (isMenuItem) {
        return;
      }

      // Modal dialogs own the keyboard while they are open; their focus trap
      // handles Escape and Tab, and background shortcuts must not fire behind them.
      if (
        typeof document.querySelector === 'function' &&
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }

      // Full grid zoom owns Ctrl+Up/Down outside editable fields and menus.
      if (
        options.onZoom &&
        !isTyping &&
        !isMenuItem &&
        !e.altKey &&
        !e.shiftKey &&
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
        !(e.target instanceof HTMLElement && e.target.closest('[role="dialog"]'))
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onZoom(e.key === 'ArrowUp' ? 1 : -1);
        return;
      }

      // Helper to check if event matches a hotkey string like "Ctrl+Shift+V"
      const matchesHotkey = (hotkey: string) => {
        const parts = hotkey.split('+');
        const key = parts.pop()?.toLowerCase();
        const hasCtrl = parts.includes('Ctrl');
        const hasShift = parts.includes('Shift');
        const hasAlt = parts.includes('Alt');
        const hasCmd = parts.includes('Cmd');

        const eventKey = e.key.toLowerCase();
        // Handle physical key names like 'm' vs 'M'
        const keyMatches =
          eventKey === key || (e.code.startsWith('Key') && e.code.slice(3).toLowerCase() === key);

        return (
          keyMatches &&
          e.ctrlKey === hasCtrl &&
          e.shiftKey === hasShift &&
          e.altKey === hasAlt &&
          e.metaKey === hasCmd
        );
      };

      if (options.onOpenAbout && !e.repeat && matchesHotkey(TITLEBAR_HOTKEYS.about)) {
        e.preventDefault();
        e.stopPropagation();
        options.onOpenAbout();
        return;
      }

      if (
        options.onOpenShortcuts &&
        !e.repeat &&
        !isTyping &&
        matchesHotkey(TITLEBAR_HOTKEYS.shortcuts)
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onOpenShortcuts();
        return;
      }

      if (e.key === 'Escape' && options.onClose) {
        if (isTyping && !isSearchInput) {
          return;
        }

        // If focused in the search input, the first Escape exits/blurs the search field.
        if (isSearchInput) {
          e.preventDefault();
          const searchFieldHasText = (e.target as HTMLInputElement).value.length > 0;
          if (options.onClearSearch && (options.searchActive || searchFieldHasText)) {
            options.onClearSearch();
          }
          (e.target as HTMLElement).blur();
          return;
        }

        // If search filter is active outside the input, dismiss search.
        if (options.onClearSearch && options.searchActive) {
          e.preventDefault();
          options.onClearSearch();
          return;
        }

        // If bulk selection is active, Escape clears selection first.
        if (options.hasSelection && options.onClearSelection) {
          e.preventDefault();
          options.onClearSelection();
          return;
        }

        // If in emoji mode, exit emoji mode before closing window.
        if (options.isEmojiMode && options.onToggleEmojiMode) {
          e.preventDefault();
          options.onToggleEmojiMode();
          return;
        }

        // Otherwise hide/close window.
        e.preventDefault();
        options.onClose();
      }

      // Ctrl/Cmd+1..9 — paste clip #N directly (sin importar el foco)
      if ((e.ctrlKey || e.metaKey) && e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        e.stopPropagation();
        const n = parseInt(e.key, 10);
        options.onPasteByIndex?.(n);
        return;
      }

      // Ctrl/Cmd+Backspace — clear search (si está enfocado)
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === 'Backspace' &&
        isSearchInput &&
        options.onClearSearch
      ) {
        e.preventDefault();
        options.onClearSearch();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key === 'f' && options.onSearch) {
        e.preventDefault();
        options.onSearch();
      }

      if (
        options.onToggleSearchHistory &&
        options.searchHistoryHotkey &&
        matchesHotkey(options.searchHistoryHotkey)
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onToggleSearchHistory();
        return;
      }

      // Dynamic Toggle Mode Hotkey (default Shift+M; empty string disables it).
      // A printable chord like Shift+M must not fire while typing in a field.
      if (options.onToggleMode) {
        const toggleModeChord =
          options.toggleModeHotkey === undefined
            ? TITLEBAR_HOTKEYS.mode
            : options.toggleModeHotkey;
        if (toggleModeChord && !isTyping && matchesHotkey(toggleModeChord)) {
          e.preventDefault();
          e.stopPropagation();
          options.onToggleMode();
          return;
        }
      }

      if (options.onTogglePeek && options.peekHotkey && matchesHotkey(options.peekHotkey)) {
        e.preventDefault();
        e.stopPropagation();
        options.onTogglePeek();
        return;
      }

      if (options.onToggleEmojiMode && options.emojiHotkey && matchesHotkey(options.emojiHotkey)) {
        e.preventDefault();
        e.stopPropagation();
        options.onToggleEmojiMode();
        return;
      }

      if (
        options.onOpenSettings &&
        options.settingsHotkey &&
        matchesHotkey(options.settingsHotkey)
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onOpenSettings();
        return;
      }

      if (options.onToggleMore && options.moreHotkey && matchesHotkey(options.moreHotkey)) {
        e.preventDefault();
        e.stopPropagation();
        options.onToggleMore();
        return;
      }

      if (
        options.onResetSize &&
        options.resetSizeHotkey &&
        matchesHotkey(options.resetSizeHotkey)
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onResetSize();
        return;
      }

      if (
        options.onToggleMaximize &&
        options.maximizeHotkey &&
        matchesHotkey(options.maximizeHotkey)
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onToggleMaximize();
        return;
      }

      if (options.onToggleLayout && options.layoutHotkey && matchesHotkey(options.layoutHotkey)) {
        e.preventDefault();
        e.stopPropagation();
        options.onToggleLayout();
        return;
      }

      if (options.onLockNow && options.lockHotkey && matchesHotkey(options.lockHotkey)) {
        e.preventDefault();
        e.stopPropagation();
        options.onLockNow();
        return;
      }

      if (
        options.onTogglePauseMonitoring &&
        options.pauseMonitoringHotkey &&
        matchesHotkey(options.pauseMonitoringHotkey)
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onTogglePauseMonitoring();
        return;
      }

      if (e.key === 'Delete' && options.onDelete) {
        if (isTyping) {
          return;
        }
        e.preventDefault();
        lockListHover();
        options.onDelete();
      }

      // Standard keyboard context-menu shortcut.
      if (
        options.onOpenContextMenu &&
        !isTyping &&
        (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))
      ) {
        e.preventDefault();
        e.stopPropagation();
        options.onOpenContextMenu();
        return;
      }

      // 'i' toggles the detail panel (plain key, not while typing).
      // Runs BEFORE type-to-search so it doesn't get swallowed by search activation.
      if (e.key.toLowerCase() === 'i' && !isTyping && options.onToggleDetailPanel) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          options.onToggleDetailPanel();
          return;
        }
      }

      // Ctrl/Cmd+Space — toggle the current clip's bulk selection.
      if ((e.ctrlKey || e.metaKey) && e.key === ' ' && options.onToggleSelect && !isTyping) {
        e.preventDefault();
        e.stopPropagation();
        options.onToggleSelect();
        return;
      }

      // Space — open the selected clip's action menu (arrows + Enter to choose).
      if (e.key === ' ' && options.onOpenContextMenu && !isTyping) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          options.onOpenContextMenu();
          return;
        }
      }

      // Type-to-search: activate search when user types a printable character
      if (
        options.onStartTypingSearch &&
        !isTyping &&
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        lockListHover();
        options.onStartTypingSearch(e.key);
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'p' && options.onPin) {
        e.preventDefault();
        options.onPin();
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'p' &&
        !e.shiftKey &&
        !e.altKey &&
        options.onToggleWindowPin
      ) {
        e.preventDefault();
        options.onToggleWindowPin();
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && options.onUndo) {
        if (!isTyping || isSearchInput) {
          e.preventDefault();
          e.stopPropagation();
          options.onUndo();
        }
      }

      // Ctrl/Cmd+A — select all for bulk actions
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && options.onSelectAll) {
        if (!isTyping) {
          e.preventDefault();
          e.stopPropagation();
          options.onSelectAll();
        }
      }

      // When navigating items from search, blur the field so keyboard focus lands in the clips list/grid.
      const leaveSearchInput = () => {
        if (isSearchInput && e.target instanceof HTMLElement) {
          e.target.blur();
        }
      };

      const isNavKey =
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown';

      if (isNavKey) {
        if (e.repeat) {
          const now = performance.now();
          // Rate-limit keyboard repeat to 50ms (~20 steps/sec) so every frame renders & paints
          if (now - lastNavTimeRef.current < 50) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          lastNavTimeRef.current = now;
        } else {
          lastNavTimeRef.current = performance.now();
        }
      }

      if (e.key === 'ArrowUp' && options.onNavigatePrev) {
        if (isTyping) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        lockListHover();
        options.onNavigatePrev({ shiftKey: e.shiftKey });
      }

      if (e.key === 'ArrowDown' && options.onNavigateNext) {
        if (isTyping && !isSearchInput) {
          return;
        }
        if (isSearchInput && options.hasItems === false) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        leaveSearchInput();
        lockListHover();
        options.onNavigateNext({ shiftKey: e.shiftKey });
      }

      if ((e.key === 'Home' || e.key === 'Start') && options.onNavigateFirst) {
        if (isTyping && !isSearchInput) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        leaveSearchInput();
        lockListHover();
        options.onNavigateFirst({ shiftKey: e.shiftKey });
      }

      if (e.key === 'End' && options.onNavigateLast) {
        if (isTyping && !isSearchInput) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        leaveSearchInput();
        lockListHover();
        options.onNavigateLast({ shiftKey: e.shiftKey });
      }

      if (e.key === 'PageUp' && options.onNavigatePageUp) {
        if (isTyping && !isSearchInput) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        leaveSearchInput();
        lockListHover();
        options.onNavigatePageUp({ shiftKey: e.shiftKey });
      }

      if (e.key === 'PageDown' && options.onNavigatePageDown) {
        if (isTyping && !isSearchInput) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        leaveSearchInput();
        lockListHover();
        options.onNavigatePageDown({ shiftKey: e.shiftKey });
      }

      // Left/Right: with Ctrl (or Cmd) → switch folders; plain → move between cards.
      // Full mode passes onNavigateLeft/Right (grid navigation) and uses Ctrl for folders.
      // Compact mode passes onFolderPrev/Next directly (single-row strip).
      if (e.key === 'ArrowLeft' && (!isTyping || isSearchInput)) {
        if (e.ctrlKey || e.metaKey) {
          if (options.onFolderPrev) {
            e.preventDefault();
            e.stopPropagation();
            leaveSearchInput();
            lockListHover();
            options.onFolderPrev();
          }
        } else if (options.onNavigateLeft && !isSearchInput) {
          e.preventDefault();
          e.stopPropagation();
          leaveSearchInput();
          lockListHover();
          options.onNavigateLeft({ shiftKey: e.shiftKey });
        } else if (options.onFolderPrev && !isSearchInput && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          lockListHover();
          options.onFolderPrev();
        }
      }

      if (e.key === 'ArrowRight' && (!isTyping || isSearchInput)) {
        const isSearchCaretAtEnd =
          isSearchInput &&
          e.target instanceof HTMLInputElement &&
          e.target.selectionStart === e.target.value.length &&
          e.target.selectionEnd === e.target.value.length;

        if (e.ctrlKey || e.metaKey) {
          if (options.onFolderNext) {
            e.preventDefault();
            e.stopPropagation();
            leaveSearchInput();
            lockListHover();
            options.onFolderNext();
          }
        } else if (
          options.onNavigateRight &&
          (!isSearchInput ||
            (isSearchCaretAtEnd && !options.isEmojiMode && options.hasItems !== false))
        ) {
          e.preventDefault();
          e.stopPropagation();
          leaveSearchInput();
          lockListHover();
          options.onNavigateRight({ shiftKey: e.shiftKey });
        } else if (options.onFolderNext && !isSearchInput && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          lockListHover();
          options.onFolderNext();
        }
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'c' || e.key === 'C') && options.onCopy) {
        if (!isTyping && !window.getSelection()?.toString()) {
          e.preventDefault();
          options.onCopy();
          return;
        }
      }

      if (e.key === 'Enter' && options.onPaste) {
        if (isTyping && !isSearchInput) {
          return;
        }
        e.preventDefault();
        if ((e.ctrlKey || e.metaKey) && options.onCopyPlainText) {
          options.onCopyPlainText();
        } else if (e.shiftKey && options.onPreviewSelected) {
          options.onPreviewSelected();
        } else {
          options.onPaste();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);
}
