import {
  Settings,
  FolderItem,
  AppLockStatus,
  AppLockKeyResult,
  AutomaticBackupEntry,
} from '../types';
import { AppLockRecoveryKeyDialog } from './AppLockRecoveryKeyDialog';
import { BrandIcon, BrandWordmark } from './BrandIcon';
import {
  Search,
  X,
  Settings as SettingsIcon,
  BrainCircuit,
  Folder as FolderIcon,
  Maximize2,
  Minus,
  Square,
  RotateCcw,
  Clipboard,
  List,
  LayoutGrid,
  Bell,
  Shield,
  Trophy,
  HelpCircle,
} from 'lucide-react';
import {
  Fragment,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  type ReactNode,
  type ComponentType,
} from 'react';
import { useTheme } from '../hooks/useTheme';
import { DEFAULT_SHOW_HIDE_HOTKEY, DEFAULT_TOGGLE_VIEW_HOTKEY } from '../lib/shortcutsSheet';
import {
  matchSettings,
  normalizeForSearch,
  SETTINGS_TAB_DESCRIPTION_KEYS,
  SETTINGS_TAB_LABEL_KEYS,
} from './settingsSearchIndex';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getVersion } from '@tauri-apps/api/app';
import { toast } from '../utils/toast';
import { isBackupInProgress } from '../utils/errors';
import { formatBackupDate } from '../utils/backup';
import { ConfirmDialog } from './ConfirmDialog';
import { useShortcutRecorder } from 'use-shortcut-recorder';
import { clsx } from 'clsx';
import Tooltip from './Tooltip';
import { ContextMenu } from './ContextMenu';
import { useDelegatedTextFieldContextMenu } from '../hooks/useTextFieldContextMenu';
import { TitleBarMenu } from './TitleBarMenu';
import { PROVIDER_MODELS } from './settings/providerModels';
import {
  SettingsTabsContext,
  type AutoBackupStatus,
  type ConfirmRequest,
  type MonitorChoice,
  type StorageUsage,
} from './settings/SettingsTabsContext';
import { GeneralTab } from './settings/GeneralTab';
import { ClipboardTab } from './settings/ClipboardTab';
import { SecurityTab } from './settings/SecurityTab';
import { FoldersTab } from './settings/FoldersTab';
import { CompactTab } from './settings/CompactTab';
import { FullTab } from './settings/FullTab';
import { AiTab } from './settings/AiTab';
import { NotificationsTab } from './settings/NotificationsTab';
import { MaintenanceTab } from './settings/MaintenanceTab';
import { AchievementsTab } from './settings/AchievementsTab';

interface SettingsPanelProps {
  settings: Settings;
  onClose: () => void;
}

const SETTINGS_TABS = [
  'general',
  'clipboard',
  'notifications',
  'compact',
  'full',
  'achievements',
  'security',
  'folders',
  'ai',
  'maintenance',
] as const;
type Tab = (typeof SETTINGS_TABS)[number];
function resolveSettingsTab(value: string | null | undefined): Tab | null {
  if (!value) return null;
  if (value === 'privacy') return 'security';
  if ((SETTINGS_TABS as readonly string[]).includes(value)) return value as Tab;
  return null;
}

/** Tab icon, shared by the sidebar entry and the panel heading. */
const TAB_ICONS: Record<Tab, ReactNode> = {
  general: <SettingsIcon size={14} className="shrink-0" />,
  clipboard: <Clipboard size={14} className="shrink-0" />,
  security: <Shield size={14} className="shrink-0" />,
  folders: <FolderIcon size={14} className="shrink-0" />,
  compact: <List size={14} className="shrink-0" />,
  full: <LayoutGrid size={14} className="shrink-0" />,
  ai: <BrainCircuit size={14} className="shrink-0" />,
  notifications: <Bell size={14} className="shrink-0" />,
  maintenance: <RotateCcw size={14} className="shrink-0" />,
  achievements: <Trophy size={14} className="shrink-0" />,
};

/** Sidebar/content order for the settings tabs. */
const TAB_ORDER: Tab[] = [
  'general',
  'clipboard',
  'security',
  'folders',
  'compact',
  'full',
  'ai',
  'notifications',
  'maintenance',
  'achievements',
];

const TAB_COMPONENTS: Record<Tab, ComponentType> = {
  general: GeneralTab,
  clipboard: ClipboardTab,
  security: SecurityTab,
  folders: FoldersTab,
  compact: CompactTab,
  full: FullTab,
  ai: AiTab,
  notifications: NotificationsTab,
  maintenance: MaintenanceTab,
  achievements: AchievementsTab,
};

/**
 * One tabpanel per settings tab (APG pattern): the sidebar tab controls this
 * wrapper, and only the active one is mounted. In search mode every section
 * renders bare under its heading, with no tabpanel role, as before.
 */
function SettingsTabPanel({
  tab,
  activeTab,
  searchMode,
  children,
}: {
  tab: Tab;
  activeTab: Tab;
  searchMode: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  if (searchMode) return <>{children}</>;
  if (tab !== activeTab) return null;
  const headerHelp =
    tab === 'achievements'
      ? {
          title: t('settings.achievementsLocalOnly'),
          description: t('settings.achievementsLocalOnlyDesc'),
        }
      : null;
  return (
    <div
      role="tabpanel"
      id={`settings-panel-${tab}`}
      aria-labelledby={`settings-tab-${tab}`}
      tabIndex={0}
      className="space-y-8"
    >
      <header className="space-y-1.5 border-b border-border pb-3">
        <div className="flex items-center gap-1.5">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-primary">
            {TAB_ICONS[tab]}
            {t(SETTINGS_TAB_LABEL_KEYS[tab])}
          </h2>
          {headerHelp && (
            <Tooltip
              label={
                <span className="block max-w-[260px] whitespace-normal text-left">
                  <span className="block font-semibold">{headerHelp.title}</span>
                  <span className="mt-1 block font-normal leading-relaxed opacity-80">
                    {headerHelp.description}
                  </span>
                </span>
              }
              placement="bottom"
            >
              <button
                type="button"
                aria-label={headerHelp.title}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <HelpCircle size={14} aria-hidden="true" />
              </button>
            </Tooltip>
          )}
        </div>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {t(SETTINGS_TAB_DESCRIPTION_KEYS[tab])}
        </p>
      </header>
      {children}
    </div>
  );
}

/**
 * Wrap query-token occurrences inside an element's text nodes with
 * <mark> highlights. Matching is accent/case-insensitive with per-character
 * normalization, so indices align between the original and compared text.
 * Returns the touched elements so they can be restored later.
 */
const highlightTokens = (element: HTMLElement, tokens: string[]): HTMLElement[] => {
  const touched: HTMLElement[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
  for (const node of textNodes) {
    const text = node.textContent ?? '';
    if (!text.trim()) continue;
    const chars = [...text];
    const normStr = chars.map((c) => normalizeForSearch(c)).join('');
    const ranges: [number, number][] = [];
    for (const token of tokens) {
      if (!token) continue;
      let at = normStr.indexOf(token);
      while (at !== -1) {
        ranges.push([at, at + token.length]);
        at = normStr.indexOf(token, at + token.length);
      }
    }
    if (!ranges.length) continue;
    ranges.sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const range of ranges) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push([range[0], range[1]]);
    }
    const frag = document.createDocumentFragment();
    let pos = 0;
    for (const [start, end] of merged) {
      if (start > pos) frag.appendChild(document.createTextNode(chars.slice(pos, start).join('')));
      const mark = document.createElement('mark');
      mark.className = 'settings-search-mark';
      mark.textContent = chars.slice(start, end).join('');
      frag.appendChild(mark);
      pos = end;
    }
    if (pos < chars.length) {
      frag.appendChild(document.createTextNode(chars.slice(pos).join('')));
    }
    node.replaceWith(frag);
    touched.push(element);
  }
  return touched;
};

/** Undo highlightTokens: unwrap every mark back into plain text nodes. */
const restoreHighlights = (rootElement: HTMLElement) => {
  rootElement.querySelectorAll('mark.settings-search-mark').forEach((mark) => {
    mark.replaceWith(document.createTextNode(mark.textContent ?? ''));
  });
  rootElement.normalize();
};

export function SettingsPanel({ settings: initialSettings, onClose }: SettingsPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const resolved = resolveSettingsTab(tabParam);
      if (resolved) {
        return resolved;
      }
    }
    return 'general';
  });
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [_historySize, setHistorySize] = useState<number>(0);
  const [dbSizeBytes, setDbSizeBytes] = useState<number | null>(null);
  const [storageUsage, setStorageUsage] = useState<StorageUsage | null>(null);
  const [recordingTarget, setRecordingTarget] = useState<'hotkey' | 'view_mode_hotkey' | null>(
    null
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeyDirty, setApiKeyDirty] = useState(false);
  const [lockStatus, setLockStatus] = useState<AppLockStatus | null>(null);
  const [lockMode, setLockMode] = useState<'pin' | 'password'>('pin');
  const [lockSecret, setLockSecret] = useState('');
  const [lockConfirm, setLockConfirm] = useState('');
  const [lockCurrent, setLockCurrent] = useState('');
  const lockMismatch =
    lockSecret.length > 0 && lockConfirm.length > 0 && lockSecret !== lockConfirm;
  // One delegated text-field menu for every editable field on this surface.
  const textFieldMenu = useDelegatedTextFieldContextMenu();
  const [lockBusy, setLockBusy] = useState(false);
  const [showChangeSecret, setShowChangeSecret] = useState(false);
  const [recoveryKeyModal, setRecoveryKeyModal] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [appVersion, setAppVersion] = useState('');
  const [monitorList, setMonitorList] = useState<MonitorChoice[]>([]);
  const [monitorsLoaded, setMonitorsLoaded] = useState(false);
  const [dataDirectory, setDataDirectory] = useState<string | null>(null);
  const [autoBackupStatus, setAutoBackupStatus] = useState<{
    state: AutoBackupStatus;
    message: string;
    fileName?: string;
  }>({ state: 'idle', message: '' });
  const [autoBackups, setAutoBackups] = useState<AutomaticBackupEntry[]>([]);
  const [autoBackupsStatus, setAutoBackupsStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  );

  const refreshAutoBackups = useCallback(async () => {
    setAutoBackupsStatus('loading');
    try {
      const entries = await invoke<AutomaticBackupEntry[]>('list_automatic_backups');
      setAutoBackups(entries);
      setAutoBackupsStatus('ready');
    } catch (error) {
      console.error('Failed to list automatic backups:', error);
      setAutoBackupsStatus('error');
    }
  }, []);

  // Reload the list when the window opens and whenever the chosen folder changes.
  useEffect(() => {
    void refreshAutoBackups();
  }, [refreshAutoBackups, settings.auto_backup_folder]);

  useEffect(() => {
    getVersion().then(setAppVersion);
    invoke<string>('get_data_dir_path').then(setDataDirectory).catch(console.error);
    let disposed = false;
    const refreshMonitors = () => {
      invoke<MonitorChoice[]>('get_monitors')
        .then((monitors) => {
          if (!disposed) {
            setMonitorList(monitors);
          }
        })
        .catch(console.error)
        .finally(() => {
          if (!disposed) {
            setMonitorsLoaded(true);
          }
        });
    };
    refreshMonitors();
    const unlistenMonitorFocus = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) {
        refreshMonitors();
      }
    });

    // Initial pause state
    invoke<boolean>('is_clipboard_monitoring_paused').then(setIsPaused).catch(console.error);
    invoke<AppLockStatus>('get_app_lock_status')
      .then((s) => {
        setLockStatus(s);
        setLockMode(s.mode === 'password' ? 'password' : 'pin');
      })
      .catch(console.error);

    return () => {
      disposed = true;
      unlistenMonitorFocus.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const unlisten = listen<string>('open-tab', (event) => {
      const resolved = resolveSettingsTab(event.payload);
      if (resolved) {
        setActiveTab(resolved);
      }
    });
    const unlistenPause = listen<boolean>('clipboard-pause-changed', (event) => {
      setIsPaused(event.payload);
    });
    const unlistenLock = listen<AppLockStatus>('app-lock-changed', (event) => {
      setLockStatus(event.payload);
      setLockMode(event.payload.mode === 'password' ? 'password' : 'pin');
    });
    return () => {
      unlisten.then((f) => f());
      unlistenPause.then((f) => f());
      unlistenLock.then((f) => f());
    };
  }, []);

  const openDataDir = async () => {
    try {
      const dataDir = await invoke<string>('get_data_dir_path');
      await invoke('show_item_in_folder', { path: dataDir });
    } catch (e) {
      console.error('Failed to open data dir:', e);
      toast.error(t('settings.failedToOpenDataDir'));
    }
  };

  const selectAutoBackupFolder = async () => {
    try {
      const folder = await invoke<string>('pick_folder');
      if (folder) {
        updateSetting('auto_backup_folder', folder);
      }
    } catch (error) {
      if (error !== 'No folder selected') {
        toast.error(t('settings.autoBackupFolderSelectFailed', { error }));
      }
    }
  };

  const [localApiKey, setLocalApiKey] = useState('');
  const [localBaseUrl, setLocalBaseUrl] = useState(initialSettings.ai_base_url || '');
  const [localModel, setLocalModel] = useState(initialSettings.ai_model || 'gpt-5.6-luna');
  const [isCustomModel, setIsCustomModel] = useState(() => {
    const provider = initialSettings.ai_provider || 'openai';
    const models = PROVIDER_MODELS[provider] || PROVIDER_MODELS.custom;
    return !models.some((m) => m.value === initialSettings.ai_model);
  });
  // Folder Management State
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);

  const toggleMaximize = async () => {
    const win = getCurrentWindow();
    await win.toggleMaximize();
    const maximized = await win.isMaximized();
    setIsMaximized(maximized);
  };

  useEffect(() => {
    const win = getCurrentWindow();
    win.isMaximized().then(setIsMaximized);
  }, []);

  // Apply theme immediately when settings.theme changes
  const effectiveTheme = useTheme(settings.theme, settings.tint);

  // i18n hook
  const { i18n, t } = useTranslation();
  const defaultAutoBackupFolder = dataDirectory
    ? `${dataDirectory.replace(/[\\/]+$/, '')}\\Backups`
    : t('settings.autoBackupDefaultFolder');

  // ── Settings search ────────────────────────────────────────────────────
  const searchInputRef = useRef<HTMLInputElement>(null);
  const settingsContentRef = useRef<HTMLDivElement>(null);
  const matchRowsRef = useRef<HTMLElement[]>([]);
  const matchCursorRef = useRef(0);
  const highlightedRef = useRef<HTMLElement[]>([]);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [searchVisibleCount, setSearchVisibleCount] = useState(0);
  const [searchActiveAnnouncement, setSearchActiveAnnouncement] = useState('');

  // While a query is active every tab renders at once and the layout effect
  // below hides non-matching rows, leaving the real, editable controls in
  // place (CyberSnap-style results view). Clicking a sidebar tab clears it.
  const searchMode = settingsQuery.trim().length > 0;

  const selectTab = useCallback((tab: Tab) => {
    setSettingsQuery('');
    setActiveTab(tab);
  }, []);

  // Move focus and activation with arrows across sidebar tabs (APG tablist).
  const handleTabListKeyDown = (e: React.KeyboardEvent) => {
    const keys = ['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-settings-tab]')
    );
    if (!buttons.length) return;
    e.preventDefault();
    const current = buttons.findIndex((b) => b === document.activeElement);
    let next: number;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else {
      const delta = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      next = (current + delta + buttons.length) % buttons.length;
    }
    const tab = buttons[next]?.dataset.settingsTab as Tab | undefined;
    if (tab) {
      selectTab(tab);
      buttons[next]?.focus();
    }
  };

  // Focus the search bar as soon as the settings window opens
  useEffect(() => {
    const timer = setTimeout(() => searchInputRef.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, []);

  // Ctrl+F focuses the settings search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Esc closes the settings window (suite standard). The search box consumes
  // Esc first while it has a query (clears it), and hotkey recording owns the key.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (recordingTarget) return;
      if (
        searchInputRef.current &&
        document.activeElement === searchInputRef.current &&
        settingsQuery
      )
        return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, recordingTarget, settingsQuery]);

  // Synchronous search over the settings index — the registry is tiny, so
  // matching on every keystroke inside useLayoutEffect avoids any flicker
  // between pending and settled results.
  const searchMatches = useMemo(() => matchSettings(settingsQuery), [settingsQuery]);

  // In search mode every tab is mounted at once. Everything inside the
  // content area is hidden first, then only the ancestor path of each
  // matching row is revealed — so intro paragraphs, dynamic lists and
  // sections without matches disappear as a whole (CyberSnap-style results
  // view with the real, editable controls). Rows are identified by their
  // localized label text, so no per-row ids are needed.
  useLayoutEffect(() => {
    const root = settingsContentRef.current;
    if (!root) return;

    // Undo the previous pass's highlight wrappers
    for (const el of highlightedRef.current) restoreHighlights(el);
    highlightedRef.current = [];

    if (!searchMode) {
      // Exiting search: the tab that stays mounted may still carry hidden
      // classes from the filtered view, so restore them all.
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        el.classList.remove('hidden');
      }
      matchRowsRef.current = [];
      matchCursorRef.current = 0;
      return;
    }

    const norm = (value: string | null) => normalizeForSearch(value ?? '');
    const tokens = normalizeForSearch(settingsQuery.trim()).split(/\s+/).filter(Boolean);

    // 1) Hide everything inside the content area, except the empty state
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      if (el.closest('[data-search-empty]')) continue;
      el.classList.add('hidden');
    }

    const reveal = (el: Element | null) => {
      let node: HTMLElement | null = el as HTMLElement | null;
      while (node && node !== root) {
        node.classList.remove('hidden');
        node = node.parentElement;
      }
    };

    // 2) Reveal the path of every matching entry. Each entry resolves to its
    // row INSIDE its own tab region (delimited by the tab headers), so rows
    // from other tabs with identical labels can never collide.
    const headings = Array.from(root.querySelectorAll<HTMLElement>('h2[data-search-tab]'));
    const labelSpans = Array.from(
      root.querySelectorAll<HTMLElement>('span.text-sm.font-medium')
    ).filter((el) => el.children.length === 0 && norm(el.textContent));

    const visibleRows: HTMLElement[] = [];
    for (const entry of searchMatches) {
      const tabIdx = headings.findIndex((h) => h.dataset.searchTab === entry.tab);
      if (tabIdx === -1) continue;
      const tabHeader = headings[tabIdx];
      const nextHeader = headings[tabIdx + 1] ?? null;
      const inRegion = (el: HTMLElement) =>
        Boolean(tabHeader.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (!nextHeader ||
          Boolean(nextHeader.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING));

      const normLabel = norm(t(entry.labelKey));
      if (!normLabel) continue;
      let label =
        labelSpans.find((el) => inRegion(el) && norm(el.textContent) === normLabel) ?? null;
      if (!label && normLabel === norm(t(SETTINGS_TAB_LABEL_KEYS[entry.tab]))) {
        // Tab-level entry (e.g. Achievements): the search heading itself is
        // the row that anchors the whole tab panel below it.
        label = tabHeader;
      }
      if (!label) {
        // Fallback for rows whose title is not a text-sm/font-medium span
        // (switch subtitles, section headings): any leaf element in the
        // tab region carrying exactly the localized label text.
        label =
          Array.from(root.querySelectorAll<HTMLElement>('span, p, h2, h3, h4')).find(
            (el) => inRegion(el) && el.children.length === 0 && norm(el.textContent) === normLabel
          ) ?? null;
      }
      if (!label) {
        console.warn('[SettingsSearch] row not found for', entry.labelKey);
        continue;
      }
      let row: HTMLElement =
        label.closest<HTMLElement>('[class*="p-3"], [class*="p-4"], label') ?? label;
      if (label.hasAttribute('data-search-tab')) {
        // Tab-level entries (e.g. Achievements): reveal the panel that
        // follows the search heading, never the whole content area.
        row = (label.nextElementSibling as HTMLElement | null) ?? row;
      } else if (/^H[2-4]$/.test(label.tagName)) {
        // Section entries: reveal the whole section (heading and body), even
        // when SettingsSection wraps the heading in its own header container.
        row = label.closest<HTMLElement>('section') ?? label.parentElement ?? row;
      }
      if (entry.revealCard) {
        // Section-level features (App Lock): reveal the whole card so its
        // related controls and notes show together with the label.
        row = label.closest<HTMLElement>('[class*="bg-card"]') ?? row;
      }
      if (row.tagName === 'LABEL' && row.parentElement) {
        // Stacked label+control rows: expand to the dedicated wrapper so the
        // control shows with its label, but only when it wraps a single row.
        const parent = row.parentElement;
        if (parent !== root && parent.querySelectorAll(':scope > label').length === 1) {
          row = parent;
        }
      }
      reveal(row);
      row.querySelectorAll<HTMLElement>('*').forEach((d) => d.classList.remove('hidden'));
      reveal(tabHeader);
      // Highlight the query tokens inside the row's label and description
      const desc = row.querySelector<HTMLElement>('p.text-xs, span.text-xs');
      for (const textEl of [label, desc]) {
        if (textEl) {
          highlightedRef.current.push(...highlightTokens(textEl, tokens));
        }
      }
      visibleRows.push(row);
    }

    // 3) Collapse revealed framed containers whose every child ended up
    // hidden: their padding and border would otherwise show as a small bump.
    for (let pass = 0; pass < 2; pass += 1) {
      root
        .querySelectorAll<HTMLElement>(
          'div[class*="bg-card"], div[class*="bg-secondary"], div[class*="rounded-xl"]'
        )
        .forEach((card) => {
          if (card.classList.contains('hidden') || !card.children.length) return;
          const children = Array.from(card.children) as HTMLElement[];
          if (children.every((c) => c.classList.contains('hidden'))) {
            card.classList.add('hidden');
          }
        });
    }
    matchRowsRef.current = visibleRows;
    setSearchVisibleCount(visibleRows.length);
  }, [searchMode, searchMatches, settingsQuery, i18n.language, t]);

  const scrollToMatch = (index: number) => {
    const rows = matchRowsRef.current;
    if (!rows.length) return;
    const clamped = ((index % rows.length) + rows.length) % rows.length;
    matchCursorRef.current = clamped;
    const row = rows[clamped];
    const labelText = row.querySelector('span, p, h3')?.textContent?.trim().slice(0, 80) ?? '';
    setSearchActiveAnnouncement(labelText ? `${labelText} (${clamped + 1}/${rows.length})` : '');
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.remove('settings-row-flash');
    // Force a reflow so consecutive flashes restart the animation
    void row.offsetWidth;
    row.classList.add('settings-row-flash');
    row.addEventListener('animationend', () => row.classList.remove('settings-row-flash'), {
      once: true,
    });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (settingsQuery) {
        setSettingsQuery('');
      } else {
        searchInputRef.current?.blur();
      }
      return;
    }
    if (!searchMode || !matchRowsRef.current.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      scrollToMatch(matchCursorRef.current + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      scrollToMatch(matchCursorRef.current - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      scrollToMatch(matchCursorRef.current);
      matchRowsRef.current[matchCursorRef.current]
        ?.querySelector<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]'
        )
        ?.focus();
    }
  };
  // ── End settings search ────────────────────────────────────────────────

  // ── Saved indicator ─────────────────────────────────────────────────────
  const [savedVisible, setSavedVisible] = useState(false);
  // Bumped on every completed settings write so the sidebar hairline replays
  // its green pulse per save action (suite standard).
  const [savePulse, setSavePulse] = useState(0);
  const savePulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showSaved = useCallback(() => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    setSavedVisible(true);
    savedTimerRef.current = setTimeout(() => setSavedVisible(false), 2200);
    setSavePulse((p) => p + 1);
    if (savePulseTimerRef.current) clearTimeout(savePulseTimerRef.current);
    savePulseTimerRef.current = setTimeout(() => setSavePulse(0), 1600);
  }, []);
  useEffect(
    () => () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (savePulseTimerRef.current) clearTimeout(savePulseTimerRef.current);
    },
    []
  );
  // ── End saved indicator ─────────────────────────────────────────────────

  const handleTogglePause = () => {
    invoke('toggle_clipboard_monitoring').catch(console.error);
  };

  const lockErrorText = (err: unknown) => {
    const text = String(err);
    if (text.includes('APP_LOCK_WEAK_SECRET')) return t('appLock.errors.weak');
    if (text.includes('APP_LOCK_INVALID_SECRET')) return t('appLock.errors.invalid');
    if (text.includes('APP_LOCK_CONFIRM_MISMATCH') || text.includes('APP_LOCK_MISMATCH')) {
      return t('appLock.errors.mismatch');
    }
    if (text.includes('APP_LOCK_RATE_LIMITED')) return t('appLock.errors.rateLimited');
    if (text.includes('APP_LOCK_ALREADY_ENABLED')) return t('settings.appLockEnabledToast');
    if (text.includes('APP_LOCK_NO_RECOVERY_KEY')) return t('appLock.errors.noRecoveryKey');
    return t('appLock.errors.generic');
  };

  const handleEnableLock = async () => {
    setLockBusy(true);
    try {
      const result = await invoke<AppLockKeyResult>('enable_app_lock', {
        mode: lockMode,
        secret: lockSecret,
        confirm: lockConfirm,
      });
      setLockStatus(result.status);
      setLockSecret('');
      setLockConfirm('');
      setRecoveryKeyModal(result.recovery_key);
      toast.success(t('settings.appLockEnabledToast'));
    } catch (err) {
      toast.error(lockErrorText(err));
    } finally {
      setLockBusy(false);
    }
  };

  const handleRotateRecoveryKey = async () => {
    if (!lockCurrent.trim()) {
      toast.error(t('settings.appLockRecoveryKeyNeedSecret'));
      return;
    }
    setLockBusy(true);
    try {
      const result = await invoke<AppLockKeyResult>('rotate_app_lock_recovery_key', {
        secret: lockCurrent,
      });
      setLockStatus(result.status);
      setRecoveryKeyModal(result.recovery_key);
      toast.success(t('settings.appLockRecoveryKeyCreatedToast'));
    } catch (err) {
      toast.error(lockErrorText(err));
    } finally {
      setLockBusy(false);
    }
  };

  const handleDisableLock = async () => {
    setLockBusy(true);
    try {
      const next = await invoke<AppLockStatus>('disable_app_lock', { secret: lockCurrent });
      setLockStatus(next);
      setLockCurrent('');
      setLockSecret('');
      setLockConfirm('');
      toast.success(t('settings.appLockDisabledToast'));
    } catch (err) {
      toast.error(lockErrorText(err));
    } finally {
      setLockBusy(false);
    }
  };

  const handleChangeLockSecret = async () => {
    setLockBusy(true);
    try {
      const next = await invoke<AppLockStatus>('change_app_lock_secret', {
        currentSecret: lockCurrent,
        newSecret: lockSecret,
        confirm: lockConfirm,
        mode: lockMode,
      });
      setLockStatus(next);
      setLockCurrent('');
      setLockSecret('');
      setLockConfirm('');
      setShowChangeSecret(false);
      toast.success(t('settings.appLockChangedToast'));
    } catch (err) {
      toast.error(lockErrorText(err));
    } finally {
      setLockBusy(false);
    }
  };

  // Generic handler for immediate settings updates
  const updateSettings = async (updates: Partial<Settings>) => {
    // Determine the next state before updating React state
    setSettings((prev) => {
      const newSettings = { ...prev, ...updates };

      // Schedule async actions - we use newSettings which is local to this scope
      // This avoids race conditions with 'settings' variable
      (async () => {
        try {
          await invoke('save_settings', { settings: newSettings });
          if ('hotkey' in updates) {
            await invoke('register_global_shortcut', { hotkey: updates.hotkey || '' });
          }
          if ('round_corners' in updates || 'theme' in updates) {
            await invoke('refresh_window');
          }
        } catch (error) {
          console.error(`Failed to save settings:`, error);
          toast.error(
            t(
              'startup_with_windows' in updates
                ? 'settings.startupFailedToSave'
                : 'settings.failedToSave'
            )
          );
          if ('startup_with_windows' in updates) {
            try {
              const fresh = await invoke<Settings>('get_settings');
              setSettings((prev) => ({
                ...prev,
                startup_with_windows: fresh.startup_with_windows,
              }));
            } catch (refreshError) {
              console.error('Failed to refresh startup state:', refreshError);
            }
          }
        }
      })();

      // Feedback for changes

      const keys = Object.keys(updates);
      if (keys.length === 1) {
        const key = keys[0] as keyof Settings;
        if (key !== 'theme' && key !== 'startup_with_windows') {
          showSaved();
        }
      } else if (keys.length > 1) {
        if (keys.includes('ai_provider' as any)) {
          showSaved();
        } else {
          toast.success(t('settings.layoutRestored'));
        }
      }

      return newSettings;
    });
  };

  // Latest-value ref: the mount migration below must not depend on this handler,
  // which is rebuilt with the component.
  const updateSettingsRef = useRef(updateSettings);
  updateSettingsRef.current = updateSettings;

  const updateSetting = (key: keyof Settings, value: any) => {
    updateSettings({ [key]: value });
  };

  const changeUpdateNotifications = async (enabled: boolean) => {
    try {
      await invoke('set_update_notifications', { enabled });
      showSaved();
    } catch (error) {
      console.error('Failed to save update notifications:', error);
      toast.error(t('settings.failedToSave'));
    }
  };

  const handleRunAutomaticBackup = async () => {
    if (autoBackupStatus.state === 'working') {
      return;
    }

    setAutoBackupStatus({
      state: 'working',
      message: t('settings.autoBackupInProgress'),
    });

    try {
      const path = await invoke<string>('run_automatic_backup_now');
      const fileName = path.split(/[\\/]/).pop();
      setAutoBackupStatus({
        state: 'success',
        message: t('settings.autoBackupSaved'),
        fileName,
      });
      void refreshAutoBackups();
    } catch (error) {
      console.error('Automatic backup failed:', error);
      const isAlreadyRunning = isBackupInProgress(error);
      setAutoBackupStatus({
        state: 'error',
        message: isAlreadyRunning
          ? t('settings.autoBackupInProgress')
          : t('settings.autoBackupFailed'),
      });
    }
  };

  const openAutomaticBackupFolder = async () => {
    try {
      await invoke('open_automatic_backup_folder');
    } catch (error) {
      console.error('Could not open automatic backup folder:', error);
      toast.error(t('settings.autoBackupFolderOpenFailed'));
    }
  };

  // Use use-shortcut-recorder for recording (shows current keys held in real-time)
  const {
    shortcut,
    savedShortcut,
    startRecording: startRecordingLib,
    stopRecording: stopRecordingLib,
    clearLastRecording,
  } = useShortcutRecorder({
    minModKeys: 1, // Require at least one modifier
  });

  // Start recording mode
  const handleStartRecording = (target: 'hotkey' | 'view_mode_hotkey') => {
    setRecordingTarget(target);
    startRecordingLib();
  };

  const [ignoredApps, setIgnoredApps] = useState<string[]>([]);
  const [newIgnoredApp, setNewIgnoredApp] = useState('');

  // Confirmation Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    action: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: '',
    message: '',
    action: async () => {},
  });
  const openConfirm = useCallback((request: ConfirmRequest) => {
    setConfirmDialog({ isOpen: true, ...request });
  }, []);

  const requestRestoreAutoBackup = useCallback(
    (entry: AutomaticBackupEntry) => {
      openConfirm({
        title: t('settings.autoBackupRestoreTitle'),
        message: t('settings.autoBackupRestoreMessage', {
          date: formatBackupDate(entry.created_at, i18n.language),
        }),
        action: async () => {
          const id = toast.loading(t('settings.autoBackupRestoring'));
          try {
            await invoke('restore_automatic_backup', { fileName: entry.file_name });
            toast.success(t('settings.restoreComplete'), { id });
            setTimeout(() => window.location.reload(), 1500);
          } catch (error) {
            toast.error(t('settings.importFailed', { error }), { id });
          }
        },
      });
    },
    [i18n.language, openConfirm, t]
  );
  const loadFolders = async () => {
    try {
      const data = await invoke<FolderItem[]>('get_folders');
      setFolders(data);
    } catch (error) {
      console.error('Failed to load folders:', error);
    }
  };

  useEffect(() => {
    invoke<number>('get_clipboard_history_size').then(setHistorySize).catch(console.error);
    invoke<string[]>('get_ignored_apps').then(setIgnoredApps).catch(console.error);
    loadFolders();

    // Auto-migrate Kimi legacy base URL from .cn to .ai if currently set
    if (
      initialSettings.ai_provider === 'kimi' &&
      initialSettings.ai_base_url === 'https://api.moonshot.cn/v1'
    ) {
      updateSettingsRef.current({
        ai_base_url: 'https://api.moonshot.ai/v1',
      });
      setLocalBaseUrl('https://api.moonshot.ai/v1');
    }
  }, [initialSettings.ai_provider, initialSettings.ai_base_url]);

  useEffect(() => {
    if (activeTab !== 'maintenance') return;
    const refreshStorageUsage = () => {
      invoke<StorageUsage>('get_storage_usage')
        .then((usage) => {
          setStorageUsage(usage);
          setDbSizeBytes(usage.database_bytes);
        })
        .catch(() => {
          setStorageUsage(null);
          setDbSizeBytes(null);
        });
    };
    refreshStorageUsage();
    const unlisten = listen('clipboard-change', refreshStorageUsage);
    return () => {
      unlisten.then((cleanup) => cleanup());
    };
  }, [activeTab]);

  const addAppToIgnored = async (appName: string) => {
    const trimmed = appName.trim();
    if (!trimmed) return;
    try {
      await invoke('add_ignored_app', { appName: trimmed });
      setIgnoredApps((prev) => {
        if (prev.includes(trimmed)) return prev;
        return [...prev, trimmed].sort();
      });
      toast.success(t('settings.addedToIgnored', { name: trimmed }));
    } catch (e) {
      toast.error(t('settings.failedToAddIgnored', { error: e }));
      console.error(e);
    }
  };

  const handleAddIgnoredApp = async () => {
    if (!newIgnoredApp.trim()) return;
    await addAppToIgnored(newIgnoredApp);
    setNewIgnoredApp('');
  };

  const handleBrowseFile = async () => {
    try {
      const path = await invoke<string>('pick_file', {
        filterName: 'Executables',
        extensions: ['exe', 'app'],
      });
      if (path) {
        const filename = path.split(/[\\/]/).pop() || path;
        await addAppToIgnored(filename);
      }
    } catch (e) {
      console.log('File picker cancelled or failed', e);
    }
  };

  const handleRemoveIgnoredApp = async (app: string) => {
    try {
      await invoke('remove_ignored_app', { appName: app });
      setIgnoredApps((prev) => prev.filter((a) => a !== app));
      toast.success(t('settings.removedFromIgnored', { app }));
    } catch (e) {
      toast.error(t('settings.failedToRemoveIgnored', { error: e }));
      console.error(e);
    }
  };

  const requestRemoveIgnoredApp = (app: string) => {
    openConfirm({
      title: t('settings.removeIgnoredAppTitle'),
      message: t('settings.removeIgnoredAppDesc', { app }),
      action: async () => {
        await handleRemoveIgnoredApp(app);
      },
    });
  };

  const handleResetAchievementProgress = () => {
    openConfirm({
      title: t('settings.resetProgress'),
      message: t('settings.resetProgressConfirm'),
      action: async () => {
        try {
          await invoke('reset_achievement_progress');
          toast.success(t('settings.progressReset'));
        } catch (error) {
          toast.error(t('settings.progressResetFailed', { error }));
        }
      },
    });
  };

  const confirmClearHistory = () => {
    openConfirm({
      title: t('settings.clearHistory'),
      message: t('settings.clearHistoryMessage'),
      action: async () => {
        try {
          await invoke('clear_all_clips');
          await emit('clipboard-change');
          setHistorySize(0);
          invoke<StorageUsage>('get_storage_usage')
            .then((usage) => {
              setStorageUsage(usage);
              setDbSizeBytes(usage.database_bytes);
            })
            .catch(() => {
              setStorageUsage(null);
              setDbSizeBytes(null);
            });
          toast.success(t('settings.clearHistorySuccess'));
        } catch (error) {
          console.error('Failed to clear history:', error);
          toast.error(t('settings.failedToClearHistory', { error }));
        }
      },
    });
  };

  // Folder Management Functions
  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      await invoke('create_folder', { name: newFolderName.trim(), icon: null, color: null });
      setNewFolderName('');
      await loadFolders();
      toast.success(t('settings.folderCreatedToast'));
    } catch (e) {
      toast.error(t('settings.failedToCreateFolder', { error: e }));
    }
  };

  const handleDeleteFolder = async (id: string) => {
    try {
      await invoke('delete_folder', { id });
      await loadFolders();
      toast.success(t('settings.folderDeletedToast'));
    } catch (e) {
      toast.error(t('settings.failedToDeleteFolder', { error: e }));
    }
  };

  const requestDeleteFolder = (folder: FolderItem) => {
    const message =
      (folder.item_count ?? 0) > 0
        ? t('confirm.deleteFolderWithClipsMessage', {
            name: folder.name,
            count: folder.item_count,
          })
        : t('confirm.deleteFolderEmptyMessage', { name: folder.name });

    openConfirm({
      title: t('confirm.deleteFolderTitle'),
      message,
      action: () => handleDeleteFolder(folder.id),
    });
  };

  const startRenameFolder = (folder: FolderItem) => {
    setEditingFolderId(folder.id);
    setRenameValue(folder.name);
  };

  const saveRenameFolder = async () => {
    if (!editingFolderId || !renameValue.trim()) return;
    try {
      await invoke('rename_folder', { id: editingFolderId, name: renameValue.trim() });
      setEditingFolderId(null);
      setRenameValue('');
      await loadFolders();
      toast.success(t('settings.folderRenamedToast'));
    } catch (e) {
      toast.error(t('settings.failedToRenameFolder', { error: e }));
    }
  };

  // Format shortcut array into Tauri-compatible string
  const formatHotkey = (keys: string[]): string => {
    return keys
      .map((k) => {
        if (k === 'Control') return 'Ctrl';
        if (k === 'Alt') return 'Alt';
        if (k === 'Shift') return 'Shift';
        if (k === 'Meta') return 'Cmd';
        if (k.startsWith('Key')) return k.slice(3);
        if (k.startsWith('Digit')) return k.slice(5);
        return k;
      })
      .join('+');
  };

  const handleSaveHotkey = async () => {
    if (savedShortcut.length > 0 && recordingTarget) {
      const newHotkey = formatHotkey(savedShortcut);
      await updateSetting(recordingTarget, newHotkey);
    }
    stopRecordingLib();
    setRecordingTarget(null);
  };

  const handleCancelRecording = () => {
    stopRecordingLib();
    clearLastRecording();
    setRecordingTarget(null);
  };

  const handleClearHotkey = (target: 'hotkey' | 'view_mode_hotkey') => {
    updateSetting(target, '');
  };

  const handleRestoreHotkey = (target: 'hotkey' | 'view_mode_hotkey') => {
    const defaultValue =
      target === 'hotkey' ? DEFAULT_SHOW_HIDE_HOTKEY : DEFAULT_TOGGLE_VIEW_HOTKEY;
    updateSetting(target, defaultValue);
  };

  return (
    <SettingsTabsContext.Provider
      value={{
        settings,
        initialSettings,
        updateSetting,
        updateSettings,
        openConfirm,
        effectiveTheme,
        changeUpdateNotifications,
        recordingTarget,
        shortcut,
        savedShortcut,
        formatHotkey,
        handleStartRecording,
        handleSaveHotkey,
        handleCancelRecording,
        handleClearHotkey,
        handleRestoreHotkey,
        isPaused,
        handleTogglePause,
        lockStatus,
        lockMode,
        setLockMode,
        lockSecret,
        setLockSecret,
        lockConfirm,
        setLockConfirm,
        lockCurrent,
        setLockCurrent,
        lockMismatch,
        lockBusy,
        showChangeSecret,
        setShowChangeSecret,
        handleEnableLock,
        handleDisableLock,
        handleChangeLockSecret,
        handleRotateRecoveryKey,
        ignoredApps,
        newIgnoredApp,
        setNewIgnoredApp,
        handleAddIgnoredApp,
        handleBrowseFile,
        requestRemoveIgnoredApp,
        folders,
        newFolderName,
        setNewFolderName,
        handleCreateFolder,
        requestDeleteFolder,
        editingFolderId,
        setEditingFolderId,
        renameValue,
        setRenameValue,
        startRenameFolder,
        saveRenameFolder,
        showApiKey,
        setShowApiKey,
        apiKeyDirty,
        setApiKeyDirty,
        localApiKey,
        setLocalApiKey,
        localBaseUrl,
        setLocalBaseUrl,
        localModel,
        setLocalModel,
        isCustomModel,
        setIsCustomModel,
        monitorList,
        monitorsLoaded,
        storageUsage,
        dbSizeBytes,
        dataDirectory,
        defaultAutoBackupFolder,
        autoBackupStatus,
        autoBackups,
        autoBackupsStatus,
        openDataDir,
        selectAutoBackupFolder,
        openAutomaticBackupFolder,
        handleRunAutomaticBackup,
        refreshAutoBackups,
        requestRestoreAutoBackup,
        confirmClearHistory,
        handleResetAchievementProgress,
      }}
    >
      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        onConfirm={async () => {
          await confirmDialog.action();
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        }}
        onCancel={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
      />
      {recoveryKeyModal && (
        <AppLockRecoveryKeyDialog
          recoveryKey={recoveryKeyModal}
          onClose={() => setRecoveryKeyModal(null)}
        />
      )}
      {textFieldMenu.menuPos && (
        <ContextMenu
          x={textFieldMenu.menuPos.x}
          y={textFieldMenu.menuPos.y}
          options={textFieldMenu.options}
          onClose={textFieldMenu.closeMenu}
        />
      )}
      <div
        className="flex h-full select-none flex-col bg-background text-foreground"
        onContextMenu={textFieldMenu.onContextMenu}
      >
        {/* Header */}
        <div
          data-tauri-drag-region
          className="relative flex cursor-default items-center justify-between border-b border-border bg-transparent px-4 py-3"
        >
          <div className="z-10 flex min-w-0 items-center">
            <Tooltip label={t('common.openAbout')} placement="bottom">
              <button
                type="button"
                className="no-drag -ml-1.5 flex min-w-0 items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/60"
                aria-label={t('common.openAbout')}
                onClick={(e) => {
                  e.stopPropagation();
                  invoke('open_about').catch(console.error);
                }}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <BrandIcon className="h-5 w-5 shrink-0 select-none" />
                <BrandWordmark className="leading-5" />
              </button>
            </Tooltip>
          </div>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <h1 className="max-w-[46%] truncate text-[14px] font-semibold tracking-tight text-foreground">
              {t('settings.title')}
            </h1>
          </div>
          <div className="z-10 flex items-center gap-1">
            <TitleBarMenu iconSize={15} variant="settings" />
            <Tooltip label={t('common.minimize')} placement="bottom">
              <button
                type="button"
                onClick={async () => {
                  const win = getCurrentWindow();
                  await win.minimize();
                }}
                className="icon-button flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-accent/50"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <Minus size={14} className="opacity-70" />
              </button>
            </Tooltip>
            <Tooltip
              label={isMaximized ? t('common.restore') : t('common.maximize')}
              placement="bottom"
            >
              <button
                type="button"
                onClick={toggleMaximize}
                className="icon-button flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-accent/50"
                onMouseDown={(e) => e.stopPropagation()}
              >
                {isMaximized ? (
                  <Square size={14} className="opacity-70" />
                ) : (
                  <Maximize2 size={14} className="opacity-70" />
                )}
              </button>
            </Tooltip>
            <Tooltip label={t('common.close')} placement="bottom">
              <button
                type="button"
                onClick={onClose}
                aria-label={t('common.close')}
                className="icon-button flex h-8 w-8 items-center justify-center rounded-md transition-colors hover:bg-destructive/20 hover:text-destructive"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <X size={20} />
              </button>
            </Tooltip>
          </div>
        </div>

        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar */}
          <div className="flex w-[210px] flex-shrink-0 flex-col border-r border-border bg-transparent">
            <div className="custom-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-3.5">
              {/* Settings search — sticky so it stays visible while scrolling tabs */}
              <div className="sticky top-0 z-20 bg-background pb-2 pt-0.5">
                <div className="search-field flex items-center">
                  <Search size={13} className="search-icon ml-2.5" aria-hidden="true" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={settingsQuery}
                    onChange={(e) => setSettingsQuery(e.target.value)}
                    onKeyDown={handleSearchKeyDown}
                    placeholder={t('settings.searchPlaceholder')}
                    spellCheck={false}
                    aria-label={t('settings.searchPlaceholder')}
                    className="min-w-0 flex-1 bg-transparent py-1.5 pl-2 pr-7 text-[12px] text-foreground"
                  />
                  {settingsQuery && (
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setSettingsQuery('');
                        searchInputRef.current?.focus();
                      }}
                      aria-label={t('common.clearSearch', {})}
                      className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <X size={11} />
                    </button>
                  )}
                  <span className="search-underline" aria-hidden="true" />
                </div>
                {settingsQuery && (
                  <p role="status" className="mt-1 px-1 text-[11px] text-muted-foreground/70">
                    {searchMode
                      ? searchVisibleCount > 0
                        ? t('settings.searchResultsCount', { count: searchVisibleCount })
                        : t('settings.searchNoResults')
                      : ''}
                  </p>
                )}
                <p role="status" aria-live="polite" className="sr-only">
                  {searchActiveAnnouncement}
                </p>
              </div>
              <div
                role="tablist"
                aria-orientation="vertical"
                aria-label={t('common.settings')}
                onKeyDown={handleTabListKeyDown}
                className="flex flex-col gap-1"
              >
                {TAB_ORDER.map((tab) => (
                  <Fragment key={tab}>
                    {tab === 'achievements' && (
                      <div className="my-2 border-t border-border/70" role="separator" />
                    )}
                    <button
                      role="tab"
                      id={`settings-tab-${tab}`}
                      aria-controls={`settings-panel-${tab}`}
                      aria-selected={activeTab === tab}
                      data-settings-tab={tab}
                      onClick={() => selectTab(tab)}
                      className={clsx(
                        'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                        activeTab === tab
                          ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                          : 'border-l-[3px] border-transparent text-muted-foreground hover:bg-accent hover:text-foreground'
                      )}
                    >
                      {TAB_ICONS[tab]}
                      {t(SETTINGS_TAB_LABEL_KEYS[tab])}
                    </button>
                  </Fragment>
                ))}
              </div>
            </div>

            {/* Saved indicator + close — pinned to the bottom of the sidebar */}
            <div className="relative border-t border-border/60">
              <div className="px-2.5 pb-3 pt-2.5">
                {savePulse > 0 && (
                  <span
                    key={savePulse}
                    aria-hidden="true"
                    className="settings-save-separator-pulse"
                  />
                )}
                <div
                  aria-live="polite"
                  className={clsx(
                    'flex items-center justify-center gap-2 overflow-hidden transition-all duration-300',
                    savedVisible ? 'max-h-8 pb-2.5 opacity-100' : 'max-h-0 opacity-0'
                  )}
                >
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-primary opacity-40 blur-[3px]" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
                  </span>
                  <span className="text-[11px] font-semibold tracking-[0.14em] text-muted-foreground">
                    {t('settings.saved')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-border bg-transparent py-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  {t('common.close')}
                  <span className="flex h-4 min-w-[18px] items-center justify-center rounded-[3px] border border-border bg-secondary/70 px-[3px] text-[11px] font-semibold leading-none">
                    Esc
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Content Area */}
          <div
            ref={settingsContentRef}
            className="custom-scrollbar flex-1 overflow-y-auto p-6"
            style={{ scrollbarGutter: 'stable' }}
          >
            <div className="mx-auto w-full max-w-[860px]">
              {searchMode && searchVisibleCount === 0 && (
                <div
                  data-search-empty
                  role="status"
                  className="flex flex-col items-center justify-center gap-2 py-20 text-center"
                >
                  <Search size={28} className="text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">{t('settings.searchNoResults')}</p>
                </div>
              )}
              <div className="w-full space-y-8">
                {TAB_ORDER.map((tab) => {
                  const TabComponent = TAB_COMPONENTS[tab];
                  return (
                    <Fragment key={tab}>
                      {searchMode && (
                        <h2
                          data-search-tab={tab}
                          className="flex items-center gap-2 border-b border-border pb-3 text-[15px] font-semibold text-primary"
                        >
                          {TAB_ICONS[tab]}
                          {t(SETTINGS_TAB_LABEL_KEYS[tab])}
                        </h2>
                      )}
                      <SettingsTabPanel tab={tab} activeTab={activeTab} searchMode={searchMode}>
                        {(activeTab === tab || searchMode) && <TabComponent />}
                      </SettingsTabPanel>
                    </Fragment>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <footer className="flex min-h-[58px] shrink-0 items-center justify-center border-t border-border bg-black/[0.08] px-4">
          <Tooltip label={t('common.openAbout')} placement="top">
            <button
              type="button"
              aria-label={t('common.openAbout')}
              onClick={() => invoke('open_about').catch(console.error)}
              className="group flex flex-col items-center gap-1 rounded-md px-2 py-1 text-muted-foreground transition-colors duration-200 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span className="flex items-center gap-1.5 text-[11px] leading-none text-foreground/70 transition-colors duration-200 group-hover:text-foreground">
                <BrandIcon className="h-4 w-4 shrink-0 opacity-80 transition duration-200 group-hover:scale-[1.08] group-hover:opacity-100 group-focus-visible:scale-[1.08] group-focus-visible:opacity-100" />
                <span className="inline-flex items-baseline gap-1">
                  <BrandWordmark className="text-[11px] leading-none" />
                  <span className="opacity-80">v{appVersion || '...'}</span>
                </span>
              </span>
              <span className="text-[11px] font-medium text-muted-foreground transition-colors duration-200 group-hover:text-foreground/75">
                © 2026 CyberGems
              </span>
            </button>
          </Tooltip>
        </footer>
      </div>
    </SettingsTabsContext.Provider>
  );
}
