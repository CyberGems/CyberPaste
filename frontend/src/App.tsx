import { isReorderTargetBlocked } from './utils/clipReorder';
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { invoke } from '@tauri-apps/api/core';
import { flushSync } from 'react-dom';
import { listen } from '@tauri-apps/api/event';
import { EditClipModal } from './components/EditClipModal';
import { MoveToFolderModal } from './components/MoveToFolderModal';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  ClipboardItem as AppClipboardItem,
  FolderItem,
  SourceAppItem,
  Settings,
  AppLockStatus,
} from './types';
import { ClipList } from './components/ClipList';
import { ControlBar } from './components/ControlBar';
import { TypeFilterChipRow, type FullTypeFilter } from './components/TypeFilterChips';
// The picker carries the emoji catalog, so it loads the first time it opens.
const EmojiPickerView = lazy(() =>
  import('./components/EmojiPickerView').then((module) => ({ default: module.EmojiPickerView }))
);
import {
  saveRecentEmoji,
  getRecentEmojiSearches,
  saveRecentEmojiSearch,
  clearRecentEmojiSearches,
} from './data/emojiShared';
import { ClipPreviewModal } from './components/ClipPreviewModal';
import { BulkActionBar } from './components/BulkActionBar';
import { ClipDetailPanel } from './components/ClipDetailPanel';
import { CompactView, matchesTypeFilter } from './components/CompactView';
import { ContextMenuHost, ContextMenuHostHandle } from './components/ContextMenuHost';
import type { ContextMenuOption, ContextMenuHeaderAction } from './components/ContextMenu';
import { FolderModal } from './components/FolderModal';
import { AiResultDialog } from './components/AiResultDialog';
import { OcrResultModal } from './components/OcrResultModal';
import { UpdateNotice } from './components/UpdateNotice';
import { useUpdateNotice } from './hooks/useUpdateNotice';
import { CloseWindowDialog } from './components/CloseWindowDialog';
import { UndoWarningDialog } from './components/UndoWarningDialog';
import { dismissAllTooltips } from './components/Tooltip';
import { ConfirmDialog } from './components/ConfirmDialog';
import { AppLockScreen } from './components/AppLockScreen';
import { ShortcutsModal } from './components/ShortcutsModal';
import { NavEventOptions, TITLEBAR_HOTKEYS, useKeyboard } from './hooks/useKeyboard';
import { useClipboardMonitoring } from './hooks/useClipboardMonitoring';
import { TITLE_BAR_MENU_TOGGLE_EVENT } from './components/TitleBarMenu';
import { lockListHover } from './hooks/useListHoverLock';
import { ViewScaleFeedback } from './components/ViewScaleFeedback';
import { useViewScaleFeedback } from './hooks/useViewScaleFeedback';
import { useTheme } from './hooks/useTheme';
import { useLanguage } from './hooks/useLanguage';
import { triggerPinFlash } from './hooks/usePinFlash';
import { triggerFolderFlash } from './hooks/useFolderFlash';
import { triggerDeleteFlash, cancelDeleteFlash } from './hooks/useDeleteFlash';
import { useTranslation } from 'react-i18next';
import { toast } from './utils/toast';
import { Toaster } from 'sonner';
import { ClipDropBanner, type ClipDropNotice } from './components/ClipDropBanner';
import { exportClip, exportFilterLabels, isExportCancelled } from './utils/export';
import { IS_PORTABLE_BUILD } from './utils/build';
import { isDuplicateClipError } from './utils/errors';
import { formatNumber } from './utils/numberFormat';
import { LAYOUT } from './constants';
import { generateDemoClips } from './debug/demoData';
import {
  FileText,
  File as LucideFile,
  Image as ImageIcon,
  Eye,
  AppWindow,
  ScanText,
  ExternalLink,
  Pencil,
  Copy,
  ClipboardCopy,
  ClipboardPaste,
  Pin,
  PinOff,
  FolderInput,
  Sparkles,
  AlignLeft,
  Languages,
  Code2,
  CheckSquare,
  Trash2,
  PanelRightClose,
  PanelRightOpen,
  ChevronsUp,
  ChevronsDown,
  Download,
  Filter,
} from 'lucide-react';

function isLiveMainListClip(
  clipId: string | null | undefined,
  clips: { id: string }[],
  selectedFolder: string | null
): boolean {
  return selectedFolder === null && !!clipId && clips[0]?.id === clipId;
}

function clipEdgeDisabled(
  clips: { id: string; is_pinned?: boolean }[],
  clipId: string,
  edge: 'top' | 'bottom',
  isMainList: boolean,
  hasMore: boolean
): boolean {
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return true;
  if (clip.is_pinned) {
    if (edge === 'top') return clips[0]?.id === clipId;
    return !hasMore && clips[clips.length - 1]?.id === clipId;
  }
  if (edge === 'top') {
    if (isMainList) return clips[0]?.id === clipId;
    const unpinned = clips.filter((c) => !c.is_pinned);
    return unpinned[0]?.id === clipId;
  }
  const unpinned = clips.filter((c, i) => !c.is_pinned && !(isMainList && i === 0));
  return !hasMore && unpinned[unpinned.length - 1]?.id === clipId;
}

// Debounce utility for window persistence
function debounce<T extends (...args: any[]) => any>(fn: T, delay: number) {
  let timeoutId: any;
  return function (this: any, ...args: Parameters<T>) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn.apply(this, args), delay);
  };
}

function App() {
  const [clips, setClips] = useState<AppClipboardItem[]>([]);
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const effectiveNavClipsRef = useRef<AppClipboardItem[]>([]);
  // When true, the next non-append loadClips result selects its own first item
  // instead of preserving the previous selection (used by the reset-on-show view reset).
  const forceSelectFirstRef = useRef(false);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searchHistoryToggleToken, setSearchHistoryToggleToken] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [compactTypeFilter, setCompactTypeFilter] = useState<
    'all' | 'text' | 'code' | 'image' | 'url' | 'file'
  >('all');
  const [fullTypeFilter, setFullTypeFilter] = useState<FullTypeFilter>('all');
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<Set<string>>(new Set());
  const selectedClipIdsRef = useRef<Set<string>>(selectedClipIds);
  const selectionAnchorIdRef = useRef<string | null>(null);
  useEffect(() => {
    selectedClipIdsRef.current = selectedClipIds;
  }, [selectedClipIds]);
  const [detailPanelOpen, setDetailPanelOpen] = useState(true);
  const [clipListResetToken, setClipListResetToken] = useState(0);
  const [gridColumns, setGridColumns] = useState(3);
  const [searchFocusToken, setSearchFocusToken] = useState(0);
  const [previewClip, setPreviewClip] = useState<AppClipboardItem | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // A failed load must not look like an empty history: lists show this
  // state (with retry) instead of the empty state when either load failed.
  const [clipsLoadFailed, setClipsLoadFailed] = useState(false);
  const [foldersLoadFailed, setFoldersLoadFailed] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [initialDataReady, setInitialDataReady] = useState(false);
  const [windowShowRequest, setWindowShowRequest] = useState<string | null>(null);
  const [windowShowReady, setWindowShowReady] = useState<string | null>(null);
  const preparedWindowRequestRef = useRef<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;
  const loadMoreRef = useRef<() => void>(() => {});
  const [theme, setTheme] = useState('cyberpaste');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [lockReady, setLockReady] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [lockEnabled, setLockEnabled] = useState(false);
  const [lockStatus, setLockStatus] = useState<AppLockStatus | null>(null);
  const isLockedRef = useRef(false);
  const updateNotice = useUpdateNotice(
    settings?.auto_check_updates === true,
    settings?.skipped_update_version
  );
  const updateAvailable = updateNotice.pending;
  const {
    open: openUpdateNotice,
    install: installUpdate,
    isPreview: isUpdatePreview,
  } = updateNotice;
  const restartAfterUndoWarning = useRef<string | null>(null);
  const [showCloseWindowDialog, setShowCloseWindowDialog] = useState(false);
  const [showShortcutsSheet, setShowShortcutsSheet] = useState(false);
  const [deletedStack, setDeletedStack] = useState<{ ids: string[] }[]>([]);
  const [showUndoWarning, setShowUndoWarning] = useState(false);
  const [undoWarningAttentionTrigger, setUndoWarningAttentionTrigger] = useState(0);
  const triggerUndoWarningAttention = useCallback(() => {
    setUndoWarningAttentionTrigger((prev) => prev + 1);
  }, []);
  const [pendingDeleteModal, setPendingDeleteModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    ids: string[];
  }>({
    isOpen: false,
    title: '',
    message: '',
    ids: [],
  });
  const [folderToDelete, setFolderToDelete] = useState<FolderItem | null>(null);
  const settingsRef = useRef<Settings | null>(null);
  const pendingViewScaleRef = useRef<
    Partial<Pick<Settings, 'full_grid_scale' | 'compact_row_height'>>
  >({});
  const viewScaleSaveSequenceRef = useRef(0);
  const viewScaleSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const recentSearchesRef = useRef<string[]>([]);
  const mainWindowReadyRef = useRef(false);
  const searchHistoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTogglingRef = useRef(false);
  const [viewModeFading, setViewModeFading] = useState(false);
  // True while the dim backdrop animates out, so it can unmount cleanly.
  const [viewModeOverlayLeaving, setViewModeOverlayLeaving] = useState(false);

  const [isWindowActive, setIsWindowActive] = useState(true);
  const [isEmojiMode, setIsEmojiMode] = useState(false);
  const isEmojiModeRef = useRef(false);
  const [emojiRecentSearches, setEmojiRecentSearches] = useState<string[]>(() =>
    getRecentEmojiSearches()
  );

  useEffect(() => {
    isEmojiModeRef.current = isEmojiMode;
  }, [isEmojiMode]);

  useEffect(() => {
    settingsRef.current = settings ? { ...settings, ...pendingViewScaleRef.current } : settings;
  }, [settings]);

  const applyLockStatus = useCallback((status: AppLockStatus) => {
    isLockedRef.current = status.locked;
    setIsLocked(status.locked);
    setLockEnabled(status.enabled);
    setLockStatus(status);
  }, []);

  useEffect(() => {
    invoke<AppLockStatus>('get_app_lock_status')
      .then((status) => {
        applyLockStatus(status);
        setLockReady(true);
      })
      .catch((err) => {
        console.error('Failed to read app lock status:', err);
        setLockReady(true);
      });

    const unlisten = listen<AppLockStatus>('app-lock-changed', (event) => {
      const wasLocked = isLockedRef.current;
      applyLockStatus(event.payload);
      if (event.payload.locked) {
        setClips([]);
        setFolders([]);
        setSelectedClipId(null);
        setSelectedClipIds(new Set());
        setPreviewClip(null);
        setDetailPanelOpen(false);
        setShowAddFolderModal(false);
        setShowShortcutsSheet(false);
      } else if (wasLocked) {
        setClipListResetToken((prev) => prev + 1);
        setDetailPanelOpen(settingsRef.current?.full_detail_panel_open ?? true);
      }
    });

    return () => {
      unlisten.then((fn) => fn());
    };
  }, [applyLockStatus]);

  useEffect(() => {
    if (isLocked) return;
    let last = 0;
    const ping = () => {
      const now = Date.now();
      if (now - last < 8000) return;
      last = now;
      invoke('app_lock_ping').catch(() => undefined);
    };
    window.addEventListener('pointerdown', ping);
    window.addEventListener('keydown', ping);
    return () => {
      window.removeEventListener('pointerdown', ping);
      window.removeEventListener('keydown', ping);
    };
  }, [isLocked]);

  useEffect(() => {
    const updateVisibility = () => {
      setIsWindowActive(document.visibilityState === 'visible');
    };

    document.addEventListener('visibilitychange', updateVisibility);

    const focusPromise = listen('tauri://focus', () => {
      setIsWindowActive(true);
    });

    const blurPromise = listen('tauri://blur', () => {
      const isPinned = settingsRef.current?.pinned;
      if (!isPinned || document.visibilityState === 'hidden') {
        setIsWindowActive(false);
      }
    });

    const visibilityPromise = listen<boolean>('window-visibility', (event) => {
      setIsWindowActive(event.payload);
      if (event.payload) {
        lockListHover();
        if (!settingsRef.current?.reset_view_on_paste) {
          if (selectedClipIdsRef.current.size === 0) {
            selectionAnchorIdRef.current = null;
          }
          // Reopening the window: select the newest clip (the list may have
          // grown while the window was hidden, and the previously selected
          // clip has moved down).
          setSelectedClipId(clipsRef.current[0]?.id ?? null);
        }
        setSelectedClipIds(new Set());
        selectionAnchorIdRef.current = null;
      }
    });

    updateVisibility();

    return () => {
      document.removeEventListener('visibilitychange', updateVisibility);
      focusPromise.then((f) => f());
      blurPromise.then((f) => f());
      visibilityPromise.then((f) => f());
    };
  }, [settings?.pinned]);

  // Simulated Drag State
  const [dropNotice, setDropNotice] = useState<ClipDropNotice | null>(null);
  const clearDropNotice = useCallback(() => setDropNotice(null), []);
  const dropPendingRef = useRef(false);
  const [draggingClipId, setDraggingClipId] = useState<string | null>(null);

  const draggingClip = useMemo(() => {
    if (!draggingClipId) return null;
    return clips.find((c) => c.id === draggingClipId) || null;
  }, [draggingClipId, clips]);
  const [dragTargetFolderId, setDragTargetFolderId] = useState<string | null | undefined>(
    undefined
  );

  // Reorder state
  const [reorderTargetBlocked, setReorderTargetBlocked] = useState(false);
  const [reorderTargetClipId, setReorderTargetClipId] = useState<string | null>(null);
  const [reorderTargetPosition, setReorderTargetPosition] = useState<'before' | 'after' | null>(
    null
  );

  // App filter state
  const [appFilter, setAppFilter] = useState<string | null>(null);
  const [sourceApps, setSourceApps] = useState<SourceAppItem[]>([]);
  const appFilterRef = useRef<string | null>(null);
  appFilterRef.current = appFilter;

  // Add Folder Modal State
  const [showAddFolderModal, setShowAddFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // OCR Modal State
  const [ocrModal, setOcrModal] = useState({
    isOpen: false,
    content: '',
    clipId: '',
  });

  const dragStateRef = useRef({
    isDragging: false,
    clipId: null as string | null,
    targetFolderId: undefined as string | null | undefined,
    pendingDrag: null as { clipId: string; startX: number; startY: number } | null,
    reorderTargetClipId: null as string | null,
    reorderTargetPosition: null as 'before' | 'after' | null,
    reorderTargetBlocked: false,
    cachedRects: null as { id: string; rect: DOMRect; centerY: number }[] | null,
    sourceFolderId: null as string | null,
  });

  const dragIndicatorRef = useRef<HTMLDivElement>(null);
  const wasDraggingRef = useRef<boolean>(false);
  const dragHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoScrollRef = useRef<{
    rafId: number | null;
    vy: number;
    folderVx: number;
    folderVy: number;
    folderContainer: HTMLElement | null;
    lastClientX: number;
    lastClientY: number;
  }>({
    rafId: null,
    vy: 0,
    folderVx: 0,
    folderVy: 0,
    folderContainer: null,
    lastClientX: 0,
    lastClientY: 0,
  });

  const effectiveTheme = useTheme(theme, settings?.tint);
  useLanguage(settings?.language);
  const { t, i18n } = useTranslation();

  useEffect(() => {
    if (
      !settingsLoaded ||
      !lockReady ||
      isLoading ||
      (!isLocked && !initialDataReady) ||
      mainWindowReadyRef.current
    ) {
      return;
    }

    let cancelled = false;
    let retryTimer: number | undefined;
    const nextFrame = () =>
      new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const signalReady = async () => {
      if (!document.documentElement.classList.contains(effectiveTheme)) {
        retryTimer = window.setTimeout(() => void signalReady(), 50);
        return;
      }
      try {
        await nextFrame();
        await nextFrame();
        await nextFrame();
        if (cancelled) return;
        await invoke('main_window_ready');
        if (!cancelled) {
          mainWindowReadyRef.current = true;
          document.documentElement.dataset.mainWindowReadyAt = String(Date.now());
        }
      } catch (error) {
        if (cancelled) return;
        console.error('Failed to reveal the main window:', error);
        retryTimer = window.setTimeout(() => void signalReady(), 250);
      }
    };
    const timer = window.setTimeout(() => void signalReady(), 50);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [settingsLoaded, lockReady, isLoading, isLocked, initialDataReady, effectiveTheme]);

  const fullActionTooltip =
    settings?.single_click_paste === false
      ? t('full.actionSelect')
      : settings?.auto_paste && settings?.auto_inject_paste
        ? t('full.actionAutoInject')
        : settings?.auto_paste
          ? t('full.actionPaste')
          : t('full.actionCopy');

  const appWindow = useMemo(() => getCurrentWindow(), []);
  const [isMaximized, setIsMaximized] = useState(false);
  const selectedFolderRef = useRef(selectedFolder);
  selectedFolderRef.current = selectedFolder;
  const loadPerfIdRef = useRef(0);
  const latestLoadRequestRef = useRef(0);
  const lastProgressSearchAtRef = useRef(0);
  const perfLogEnabled =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const handleToggleMaximize = useCallback(async () => {
    try {
      await appWindow.toggleMaximize();
      setIsMaximized(await appWindow.isMaximized());
    } catch (error) {
      console.error('Failed to toggle window maximization:', error);
    }
  }, [appWindow]);

  useEffect(() => {
    console.log('App: Initializing...');

    appWindow.isMaximized().then(setIsMaximized).catch(console.error);

    // Safety timeout for loading state
    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 2000);

    let cancelled = false;
    let startupUpdateTimer: ReturnType<typeof setTimeout> | undefined;
    invoke<Settings>('get_settings')
      .then((s) => {
        if (cancelled) return;
        settingsRef.current = s;
        setTheme(s.theme);
        setSettings(s);
        setDetailPanelOpen(s.full_detail_panel_open ?? true);
        recentSearchesRef.current = s.recent_searches ?? [];
        setRecentSearches(recentSearchesRef.current);
        // Type filters always initialize clean ('all') on startup
        setCompactTypeFilter('all');
        setFullTypeFilter('all');
        clearTimeout(timer);
        setIsLoading(false);
        setSettingsLoaded(true);

        // Check for updates after the welcome banner completes if auto_check_updates is enabled
        if (!IS_PORTABLE_BUILD && s.auto_check_updates) {
          const welcomeWillShow = (s.toast_enabled ?? true) && (s.show_action_messages ?? true);
          const welcomeDelay = welcomeWillShow ? 1500 + (s.toast_duration || 3000) + 600 : 2000;

          startupUpdateTimer = setTimeout(() => {
            if (!settingsRef.current?.auto_check_updates) return;
            void invoke('check_for_updates', { background: true }).catch((error) => {
              console.warn('Startup update check failed:', error);
            });
          }, welcomeDelay);
        }
      })
      .catch((err) => {
        console.error('Failed to get settings:', err);
        setIsLoading(false);
        setSettingsLoaded(true);
      });

    // Listen for setting changes from the settings window
    const unlisten = listen<Settings>('settings-changed', (event) => {
      // Preserve current view scales while older save acknowledgements arrive.
      const incoming = { ...event.payload, ...pendingViewScaleRef.current };
      settingsRef.current = incoming;
      setTheme(incoming.theme);
      setSettings(incoming);
      if (!isLockedRef.current) {
        setDetailPanelOpen(incoming.full_detail_panel_open ?? true);
      }
      recentSearchesRef.current = incoming.recent_searches ?? [];
      setRecentSearches(recentSearchesRef.current);
    });

    const unlistenAchievements = listen<{ achievement_id: string }[]>(
      'achievements-updated',
      (event) => {
        if (!(settingsRef.current?.achievement_notifications_enabled ?? true)) return;
        for (const achievement of event.payload ?? []) {
          const title = t(`settings.achievement.${achievement.achievement_id}.title`);
          toast.success(t('settings.achievementUnlockedToast', { achievement: title }));
        }
      }
    );

    // Listen for open-settings from tray
    const unlistenOpenSettings = listen<string>('open-settings', (event) => {
      void mountActionsRef.current.openSettings(event.payload);
    });

    // Listen for open-shortcuts from the tray Help menu
    const unlistenOpenShortcuts = listen('open-shortcuts', () => {
      if (!isLockedRef.current) setShowShortcutsSheet(true);
    });

    // Listen for select-clip from toast click
    const unlistenSelectClip = listen<string>('select-clip', (event) => {
      const clipId = event.payload;
      console.log('[App] Selecting clip from toast:', clipId);
      // An explicit selection wins over a pending reset's select-first request
      forceSelectFirstRef.current = false;
      setSelectedFolder(null);
      setSearchQuery('');
      setShowSearch(false);
      setCompactTypeFilter('all');
      setSelectedClipId(clipId);
      setClipListResetToken((prev) => prev + 1);
      getCurrentWindow().setFocus().catch(console.error);
    });

    // Listen for edit-clip from toast context menu
    const unlistenEditClip = listen<string>('edit-clip', (event) => {
      const clipId = event.payload;
      console.log('[App] Editing clip from toast:', clipId);
      invoke('show_window').catch(console.error);
      invoke<AppClipboardItem>('get_clip', { clipId })
        .then((fullClip) => {
          setEditClip({
            isOpen: true,
            clipId: (fullClip as any).id || (fullClip as any).uuid,
            content: (fullClip as any).content,
            clipType: (fullClip as any).clip_type,
            metadata: (fullClip as any).metadata ?? null,
          });
        })
        .catch((err) => {
          console.error('Failed to fetch clip content for edit:', err);
        });
    });

    // Listen for reset-window-layout from settings
    const unlistenReset = listen('reset-window-layout', () => {
      void mountActionsRef.current.handleResetSize();
    });

    // Persist window size on change
    const persistWindow = debounce(async () => {
      if (isTogglingRef.current) return;

      let currentSettings = settingsRef.current;
      try {
        currentSettings = await invoke<Settings>('get_settings');
        settingsRef.current = currentSettings;
        setSettings(currentSettings);
      } catch {}
      if (!currentSettings) return;

      const size = await appWindow.innerSize();
      const scaleFactor = await appWindow.scaleFactor();
      const logicalSize = size.toLogical(scaleFactor);

      // Only save if visible
      if (await appWindow.isVisible()) {
        // Keep maximized dimensions out of the user's restored window size.
        if (await appWindow.isMaximized()) {
          return;
        }

        // Full mode fills the monitor work area, so its size is derived and
        // must not overwrite the saved (compact) window size.
        if (currentSettings.view_mode === 'full') {
          return;
        }

        // Guard: don't let full-width "leak" into compact mode saved width
        if (currentSettings.view_mode === 'compact' && logicalSize.width > 1000) {
          return;
        }

        // Guard: reject corrupted heights from animation/resize events
        if (logicalSize.height < 100 || logicalSize.height > 2000) {
          return;
        }

        await invoke('save_settings', {
          settings: {
            ...currentSettings,
            window_width: logicalSize.width,
            window_height: logicalSize.height,
          },
        });
      }
    }, 1000);

    const unlistenResize = appWindow.onResized(() => {
      appWindow.isMaximized().then(setIsMaximized).catch(console.error);
      persistWindow();
    });

    const unlistenDemo = Promise.all([
      listen('load-demo-data', () => {
        setClips(
          generateDemoClips(i18n.resolvedLanguage || i18n.language, settingsRef.current?.hotkey)
        );
        setHasMore(false);
        toast.success(t('settings.demoClipsLoaded'));
      }),
      listen('restore-actual-data', () => {
        loadClipsRef.current(selectedFolderRef.current, false, '');
        toast.success(t('settings.dataRestored'));
      }),
    ]);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(startupUpdateTimer);
      unlisten.then((f) => f());
      unlistenAchievements.then((f) => f());
      unlistenOpenSettings.then((f) => f());
      unlistenOpenShortcuts.then((f) => f());
      unlistenSelectClip.then((f) => f());
      unlistenEditClip.then((f) => f());
      unlistenReset.then((f) => f());
      unlistenResize.then((f) => f());
      unlistenDemo.then((fs) => fs.forEach((f) => f()));
    };
  }, [appWindow, t, i18n.language, i18n.resolvedLanguage]);

  const handleShowUpdate = useCallback(() => {
    void openUpdateNotice().catch(console.error);
  }, [openUpdateNotice]);

  const handleInstallUpdate = useCallback(
    async (version: string) => {
      if (!isUpdatePreview && deletedStack.length > 0) {
        restartAfterUndoWarning.current = version;
        setShowUndoWarning(true);
        return;
      }
      await installUpdate(version);
    },
    [deletedStack.length, installUpdate, isUpdatePreview]
  );

  const handleCloseChoice = useCallback(async (action: 'minimize' | 'quit', remember: boolean) => {
    try {
      await invoke('handle_close_choice', { action, remember });
      setDeletedStack([]);
      setShowCloseWindowDialog(false);
    } catch (error) {
      console.error('Failed to apply close choice:', error);
    }
  }, []);

  const requestCloseWindow = useCallback(async () => {
    if (showUndoWarning) {
      triggerUndoWarningAttention();
      return;
    }

    if (deletedStack.length > 0) {
      setShowCloseWindowDialog(false);
      setShowUndoWarning(true);
      return;
    }

    try {
      const action = await invoke<'prompt' | 'minimize' | 'quit'>('request_close');
      if (action === 'prompt') {
        setShowCloseWindowDialog(true);
      } else {
        await handleCloseChoice(action, false);
      }
    } catch (error) {
      console.error('Failed to request window close:', error);
    }
  }, [deletedStack.length, handleCloseChoice, showUndoWarning, triggerUndoWarningAttention]);

  useEffect(() => {
    const unlisten = listen('close-requested', () => {
      void requestCloseWindow();
    });
    return () => {
      unlisten.then((cleanup) => cleanup());
    };
  }, [requestCloseWindow]);

  useEffect(() => {
    if (showUndoWarning) {
      invoke('set_prevent_hide', { prevent: true }).catch(console.error);
    } else {
      invoke('set_prevent_hide', { prevent: false }).catch(console.error);
    }
    return () => {
      invoke('set_prevent_hide', { prevent: false }).catch(console.error);
    };
  }, [showUndoWarning]);

  useEffect(() => {
    const hasUndos = deletedStack.length > 0;
    invoke('set_has_pending_undos', { has: hasUndos }).catch(console.error);
  }, [deletedStack.length]);

  useEffect(() => {
    const unlisten = listen('window-hide-blocked', () => {
      triggerUndoWarningAttention();
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [triggerUndoWarningAttention]);

  const handleKeepUndoWarningOpen = useCallback(() => {
    restartAfterUndoWarning.current = null;
    setShowUndoWarning(false);
  }, []);

  const handleContinueAfterUndoWarning = useCallback(async () => {
    const updateVersion = restartAfterUndoWarning.current;
    restartAfterUndoWarning.current = null;
    setShowUndoWarning(false);
    setDeletedStack([]);
    if (updateVersion) {
      await installUpdate(updateVersion).catch(console.error);
      return;
    }
    try {
      const action = await invoke<'prompt' | 'minimize' | 'quit'>('request_close');
      if (action === 'prompt') {
        setShowCloseWindowDialog(true);
      } else {
        await handleCloseChoice(action, false);
      }
    } catch (error) {
      console.error('Failed to apply close choice after discard:', error);
    }
  }, [handleCloseChoice, installUpdate]);

  const handleLockNow = useCallback(() => {
    invoke('lock_app').catch(console.error);
  }, []);

  // The titlebar buttons keep their own instance for visual state; this one
  // only feeds the Ctrl+K hotkey. Pause state itself syncs via backend events.
  const { toggleMonitoring: togglePauseMonitoring } = useClipboardMonitoring();

  const openSettings = useCallback(async (tab?: any) => {
    // Hide main window (with animation)
    try {
      await invoke('hide_window', { skipLock: true });
    } catch (e) {
      console.error('Failed to hide main window:', e);
    }

    const tabStr = typeof tab === 'string' ? tab : null;
    try {
      await invoke('open_settings', { tab: tabStr });
    } catch (e) {
      console.error('Failed to open settings window:', e);
    }
  }, []);

  const openShortcutsSheet = useCallback(() => {
    if (isLockedRef.current) return;
    setShowShortcutsSheet(true);
  }, []);

  const closeShortcutsSheet = useCallback(() => {
    setShowShortcutsSheet(false);
  }, []);

  const commitSearchHistory = useCallback(async (query: string) => {
    const normalized = query.trim();
    if (!normalized || isLockedRef.current) return;
    if (isEmojiModeRef.current) {
      const updated = saveRecentEmojiSearch(normalized);
      setEmojiRecentSearches(updated);
      return;
    }
    try {
      const history = await invoke<string[]>('record_search_history', { query: normalized });
      recentSearchesRef.current = history;
      setRecentSearches(history);
    } catch (error) {
      console.error('Failed to record search history:', error);
    }
  }, []);

  const scheduleSearchHistory = useCallback(
    (query: string) => {
      if (searchHistoryTimerRef.current) {
        clearTimeout(searchHistoryTimerRef.current);
        searchHistoryTimerRef.current = null;
      }
      if (!query.trim()) return;
      searchHistoryTimerRef.current = setTimeout(() => {
        searchHistoryTimerRef.current = null;
        void commitSearchHistory(query);
      }, 750);
    },
    [commitSearchHistory]
  );

  const handleSearchCommit = useCallback(
    (query: string) => {
      if (searchHistoryTimerRef.current) {
        clearTimeout(searchHistoryTimerRef.current);
        searchHistoryTimerRef.current = null;
      }
      void commitSearchHistory(query);
    },
    [commitSearchHistory]
  );

  const handleSelectSearchHistory = useCallback(
    (query: string) => {
      if (searchHistoryTimerRef.current) {
        clearTimeout(searchHistoryTimerRef.current);
        searchHistoryTimerRef.current = null;
      }
      setSearchQuery(query);
      void commitSearchHistory(query);
    },
    [commitSearchHistory]
  );

  const handleClearSearchHistory = useCallback(async () => {
    if (isEmojiModeRef.current) {
      clearRecentEmojiSearches();
      setEmojiRecentSearches([]);
      return;
    }
    try {
      const history = await invoke<string[]>('clear_search_history');
      recentSearchesRef.current = history;
      setRecentSearches(history);
    } catch (error) {
      console.error('Failed to clear search history:', error);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (searchHistoryTimerRef.current) {
        clearTimeout(searchHistoryTimerRef.current);
      }
    };
  }, []);

  const loadClips = useCallback(
    async (
      folderId: string | null,
      append: boolean = false,
      searchQuery: string = '',
      limit: number = 9999,
      typeFilter: FullTypeFilter = 'all',
      appFilterOverride?: string | null
    ) => {
      const perfId = ++loadPerfIdRef.current;
      const requestId = ++latestLoadRequestRef.current;
      const loadStart = perfLogEnabled ? performance.now() : 0;
      let invokeStart = 0;
      let invokeEnd = 0;

      // Type filter only applies server-side in full mode; compact filters client-side
      const effectiveTypeFilter = settingsRef.current?.view_mode === 'compact' ? 'all' : typeFilter;
      const typeFilterParam = effectiveTypeFilter === 'all' ? null : effectiveTypeFilter;
      const effectiveAppFilter =
        appFilterOverride !== undefined ? appFilterOverride : appFilterRef.current;

      try {
        if (isLockedRef.current) {
          setIsLoading(false);
          return;
        }
        setIsLoading(true);

        const currentOffset = append ? clips.length : 0;

        let data: AppClipboardItem[];

        const normalizedQuery = searchQuery.trim();
        if (normalizedQuery) {
          if (perfLogEnabled) invokeStart = performance.now();
          data = await invoke<AppClipboardItem[]>('search_clips', {
            query: normalizedQuery,
            filterId: folderId,
            limit,
            offset: currentOffset,
            typeFilter: typeFilterParam,
            appFilter: effectiveAppFilter || undefined,
          });
          if (perfLogEnabled) invokeEnd = performance.now();
        } else {
          if (perfLogEnabled) invokeStart = performance.now();
          data = await invoke<AppClipboardItem[]>('get_clips', {
            filterId: folderId,
            limit,
            offset: currentOffset,
            previewOnly: true,
            typeFilter: typeFilterParam,
            appFilter: effectiveAppFilter || undefined,
          });
          if (perfLogEnabled) invokeEnd = performance.now();
        }

        if (requestId !== latestLoadRequestRef.current) return;
        setClipsLoadFailed(false);

        if (normalizedQuery && !append) {
          const now = Date.now();
          if (now - lastProgressSearchAtRef.current >= 1200) {
            lastProgressSearchAtRef.current = now;
            void invoke('record_progress_search').catch(() => {});
          }
        }

        const imageCount = perfLogEnabled
          ? data.filter((item) => item.clip_type === 'image').length
          : 0;
        const totalContentChars = perfLogEnabled
          ? data.reduce((sum, item) => sum + (item.content?.length ?? 0), 0)
          : 0;
        const imageContentChars = perfLogEnabled
          ? data
              .filter((item) => item.clip_type === 'image')
              .reduce((sum, item) => sum + (item.content?.length ?? 0), 0)
          : 0;

        if (append) {
          setClips((prev) => {
            return [...prev, ...data];
          });
        } else {
          setClips(data);
          if (
            folderId === null &&
            !normalizedQuery &&
            effectiveTypeFilter === 'all' &&
            !effectiveAppFilter &&
            settingsRef.current?.view_mode === 'compact'
          ) {
            setTotalClipCount(data.length);
          }
          if (forceSelectFirstRef.current) {
            forceSelectFirstRef.current = false;
            setSelectedClipId(data.length > 0 ? data[0].id : null);
          } else if (data.length > 0) {
            // Keep current selection if it's still present, otherwise select nearest or first clip
            setSelectedClipId((prev) => {
              if (prev && data.some((item) => item.id === prev)) {
                return prev;
              }
              if (prev && clipsRef.current.length > 0) {
                const prevIdx = clipsRef.current.findIndex((c) => c.id === prev);
                if (prevIdx >= 0) {
                  const targetIdx = Math.min(prevIdx, data.length - 1);
                  return data[Math.max(0, targetIdx)].id;
                }
              }
              return data[0].id;
            });
          } else {
            setSelectedClipId(null);
          }
        }

        // If we got fewer than limit, no more clips
        setHasMore(data.length === limit);

        if (perfLogEnabled) {
          const stateQueuedAt = performance.now();
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const paintedAt = performance.now();
              console.info('[perf][loadClips]', {
                id: perfId,
                folderId: folderId ?? 'all',
                append,
                hasSearch: Boolean(normalizedQuery),
                offset: currentOffset,
                itemCount: data.length,
                imageCount,
                totalContentChars,
                imageContentChars,
                invokeMs: Number((invokeEnd - invokeStart).toFixed(1)),
                queueToPaintMs: Number((paintedAt - stateQueuedAt).toFixed(1)),
                totalMs: Number((paintedAt - loadStart).toFixed(1)),
              });
            });
          });
        }
      } catch (error) {
        console.error('Failed to load clips:', error);
        if (requestId === latestLoadRequestRef.current) {
          setClipsLoadFailed(true);
        }
      } finally {
        if (requestId === latestLoadRequestRef.current) {
          setIsLoading(false);
        }
      }
    },
    [clips.length, perfLogEnabled]
  );
  // Latest-value ref: the mount subscription registers once.
  const loadClipsRef = useRef(loadClips);
  loadClipsRef.current = loadClips;

  const loadSourceApps = useCallback(async () => {
    if (isLockedRef.current) {
      setSourceApps([]);
      return;
    }
    try {
      const data = await invoke<SourceAppItem[]>('get_source_apps', {
        filterId: selectedFolderRef.current,
      });
      setSourceApps(data);
    } catch (error) {
      console.error('Failed to load source apps:', error);
    }
  }, []);

  const loadFolders = useCallback(async (): Promise<FolderItem[]> => {
    if (isLockedRef.current) {
      setFolders([]);
      return [];
    }
    try {
      const data = await invoke<FolderItem[]>('get_folders');

      setFolders(data);
      setFoldersLoadFailed(false);
      void loadSourceApps();
      return data;
    } catch (error) {
      console.error('Failed to load folders:', error);
      setFoldersLoadFailed(true);
      return [];
    }
  }, [loadSourceApps]);

  const refreshCurrentFolder = useCallback(() => {
    const clipLimit = 9999;
    loadClips(selectedFolderRef.current, false, searchQuery, clipLimit, fullTypeFilter, appFilter);
    void loadSourceApps();
  }, [loadClips, searchQuery, fullTypeFilter, appFilter, loadSourceApps]);

  const loadFailed = clipsLoadFailed || foldersLoadFailed;
  const handleRetryLoad = useCallback(() => {
    setClipsLoadFailed(false);
    setFoldersLoadFailed(false);
    void loadFolders();
    refreshCurrentFolder();
  }, [loadFolders, refreshCurrentFolder]);

  const handleSearch = useCallback(
    (query: string) => {
      forceSelectFirstRef.current = true;
      setSearchQuery(query);
      scheduleSearchHistory(query);
    },
    [scheduleSearchHistory]
  );

  const handleStartTypingSearch = useCallback(
    (char: string) => {
      if (settings?.type_to_search === false) return;
      forceSelectFirstRef.current = true;
      if (settings?.view_mode === 'compact') {
        setSearchQuery(char);
        setSearchFocusToken((prev) => prev + 1);
      } else {
        setShowSearch(true);
        setSearchQuery(char);
      }
    },
    [settings?.view_mode, settings?.type_to_search]
  );

  const handleSelectFolder = useCallback((folderId: string | null) => {
    // Reset view-level selection state whenever user switches/re-clicks folders.
    setSelectedClipId(null);
    setSelectedClipIds(new Set());
    selectionAnchorIdRef.current = null;
    setClipListResetToken((prev) => prev + 1);
    setSelectedFolder(folderId);
  }, []);

  useEffect(() => {
    if (!lockReady || isLocked) {
      return;
    }
    let cancelled = false;
    // Load all clips for both compact and full view (virtualized by react-window)
    const clipLimit = 9999;
    const delay = searchQuery.trim() ? 120 : 0;
    const loadTimer = window.setTimeout(() => {
      void Promise.all([
        loadFolders(),
        loadClips(selectedFolder, false, searchQuery, clipLimit, fullTypeFilter, appFilter),
      ]).then(() => {
        if (!cancelled) {
          setInitialDataReady(true);
          if (windowShowRequest) setWindowShowReady(windowShowRequest);
        }
      });
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(loadTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selectedFolder,
    searchQuery,
    clipListResetToken,
    settings?.view_mode,
    fullTypeFilter,
    appFilter,
    lockReady,
    isLocked,
    windowShowRequest,
  ]);

  // Handle global mouse events for simulated drag
  useEffect(() => {
    const updateDragIndicatorPosition = (x: number, y: number) => {
      if (dragIndicatorRef.current) {
        dragIndicatorRef.current.style.setProperty('--mouse-x', `${x}px`);
        dragIndicatorRef.current.style.setProperty('--mouse-y', `${y}px`);
      } else {
        document.documentElement.style.setProperty('--mouse-x', `${x}px`);
        document.documentElement.style.setProperty('--mouse-y', `${y}px`);
      }
    };

    const findScrollContainer = (clipList: HTMLElement): HTMLElement | null => {
      const candidates = clipList.querySelectorAll<HTMLElement>(
        '.no-scrollbar, [data-el="clip-list"], [style*="overflow"]'
      );
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) {
          return el;
        }
      }
      if (clipList.firstElementChild instanceof HTMLElement) {
        return clipList.firstElementChild;
      }
      return clipList;
    };

    const updateReorderTarget = (clientX: number, clientY: number) => {
      document.body.style.cursor = 'grabbing';
      const clipList = document.querySelector('[data-clip-list="true"]') as HTMLElement | null;
      if (!clipList || clipsRef.current.length === 0) {
        if (dragStateRef.current.reorderTargetClipId !== null) {
          setReorderTargetClipId(null);
          setReorderTargetPosition(null);
          setReorderTargetBlocked(false);
          dragStateRef.current.reorderTargetClipId = null;
          dragStateRef.current.reorderTargetPosition = null;
          dragStateRef.current.reorderTargetBlocked = false;
          document.body.style.cursor = 'grabbing';
        }
        return;
      }

      const listRect = clipList.getBoundingClientRect();
      const isOverList =
        clientX >= listRect.left &&
        clientX <= listRect.right &&
        clientY >= listRect.top &&
        clientY <= listRect.bottom;

      if (!isOverList) {
        if (dragStateRef.current.reorderTargetClipId !== null) {
          setReorderTargetClipId(null);
          setReorderTargetPosition(null);
          setReorderTargetBlocked(false);
          dragStateRef.current.reorderTargetClipId = null;
          dragStateRef.current.reorderTargetPosition = null;
          dragStateRef.current.reorderTargetBlocked = false;
          document.body.style.cursor = 'grabbing';
        }
        return;
      }

      const currentClipId = dragStateRef.current.clipId;
      const isFullMode = settingsRef.current?.view_mode === 'full';

      const cardElems = clipList.querySelectorAll('[data-clip-id]');
      let closestId: string | null = null;
      let closestDist = Infinity;
      let closestCenterX = 0;
      let closestCenterY = 0;
      let closestCardRect: DOMRect | null = null;

      for (let i = 0; i < cardElems.length; i++) {
        const card = cardElems[i] as HTMLElement;
        const cardId = card.getAttribute('data-clip-id');
        if (cardId && cardId !== currentClipId) {
          const rect = card.getBoundingClientRect();
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;

          let dist: number;

          if (isFullMode) {
            // Check vertical distance to the card's vertical band [top, bottom]
            let dy = 0;
            if (clientY < rect.top) {
              dy = rect.top - clientY;
            } else if (clientY > rect.bottom) {
              dy = clientY - rect.bottom;
            }

            // Check horizontal distance to the card's horizontal band [left, right]
            let dx = 0;
            if (clientX < rect.left) {
              dx = rect.left - clientX;
            } else if (clientX > rect.right) {
              dx = clientX - rect.right;
            }

            // If cursor is directly inside the card bounds: dist is 0 (exact hit!)
            if (dx === 0 && dy === 0) {
              dist = 0;
            } else {
              // Weight vertical distance higher (3x) so horizontal row affinity is strong
              dist = Math.hypot(dx, dy * 3);
            }
          } else {
            // Compact mode (vertical list)
            const dx = clientX - centerX;
            const dy = clientY - centerY;
            dist = Math.hypot(dx, dy);
          }

          if (dist < closestDist) {
            closestDist = dist;
            closestId = cardId;
            closestCenterX = centerX;
            closestCenterY = centerY;
            closestCardRect = rect;
          }
        }
      }

      if (closestId && closestCardRect && closestDist < 500) {
        // Follow the pointer on adjacent clips too; do not jump over their near edge.
        const position = (isFullMode ? clientX < closestCenterX : clientY < closestCenterY)
          ? 'before'
          : 'after';
        const blocked = isReorderTargetBlocked(
          clipsRef.current,
          currentClipId,
          closestId,
          position,
          selectedFolderRef.current === null,
          dragStateRef.current.sourceFolderId !== selectedFolderRef.current
        );
        document.body.style.cursor = blocked ? 'not-allowed' : 'grabbing';

        if (
          dragStateRef.current.reorderTargetClipId !== closestId ||
          dragStateRef.current.reorderTargetPosition !== position ||
          dragStateRef.current.reorderTargetBlocked !== blocked
        ) {
          setReorderTargetClipId(closestId);
          setReorderTargetPosition(position);
          setReorderTargetBlocked(blocked);
          dragStateRef.current.reorderTargetClipId = closestId;
          dragStateRef.current.reorderTargetPosition = position;
          dragStateRef.current.reorderTargetBlocked = blocked;
        }
      } else {
        setReorderTargetClipId(null);
        setReorderTargetPosition(null);
        setReorderTargetBlocked(false);
        dragStateRef.current.reorderTargetClipId = null;
        dragStateRef.current.reorderTargetPosition = null;
        dragStateRef.current.reorderTargetBlocked = false;
        document.body.style.cursor = 'grabbing';
      }
    };

    const stopAutoScroll = () => {
      if (autoScrollRef.current.rafId !== null) {
        cancelAnimationFrame(autoScrollRef.current.rafId);
        autoScrollRef.current.rafId = null;
      }
      autoScrollRef.current.vy = 0;
      autoScrollRef.current.folderVx = 0;
      autoScrollRef.current.folderVy = 0;
      autoScrollRef.current.folderContainer = null;
    };

    const startAutoScrollLoop = () => {
      if (autoScrollRef.current.rafId !== null) return;

      const step = () => {
        if (!dragStateRef.current.isDragging) {
          stopAutoScroll();
          return;
        }

        const { vy, folderVx, folderVy, folderContainer, lastClientX, lastClientY } =
          autoScrollRef.current;

        // Clip list auto-scroll
        if (vy !== 0) {
          const clipList = document.querySelector('[data-clip-list="true"]') as HTMLElement | null;
          if (clipList) {
            const scrollContainer = findScrollContainer(clipList);
            if (scrollContainer) {
              if (vy !== 0) scrollContainer.scrollTop += vy;
              updateReorderTarget(lastClientX, lastClientY);
            }
          }
        }

        // Folder container auto-scroll
        if (folderContainer && (folderVx !== 0 || folderVy !== 0)) {
          if (folderVx !== 0) {
            folderContainer.scrollLeft += folderVx;
            if (folderVx < 0 && folderContainer.scrollLeft <= 0) {
              autoScrollRef.current.folderVx = 0;
            } else if (
              folderVx > 0 &&
              folderContainer.scrollLeft + folderContainer.clientWidth >=
                folderContainer.scrollWidth - 1
            ) {
              autoScrollRef.current.folderVx = 0;
            }
          }

          if (folderVy !== 0) {
            folderContainer.scrollTop += folderVy;
            if (folderVy < 0 && folderContainer.scrollTop <= 0) {
              autoScrollRef.current.folderVy = 0;
            } else if (
              folderVy > 0 &&
              folderContainer.scrollTop + folderContainer.clientHeight >=
                folderContainer.scrollHeight - 1
            ) {
              autoScrollRef.current.folderVy = 0;
            }
          }

          // As folders scroll under cursor, detect folder currently under cursor
          const elem = document.elementFromPoint(lastClientX, lastClientY);
          const folderBtn = elem?.closest('[data-folder-id]');
          if (folderBtn) {
            const folderId = folderBtn.getAttribute('data-folder-id');
            const targetId = folderId === 'clipboard' ? null : folderId;
            if (targetId !== selectedFolderRef.current) {
              if (dragStateRef.current.targetFolderId !== targetId) {
                handleDragHoverRef.current(targetId);
              }
            } else {
              if (dragStateRef.current.targetFolderId !== undefined) {
                handleDragLeave();
              }
            }
          } else {
            if (dragStateRef.current.targetFolderId !== undefined) {
              handleDragLeave();
            }
          }
        }

        autoScrollRef.current.rafId = requestAnimationFrame(step);
      };

      autoScrollRef.current.rafId = requestAnimationFrame(step);
    };

    const handleGlobalMouseMove = (e: MouseEvent) => {
      const state = dragStateRef.current;

      // SAFETY: If no buttons are pressed but we think we are dragging/pending, we missed a mouseup
      if (e.buttons === 0 && (state.isDragging || state.pendingDrag)) {
        finishDragRef.current();
        return;
      }

      // If we are already dragging, update position and detect reorder target / folder hover
      if (state.isDragging) {
        updateDragIndicatorPosition(e.clientX, e.clientY);
        autoScrollRef.current.lastClientX = e.clientX;
        autoScrollRef.current.lastClientY = e.clientY;

        // Check if cursor is over or near the folder bar
        const folderContainer = document.querySelector(
          '[data-folder-container]'
        ) as HTMLElement | null;
        let isOverFolderBar = false;

        if (folderContainer && !folderContainer.classList.contains('invisible')) {
          const fRect = folderContainer.getBoundingClientRect();
          if (fRect.width > 0 && fRect.height > 0) {
            const orientation =
              folderContainer.getAttribute('data-folder-container') || 'horizontal';

            if (orientation === 'horizontal') {
              const inV = e.clientY >= fRect.top - 20 && e.clientY <= fRect.bottom + 20;
              const inH = e.clientX >= fRect.left - 35 && e.clientX <= fRect.right + 35;
              isOverFolderBar = inV && inH;

              if (isOverFolderBar) {
                // Clear clip list scroll velocities & reorder targets
                autoScrollRef.current.vy = 0;
                if (dragStateRef.current.reorderTargetClipId !== null) {
                  setReorderTargetClipId(null);
                  setReorderTargetPosition(null);
                  setReorderTargetBlocked(false);
                  dragStateRef.current.reorderTargetClipId = null;
                  dragStateRef.current.reorderTargetPosition = null;
                  dragStateRef.current.reorderTargetBlocked = false;
                  document.body.style.cursor = 'grabbing';
                }

                // Detect folder button under cursor
                const elem = document.elementFromPoint(e.clientX, e.clientY);
                const folderBtn = elem?.closest('[data-folder-id]');
                if (folderBtn) {
                  const folderId = folderBtn.getAttribute('data-folder-id');
                  const targetId = folderId === 'clipboard' ? null : folderId;
                  if (targetId !== selectedFolderRef.current) {
                    if (dragStateRef.current.targetFolderId !== targetId) {
                      handleDragHoverRef.current(targetId);
                    }
                  } else {
                    if (dragStateRef.current.targetFolderId !== undefined) {
                      handleDragLeave();
                    }
                  }
                } else {
                  if (dragStateRef.current.targetFolderId !== undefined) {
                    handleDragLeave();
                  }
                }

                // Calculate edge scroll for horizontal folder container
                let fVx = 0;
                const hasOverflow = folderContainer.scrollWidth > folderContainer.clientWidth + 2;
                if (hasOverflow) {
                  const EDGE_THRESHOLD = 55;
                  const MAX_SPEED = 9;
                  const MIN_SPEED = 2;

                  if (e.clientX <= fRect.left + EDGE_THRESHOLD && folderContainer.scrollLeft > 0) {
                    const dist = Math.max(0, e.clientX - fRect.left);
                    const factor = Math.max(
                      0,
                      Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD)
                    );
                    fVx = -Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
                  } else if (
                    e.clientX >= fRect.right - EDGE_THRESHOLD &&
                    folderContainer.scrollLeft + folderContainer.clientWidth <
                      folderContainer.scrollWidth - 1
                  ) {
                    const dist = Math.max(0, fRect.right - e.clientX);
                    const factor = Math.max(
                      0,
                      Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD)
                    );
                    fVx = Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
                  }
                }

                autoScrollRef.current.folderContainer = folderContainer;
                autoScrollRef.current.folderVx = fVx;
                autoScrollRef.current.folderVy = 0;

                if (fVx !== 0) {
                  startAutoScrollLoop();
                }
                return;
              }
            } else {
              // orientation === 'vertical'
              const inH = e.clientX >= fRect.left - 20 && e.clientX <= fRect.right + 30;
              const inV = e.clientY >= fRect.top - 20 && e.clientY <= fRect.bottom + 20;
              isOverFolderBar = inH && inV;

              if (isOverFolderBar) {
                // Clear clip list scroll velocities & reorder targets
                autoScrollRef.current.vy = 0;
                if (dragStateRef.current.reorderTargetClipId !== null) {
                  setReorderTargetClipId(null);
                  setReorderTargetPosition(null);
                  setReorderTargetBlocked(false);
                  dragStateRef.current.reorderTargetClipId = null;
                  dragStateRef.current.reorderTargetPosition = null;
                  dragStateRef.current.reorderTargetBlocked = false;
                  document.body.style.cursor = 'grabbing';
                }

                // Detect folder button under cursor
                const elem = document.elementFromPoint(e.clientX, e.clientY);
                const folderBtn = elem?.closest('[data-folder-id]');
                if (folderBtn) {
                  const folderId = folderBtn.getAttribute('data-folder-id');
                  const targetId = folderId === 'clipboard' ? null : folderId;
                  if (targetId !== selectedFolderRef.current) {
                    if (dragStateRef.current.targetFolderId !== targetId) {
                      handleDragHoverRef.current(targetId);
                    }
                  } else {
                    if (dragStateRef.current.targetFolderId !== undefined) {
                      handleDragLeave();
                    }
                  }
                } else {
                  if (dragStateRef.current.targetFolderId !== undefined) {
                    handleDragLeave();
                  }
                }

                // Calculate edge scroll for vertical folder container
                let fVy = 0;
                const hasOverflow = folderContainer.scrollHeight > folderContainer.clientHeight + 2;
                if (hasOverflow) {
                  const EDGE_THRESHOLD = 45;
                  const MAX_SPEED = 9;
                  const MIN_SPEED = 2;

                  if (e.clientY <= fRect.top + EDGE_THRESHOLD && folderContainer.scrollTop > 0) {
                    const dist = Math.max(0, e.clientY - fRect.top);
                    const factor = Math.max(
                      0,
                      Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD)
                    );
                    fVy = -Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
                  } else if (
                    e.clientY >= fRect.bottom - EDGE_THRESHOLD &&
                    folderContainer.scrollTop + folderContainer.clientHeight <
                      folderContainer.scrollHeight - 1
                  ) {
                    const dist = Math.max(0, fRect.bottom - e.clientY);
                    const factor = Math.max(
                      0,
                      Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD)
                    );
                    fVy = Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
                  }
                }

                autoScrollRef.current.folderContainer = folderContainer;
                autoScrollRef.current.folderVx = 0;
                autoScrollRef.current.folderVy = fVy;

                if (fVy !== 0) {
                  startAutoScrollLoop();
                }
                return;
              }
            }
          }
        }

        // If not over folder bar, reset folder container auto-scroll
        autoScrollRef.current.folderContainer = null;
        autoScrollRef.current.folderVx = 0;
        autoScrollRef.current.folderVy = 0;

        if (dragStateRef.current.targetFolderId !== undefined) {
          handleDragLeave();
        }

        // Calculate auto-scroll velocity and update reorder target
        const clipList = document.querySelector('[data-clip-list="true"]') as HTMLElement | null;
        if (clipList && clipsRef.current.length > 0) {
          const rect = clipList.getBoundingClientRect();
          const EDGE_THRESHOLD = 60;
          const MAX_SPEED = 16;

          let vy = 0;

          const isInsideHorizontal = e.clientX >= rect.left && e.clientX <= rect.right;
          const isInsideVertical = e.clientY >= rect.top && e.clientY <= rect.bottom;

          if (isInsideHorizontal && isInsideVertical) {
            // Top edge scroll zone
            if (e.clientY <= rect.top + EDGE_THRESHOLD) {
              const dist = Math.max(0, e.clientY - rect.top);
              const factor = (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD;
              vy = -Math.max(3, Math.round(MAX_SPEED * factor));
            }
            // Bottom edge scroll zone
            else if (e.clientY >= rect.bottom - EDGE_THRESHOLD) {
              const dist = Math.max(0, rect.bottom - e.clientY);
              const factor = (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD;
              vy = Math.max(3, Math.round(MAX_SPEED * factor));
            }
          }
          autoScrollRef.current.vy = vy;
          if (vy !== 0) {
            startAutoScrollLoop();
          }

          updateReorderTarget(e.clientX, e.clientY);
        } else {
          autoScrollRef.current.vy = 0;
          if (dragStateRef.current.reorderTargetClipId !== null) {
            setReorderTargetClipId(null);
            setReorderTargetPosition(null);
            setReorderTargetBlocked(false);
            dragStateRef.current.reorderTargetClipId = null;
            dragStateRef.current.reorderTargetPosition = null;
            dragStateRef.current.reorderTargetBlocked = false;
            document.body.style.cursor = 'grabbing';
          }
        }
        return;
      }

      // If we have a pending drag, check threshold
      if (state.pendingDrag) {
        const dx = e.clientX - state.pendingDrag.startX;
        const dy = e.clientY - state.pendingDrag.startY;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist > 5) {
          const clipId = state.pendingDrag.clipId;
          // Start actual drag
          setDraggingClipId(clipId);

          if (dragIndicatorRef.current) {
            const draggingClip = clipsRef.current.find((c) => c.id === clipId);
            const clipType = draggingClip?.clip_type || 'text';

            // Hide all sub-icons
            const icons = dragIndicatorRef.current.querySelectorAll('[data-drag-icon]');
            icons.forEach((el) => el.classList.add('hidden'));

            // Show matching sub-icon
            const matchingIcon = dragIndicatorRef.current.querySelector(
              `[data-drag-icon="${clipType}"]`
            );
            if (matchingIcon) {
              matchingIcon.classList.remove('hidden');
            } else {
              dragIndicatorRef.current
                .querySelector('[data-drag-icon="text"]')
                ?.classList.remove('hidden');
            }

            // Show indicator
            dragIndicatorRef.current.classList.remove('hidden');
            dragIndicatorRef.current.classList.add('flex');
          }

          updateDragIndicatorPosition(e.clientX, e.clientY);
          dragStateRef.current.isDragging = true;
          dragStateRef.current.clipId = state.pendingDrag.clipId;
          dragStateRef.current.pendingDrag = null;
        }
      }
    };

    const handleGlobalMouseUp = (_: MouseEvent) => {
      // Always clear pending drag on mouse up
      if (dragStateRef.current.pendingDrag) {
        dragStateRef.current.pendingDrag = null;
        // Click without drag — remove is-dragging class added by startDrag
        document.body.classList.remove('is-dragging');
        document.body.style.cursor = '';
      }

      if (dragStateRef.current.isDragging) {
        wasDraggingRef.current = true;
        setTimeout(() => {
          wasDraggingRef.current = false;
        }, 100);
        finishDragRef.current();
      }
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragStateRef.current.isDragging) {
        e.preventDefault();
        e.stopPropagation();
        wasDraggingRef.current = true;
        setTimeout(() => {
          wasDraggingRef.current = false;
        }, 100);
        finishDragRef.current(true);
      }
    };

    window.addEventListener('mousemove', handleGlobalMouseMove, { passive: true });
    window.addEventListener('mouseup', handleGlobalMouseUp);
    window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });

    return () => {
      stopAutoScroll();
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
      window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
    };
  }, []);

  const startDrag = (clipId: string, startX: number, startY: number) => {
    if (dropPendingRef.current) return;
    // Instead of starting immediately, set pending
    dragStateRef.current.pendingDrag = { clipId, startX, startY };
    dragStateRef.current.clipId = clipId;
    dragStateRef.current.sourceFolderId = selectedFolder;
    // We don't set state yet, avoiding re-render until threshold passed
    document.body.classList.add('is-dragging');
  };

  const finishDrag = async (isCancelled = false) => {
    if (autoScrollRef.current.rafId !== null) {
      cancelAnimationFrame(autoScrollRef.current.rafId);
      autoScrollRef.current.rafId = null;
    }
    autoScrollRef.current.vy = 0;
    autoScrollRef.current.folderVx = 0;
    autoScrollRef.current.folderVy = 0;
    autoScrollRef.current.folderContainer = null;

    const { clipId, targetFolderId, reorderTargetClipId, reorderTargetPosition } =
      dragStateRef.current;

    if (dragHoverTimerRef.current) {
      clearTimeout(dragHoverTimerRef.current);
      dragHoverTimerRef.current = null;
    }

    // Save reorder targets before clearing state (override reordering if dropping to a folder)
    const blockedDrop = targetFolderId === undefined && dragStateRef.current.reorderTargetBlocked;
    const reorderClipId = targetFolderId !== undefined ? null : reorderTargetClipId;
    const reorderPos = targetFolderId !== undefined ? null : reorderTargetPosition;

    // Clear all state immediately
    setDraggingClipId(null);
    setDragTargetFolderId(undefined);
    setReorderTargetClipId(null);
    setReorderTargetPosition(null);
    setReorderTargetBlocked(false);
    if (dragIndicatorRef.current) {
      dragIndicatorRef.current.classList.add('hidden');
      dragIndicatorRef.current.classList.remove('flex');
    }
    const sourceFolderId = dragStateRef.current.sourceFolderId;
    dragStateRef.current = {
      isDragging: false,
      clipId: null,
      targetFolderId: undefined,
      pendingDrag: null,
      reorderTargetClipId: null,
      reorderTargetPosition: null,
      reorderTargetBlocked: false,
      cachedRects: null,
      sourceFolderId: null,
    };
    document.body.classList.remove('is-dragging');
    document.body.style.cursor = '';

    if (isCancelled || blockedDrop) {
      return;
    }

    if (!clipId || (!reorderClipId && targetFolderId === undefined)) return;
    const destination = targetFolderId !== undefined ? targetFolderId : selectedFolderRef.current;
    const copy = targetFolderId !== undefined || sourceFolderId !== destination;
    dropPendingRef.current = true;
    clearDropNotice();
    try {
      const copiedToClipboard = await invoke<boolean>('drop_clip', {
        clipId,
        folderId: destination,
        copy,
        targetUuid: reorderClipId,
        position: reorderPos,
      });
      if (copy) triggerFolderFlash(destination);
      if (copiedToClipboard) {
        setDropNotice({ key: 'clipDrop.copied', error: false, id: Date.now() });
      } else if (copy) {
        const freshFolders = await loadFolders();
        const name = freshFolders.find((folder) => folder.id === destination)?.name;
        toast.success(
          destination
            ? name
              ? t('toasts.copiedToFolderNamed', { name })
              : t('toasts.copiedToFolder')
            : t('toasts.copiedToMainClipboard')
        );
      }
    } catch (error) {
      console.error('[finishDrag] Drop failed:', error);
      setDropNotice({
        key:
          error === 'drop_clipboard_copy_failed'
            ? 'clipDrop.copyFailed'
            : error === 'drop_rollback_failed'
              ? 'clipDrop.rollbackFailed'
              : isDuplicateClipError(error)
                ? 'toasts.duplicateMessage'
                : 'clipDrop.failed',
        error: true,
        id: Date.now(),
      });
    } finally {
      dropPendingRef.current = false;
      refreshCurrentFolder();
      void loadFolders();
      refreshTotalCount();
    }
  };

  const recalculateCachedRects = useCallback(() => {
    if (!dragStateRef.current.isDragging) return;
    const currentClipId = dragStateRef.current.clipId;
    const cards = document.querySelectorAll('[data-clip-id]');
    const rects: { id: string; rect: DOMRect; centerY: number }[] = [];
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i] as HTMLElement;
      const cardId = card.getAttribute('data-clip-id');
      if (cardId && cardId !== currentClipId) {
        const rect = card.getBoundingClientRect();
        rects.push({
          id: cardId,
          rect,
          centerY: rect.top + rect.height / 2,
        });
      }
    }
    dragStateRef.current.cachedRects = rects;
  }, []);

  useEffect(() => {
    if (dragStateRef.current.isDragging) {
      // Use requestAnimationFrame + small delay to ensure DOM has rendered the new clips
      const raf = requestAnimationFrame(() => {
        setTimeout(() => {
          recalculateCachedRects();
        }, 100);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [clips, recalculateCachedRects]);

  const handleDragHover = (folderId: string | null) => {
    setDragTargetFolderId(folderId);
    dragStateRef.current.targetFolderId = folderId;

    if (dragHoverTimerRef.current) {
      clearTimeout(dragHoverTimerRef.current);
      dragHoverTimerRef.current = null;
    }

    if (folderId !== undefined) {
      dragHoverTimerRef.current = setTimeout(() => {
        if (dragStateRef.current.targetFolderId === folderId) {
          handleSelectFolder(folderId);
        }
      }, 1200); // 1.2s hover to open folder
    }
  };

  // Latest-value refs: the window listeners and the menu callback register once.
  const finishDragRef = useRef(finishDrag);
  finishDragRef.current = finishDrag;
  const handleDragHoverRef = useRef(handleDragHover);
  handleDragHoverRef.current = handleDragHover;
  const handleDragLeave = () => {
    setDragTargetFolderId(undefined);
    dragStateRef.current.targetFolderId = undefined;

    if (dragHoverTimerRef.current) {
      clearTimeout(dragHoverTimerRef.current);
      dragHoverTimerRef.current = null;
    }
  };

  // Total History Count
  const [totalClipCount, setTotalClipCount] = useState(0);
  const [imageCount, setImageCount] = useState(0);
  const [textCount, setTextCount] = useState(0);
  const [codeCount, setCodeCount] = useState(0);
  const [fileCount, setFileCount] = useState(0);
  const [urlCount, setUrlCount] = useState(0);

  const refreshTotalCount = useCallback(async () => {
    if (isLockedRef.current) {
      setTotalClipCount(0);
      setImageCount(0);
      setTextCount(0);
      setCodeCount(0);
      setFileCount(0);
      setUrlCount(0);
      return;
    }
    try {
      const stats = await invoke<{
        total: number;
        images: number;
        text: number;
        code: number;
        files: number;
        urls: number;
      }>('get_clip_stats');
      setTotalClipCount(stats.total);
      setImageCount(stats.images);
      setTextCount(stats.text);
      setCodeCount(stats.code || 0);
      setFileCount(stats.files || 0);
      setUrlCount(stats.urls || 0);
    } catch (e) {
      console.error('Failed to get clip stats', e);
    }
  }, []);

  // Counts for the Full-mode type filter chips
  const typeFilterCounts = useMemo(() => {
    const perType: Record<Exclude<FullTypeFilter, 'all'>, number> = {
      text: textCount,
      code: codeCount || 0,
      image: imageCount,
      url: urlCount,
      file: fileCount,
    };
    return {
      ...perType,
      all: perType.text + perType.code + perType.image + perType.url + perType.file,
    };
  }, [textCount, codeCount, imageCount, fileCount, urlCount]);

  useEffect(() => {
    if (isLocked) {
      refreshTotalCount();
      return;
    }
    refreshTotalCount();
  }, [isLocked, refreshTotalCount]);

  const resetViewBeforeWindowShow = useCallback(() => {
    if (!settingsRef.current?.reset_view_on_paste) return;
    // The native window is still hidden. Remove focus as well as text so the
    // compact search cannot reopen its history menu or retain its focus ring.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dismissAllTooltips();
    contextMenuRef.current?.close();
    ++latestLoadRequestRef.current;
    setClips([]);
    setIsLoading(true);
    setSearchQuery('');
    setShowSearch(false);
    setSelectedFolder(null);
    setCompactTypeFilter('all');
    setFullTypeFilter('all');
    setAppFilter(null);
    // Search, filters and folder change which clips load next, so freezing the
    // current view's first item here would keep a mid-list clip focused after the
    // reset. Ask the next load to select its own first item instead.
    forceSelectFirstRef.current = true;
    setSelectedClipId(null);
    setSelectedClipIds(new Set());
    setIsEmojiMode(false);
    setClipListResetToken((prev) => prev + 1);
    window.dispatchEvent(new CustomEvent('cyberpaste-reset-view'));
  }, []);

  // Acknowledge only after the replacement data and React layout are ready.
  // The backend waits for this acknowledgement before calling window.show().
  useEffect(() => {
    const unlisten = listen<string>('prepare-window-show', (event) => {
      flushSync(() => {
        resetViewBeforeWindowShow();
        setWindowShowReady(null);
        setWindowShowRequest(event.payload);
        // Locked windows have no clipboard list to reload.
        if (isLockedRef.current) {
          setIsLoading(false);
          setWindowShowReady(event.payload);
        }
      });
    });
    return () => {
      unlisten.then((u) => u());
    };
  }, [resetViewBeforeWindowShow]);

  useEffect(() => {
    if (
      !windowShowReady ||
      windowShowReady !== windowShowRequest ||
      preparedWindowRequestRef.current === windowShowReady ||
      isLoading
    )
      return;
    let cancelled = false;
    let frame = requestAnimationFrame(() => {
      // Focus rings, disappearing menus and scroll transitions must also reach
      // their final state before the first visible frame. Leave looping UI
      // animations (such as status indicators) running.
      for (const animation of document.getAnimations()) {
        if (animation.effect?.getComputedTiming().endTime === Infinity) continue;
        try {
          animation.finish();
        } catch {
          // An idle animation has no resolved finish time.
        }
      }
      frame = requestAnimationFrame(() => {
        if (!cancelled) {
          preparedWindowRequestRef.current = windowShowReady;
          void getCurrentWindow().emit('window-show-prepared', windowShowReady);
        }
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [windowShowReady, windowShowRequest, isLoading]);

  useEffect(() => {
    const unlisten = listen<boolean>('window-visibility', (event) => {
      if (!event.payload) {
        setShowCloseWindowDialog(false);
        setShowUndoWarning(false);
      }
    });
    return () => {
      unlisten.then((u) => {
        if (typeof u === 'function') u();
      });
    };
  }, []);

  useEffect(() => {
    const unlistenClipboard = listen('clipboard-change', () => {
      if (isLockedRef.current) return;
      console.log('[App] Clipboard change detected, refreshing...');
      invoke('debug_clip_rich_status')
        .then((status) => console.log('[RichDebug]', JSON.stringify(status)))
        .catch((e) => console.error('[RichDebug] command failed (backend stale?)', String(e)));
      loadFolders();
      refreshCurrentFolder();
      refreshTotalCount();
    });

    return () => {
      unlistenClipboard.then((unlisten) => {
        if (typeof unlisten === 'function') unlisten();
      });
    };
  }, [refreshCurrentFolder, loadFolders, refreshTotalCount]);

  const getNearestClipIdAfterDelete = useCallback(
    (deletedIds: string[]): string | null => {
      const navClips =
        effectiveNavClipsRef.current.length > 0 ? effectiveNavClipsRef.current : clipsRef.current;
      if (navClips.length === 0) return null;

      const idsSet = new Set(deletedIds);
      const remaining = navClips.filter((c) => !idsSet.has(c.id));
      if (remaining.length === 0) return null;

      let refIndex = -1;
      if (deletedIds.length === 1) {
        refIndex = navClips.findIndex((c) => c.id === deletedIds[0]);
      } else if (selectedClipId && idsSet.has(selectedClipId)) {
        refIndex = navClips.findIndex((c) => c.id === selectedClipId);
      } else {
        const deletedIndices = navClips
          .map((c, i) => (idsSet.has(c.id) ? i : -1))
          .filter((i) => i >= 0);
        refIndex = deletedIndices.length > 0 ? Math.min(...deletedIndices) : 0;
      }

      if (refIndex < 0) refIndex = 0;
      const candidateIndex = Math.min(refIndex, remaining.length - 1);
      return remaining[candidateIndex]?.id ?? null;
    },
    [selectedClipId]
  );

  const executeDelete = useCallback(
    async (clipId: string) => {
      dismissAllTooltips();
      triggerDeleteFlash(clipId, 240);
      try {
        const nextSelectedClipId = getNearestClipIdAfterDelete([clipId]);

        const deletePromise = invoke('delete_clip', { id: clipId, hardDelete: false });
        const animPromise = new Promise((resolve) => setTimeout(resolve, 240));
        await Promise.all([deletePromise, animPromise]);

        setClips((prevClips) => prevClips.filter((c) => c.id !== clipId));
        setSelectedClipId(nextSelectedClipId);
        setSelectedClipIds(new Set());
        selectionAnchorIdRef.current = nextSelectedClipId;

        // Add to temporary Undo stack (max 50 recent actions)
        setDeletedStack((prev) => [...prev.slice(-49), { ids: [clipId] }]);

        // Refresh counts and sync clips with backend layout
        loadFolders();
        refreshTotalCount();
        refreshCurrentFolder();
      } catch (error) {
        cancelDeleteFlash(clipId);
        console.error('Failed to delete clip:', error);
        toast.error(t('notifications.clipDeleteFailed'));
      }
    },
    [getNearestClipIdAfterDelete, loadFolders, refreshCurrentFolder, refreshTotalCount, t]
  );

  const handleDelete = useCallback(
    async (clipId: string | null) => {
      if (!clipId) return;
      const target = clipsRef.current.find((c) => c.id === clipId);
      if (target?.is_pinned) {
        setPendingDeleteModal({
          isOpen: true,
          title: t('confirm.deletePinnedTitle'),
          message: t('confirm.deletePinnedMessage'),
          ids: [clipId],
        });
        return;
      }
      await executeDelete(clipId);
    },
    [executeDelete, t]
  );

  const handleToggleClipPin = useCallback(
    async (clipId: string | null) => {
      if (!clipId) return;
      const current = clipsRef.current.find((c) => c.id === clipId);
      if (
        isLiveMainListClip(clipId, clipsRef.current, selectedFolderRef.current) &&
        !current?.is_pinned
      ) {
        toast.info(t('toasts.cannotPinLatestClip'));
        return;
      }
      try {
        const newPinnedState = await invoke<boolean>('toggle_clip_pin', { uuid: clipId });
        setClips((prevClips) =>
          prevClips.map((c) => (c.id === clipId ? { ...c, is_pinned: newPinnedState } : c))
        );
        triggerPinFlash(clipId);
        toast.success(newPinnedState ? t('toasts.clipPinned') : t('toasts.clipUnpinned'));
        refreshCurrentFolder();
      } catch (error) {
        console.error('Failed to toggle clip pin:', error);
        toast.error(t('toasts.togglePinFailed'));
      }
    },
    [refreshCurrentFolder, t]
  );

  const handleMoveClipToEdge = useCallback(
    async (clipId: string, edge: 'top' | 'bottom') => {
      try {
        const clip = clipsRef.current.find((c) => c.id === clipId);
        const promoteToLive =
          edge === 'top' && selectedFolderRef.current === null && clip && !clip.is_pinned;

        if (promoteToLive) {
          await invoke('copy_clip', { clipId });
        } else {
          await invoke('move_clip_to_edge', { clipUuid: clipId, edge });
        }
        await loadClips(selectedFolderRef.current);
        await loadFolders();
        refreshTotalCount();
        setSelectedClipId(clipId);
        requestAnimationFrame(() => {
          document
            .querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(clipId)}"]`)
            ?.scrollIntoView({ block: 'nearest', behavior: 'smooth', inline: 'nearest' });
        });
        toast.success(edge === 'top' ? t('toasts.clipMovedToTop') : t('toasts.clipMovedToBottom'));
      } catch (error) {
        console.error('Failed to move clip:', error);
        toast.error(t('toasts.clipReorderFailed'));
      }
    },
    [loadClips, loadFolders, refreshTotalCount, t]
  );

  const handlePaste = useCallback(
    async (clipId: string, forcePaste = false) => {
      if (wasDraggingRef.current) {
        return;
      }
      try {
        await invoke('paste_clip', { id: clipId, forcePaste });
        // Force immediate refresh
        if (settingsRef.current?.reset_view_on_paste) {
          setSearchQuery('');
          setShowSearch(false);
          setCompactTypeFilter('all');
          setFullTypeFilter('all');
          setAppFilter(null);
          handleSelectFolder(null);
          window.dispatchEvent(new CustomEvent('cyberpaste-reset-view'));
        } else {
          refreshCurrentFolder();
        }
        refreshTotalCount();
      } catch (error) {
        console.error('Failed to paste clip:', error);
      }
    },
    [handleSelectFolder, refreshCurrentFolder, refreshTotalCount]
  );

  const handleCopy = useCallback(
    async (clipId: string) => {
      try {
        await invoke('copy_clip', { clipId });
        refreshCurrentFolder();
        refreshTotalCount();
        toast.success(t('common.copied'));
      } catch (error) {
        console.error('Failed to copy clip:', error);
        toast.error(t('notifications.copyFailed'));
      }
    },
    [refreshCurrentFolder, refreshTotalCount, t]
  );

  // Ctrl + wheel adjusts the Full-mode grid zoom (0.6x – 1.75x), persisted in settings
  const GRID_SCALE_MIN = 0.6;
  const GRID_SCALE_MAX = 1.75;
  const GRID_SCALE_STEP = 0.1;

  const {
    feedback: viewScaleFeedback,
    show: showViewScaleFeedback,
    clear: clearViewScaleFeedback,
  } = useViewScaleFeedback();

  useEffect(() => {
    clearViewScaleFeedback();
  }, [settings?.view_mode, clearViewScaleFeedback]);

  const persistViewScale = useCallback(
    (field: 'full_grid_scale' | 'compact_row_height', value: number) => {
      const current = settingsRef.current;
      if (!current || current[field] === value) return;
      pendingViewScaleRef.current = { ...pendingViewScaleRef.current, [field]: value };
      const next = { ...current, ...pendingViewScaleRef.current };
      settingsRef.current = next;
      setSettings(next);
      const sequence = ++viewScaleSaveSequenceRef.current;
      // Serialize writes and collapse superseded steps during continuous wheel/key input.
      viewScaleSaveChainRef.current = viewScaleSaveChainRef.current.then(async () => {
        if (sequence !== viewScaleSaveSequenceRef.current || !settingsRef.current) return;
        try {
          await invoke('save_settings', {
            settings: { ...settingsRef.current, ...pendingViewScaleRef.current },
          });
          if (sequence === viewScaleSaveSequenceRef.current) pendingViewScaleRef.current = {};
        } catch (error) {
          console.error('Failed to save view scale:', error);
        }
      });
    },
    []
  );

  const handleGridScaleChange = useCallback(
    (scale: number) => {
      const next = Math.min(GRID_SCALE_MAX, Math.max(GRID_SCALE_MIN, Number(scale.toFixed(2))));
      if (!settingsRef.current) return;
      persistViewScale('full_grid_scale', next);
      showViewScaleFeedback({ mode: 'full', value: next });
    },
    [persistViewScale, showViewScaleFeedback]
  );

  useEffect(() => {
    const handleZoomWheel = (e: WheelEvent) => {
      if ((!e.ctrlKey && !e.metaKey) || e.deltaY === 0) return;
      if (settingsRef.current?.view_mode !== 'full') return;
      const target = e.target as HTMLElement;
      if (!target.closest('[data-clip-list="true"]')) return;
      e.preventDefault();
      const current = settingsRef.current?.full_grid_scale ?? 1;
      const direction = e.deltaY < 0 ? 1 : -1;
      handleGridScaleChange(current + direction * GRID_SCALE_STEP);
    };
    document.addEventListener('wheel', handleZoomWheel, { passive: false });
    return () => document.removeEventListener('wheel', handleZoomWheel);
  }, [handleGridScaleChange]);

  // Ctrl + wheel en área de clips del modo Compact: cambia densidad (34/40/48px)
  useEffect(() => {
    const ROW_HEIGHTS = [34, 40, 48];
    let lastZoomAt = 0;
    const handleCompactZoom = (e: WheelEvent) => {
      if ((!e.ctrlKey && !e.metaKey) || e.deltaY === 0) return;
      if (settingsRef.current?.view_mode !== 'compact') return;
      const target = e.target as HTMLElement;
      // Solo si estamos sobre el área de clips (cualquier elemento dentro del div de la lista)
      if (!target.closest('[data-clip-list="true"]')) return;
      e.preventDefault();

      const now = Date.now();
      if (now - lastZoomAt < 160) return; // throttle continuous wheel/trackpad ticks

      const rawCurrent = settingsRef.current?.compact_row_height ?? 40;
      const current = rawCurrent === 44 ? 40 : rawCurrent;
      let idx = ROW_HEIGHTS.indexOf(current);
      if (idx === -1) idx = 1;
      const direction = e.deltaY < 0 ? 1 : -1;
      const nextIdx = Math.min(ROW_HEIGHTS.length - 1, Math.max(0, idx + direction));
      const next = ROW_HEIGHTS[nextIdx];
      if (!settingsRef.current) return;
      lastZoomAt = now;
      persistViewScale('compact_row_height', next);
      showViewScaleFeedback({ mode: 'compact', value: next });
    };
    document.addEventListener('wheel', handleCompactZoom, { passive: false });
    return () => document.removeEventListener('wheel', handleCompactZoom);
  }, [persistViewScale, showViewScaleFeedback]);

  const effectiveNavClips = useMemo(() => {
    if (settings?.view_mode !== 'compact') return clips;
    let res =
      compactTypeFilter === 'all'
        ? clips
        : clips.filter((c) => matchesTypeFilter(c.clip_type, compactTypeFilter));
    if (appFilter) {
      if (appFilter === '__unknown__' || appFilter.toLowerCase() === 'unknown') {
        res = res.filter((c) => !c.source_app || !c.source_app.trim());
      } else {
        const q = appFilter.toLowerCase();
        res = res.filter((c) => c.source_app?.toLowerCase() === q);
      }
    }
    return res;
  }, [clips, settings?.view_mode, compactTypeFilter, appFilter]);
  effectiveNavClipsRef.current = effectiveNavClips;

  const updateNavSelection = useCallback(
    (targetIndex: number, isShift?: boolean) => {
      if (targetIndex < 0 || targetIndex >= effectiveNavClips.length) return;
      const targetClip = effectiveNavClips[targetIndex];
      if (!targetClip) return;

      if (isShift) {
        // When extending range, preserve anchor only if multi-selection is actively in progress.
        // If starting a fresh selection (size === 0), anchor MUST be the current clip (or index 0).
        let anchorId: string | null = null;
        if (selectedClipIdsRef.current.size > 0 && selectionAnchorIdRef.current) {
          anchorId = selectionAnchorIdRef.current;
        } else {
          anchorId = selectedClipId || effectiveNavClips[0]?.id;
          selectionAnchorIdRef.current = anchorId;
        }

        let anchorIdx = anchorId ? effectiveNavClips.findIndex((c) => c.id === anchorId) : -1;
        if (anchorIdx < 0) {
          anchorIdx = selectedClipId
            ? effectiveNavClips.findIndex((c) => c.id === selectedClipId)
            : 0;
          if (anchorIdx < 0) anchorIdx = 0;
          selectionAnchorIdRef.current = effectiveNavClips[anchorIdx]?.id || targetClip.id;
        }
        const [start, end] =
          anchorIdx <= targetIndex ? [anchorIdx, targetIndex] : [targetIndex, anchorIdx];
        const rangeIds = new Set(effectiveNavClips.slice(start, end + 1).map((c) => c.id));
        setSelectedClipIds(rangeIds);
        setSelectedClipId(targetClip.id);
      } else {
        selectionAnchorIdRef.current = targetClip.id;
        if (selectedClipIdsRef.current.size > 0) {
          setSelectedClipIds(new Set());
        }
        setSelectedClipId(targetClip.id);
      }
    },
    [effectiveNavClips, selectedClipId]
  );

  const handleNavigatePrev = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;

      const currentIndex = selectedClipId
        ? effectiveNavClips.findIndex((c) => c.id === selectedClipId)
        : 0;
      const validIndex = currentIndex >= 0 ? currentIndex : 0;

      if (validIndex === 0) {
        if (!opts?.shiftKey) {
          const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
          if (searchInput && (showSearch || searchInput.offsetParent !== null)) {
            setSelectedClipId(null);
            selectionAnchorIdRef.current = null;
            searchInput.focus();
            searchInput.select();
            return;
          }
        }
        updateNavSelection(0, opts?.shiftKey);
        return;
      }

      if (settings?.view_mode === 'full') {
        const cols = gridColumns || 1;
        if (validIndex >= cols) {
          updateNavSelection(validIndex - cols, opts?.shiftKey);
        } else if (!opts?.shiftKey) {
          const searchInput = document.getElementById('search-input') as HTMLInputElement | null;
          if (searchInput && (showSearch || searchInput.offsetParent !== null)) {
            setSelectedClipId(null);
            selectionAnchorIdRef.current = null;
            searchInput.focus();
            searchInput.select();
            return;
          }
        } else {
          updateNavSelection(0, opts?.shiftKey);
        }
      } else if (validIndex > 0) {
        updateNavSelection(validIndex - 1, opts?.shiftKey);
      }
    },
    [
      effectiveNavClips,
      selectedClipId,
      settings?.view_mode,
      gridColumns,
      showSearch,
      updateNavSelection,
    ]
  );

  const handleNavigateNext = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;

      const currentIndex = selectedClipId
        ? effectiveNavClips.findIndex((c) => c.id === selectedClipId)
        : 0;
      const validIndex = currentIndex >= 0 ? currentIndex : 0;

      if (hasMore && validIndex >= effectiveNavClips.length - 15) {
        loadMoreRef.current();
      }

      if (settings?.view_mode === 'full') {
        const cols = gridColumns || 1;
        if (validIndex + cols < effectiveNavClips.length) {
          updateNavSelection(validIndex + cols, opts?.shiftKey);
        } else {
          // If not in the last row yet, step to the last available clip in the last row
          const lastRowStartIndex = Math.floor((effectiveNavClips.length - 1) / cols) * cols;
          const currentRowStartIndex = Math.floor(validIndex / cols) * cols;
          if (currentRowStartIndex < lastRowStartIndex) {
            updateNavSelection(effectiveNavClips.length - 1, opts?.shiftKey);
          }
        }
      } else if (validIndex < effectiveNavClips.length - 1) {
        updateNavSelection(validIndex + 1, opts?.shiftKey);
      }
    },
    [
      effectiveNavClips,
      selectedClipId,
      settings?.view_mode,
      gridColumns,
      hasMore,
      updateNavSelection,
    ]
  );

  const handleNavigateFirst = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;
      updateNavSelection(0, opts?.shiftKey);
    },
    [effectiveNavClips, updateNavSelection]
  );

  const handleNavigateLast = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;
      updateNavSelection(effectiveNavClips.length - 1, opts?.shiftKey);
    },
    [effectiveNavClips, updateNavSelection]
  );

  const handleNavigatePageUp = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;
      if (!selectedClipId) {
        updateNavSelection(0, opts?.shiftKey);
        return;
      }
      const currentIndex = effectiveNavClips.findIndex((c) => c.id === selectedClipId);
      if (currentIndex <= 0) {
        updateNavSelection(0, opts?.shiftKey);
        return;
      }
      const cols = settings?.view_mode === 'full' ? gridColumns || 1 : 1;
      const pageSize = settings?.view_mode === 'full' ? Math.max(cols * 2, 6) : 8;
      const targetIndex = Math.max(0, currentIndex - pageSize);
      updateNavSelection(targetIndex, opts?.shiftKey);
    },
    [effectiveNavClips, selectedClipId, settings?.view_mode, gridColumns, updateNavSelection]
  );

  const handleNavigatePageDown = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;
      const cols = settings?.view_mode === 'full' ? gridColumns || 1 : 1;
      const pageSize = settings?.view_mode === 'full' ? Math.max(cols * 2, 6) : 8;
      if (!selectedClipId) {
        const targetIndex = Math.min(effectiveNavClips.length - 1, pageSize);
        updateNavSelection(targetIndex, opts?.shiftKey);
        return;
      }
      const currentIndex = effectiveNavClips.findIndex((c) => c.id === selectedClipId);
      if (currentIndex >= effectiveNavClips.length - 1) {
        updateNavSelection(effectiveNavClips.length - 1, opts?.shiftKey);
        return;
      }
      const targetIndex = Math.min(effectiveNavClips.length - 1, currentIndex + pageSize);
      if (hasMore && targetIndex >= effectiveNavClips.length - 15) {
        loadMoreRef.current();
      }
      updateNavSelection(targetIndex, opts?.shiftKey);
    },
    [
      effectiveNavClips,
      selectedClipId,
      settings?.view_mode,
      gridColumns,
      hasMore,
      updateNavSelection,
    ]
  );

  // Folder navigation handlers (Left/Right arrows in compact mode)
  const handleFolderPrev = useCallback(() => {
    // Build ordered list: [null (clipboard), ...folder ids]
    const folderIds: (string | null)[] = [null, ...folders.map((f) => f.id)];
    const currentIdx = folderIds.indexOf(selectedFolder);
    if (currentIdx <= 0) {
      // Wrap to last folder
      handleSelectFolder(folderIds[folderIds.length - 1]);
    } else {
      handleSelectFolder(folderIds[currentIdx - 1]);
    }
  }, [folders, selectedFolder, handleSelectFolder]);

  const handleFolderNext = useCallback(() => {
    const folderIds: (string | null)[] = [null, ...folders.map((f) => f.id)];
    const currentIdx = folderIds.indexOf(selectedFolder);
    if (currentIdx >= folderIds.length - 1) {
      // Wrap to clipboard
      handleSelectFolder(folderIds[0]);
    } else {
      handleSelectFolder(folderIds[currentIdx + 1]);
    }
  }, [folders, selectedFolder, handleSelectFolder]);

  const handlePasteSelected = useCallback(() => {
    const targetId =
      selectedClipId && clips.some((c) => c.id === selectedClipId) ? selectedClipId : clips[0]?.id;
    if (targetId) {
      handlePaste(targetId);
    }
  }, [selectedClipId, clips, handlePaste]);

  const handleCopySelected = useCallback(() => {
    const targetId =
      selectedClipId && clips.some((c) => c.id === selectedClipId) ? selectedClipId : clips[0]?.id;
    if (targetId) {
      handleCopy(targetId);
    }
  }, [selectedClipId, clips, handleCopy]);

  // Toggle single-clip membership in the bulk selection (Ctrl+Click)
  const handleClipToggleSelect = useCallback((id: string) => {
    setSelectedClipId(id);
    setSelectedClipIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Range selection up to `id` using the current `clips` ordering (Shift+Click)
  const handleClipRangeSelect = useCallback(
    (id: string) => {
      const idx = effectiveNavClips.findIndex((c) => c.id === id);
      if (idx < 0) return;
      let anchorId = selectionAnchorIdRef.current || selectedClipId;
      let anchorIdx = anchorId ? effectiveNavClips.findIndex((c) => c.id === anchorId) : -1;
      if (anchorIdx < 0) {
        anchorIdx = selectedClipId
          ? effectiveNavClips.findIndex((c) => c.id === selectedClipId)
          : 0;
        if (anchorIdx < 0) anchorIdx = 0;
        selectionAnchorIdRef.current = effectiveNavClips[anchorIdx]?.id || id;
      }
      const [start, end] = anchorIdx <= idx ? [anchorIdx, idx] : [idx, anchorIdx];
      setSelectedClipIds(new Set(effectiveNavClips.slice(start, end + 1).map((c) => c.id)));
      setSelectedClipId(id);
    },
    [effectiveNavClips, selectedClipId]
  );

  const executeBulkDelete = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      dismissAllTooltips();
      triggerDeleteFlash(ids, 240);
      try {
        const nextSelectedClipId = getNearestClipIdAfterDelete(ids);

        const deletePromise = invoke('delete_clips', { ids });
        const animPromise = new Promise((resolve) => setTimeout(resolve, 240));
        await Promise.all([deletePromise, animPromise]);

        const idsSet = new Set(ids);
        setClips((prev) => prev.filter((c) => !idsSet.has(c.id)));
        setSelectedClipId(nextSelectedClipId);
        setSelectedClipIds(new Set());
        selectionAnchorIdRef.current = nextSelectedClipId;

        // Add to temporary Undo stack
        setDeletedStack((prev) => [...prev.slice(-49), { ids }]);

        loadFolders();
        refreshTotalCount();
        refreshCurrentFolder();
      } catch (e) {
        cancelDeleteFlash(ids);
        console.error('Bulk delete failed:', e);
        toast.error(t('notifications.clipDeleteFailed'));
      }
    },
    [getNearestClipIdAfterDelete, loadFolders, refreshCurrentFolder, refreshTotalCount, t]
  );

  const handleBulkDelete = useCallback(async () => {
    const ids = Array.from(selectedClipIdsRef.current);
    if (ids.length === 0) return;

    const selectedClips = clipsRef.current.filter((c) => selectedClipIdsRef.current.has(c.id));
    const hasPinned = selectedClips.some((c) => c.is_pinned);

    if (hasPinned) {
      setPendingDeleteModal({
        isOpen: true,
        title:
          ids.length === 1 ? t('confirm.deletePinnedTitle') : t('confirm.deletePinnedBulkTitle'),
        message:
          ids.length === 1
            ? t('confirm.deletePinnedMessage')
            : t('confirm.deletePinnedBulkMessage'),
        ids,
      });
      return;
    }
    await executeBulkDelete(ids);
  }, [executeBulkDelete, t]);

  const handleConfirmPendingDelete = useCallback(async () => {
    const ids = pendingDeleteModal.ids;
    setPendingDeleteModal((prev) => ({ ...prev, isOpen: false }));
    if (ids.length === 1) {
      await executeDelete(ids[0]);
    } else if (ids.length > 1) {
      await executeBulkDelete(ids);
    }
  }, [pendingDeleteModal.ids, executeDelete, executeBulkDelete]);

  const handleUndoDelete = useCallback(async () => {
    if (deletedStack.length === 0) return;
    const lastAction = deletedStack[deletedStack.length - 1];
    setDeletedStack((prev) => prev.slice(0, -1));
    try {
      if (lastAction.ids.length === 1) {
        await invoke('restore_clip', { id: lastAction.ids[0] });
      } else {
        await invoke('restore_clips', { ids: lastAction.ids });
      }
      refreshCurrentFolder();
      loadFolders();
      refreshTotalCount();
      toast.success(
        lastAction.ids.length === 1
          ? t('notifications.clipRestored')
          : t('notifications.clipsRestored', { count: lastAction.ids.length })
      );
    } catch (err) {
      console.error('Failed to restore clip(s):', err);
      toast.error(t('notifications.restoreFailed'));
    }
  }, [deletedStack, refreshCurrentFolder, loadFolders, refreshTotalCount, t]);

  const handleBulkMove = useCallback(
    async (folderId: string | null) => {
      const ids = Array.from(selectedClipIds);
      if (ids.length === 0) return;
      try {
        const copied = await invoke<number>('copy_clips_to_folder', { ids, folderId });
        triggerFolderFlash(folderId);
        refreshCurrentFolder();
        // Read the list this call returned: this handler is a callback that
        // does not depend on `folders`, so the state it could see would be the
        // one from the render that created it.
        const freshFolders = await loadFolders();
        refreshTotalCount();
        setSelectedClipIds(new Set());
        const folderName = folderId ? freshFolders.find((f) => f.id === folderId)?.name : null;
        toast.success(
          folderId
            ? folderName
              ? t('toasts.clipsCopiedToFolderNamed', { count: copied, name: folderName })
              : t('toasts.clipsCopiedToFolder', { count: copied })
            : t('toasts.clipsCopiedToMain', { count: copied })
        );
      } catch (e) {
        console.error('Bulk copy failed:', e);
        const errMsg = typeof e === 'string' ? e : t('toasts.clipCopyFailed');
        if (isDuplicateClipError(e)) {
          toast.duplicate(t('toasts.duplicateMessage'));
        } else {
          toast.error(errMsg);
        }
      }
    },
    [selectedClipIds, refreshCurrentFolder, loadFolders, refreshTotalCount, t]
  );

  const handleClipClick = useCallback(
    (id: string, event: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>) => {
      if (event.ctrlKey || event.metaKey) {
        handleClipToggleSelect(id);
      } else if (event.shiftKey) {
        handleClipRangeSelect(id);
      } else {
        selectionAnchorIdRef.current = id;
        setSelectedClipIds(new Set());
        setSelectedClipId(id);
      }
    },
    [handleClipToggleSelect, handleClipRangeSelect]
  );

  const handleClearBulkSelection = useCallback(() => {
    setSelectedClipIds(new Set());
    selectionAnchorIdRef.current = null;
  }, []);

  // Ctrl+A — select every clip currently rendered (Full grid) or filtered list (Compact)
  const handleSelectAllClips = useCallback(() => {
    setSelectedClipIds(new Set(clipsRef.current.map((c) => c.id)));
    toast.info(t('bulk.selectedAll', { count: clipsRef.current.length }));
  }, [t]);

  const handleToggleClipSelect = useCallback((id: string, multi: boolean) => {
    setSelectedClipId(id);
    setSelectedClipIds((prev) => {
      const next = new Set(multi ? prev : []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleBulkCopy = useCallback(async () => {
    const ids = Array.from(selectedClipIds);
    if (ids.length === 0) return;
    // Copiar todos los clips seleccionados concatenados
    const texts: string[] = [];
    for (const id of ids) {
      const clip = clipsRef.current.find((c) => c.id === id);
      if (clip && clip.clip_type !== 'image' && clip.clip_type !== 'file') {
        texts.push(clip.content);
      }
    }
    if (texts.length === 0) {
      toast.info(t('contextMenu.noPlainText'));
      return;
    }
    try {
      await invoke('write_clipboard_text', { text: texts.join('\n\n') });
      toast.success(t('common.copied'));
      handleClearBulkSelection();
    } catch (err) {
      toast.error(t('notifications.copyFailed'));
    }
  }, [selectedClipIds, t, handleClearBulkSelection]);

  // Ctrl+1 a Ctrl+9 → pegar clip #N usando clipNumbering actual
  const handlePasteByIndex = useCallback(
    (n: number) => {
      const filtered = clipsRef.current;
      if (filtered.length === 0) return;
      // Positional: Ctrl+1 = index 0 (clip #1)
      // Countdown: mostrar #N donde N = totalCount - index, entonces Ctrl+1 corresponde al último visualmente.
      //    Para countdown Ctrl+1 debe pegar el clip con número #1, que es el último en la lista (index length-1).
      const targetIndex = settings?.clip_numbering === 'countdown' ? filtered.length - n : n - 1;
      if (targetIndex < 0 || targetIndex >= filtered.length) return;
      const clip = filtered[targetIndex];
      if (clip) handlePaste(clip.id);
    },
    [settings?.clip_numbering, handlePaste]
  );

  // Left/Right move between cards (stops at boundaries, no wrap-around)
  const handleCardPrev = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;
      const currentIndex = selectedClipId
        ? effectiveNavClips.findIndex((c) => c.id === selectedClipId)
        : 0;
      const validIndex = currentIndex >= 0 ? currentIndex : 0;
      if (validIndex > 0) {
        updateNavSelection(validIndex - 1, opts?.shiftKey);
      } else {
        updateNavSelection(0, opts?.shiftKey);
      }
    },
    [effectiveNavClips, selectedClipId, updateNavSelection]
  );

  const handleCardNext = useCallback(
    (opts?: NavEventOptions) => {
      if (effectiveNavClips.length === 0) return;
      const currentIndex = selectedClipId
        ? effectiveNavClips.findIndex((c) => c.id === selectedClipId)
        : 0;
      const validIndex = currentIndex >= 0 ? currentIndex : 0;
      if (validIndex >= effectiveNavClips.length - 15) {
        loadMoreRef.current();
      }
      if (validIndex < effectiveNavClips.length - 1) {
        updateNavSelection(validIndex + 1, opts?.shiftKey);
      }
    },
    [effectiveNavClips, selectedClipId, updateNavSelection]
  );

  // Ctrl+Enter — copy the selected clip as plain text, without pasting
  const handleCopyPlainTextSelected = useCallback(async () => {
    const targetId =
      selectedClipId && clipsRef.current.some((c) => c.id === selectedClipId)
        ? selectedClipId
        : clipsRef.current[0]?.id;
    if (!targetId) return;
    const clip = clipsRef.current.find((c) => c.id === targetId);
    if (!clip || clip.clip_type === 'image' || clip.clip_type === 'file') {
      toast.info(t('contextMenu.noPlainText'));
      return;
    }
    try {
      await invoke('copy_clip_text', { clipId: targetId });
      toast.success(t('common.copied'));
    } catch (err) {
      console.error('Failed to copy plain text:', err);
      toast.error(t('notifications.copyFailed'));
    }
  }, [selectedClipId, t]);

  // Full-mode card OCR shortcut: runs OCR on demand and shows the result inline
  const handleOcrRequest = useCallback(
    async (clipId: string) => {
      const toastId = toast.loading(t('viewer.extractingText'));
      try {
        const text = await invoke<string>('run_ocr_for_clip', { clipId });
        toast.dismiss(toastId);
        if (text && text.trim()) {
          setOcrModal({ isOpen: true, content: text, clipId });
        } else {
          toast.info(t('viewer.noTextDetected'));
        }
      } catch (err) {
        toast.dismiss(toastId);
        toast.error(t('toasts.ocrError', { error: String(err) }));
      }
    },
    [t]
  );

  const handleToggleEmojiMode = useCallback(() => {
    setIsEmojiMode((prev) => {
      const next = !prev;
      if (next && settingsRef.current?.view_mode === 'full') {
        setShowSearch(true);
      }
      return next;
    });
  }, []);

  const handlePasteEmoji = useCallback(
    async (emoji: string) => {
      saveRecentEmoji(emoji);
      try {
        await invoke('paste_text', { text: emoji });
        if (settingsRef.current?.pinned) {
          toast.success(t('emoji.copied'), { duration: 1800 });
        }
        if (settingsRef.current?.reset_view_on_paste && !settingsRef.current?.pinned) {
          setIsEmojiMode(false);
          setSearchQuery('');
        }
      } catch (err) {
        console.error('Failed to paste emoji:', err);
        toast.error(t('notifications.copyFailed'));
      }
    },
    [t]
  );

  const handleCreateFolder = async (name: string, icon?: string, color?: string) => {
    try {
      await invoke('create_folder', { name, icon, color });
      await loadFolders();
    } catch (error) {
      console.error('Failed to create folder:', error);
      throw error;
    }
  };

  const loadMore = useCallback(() => {
    if (hasMore && !isLoading) {
      loadClips(selectedFolder, true, searchQuery, 9999, fullTypeFilter);
    }
  }, [hasMore, isLoading, selectedFolder, loadClips, searchQuery, fullTypeFilter]);
  loadMoreRef.current = loadMore;

  const handleToggleCardFormat = useCallback(() => {
    setSettings((prev) => {
      if (!prev) return prev;
      const nextFormat: 'square' | 'panoramic' =
        prev.full_card_format === 'panoramic' ? 'square' : 'panoramic';
      const newSettings = { ...prev, full_card_format: nextFormat };
      invoke('save_settings', { settings: newSettings }).catch(console.error);
      return newSettings;
    });
  }, []);

  // Toggle the HUD strip (persisted so it survives restarts)
  // Removed: HUD toggle is now controlled only from the Settings panel.

  const updateDetailPanelOpen = useCallback((open: boolean) => {
    setDetailPanelOpen(open);
    const current = settingsRef.current;
    if (!current || current.full_detail_panel_open === open) return;
    const newSettings = { ...current, full_detail_panel_open: open };
    settingsRef.current = newSettings;
    setSettings(newSettings);
    invoke('save_settings', { settings: newSettings }).catch(console.error);
  }, []);

  const handleToggleDetailPanel = useCallback(() => {
    updateDetailPanelOpen(!detailPanelOpen);
  }, [detailPanelOpen, updateDetailPanelOpen]);

  const handleDetailTextZoomChange = useCallback((zoom: number) => {
    const current = settingsRef.current;
    if (!current || current.full_detail_preview_text_zoom === zoom) return;
    const newSettings = { ...current, full_detail_preview_text_zoom: zoom };
    settingsRef.current = newSettings;
    setSettings(newSettings);
    invoke('save_settings', { settings: newSettings }).catch(console.error);
  }, []);

  const handleMoveClip = async (clipId: string, folderId: string | null) => {
    try {
      await invoke('copy_to_folder', { clipId, folderId });
      triggerFolderFlash(folderId);

      // Refresh current view from DB to ensure consistency
      refreshCurrentFolder();
      const freshFolders = await loadFolders();
      refreshTotalCount();

      const folderName = folderId ? freshFolders.find((f) => f.id === folderId)?.name : null;
      toast.success(
        folderId
          ? folderName
            ? t('toasts.copiedToFolderNamed', { name: folderName })
            : t('toasts.copiedToFolder')
          : t('toasts.copiedToMainClipboard')
      );
    } catch (error) {
      console.error('Failed to copy clip:', error);
      const errMsg = typeof error === 'string' ? error : t('toasts.clipCopyFailed');
      if (isDuplicateClipError(error)) {
        toast.duplicate(t('toasts.duplicateMessage'));
      } else {
        toast.error(errMsg);
      }
    }
  };

  const handleReorderFolder = async (
    folderId: string,
    targetId: string,
    position: 'before' | 'after'
  ) => {
    try {
      await invoke('reorder_folder', { folderId, targetId, position });
      loadFolders();
    } catch (error) {
      console.error('Failed to reorder folder:', error);
      toast.error(t('toasts.folderReorderFailed'));
    }
  };

  // Context menu lives in an isolated host so opening it doesn't re-render App/Compact list
  const contextMenuRef = useRef<ContextMenuHostHandle>(null);

  // New Folder Modal Rename Mode
  const [folderModalMode, setFolderModalMode] = useState<'create' | 'rename'>('create');
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);

  // AI Result State
  const [aiResult, setAiResult] = useState({
    isOpen: false,
    title: '',
    content: '',
  });
  const [editClip, setEditClip] = useState<{
    isOpen: boolean;
    clipId: string;
    content: string;
    clipType: string;
    metadata: string | null;
  }>({
    isOpen: false,
    clipId: '',
    content: '',
    clipType: 'text',
    metadata: null,
  });
  const [moveToFolderClipId, setMoveToFolderClipId] = useState<string | null>(null);

  const toggleViewMode = useCallback(async () => {
    if (isTogglingRef.current) return;
    isTogglingRef.current = true;

    // The dim backdrop covers the whole sequence: it fades in over the
    // current view, stays up while the window morphs and the React tree
    // swaps behind it, then fades out. No spinner: while the rect animates
    // every ~8ms the webview surface re-rasterizes, so a centered spinner
    // visibly jumps around, and the brief flash after settling read as a
    // glitch.
    setViewModeFading(true);
    await new Promise<void>((r) => setTimeout(r, 90));

    const finishTransition = () => {
      setViewModeOverlayLeaving(true);
      setTimeout(() => {
        setViewModeFading(false);
        setViewModeOverlayLeaving(false);
      }, 160);
    };

    try {
      const newMode = await invoke<string>('toggle_view_mode');
      // Synchronously switch view_mode in React state so the new component
      // tree mounts cleanly while the backdrop is still up
      setSettings((prev) => (prev ? { ...prev, view_mode: newMode as 'full' | 'compact' } : prev));
      // Wait two frames for React to paint the new view in memory
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      await new Promise<void>((r) => setTimeout(r, 50));
      finishTransition();
    } catch (e) {
      console.error('Failed to toggle view mode:', e);
      finishTransition();
    } finally {
      setTimeout(() => {
        isTogglingRef.current = false;
      }, 800);
    }
  }, []);

  const handleResetSize = useCallback(async () => {
    if (!settings) return;
    isTogglingRef.current = true;
    try {
      await invoke('reset_window_size');

      if (settings.view_mode !== 'full') {
        // Full mode size is derived from the monitor work area by the backend
        // command; only compact resets to fixed defaults.
        const updatedSettings = {
          ...settings,
          window_width: LAYOUT.COMPACT_WIDTH,
          window_height: LAYOUT.COMPACT_HEIGHT,
        };
        setSettings(updatedSettings);
      }
    } catch (e) {
      console.error('Failed to reset size:', e);
    } finally {
      setTimeout(() => {
        isTogglingRef.current = false;
      }, 2500);
    }
  }, [settings]);

  // Latest-value ref: the mount subscription registers once.
  const mountActionsRef = useRef({ handleResetSize, openSettings });
  mountActionsRef.current = { handleResetSize, openSettings };

  const handleOpenPreview = useCallback((id: string) => {
    const found = clipsRef.current.find((c) => c.id === id);
    setPreviewClip(found || null);
    if (!found || found.content) return;

    invoke<AppClipboardItem>('get_clip', { clipId: id })
      .then((fullClip) => {
        setPreviewClip((current) => (current?.id === id ? { ...current, ...fullClip } : current));
      })
      .catch((error) => console.warn('Full clip preview unavailable:', error));
  }, []);

  const handleClosePreview = useCallback(() => setPreviewClip(null), []);

  const handleEditFromPreview = useCallback((clipId: string) => {
    invoke<AppClipboardItem>('get_clip', { clipId })
      .then((fullClip) => {
        setEditClip({
          isOpen: true,
          clipId: (fullClip as any).id || (fullClip as any).uuid,
          content: (fullClip as any).content,
          clipType: (fullClip as any).clip_type,
          metadata: (fullClip as any).metadata ?? null,
        });
      })
      .catch((err) => {
        console.error('Failed to fetch clip content:', err);
      });
  }, []);

  // Shift+Enter opens the full preview for the currently selected card
  const handlePreviewSelected = useCallback(() => {
    const targetId =
      selectedClipId && clipsRef.current.some((c) => c.id === selectedClipId)
        ? selectedClipId
        : clipsRef.current[0]?.id;
    if (targetId) handleOpenPreview(targetId);
  }, [selectedClipId, handleOpenPreview]);

  const handleAiAction = useCallback(
    async (clipId: string, action: string, title: string) => {
      try {
        const toastId = toast.loading(t('ai.processing'));
        const result = await invoke<string>('ai_process_clip', { clipId, action });
        toast.dismiss(toastId);
        setAiResult({
          isOpen: true,
          title,
          content: result,
        });
      } catch (error) {
        toast.dismiss();
        console.error('AI Processing Failed:', error);
        const errorMessage = String(error);
        const detail = /AI API Key is missing in settings/i.test(errorMessage)
          ? t('ai.apiKeyMissing')
          : errorMessage;
        toast.error(t('ai.error', { error: detail }));
      }
    },
    [t]
  );

  useEffect(() => {
    const unlisten = listen<{
      clipId: string;
      action: string;
      title: string;
    }>('ai-action-from-toast', (event) => {
      invoke('show_window').catch(console.error);
      handleAiAction(event.payload.clipId, event.payload.action, event.payload.title);
    });

    return () => {
      unlisten.then((cleanup) => cleanup());
    };
  }, [handleAiAction]);

  const handleDeleteFolder = useCallback(
    async (folderId: string) => {
      if (!folderId) return;
      try {
        await invoke('delete_folder', { id: folderId });
        setSelectedFolder((prev) => (prev === folderId ? null : prev));
        await loadFolders();
        refreshTotalCount();
        toast.success(t('folders.folderDeleted'));
      } catch (error) {
        console.error('Failed to delete folder:', error);
        toast.error(t('notifications.folderDeleteFailed'));
      }
    },
    [t, loadFolders, refreshTotalCount]
  );

  const handleExportClip = useCallback(
    async (clipId: string) => {
      try {
        await exportClip(clipId, t('export.dialogTitle'), exportFilterLabels(t));
        toast.success(t('export.saved'));
      } catch (error) {
        if (!isExportCancelled(error)) {
          console.error('Failed to export clip:', error);
          toast.error(t('export.failed'));
        }
      }
    },
    [t]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, type: 'card' | 'folder', itemId: string) => {
      e.preventDefault();
      e.stopPropagation();
      // Abort pending/active drag so the grabbing cursor doesn't flash on right-click
      if (dragStateRef.current.pendingDrag || dragStateRef.current.isDragging) {
        finishDragRef.current(true);
      }
      if (type === 'card') {
        // Right-click selects the clip (Explorer behavior) so header actions
        // and the Alt+P pin hotkey apply to the right-clicked clip. A card
        // already in a multi-selection keeps the selection so bulk actions
        // and the Select/Deselect menu entry apply to it.
        if (!selectedClipIdsRef.current.has(itemId)) {
          setSelectedClipId(itemId);
          setSelectedClipIds(new Set());
        }
      } else {
        document.body.classList.remove('is-dragging');
        document.body.style.cursor = '';
        dragStateRef.current.pendingDrag = null;
      }

      const settings = settingsRef.current;
      const aiLabel = (custom: string | undefined, englishDefault: string, key: string) =>
        custom && custom.trim() && custom.trim() !== englishDefault ? custom.trim() : t(key);

      let options: ContextMenuOption[] = [];
      let headerActions: ContextMenuHeaderAction[] | undefined = undefined;

      if (type === 'card') {
        const isBulk =
          selectedClipIdsRef.current.has(itemId) && selectedClipIdsRef.current.size > 1;
        const bulkCount = selectedClipIdsRef.current.size;
        const clip = clipsRef.current.find((c) => c.id === itemId);
        const pinLatestDisabled =
          isLiveMainListClip(itemId, clipsRef.current, selectedFolderRef.current) &&
          !clip?.is_pinned;
        const isEditable = Boolean(clip && clip.clip_type !== 'image' && clip.clip_type !== 'file');

        const isSpanish = (i18n.language || 'en').startsWith('es');

        headerActions = [
          {
            id: 'copy',
            label: t('contextMenu.copy'),
            icon: <Copy size={15} />,
            keyHint: 'C',
            shortcut: 'Ctrl+C',
            onClick: () => handleCopy(itemId),
          },
          {
            id: 'paste',
            label: t('contextMenu.paste'),
            icon: <ClipboardPaste size={15} />,
            keyHint: isSpanish ? 'P' : 'V',
            shortcut: 'Enter',
            onClick: () => handlePaste(itemId, true),
          },
          {
            id: 'pin',
            label: clip?.is_pinned ? t('contextMenu.unpin') : t('contextMenu.pin'),
            tooltip: pinLatestDisabled ? t('contextMenu.pinLatestDisabled') : undefined,
            keyHint: isSpanish ? 'F' : 'P',
            shortcut: TITLEBAR_HOTKEYS.pin,
            icon: clip?.is_pinned ? <PinOff size={15} /> : <Pin size={15} />,
            disabled: pinLatestDisabled,
            active: Boolean(clip?.is_pinned),
            onClick: () => handleToggleClipPin(itemId),
          },
          {
            id: 'delete',
            label: isBulk
              ? t('contextMenu.deleteCount', {
                  count: bulkCount,
                })
              : t('contextMenu.delete'),
            icon: <Trash2 size={15} />,
            keyHint: isSpanish ? 'E' : 'D',
            shortcut: isSpanish ? 'Supr' : 'Del',
            danger: true,
            onClick: () => {
              if (isBulk) {
                handleBulkDelete();
              } else {
                handleDelete(itemId);
              }
            },
          },
        ];

        const opts: ContextMenuOption[] = [];

        // 1. Edit — first action for editable clip types
        if (isEditable) {
          opts.push({
            label: clip
              ? t('contextMenu.editType', {
                  type: t(`clipType.${clip.clip_type}`, {}),
                })
              : t('contextMenu.edit'),
            icon: <Pencil size={14} />,
            shortcut: 'F2',
            keyHint: 'F2',
            onClick: () => {
              if (!clip) return;
              invoke<AppClipboardItem>('get_clip', { clipId: clip.id })
                .then((fullClip) => {
                  setEditClip({
                    isOpen: true,
                    clipId: (fullClip as any).id || (fullClip as any).uuid,
                    content: (fullClip as any).content,
                    clipType: (fullClip as any).clip_type,
                    metadata: (fullClip as any).metadata ?? null,
                  });
                })
                .catch((err) => {
                  console.error('Failed to fetch clip content:', err);
                  setEditClip({
                    isOpen: true,
                    clipId: clip.id,
                    content: clip.content || clip.preview,
                    clipType: clip.clip_type,
                    metadata: clip.metadata ?? null,
                  });
                });
            },
          });
        }

        // 2. Quick view — images, above the full viewer
        if (clip?.clip_type === 'image') {
          opts.push({
            label: t('contextMenu.view'),
            icon: <Eye size={14} />,
            shortcut: 'Shift+Enter',
            onClick: () => handleOpenPreview(itemId),
          });
        }

        // 3. Universal standalone viewer — available for all clip types
        if (clip) {
          opts.push({
            label: t('contextMenu.openFullViewer'),
            icon: <AppWindow size={14} />,
            shortcut: 'Ctrl+O',
            keyHint: 'O',
            onClick: () => {
              invoke('open_image_viewer', { clipId: clip.id }).catch(console.error);
            },
          });
        }

        if (clip?.clip_type === 'image') {
          opts.push({
            label: t('contextMenu.extractText'),
            icon: <ScanText size={14} />,
            shortcut: 'T',
            keyHint: 'T',
            onClick: async () => {
              const loadingToast = toast.loading(t('viewer.extractingText'));
              try {
                const text = await invoke<string>('run_ocr_for_clip', { clipId: clip.id });
                toast.dismiss(loadingToast);
                if (text && text.trim().length > 0) {
                  setOcrModal({
                    isOpen: true,
                    content: text,
                    clipId: clip.id,
                  });
                } else {
                  toast.info(t('viewer.noTextDetected'));
                }
              } catch (err) {
                toast.dismiss(loadingToast);
                toast.error(t('toasts.ocrError', { error: err }));
              }
            },
          });

          opts.push({
            label: t('contextMenu.openExternalViewer'),
            icon: <ExternalLink size={14} />,
            shortcut: 'Alt+O',
            onClick: () => {
              if (!clip) return;
              invoke('open_with', {
                appPath: settings?.image_editor_path || '',
                filePath: clip.image_path || clip.content,
              })
                .then(() => {
                  invoke('hide_window');
                  toast.success(t('toasts.externalViewerLaunched'));
                })
                .catch((err) => toast.error(t('toasts.viewerOpenFailed', { error: err })));
            },
          });
        }

        // 2. Secondary clipboard & export actions
        const hasTextActions = clip && clip.clip_type !== 'image' && clip.clip_type !== 'file';
        if (hasTextActions || clip) {
          opts.push({ label: '', divider: true });
        }

        if (hasTextActions) {
          opts.push({
            label: t('contextMenu.copyPlainText'),
            icon: <ClipboardCopy size={14} />,
            shortcut: 'Ctrl+Enter',
            onClick: async () => {
              try {
                await invoke('copy_clip_text', { clipId: itemId });
                toast.success(t('common.copied'));
              } catch (err) {
                console.error('Failed to copy plain text:', err);
                toast.error(t('notifications.copyFailed'));
              }
            },
          });
        }

        opts.push({
          label: t('export.saveAs'),
          icon: <Download size={14} />,
          shortcut: 'Ctrl+S',
          onClick: () => {
            void handleExportClip(itemId);
          },
        });

        // 3. Organization actions
        opts.push({ label: '', divider: true });

        const inBulkSelection = selectedClipIdsRef.current.has(itemId);
        opts.push({
          label: inBulkSelection ? t('common.deselect') : t('common.select'),
          icon: <CheckSquare size={14} />,
          shortcut: 'Ctrl+Space',
          onClick: () => handleClipToggleSelect(itemId),
        });

        opts.push({
          label: t('contextMenu.copyToFolder') || t('contextMenu.moveToFolder'),
          icon: <FolderInput size={14} />,
          shortcut: 'M',
          keyHint: 'M',
          onClick: () => setMoveToFolderClipId(itemId),
        });

        if (clip?.source_app) {
          opts.push({
            label: t('contextMenu.filterByApp', {
              app: clip.source_app,
            }),
            icon: <Filter size={14} />,
            onClick: () => {
              setAppFilter((prev) =>
                prev?.toLowerCase() === clip.source_app?.toLowerCase() ? null : clip.source_app
              );
            },
          });
        }

        const isMainList = selectedFolderRef.current === null;
        const moveTopDisabled = clipEdgeDisabled(
          clipsRef.current,
          itemId,
          'top',
          isMainList,
          hasMoreRef.current
        );
        const moveBottomDisabled = clipEdgeDisabled(
          clipsRef.current,
          itemId,
          'bottom',
          isMainList,
          hasMoreRef.current
        );
        opts.push({
          label: t('contextMenu.moveToTop'),
          icon: <ChevronsUp size={14} />,
          shortcut: 'Ctrl+Home',
          disabled: moveTopDisabled,
          onClick: () => handleMoveClipToEdge(itemId, 'top'),
        });
        opts.push({
          label: t('contextMenu.moveToBottom'),
          icon: <ChevronsDown size={14} />,
          shortcut: 'Ctrl+End',
          disabled: moveBottomDisabled,
          onClick: () => handleMoveClipToEdge(itemId, 'bottom'),
        });

        if (settings?.view_mode !== 'compact') {
          opts.push({
            label: detailPanelOpen ? t('detailPanel.collapse') : t('detailPanel.expand'),
            icon: detailPanelOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />,
            shortcut: 'I',
            keyHint: 'I',
            onClick: handleToggleDetailPanel,
          });
        }

        // 4. AI actions — only meaningful for textual clips
        if (clip && clip.clip_type !== 'image' && clip.clip_type !== 'file') {
          opts.push({ label: '', divider: true });
          opts.push({
            label: t('contextMenu.aiActions'),
            icon: <Sparkles size={14} />,
            subMenu: [
              {
                label: aiLabel(settings?.ai_title_summarize, 'Summarize', 'contextMenu.summarize'),
                icon: <AlignLeft size={14} />,
                onClick: () => handleAiAction(itemId, 'summarize', t('ai.summary')),
              },
              {
                label: aiLabel(settings?.ai_title_translate, 'Translate', 'contextMenu.translate'),
                icon: <Languages size={14} />,
                onClick: () => handleAiAction(itemId, 'translate', t('ai.translation')),
              },
              {
                label: aiLabel(
                  settings?.ai_title_explain_code,
                  'Explain Code',
                  'contextMenu.explainCode'
                ),
                icon: <Code2 size={14} />,
                onClick: () => handleAiAction(itemId, 'explain_code', t('ai.codeExplanation')),
              },
              {
                label: aiLabel(
                  settings?.ai_title_fix_grammar,
                  'Fix Grammar',
                  'contextMenu.fixGrammar'
                ),
                icon: <CheckSquare size={14} />,
                onClick: () => handleAiAction(itemId, 'fix_grammar', t('ai.grammarCheck')),
              },
            ],
          });
        }

        options = opts;
      } else {
        options = [
          {
            label: t('common.edit'),
            icon: <Pencil size={14} />,
            onClick: () => {
              setFolderModalMode('rename');
              setEditingFolderId(itemId);
              const folder = foldersRef.current.find((f) => f.id === itemId);
              setNewFolderName(folder ? folder.name : '');
              setShowAddFolderModal(true);
            },
          },
          {
            label: t('contextMenu.delete'),
            icon: <Trash2 size={14} />,
            danger: true,
            onClick: () => {
              const folder = foldersRef.current.find((f) => f.id === itemId);
              if (folder) {
                setFolderToDelete(folder);
              } else {
                handleDeleteFolder(itemId);
              }
            },
          },
        ];
      }

      // Isolated host update — does not re-render App / Compact clip list
      contextMenuRef.current?.open({
        x: e.clientX,
        y: e.clientY,
        headerActions,
        options,
        highlightId: itemId,
      });
    },
    [
      t,
      handleOpenPreview,
      handleExportClip,
      handleAiAction,
      handlePaste,
      handleToggleClipPin,
      handleMoveClipToEdge,
      handleDelete,
      handleBulkDelete,
      handleDeleteFolder,
      handleToggleDetailPanel,
      detailPanelOpen,
      handleCopy,
      handleClipToggleSelect,
      i18n.language,
    ]
  );

  const handleOpenSelectedContextMenu = useCallback(() => {
    if (!selectedClipId) return;

    const selectedElement = document.querySelector<HTMLElement>(
      `[data-clip-id="${selectedClipId}"]`
    );
    const rect = selectedElement?.getBoundingClientRect();
    const syntheticEvent = {
      clientX: rect ? rect.right - 8 : window.innerWidth - 16,
      clientY: rect ? rect.top + rect.height / 2 : window.innerHeight / 2,
      preventDefault: () => {},
      stopPropagation: () => {},
    } as ReactMouseEvent;

    handleContextMenu(syntheticEvent, 'card', selectedClipId);
  }, [handleContextMenu, selectedClipId]);

  // Updated Create Folder to handle Rename
  const handleCreateOrRenameFolder = async (name: string, icon?: string, color?: string) => {
    if (folderModalMode === 'create') {
      try {
        await handleCreateFolder(name, icon, color);
        toast.success(t('folders.folderCreated', { name }));
        setShowAddFolderModal(false);
        setNewFolderName('');
      } catch (error) {
        toast.error(t('notifications.folderCreateFailed'));
      }
    } else if (folderModalMode === 'rename' && editingFolderId) {
      try {
        await invoke('rename_folder', { id: editingFolderId, name, icon, color });
        await loadFolders();
        toast.success(t('folders.folderRenamed', { name }));
        setShowAddFolderModal(false);
        setNewFolderName('');
      } catch (error) {
        console.error('Failed to rename folder:', error);
        toast.error(t('notifications.folderRenameFailed'));
      }
    }
  };

  const handleUpdateClipContent = async (clipId: string, newContent: string) => {
    try {
      await invoke('update_clip_content', { clipId, newContent });
      setEditClip((prev) => ({ ...prev, isOpen: false }));
      // Refresh clips in place to preserve scroll position and selection
      refreshCurrentFolder();
      refreshTotalCount();
      toast.success(t('toasts.clipContentUpdated'));
    } catch (e) {
      console.error('Failed to update clip content:', e);
      let message = t('toasts.clipUpdateFailed');
      if (typeof e === 'string') {
        try {
          const error = JSON.parse(e) as { code?: string; limit_bytes?: number };
          if (error.code === 'content_limit_exceeded' && error.limit_bytes) {
            const megabytes = error.limit_bytes / (1024 * 1024);
            const value = Number.isInteger(megabytes) ? megabytes : Number(megabytes.toFixed(1));
            const limit = `${formatNumber(value, i18n.language)} MB`;
            message = t('toasts.contentLimitExceeded', { limit });
          }
        } catch {
          // Keep the generic update error for non-structured failures.
        }
      }
      toast.error(message);
    }
  };

  const handleMoveToFolder = useCallback(
    async (clipId: string, folderId: string | null) => {
      try {
        await invoke('copy_to_folder', { clipId, folderId });
        triggerFolderFlash(folderId);
        await loadClips(selectedFolderRef.current);
        // The name comes from the list the call just returned. Reading the
        // `folders` state here found the array of the render that created this
        // callback, which is why the destination name never appeared.
        const freshFolders = await loadFolders();
        refreshTotalCount();
        const folderName = folderId ? freshFolders.find((f) => f.id === folderId)?.name : null;
        toast.success(
          folderId
            ? folderName
              ? t('toasts.copiedToFolderNamed', { name: folderName })
              : t('toasts.copiedToFolder')
            : t('toasts.copiedToMainClipboard')
        );
      } catch (e) {
        console.error('Failed to copy clip to folder:', e);
        const errMsg = typeof e === 'string' ? e : t('toasts.clipCopyFailed');
        if (isDuplicateClipError(e)) {
          toast.duplicate(t('toasts.duplicateMessage'));
        } else {
          toast.error(errMsg);
        }
      }
    },
    [loadClips, loadFolders, refreshTotalCount, t]
  );

  const handleTogglePin = async () => {
    if (!settings) return;
    const newPinned = !settings.pinned;
    try {
      const newSettings = { ...settings, pinned: newPinned };
      await invoke('save_settings', { settings: newSettings });
      setSettings(newSettings);
      toast.success(newPinned ? t('toasts.windowPinned') : t('toasts.windowUnpinned'));
    } catch (e) {
      console.error('Failed to toggle pin:', e);
    }
  };

  const handleTogglePeek = useCallback(async () => {
    if (!settings) return;

    const settingKey =
      settings.view_mode === 'compact' ? 'compact_peek_enabled' : 'full_peek_enabled';
    const newSettings = {
      ...settings,
      [settingKey]: !settings[settingKey],
    };

    try {
      await invoke('save_settings', { settings: newSettings });
    } catch (error) {
      console.error('Failed to toggle peek:', error);
      toast.error(t('settings.failedToSave'));
    }
  }, [settings, t]);

  const handleToggleCompactLayout = useCallback(async () => {
    if (!settings || settings.view_mode !== 'compact') return;

    const currentLayout = settings.compact_folder_layout || 'horizontal';
    const newLayout: 'horizontal' | 'vertical' =
      currentLayout === 'horizontal' ? 'vertical' : 'horizontal';
    const newSettings = { ...settings, compact_folder_layout: newLayout };

    try {
      await invoke('save_settings', { settings: newSettings });
    } catch (error) {
      console.error('Failed to toggle compact layout:', error);
      toast.error(t('settings.failedToSave'));
    }
  }, [settings, t]);

  useKeyboard({
    onZoom:
      settings?.view_mode === 'full'
        ? (direction) =>
            handleGridScaleChange(
              (settingsRef.current?.full_grid_scale ?? 1) + direction * GRID_SCALE_STEP
            )
        : undefined,
    onClose: () => {
      requestCloseWindow();
    },
    onSearch: () => {
      if (settings?.view_mode === 'compact') {
        setSearchFocusToken((prev) => prev + 1);
      } else {
        setShowSearch(true);
      }
    },
    onToggleSearchHistory: () => {
      if (settings?.view_mode !== 'compact') setShowSearch(true);
      setSearchHistoryToggleToken((prev) => prev + 1);
    },
    searchHistoryHotkey: TITLEBAR_HOTKEYS.searchHistory,
    onDelete: () => {
      if (selectedClipIdsRef.current.size > 0) {
        handleBulkDelete();
      } else {
        handleDelete(selectedClipId);
      }
    },
    onPin: () => handleToggleClipPin(selectedClipId),
    onToggleWindowPin: () => void handleTogglePin(),
    onNavigatePrev: handleNavigatePrev,
    onNavigateNext: handleNavigateNext,
    onNavigateFirst: handleNavigateFirst,
    onNavigateLast: handleNavigateLast,
    onNavigatePageUp: handleNavigatePageUp,
    onNavigatePageDown: handleNavigatePageDown,
    // Full mode: plain Left/Right moves between cards, Ctrl+Left/Right switches folders.
    // Compact mode: plain Left/Right switches folders (useKeyboard falls back when
    // onNavigateLeft/Right are undefined). Ctrl+Left/Right stays consistent in both modes.
    onNavigateLeft: settings?.view_mode === 'full' ? handleCardPrev : undefined,
    onNavigateRight: settings?.view_mode === 'full' ? handleCardNext : undefined,
    onFolderPrev: handleFolderPrev,
    onFolderNext: handleFolderNext,
    onPaste: handlePasteSelected,
    onCopy: handleCopySelected,
    onCopyPlainText: handleCopyPlainTextSelected,
    onPreviewSelected: handlePreviewSelected,
    onToggleDetailPanel: handleToggleDetailPanel,
    onOpenContextMenu: handleOpenSelectedContextMenu,
    onSelectAll: handleSelectAllClips,
    onToggleSelect: () => {
      if (selectedClipId) handleClipToggleSelect(selectedClipId);
    },
    hasSelection: selectedClipIds.size > 0,
    onClearSelection: handleClearBulkSelection,
    onPasteByIndex: handlePasteByIndex,
    onClearSearch: () => {
      handleSearch('');
      setShowSearch(false);
    },
    searchActive: Boolean(showSearch || searchQuery.trim()),
    hasItems: isEmojiMode ? true : effectiveNavClips.length > 0,
    onToggleMode: toggleViewMode,
    toggleModeHotkey: settings?.view_mode_hotkey,
    onTogglePeek: handleTogglePeek,
    peekHotkey: TITLEBAR_HOTKEYS.peek,
    onToggleEmojiMode: handleToggleEmojiMode,
    emojiHotkey: TITLEBAR_HOTKEYS.emoji,
    isEmojiMode,
    onOpenAbout: () => {
      void invoke('open_about').catch(console.error);
    },
    onOpenSettings: () => {
      void openSettings();
    },
    settingsHotkey: TITLEBAR_HOTKEYS.settings,
    onOpenShortcuts: openShortcutsSheet,
    onToggleMore: () => window.dispatchEvent(new Event(TITLE_BAR_MENU_TOGGLE_EVENT)),
    moreHotkey: TITLEBAR_HOTKEYS.more,
    onResetSize: () => {
      void handleResetSize();
    },
    resetSizeHotkey: TITLEBAR_HOTKEYS.resetSize,
    onToggleMaximize:
      settings?.view_mode === 'full'
        ? undefined // Full fills the work area; OS maximize has no meaning there
        : () => {
            void handleToggleMaximize();
          },
    maximizeHotkey: TITLEBAR_HOTKEYS.maximize,
    onToggleLayout: settings?.view_mode === 'compact' ? handleToggleCompactLayout : undefined,
    layoutHotkey: TITLEBAR_HOTKEYS.compactLayout,
    onLockNow: handleLockNow,
    lockHotkey: TITLEBAR_HOTKEYS.lock,
    onTogglePauseMonitoring: () => {
      void togglePauseMonitoring();
    },
    pauseMonitoringHotkey: TITLEBAR_HOTKEYS.pauseMonitoring,
    onStartTypingSearch: handleStartTypingSearch,
    onUndo: handleUndoDelete,
  });

  const detailClipId =
    selectedClipIds.size > 0
      ? (clips.find((clip) => clip.id === selectedClipId && selectedClipIds.has(clip.id))?.id ??
        clips.find((clip) => selectedClipIds.has(clip.id))?.id ??
        selectedClipId)
      : selectedClipId;
  const detailClip = clips.find((clip) => clip.id === detailClipId) || null;
  const detailClipIndex = clips.findIndex((clip) => clip.id === detailClipId);

  const handleDetailPrevious = useCallback(() => {
    if (detailClipIndex > 0) updateNavSelection(detailClipIndex - 1);
  }, [detailClipIndex, updateNavSelection]);

  const handleDetailNext = useCallback(() => {
    if (detailClipIndex < 0 || detailClipIndex >= clips.length - 1) return;
    if (hasMore && detailClipIndex >= clips.length - 15) loadMoreRef.current();
    updateNavSelection(detailClipIndex + 1);
  }, [detailClipIndex, clips.length, hasMore, updateNavSelection]);

  // Reset peeks when navigation starts, before debounced results or the view morph arrive.
  const peekContextKey = JSON.stringify([
    selectedFolder,
    searchQuery,
    fullTypeFilter,
    compactTypeFilter,
    appFilter,
    clipListResetToken,
    isEmojiMode,
    viewModeFading,
    settings?.view_mode,
    settings?.compact_peek_enabled,
    settings?.full_peek_enabled,
  ]);

  return (
    <div
      data-el="app-root"
      className={`relative h-dvh w-full overflow-hidden ${!isWindowActive ? 'pause-all-animations' : ''}`}
      style={
        // Full mode sits flush against the screen edges, so the floating
        // panel border would draw a line against them. Themes can tune the
        // border via --window-border-color; the fallback keeps the previous
        // primary-tinted edge for themes that don't define it.
        settings?.view_mode === 'full'
          ? undefined
          : { border: '1px solid var(--window-border-color, rgba(var(--primary-rgb), 0.25))' }
      }
      onContextMenu={(e) => e.preventDefault()}
      onFocusCapture={(event) => {
        if ((event.target as HTMLElement).matches('[data-clip-search]')) handleClearBulkSelection();
      }}
      onClick={(event) => {
        if (
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey &&
          !(event.target as HTMLElement).closest(
            '[data-clip-id],button,a,input,textarea,select,[role="dialog"],[role="menu"],[data-el="compact-bulk-bar"]'
          )
        )
          handleClearBulkSelection();
      }}
    >
      {isLocked && lockStatus && <AppLockScreen status={lockStatus} onUnlocked={applyLockStatus} />}
      {/* Content Container */}
      <div data-el="app-window" className="relative h-full w-full overflow-hidden bg-background/80">
        {/* Morph Transition Overlay. A dim backdrop fades in over the current
            view, covers the window morph and the view swap, then fades out. */}
        {viewModeFading && (
          <div
            className={`pointer-events-none absolute inset-0 z-50 bg-background/50 backdrop-blur-md ${
              viewModeOverlayLeaving ? 'animate-view-morph-dim-out' : 'animate-view-morph-dim-in'
            }`}
          />
        )}

        {/* View layer fades during compact ↔ full morph (keeps window chrome opaque) */}
        <div
          className="h-full w-full"
          style={{
            opacity: viewModeFading ? 0 : 1,
            transform: viewModeFading ? 'scale(0.985) translateY(2px)' : 'scale(1) translateY(0)',
            transition: viewModeFading
              ? 'opacity 90ms cubic-bezier(0.4, 0, 1, 1), transform 90ms cubic-bezier(0.4, 0, 1, 1)'
              : 'opacity 160ms cubic-bezier(0.16, 1, 0.3, 1), transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
            willChange: 'opacity, transform',
            pointerEvents: viewModeFading ? 'none' : undefined,
          }}
        >
          {settings?.view_mode === 'compact' ? (
            <CompactView
              isWindowActive={isWindowActive}
              clips={clips}
              folders={folders}
              wheelFolderNavigation={settings?.wheel_folder_navigation ?? false}
              selectedFolder={selectedFolder}
              selectedClipId={selectedClipId}
              onSelectFolder={handleSelectFolder}
              searchQuery={searchQuery}
              onSearchChange={handleSearch}
              onSearchCommit={handleSearchCommit}
              recentSearches={isEmojiMode ? emojiRecentSearches : recentSearches}
              searchHistoryToggleToken={searchHistoryToggleToken}
              onSelectSearchHistory={handleSelectSearchHistory}
              onClearSearchHistory={handleClearSearchHistory}
              onPaste={handlePaste}
              onSelectClip={handleClipClick}
              singleClickPaste={settings?.single_click_paste ?? true}
              onDelete={handleDelete}
              onToggleMode={toggleViewMode}
              toggleModeHotkey={settings?.view_mode_hotkey}
              isMaximized={isMaximized}
              onToggleMaximize={handleToggleMaximize}
              onOpenSettings={openSettings}
              isLoading={isLoading}
              loadFailed={loadFailed}
              onRetryLoad={handleRetryLoad}
              theme={effectiveTheme}
              resetToken={clipListResetToken}
              peekContextKey={peekContextKey}
              isPinned={settings?.pinned}
              onTogglePin={handleTogglePin}
              lockEnabled={lockEnabled}
              onLockNow={handleLockNow}
              compactPeekEnabled={settings?.compact_peek_enabled ?? true}
              onTogglePeek={handleTogglePeek}
              peekHotkey={TITLEBAR_HOTKEYS.peek}
              compactLayoutHotkey={TITLEBAR_HOTKEYS.compactLayout}
              compactShowSourceIcon={settings?.compact_show_source_icon ?? true}
              compactShowTime={settings?.compact_show_time ?? true}
              compactShowTypeIcon={settings?.compact_show_type_icon ?? true}
              compactShowNumber={settings?.compact_show_number ?? true}
              compactShowScrollbar={settings?.compact_show_scrollbar ?? true}
              titleBarAnimationEnabled={settings?.title_bar_animation_enabled ?? true}
              updateAvailable={!!updateAvailable}
              updateVersion={updateAvailable?.version}
              onShowUpdate={handleShowUpdate}
              onRequestClose={requestCloseWindow}
              totalClipCount={totalClipCount}
              onFolderContextMenu={(e, folderId) => {
                if (folderId) handleContextMenu(e, 'folder', folderId);
              }}
              onContextMenu={(e, clipId) => {
                if (clipId) handleContextMenu(e, 'card', clipId);
              }}
              onDragStart={startDrag}
              onDragHover={handleDragHover}
              onDragLeave={handleDragLeave}
              isDragging={!!draggingClipId}
              draggingClipId={draggingClipId}
              dragTargetFolderId={dragTargetFolderId}
              reorderTargetClipId={reorderTargetClipId}
              reorderTargetPosition={reorderTargetPosition}
              reorderTargetBlocked={reorderTargetBlocked}
              reorderEnabled={true}
              compactFolderLayout={settings?.compact_folder_layout || 'horizontal'}
              compactSidebarCollapsed={settings?.compact_sidebar_collapsed ?? false}
              onToggleSidebar={async () => {
                if (!settings) return;
                const newCollapsed = !settings.compact_sidebar_collapsed;
                const newSettings = { ...settings, compact_sidebar_collapsed: newCollapsed };
                await invoke('save_settings', { settings: newSettings });
                setSettings(newSettings);
              }}
              onToggleLayout={handleToggleCompactLayout}
              onAddFolder={() => {
                setShowAddFolderModal(true);
              }}
              onLoadMore={loadMore}
              onReorderFolder={handleReorderFolder}
              typeFilter={compactTypeFilter}
              onTypeFilterChange={(v) => {
                setCompactTypeFilter(v);
              }}
              appFilter={appFilter}
              onAppFilterChange={setAppFilter}
              sourceApps={sourceApps}
              searchFocusToken={searchFocusToken}
              clipNumbering={settings?.clip_numbering || 'positional'}
              rowHeight={
                (settings?.compact_row_height === 44 ? 40 : (settings?.compact_row_height ?? 40)) -
                4
              }
              selectedClipIds={selectedClipIds}
              onBulkSelectChange={setSelectedClipIds}
              onToggleClipSelect={handleToggleClipSelect}
              onClearSelection={handleClearBulkSelection}
              onBulkCopy={handleBulkCopy}
              onBulkDelete={handleBulkDelete}
              onBulkMove={handleBulkMove}
              onPinClip={handleToggleClipPin}
              canUndo={deletedStack.length > 0}
              onUndo={handleUndoDelete}
              isEmojiMode={isEmojiMode}
              onToggleEmojiMode={handleToggleEmojiMode}
              emojiHotkey={TITLEBAR_HOTKEYS.emoji}
              onPasteEmoji={handlePasteEmoji}
              onOpenShortcuts={openShortcutsSheet}
            />
          ) : (
            <div
              data-el="app-frame"
              className="flex h-full w-full flex-col font-sans text-foreground"
            >
              <ControlBar
                isWindowActive={isWindowActive}
                style={{ height: LAYOUT.CONTROL_BAR_HEIGHT, flexShrink: 0 }}
                folders={folders}
                wheelFolderNavigation={settings?.wheel_folder_navigation ?? false}
                selectedFolder={selectedFolder}
                onSelectFolder={handleSelectFolder}
                showSearch={showSearch}
                searchQuery={searchQuery}
                onSearchChange={handleSearch}
                onSearchCommit={handleSearchCommit}
                recentSearches={isEmojiMode ? emojiRecentSearches : recentSearches}
                searchHistoryToggleToken={searchHistoryToggleToken}
                onSelectSearchHistory={handleSelectSearchHistory}
                onClearSearchHistory={handleClearSearchHistory}
                typeToSearch={settings?.type_to_search !== false}
                onSearchClick={() => {
                  if (showSearch) {
                    handleSearch(''); // Clear search when closing
                  }
                  setShowSearch(!showSearch);
                }}
                onAddClick={() => {
                  setFolderModalMode('create');
                  setNewFolderName('');
                  setShowAddFolderModal(true);
                }}
                onMoreClick={openSettings}
                onMoveClip={handleMoveClip} // Legacy, but kept for interface
                // Simulated Drag Props
                isDragging={!!draggingClipId}
                dragTargetFolderId={dragTargetFolderId}
                onDragHover={handleDragHover}
                onDragLeave={handleDragLeave}
                totalClipCount={totalClipCount}
                onFolderContextMenu={(e, folderId) => {
                  if (folderId) handleContextMenu(e, 'folder', folderId);
                }}
                theme={effectiveTheme}
                // Add toggle button to ControlBar
                onToggleMode={toggleViewMode}
                toggleModeHotkey={settings?.view_mode_hotkey}
                viewMode={settings?.view_mode || 'compact'}
                isPinned={settings?.pinned ?? false}
                onTogglePin={handleTogglePin}
                lockEnabled={lockEnabled}
                onLockNow={handleLockNow}
                onResetSize={handleResetSize}
                hotkey={settings?.hotkey}
                onReorderFolder={handleReorderFolder}
                showHud={settings?.full_show_hud ?? true}
                titleBarAnimationEnabled={settings?.title_bar_animation_enabled ?? true}
                updateAvailable={!!updateAvailable}
                updateVersion={updateAvailable?.version}
                onShowUpdate={handleShowUpdate}
                onRequestClose={requestCloseWindow}
                canUndo={deletedStack.length > 0}
                onUndo={handleUndoDelete}
                isEmojiMode={isEmojiMode}
                onOpenShortcuts={openShortcutsSheet}
              />

              {/* Type filter chips (Full mode) */}
              <TypeFilterChipRow
                value={fullTypeFilter}
                onChange={(value) => {
                  setFullTypeFilter(value);
                }}
                counts={typeFilterCounts}
                appFilter={appFilter}
                onAppFilterChange={setAppFilter}
                sourceApps={sourceApps}
                gridScale={settings?.full_grid_scale ?? 1}
                onGridScaleChange={handleGridScaleChange}
                cardFormat={settings?.full_card_format ?? 'square'}
                onToggleCardFormat={handleToggleCardFormat}
                detailPanelOpen={detailPanelOpen}
                onToggleDetailPanel={handleToggleDetailPanel}
                fullPeekEnabled={settings?.full_peek_enabled ?? true}
                onTogglePeek={handleTogglePeek}
                peekHotkey={TITLEBAR_HOTKEYS.peek}
                canUndo={deletedStack.length > 0}
                onUndo={handleUndoDelete}
                isEmojiMode={isEmojiMode}
                onToggleEmojiMode={handleToggleEmojiMode}
                emojiHotkey={TITLEBAR_HOTKEYS.emoji}
              />

              <main
                data-el="clip-list-area"
                className="no-scrollbar relative flex min-h-0 flex-1 gap-2 overflow-hidden"
              >
                {isEmojiMode ? (
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <Suspense fallback={null}>
                      <EmojiPickerView
                        mode="full"
                        searchQuery={searchQuery}
                        onPasteEmoji={handlePasteEmoji}
                        showCategoryTabs={true}
                      />
                    </Suspense>
                  </div>
                ) : (
                  <div
                    data-el="clip-list-region"
                    className="relative min-w-0 flex-1 overflow-hidden"
                  >
                    <ClipList
                      clips={clips}
                      isLoading={isLoading}
                      loadFailed={loadFailed}
                      onRetryLoad={handleRetryLoad}
                      hasMore={hasMore}
                      resetToken={clipListResetToken}
                      peekContextKey={peekContextKey}
                      selectedClipId={selectedClipId}
                      onPaste={handlePaste}
                      onCopy={handleCopy}
                      onLoadMore={loadMore}
                      onDragStart={startDrag}
                      onCardContextMenu={(e, clipId) => handleContextMenu(e, 'card', clipId)}
                      onFilterByApp={setAppFilter}
                      onFilterByType={(type) => {
                        const next = fullTypeFilter === type ? 'all' : type;
                        setFullTypeFilter(next);
                      }}
                      typeFilter={fullTypeFilter}
                      reorderTargetClipId={reorderTargetClipId}
                      reorderTargetPosition={reorderTargetPosition}
                      reorderTargetBlocked={reorderTargetBlocked}
                      reorderEnabled={true}
                      draggingClipId={draggingClipId}
                      clipNumbering={settings?.clip_numbering || 'positional'}
                      cardFormat={settings?.full_card_format ?? 'square'}
                      gridScale={settings?.full_grid_scale ?? 1}
                      gridColumns={settings?.full_grid_columns ?? 0}
                      showSourceIcon={settings?.full_show_source_icon ?? true}
                      showTime={settings?.full_show_time ?? true}
                      showTypeIcon={settings?.full_show_type_icon ?? true}
                      showNumber={settings?.full_show_number ?? true}
                      showScrollbar={settings?.full_show_scrollbar ?? true}
                      fullPeekEnabled={settings?.full_peek_enabled ?? true}
                      emptyLabel={searchQuery.trim() ? t('clipList.noResults') : undefined}
                      actionTooltip={fullActionTooltip}
                      singleClickPaste={settings?.single_click_paste ?? true}
                      onRequestPreview={handleOpenPreview}
                      bulkSelectedIds={selectedClipIds}
                      onBulkSelectChange={setSelectedClipIds}
                      onClipClick={handleClipClick}
                      onToggleSelect={handleClipToggleSelect}
                      onRequestOcr={handleOcrRequest}
                      onColumnsChange={setGridColumns}
                    />
                    <BulkActionBar
                      count={selectedClipIds.size}
                      folders={folders}
                      currentFolderId={selectedFolder}
                      onDelete={handleBulkDelete}
                      onMoveToFolder={handleBulkMove}
                      onClear={handleClearBulkSelection}
                    />
                  </div>
                )}
                {detailPanelOpen && (
                  <ClipDetailPanel
                    clip={detailClip}
                    slotNumber={detailClipIndex >= 0 ? detailClipIndex + 1 : undefined}
                    folders={folders}
                    selectedCount={selectedClipIds.size || 1}
                    textZoom={settings?.full_detail_preview_text_zoom ?? 1}
                    onTextZoomChange={handleDetailTextZoomChange}
                    canNavigatePrevious={detailClipIndex > 0}
                    canNavigateNext={detailClipIndex >= 0 && detailClipIndex < clips.length - 1}
                    onPrevious={handleDetailPrevious}
                    onNext={handleDetailNext}
                    pinDisabled={
                      isLiveMainListClip(detailClipId, clips, selectedFolder) &&
                      !detailClip?.is_pinned
                    }
                    onClose={() => updateDetailPanelOpen(false)}
                    onCopy={handleCopy}
                    onPin={handleToggleClipPin}
                    onDelete={handleDelete}
                    onPreview={handleOpenPreview}
                  />
                )}
              </main>
            </div>
          )}
        </div>

        <ContextMenuHost ref={contextMenuRef} />

        {/* Add/Rename Folder Modal Overlay */}
        <FolderModal
          isOpen={showAddFolderModal}
          mode={folderModalMode}
          initialName={newFolderName}
          initialIcon={
            editingFolderId
              ? folders.find((f) => f.id === editingFolderId)?.icon || undefined
              : undefined
          }
          initialColor={
            editingFolderId
              ? folders.find((f) => f.id === editingFolderId)?.color || undefined
              : undefined
          }
          onClose={() => {
            setShowAddFolderModal(false);
            setNewFolderName('');
            setEditingFolderId(null);
          }}
          onSave={handleCreateOrRenameFolder}
        />

        <AiResultDialog
          isOpen={aiResult.isOpen}
          title={aiResult.title}
          content={aiResult.content}
          onClose={() => setAiResult((prev) => ({ ...prev, isOpen: false }))}
        />

        <EditClipModal
          isOpen={editClip.isOpen}
          content={editClip.content}
          clipType={editClip.clipType}
          metadata={editClip.metadata}
          onClose={() => setEditClip((prev) => ({ ...prev, isOpen: false }))}
          onSave={(newContent) => handleUpdateClipContent(editClip.clipId, newContent)}
        />

        <ClipPreviewModal
          isOpen={!!previewClip}
          clip={previewClip}
          onClose={handleClosePreview}
          onCopy={handleCopy}
          onEdit={handleEditFromPreview}
        />

        <OcrResultModal
          isOpen={ocrModal.isOpen}
          content={ocrModal.content}
          onClose={() => setOcrModal((prev) => ({ ...prev, isOpen: false }))}
          onSave={async (newText) => {
            try {
              await invoke('update_ocr_text', {
                clipId: ocrModal.clipId,
                newText,
              });
              setOcrModal((prev) => ({ ...prev, isOpen: false }));
              refreshCurrentFolder();
              refreshTotalCount();
              toast.success(t('toasts.ocrTextUpdated'));
            } catch (err) {
              console.error('Failed to update OCR text:', err);
              toast.error(t('toasts.ocrTextUpdateFailed'));
            }
          }}
        />

        <MoveToFolderModal
          isOpen={!!moveToFolderClipId}
          folders={folders}
          currentFolderId={selectedFolder}
          onClose={() => setMoveToFolderClipId(null)}
          onSelect={(folderId) => {
            if (moveToFolderClipId) handleMoveToFolder(moveToFolderClipId, folderId);
          }}
        />

        {updateAvailable && (
          <UpdateNotice
            key={updateAvailable.version}
            visible={isWindowActive && !isLocked && !updateAvailable.dismissed}
            status={updateAvailable}
            compact={settings?.view_mode === 'compact'}
            preview={updateNotice.isPreview}
            onDismiss={updateNotice.dismiss}
            onSkip={updateNotice.skip}
            onDownload={updateNotice.download}
            onCancel={updateNotice.cancel}
            onInstall={handleInstallUpdate}
          />
        )}

        <UndoWarningDialog
          isOpen={showUndoWarning}
          count={deletedStack.length}
          onKeepOpen={handleKeepUndoWarningOpen}
          onContinue={handleContinueAfterUndoWarning}
          attentionTrigger={undoWarningAttentionTrigger}
        />

        <CloseWindowDialog
          isOpen={showCloseWindowDialog}
          onCancel={() => setShowCloseWindowDialog(false)}
          onAction={handleCloseChoice}
        />

        <ShortcutsModal
          isOpen={showShortcutsSheet}
          onClose={closeShortcutsSheet}
          hotkey={settings?.hotkey}
          viewModeHotkey={settings?.view_mode_hotkey}
        />

        <ConfirmDialog
          isOpen={pendingDeleteModal.isOpen}
          title={pendingDeleteModal.title}
          message={pendingDeleteModal.message}
          confirmText={t('common.delete')}
          cancelText={t('common.cancel')}
          onConfirm={handleConfirmPendingDelete}
          onCancel={() => setPendingDeleteModal((prev) => ({ ...prev, isOpen: false }))}
          variant="danger"
        />

        <ConfirmDialog
          isOpen={folderToDelete !== null}
          title={t('confirm.deleteFolderTitle')}
          message={
            (folderToDelete?.item_count ?? 0) > 0
              ? t('confirm.deleteFolderWithClipsMessage', {
                  name: folderToDelete?.name,
                  count: folderToDelete?.item_count,
                })
              : t('confirm.deleteFolderEmptyMessage', { name: folderToDelete?.name })
          }
          confirmText={t('common.delete')}
          cancelText={t('common.cancel')}
          onConfirm={async () => {
            if (folderToDelete) {
              const id = folderToDelete.id;
              setFolderToDelete(null);
              await handleDeleteFolder(id);
            }
          }}
          onCancel={() => setFolderToDelete(null)}
          variant="danger"
        />

        {!isLocked && <ClipDropBanner notice={dropNotice} onDismiss={clearDropNotice} />}

        <ViewScaleFeedback
          feedback={viewScaleFeedback?.mode === settings?.view_mode ? viewScaleFeedback : null}
        />

        <Toaster
          position="bottom-center"
          richColors
          closeButton
          visibleToasts={1}
          duration={2500}
          // The resolved theme, not the stored preference: "system" on a light
          // desktop is the light face, and reading the raw value painted the
          // dark toast over it.
          theme={effectiveTheme === 'light' ? 'light' : 'dark'}
          toastOptions={{
            className: 'font-sans text-xs sm:text-sm shadow-xl',
          }}
        />

        {/* Floating Mobile-Style Card Drag Preview */}
        <div
          ref={dragIndicatorRef}
          className="pointer-events-none fixed left-0 top-0 z-[9999] hidden select-none overflow-hidden rounded-xl border border-primary/50 bg-background/95 p-3 shadow-[0_16px_36px_rgba(0,0,0,0.65),0_0_24px_rgba(var(--primary-rgb),0.35)] backdrop-blur-md transition-shadow duration-200 *:pointer-events-none"
          style={{
            width: '220px',
            transform:
              'translate3d(calc(var(--mouse-x, 0px) + 16px), calc(var(--mouse-y, 0px) + 16px), 0) scale(0.96) rotate(-1.5deg)',
            willChange: 'transform',
          }}
        >
          {draggingClip ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 border-b border-border/60 pb-1.5">
                {draggingClip.source_icon ? (
                  <img
                    src={`data:image/png;base64,${draggingClip.source_icon}`}
                    alt=""
                    className="h-4 w-4 shrink-0 object-contain"
                  />
                ) : (
                  <div className="flex h-4 w-4 items-center justify-center rounded bg-primary/20 text-primary">
                    {draggingClip.clip_type === 'image' ? (
                      <ImageIcon size={10} />
                    ) : draggingClip.clip_type === 'file' ? (
                      <LucideFile size={10} />
                    ) : (
                      <FileText size={10} />
                    )}
                  </div>
                )}
                <span className="min-w-0 flex-1 truncate font-mono text-[10px] font-bold uppercase text-foreground">
                  {draggingClip.source_app || draggingClip.clip_type}
                </span>
                <span className="rounded bg-primary/20 px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase text-primary">
                  {draggingClip.clip_type}
                </span>
              </div>
              <div className="line-clamp-3 font-mono text-xs text-foreground/80">
                {draggingClip.clip_type === 'image' ? (
                  <div className="flex items-center gap-2 font-sans text-xs text-cyan-400">
                    <ImageIcon size={14} />
                    <span className="font-medium">{t('clipType.image') || 'Imagen'}</span>
                  </div>
                ) : draggingClip.clip_type === 'file' ? (
                  <div className="flex items-center gap-2 font-sans text-xs text-yellow-400">
                    <LucideFile size={14} />
                    <span className="truncate font-medium">
                      {draggingClip.preview || t('common.file')}
                    </span>
                  </div>
                ) : (
                  <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-tight">
                    {(draggingClip.preview || draggingClip.content || '').substring(0, 150)}
                  </pre>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-medium text-primary">
              <FileText size={14} />
              <span>CyberPaste</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
