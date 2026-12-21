import { Settings, FolderItem, AppLockStatus, AppLockKeyResult } from '../types';
import { AppLockRecoveryKeyDialog } from './AppLockRecoveryKeyDialog';
import { AchievementProgressPanel } from './AchievementProgressPanel';
import { ModalIcon } from './ModalIcon';
import {
  Search,
  X,
  Trash2,
  Plus,
  FolderOpen,
  Settings as SettingsIcon,
  BrainCircuit,
  Folder as FolderIcon,
  Pencil,
  Eye,
  EyeOff,
  Maximize2,
  Minus,
  Square,
  RotateCcw,
  Volume2,
  Clipboard,
  Layout,
  Shield,
  ShieldAlert,
  HardDrive,
  Bell,
  BellOff,
  List,
  LayoutGrid,
  Monitor,
  Clock,
  Send,
  Languages,
  Palette,
  Pin,
  Sparkles,
  AlignLeft,
  Code2,
  CheckSquare,
  Trophy,
  ChevronDown,
  type LucideIcon,
} from 'lucide-react';
import {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
  type ReactNode,
} from 'react';
import { useTheme } from '../hooks/useTheme';
import { TINTS, getTint } from '../lib/tints';
import {
  matchSettings,
  normalizeForSearch,
  SETTINGS_TAB_DESCRIPTION_KEYS,
  SETTINGS_TAB_LABEL_KEYS,
} from './settingsSearchIndex';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow, availableMonitors } from '@tauri-apps/api/window';
import { getVersion } from '@tauri-apps/api/app';
import { toast } from '../utils/toast';
import { IS_PORTABLE_BUILD } from '../utils/build';
import { isBackupInProgress, isImportCancelled } from '../utils/errors';
import { isExportCancelled } from '../utils/export';
import { ConfirmDialog } from './ConfirmDialog';
import { Select } from './ui/Select';
import { Switch } from './ui/Switch';
import { ThemeCard, ThemeMode } from './ThemeCard';
import { useShortcutRecorder } from 'use-shortcut-recorder';
import { clsx } from 'clsx';
import Tooltip from './Tooltip';
import { ContextMenu } from './ContextMenu';
import { useDelegatedTextFieldContextMenu } from '../hooks/useTextFieldContextMenu';
import { TitleBarMenu } from './TitleBarMenu';
import { AUTO_LANGUAGE, LANGUAGES } from '../i18n/languages';
import { resolveLanguage } from '../hooks/useLanguage';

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
type AutoBackupStatus = 'idle' | 'working' | 'success' | 'error';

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
  return (
    <div
      role="tabpanel"
      id={`settings-panel-${tab}`}
      aria-labelledby={`settings-tab-${tab}`}
      tabIndex={0}
      className="space-y-8"
    >
      <header className="space-y-1.5 border-b border-border pb-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-primary">
          {TAB_ICONS[tab]}
          {t(SETTINGS_TAB_LABEL_KEYS[tab])}
        </h2>
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {t(SETTINGS_TAB_DESCRIPTION_KEYS[tab])}
        </p>
      </header>
      {children}
    </div>
  );
}

interface StorageUsage {
  database_bytes: number;
  image_bytes: number;
  total_bytes: number;
}

function formatDbSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const QUIET_HOURS_TIME_OPTIONS = Array.from({ length: 48 }, (_, index) => {
  const minutes = index * 30;
  const value = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(
    minutes % 60
  ).padStart(2, '0')}`;
  return { value, label: value };
});

const CLIPBOARD_TEXT_LIMIT_OPTIONS_MB = [1, 5, 10, 25, 50, 100];
const DEFAULT_CLIPBOARD_TEXT_LIMIT_BYTES = 5 * 1024 * 1024;
const CLIPBOARD_IMAGE_LIMIT_OPTIONS_MB = [10, 25, 50, 100];
const DEFAULT_CLIPBOARD_IMAGE_LIMIT_BYTES = 25 * 1024 * 1024;
const STORAGE_QUOTA_OPTIONS_GB = [1, 2, 5, 10, 25, 50, 100];
const DEFAULT_STORAGE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024;
const AUTO_DELETE_DAYS_OPTIONS = [
  { value: '0', labelKey: 'settings.autoDeleteNever' },
  { value: '1', labelKey: 'settings.autoDelete1Day' },
  { value: '3', labelKey: 'settings.autoDelete3Days' },
  { value: '7', labelKey: 'settings.autoDelete7Days' },
  { value: '14', labelKey: 'settings.autoDelete14Days' },
  { value: '30', labelKey: 'settings.autoDelete30Days' },
  { value: '90', labelKey: 'settings.autoDelete90Days' },
  { value: '180', labelKey: 'settings.autoDelete180Days' },
  { value: '365', labelKey: 'settings.autoDelete365Days' },
];

function PromptEditor({
  label,
  value,
  titleValue,
  placeholder,
  onSave,
  onSaveTitle,
  icon: Icon,
}: {
  label: string;
  value: string;
  titleValue?: string;
  placeholder: string;
  onSave: (val: string) => void;
  onSaveTitle?: (val: string) => void;
  icon: LucideIcon;
}) {
  const { t } = useTranslation();
  const isDefaultTitle = (v?: string) =>
    !v || ['Summarize', 'Translate', 'Explain Code', 'Fix Grammar'].includes(v);
  const resolvedTitle = isDefaultTitle(titleValue) ? label : titleValue!;
  const [localValue, setLocalValue] = useState(value);
  const [localTitle, setLocalTitle] = useState(resolvedTitle);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  useEffect(() => {
    setLocalTitle(isDefaultTitle(titleValue) ? label : titleValue!);
  }, [titleValue, label]);

  const isCustom = localValue.trim().length > 0 || localTitle !== label;
  const preview = (localValue.trim() || placeholder).replace(/\s+/g, ' ');

  const commitTitle = () => {
    const next = localTitle.trim() || label;
    setLocalTitle(next);
    if (onSaveTitle && next !== resolvedTitle) {
      onSaveTitle(next);
    }
  };

  return (
    <div className={clsx('transition-colors', open && 'bg-primary/[0.04]')}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
        className="flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left outline-none focus-visible:bg-accent/40"
      >
        <ModalIcon className="mt-0.5">
          <Icon size={14} />
        </ModalIcon>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Tooltip label={t('settings.clickToRename')} placement="top">
              <input
                type="text"
                value={localTitle}
                onChange={(e) => setLocalTitle(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onBlur={commitTitle}
                className="min-w-0 flex-1 bg-transparent text-sm font-medium text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:text-primary"
                aria-label={t('settings.clickToRename')}
              />
            </Tooltip>
            <span
              className={clsx(
                'shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold tracking-wide',
                isCustom ? 'bg-primary/15 text-primary' : 'bg-muted/60 text-muted-foreground'
              )}
            >
              {isCustom ? t('settings.promptCustom') : t('settings.promptDefault')}
            </span>
          </div>
          {!open && (
            <p className="mt-0.5 truncate font-mono text-[11.5px] text-muted-foreground/80">
              {preview}
            </p>
          )}
        </div>
        <ChevronDown
          size={14}
          className={clsx(
            'mt-1.5 shrink-0 text-muted-foreground transition-transform duration-200',
            open && 'rotate-180 text-primary'
          )}
        />
      </div>
      {open && (
        <div className="space-y-2 px-4 pb-4 pl-[3.75rem]">
          <textarea
            value={localValue}
            onChange={(e) => setLocalValue(e.target.value)}
            onBlur={() => {
              if (localValue !== value) {
                onSave(localValue);
              }
            }}
            placeholder={placeholder}
            rows={3}
            className="min-h-[72px] w-full resize-y rounded-lg border border-border bg-input px-2.5 py-2 font-mono text-[12px] leading-relaxed text-foreground transition-all placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30"
          />
          {isCustom && (
            <button
              type="button"
              onClick={() => {
                setLocalValue('');
                onSave('');
                if (onSaveTitle && localTitle !== label) {
                  setLocalTitle(label);
                  onSaveTitle('');
                }
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              <RotateCcw size={11} />
              {t('settings.resetPrompt')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const PROVIDER_MODELS: Record<string, { value: string; label: string }[]> = {
  openai: [
    { value: 'gpt-5.6-luna', label: 'GPT-5.6 Luna (Fast & cheap)' },
    { value: 'gpt-5.6-terra', label: 'GPT-5.6 Terra (Balanced)' },
    { value: 'gpt-5.6-sol', label: 'GPT-5.6 Sol (Flagship)' },
    { value: 'gpt-6-astra', label: 'GPT-6 Astra (Most capable)' },
  ],
  deepseek: [
    { value: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash' },
    { value: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
  ],
  kimi: [
    { value: 'kimi-k2.6', label: 'Kimi K2.6' },
    { value: 'kimi-k2.5', label: 'Kimi K2.5' },
    { value: 'kimi-k3', label: 'Kimi K3 (Flagship)' },
  ],
  gemini: [
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite' },
    { value: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    { value: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro' },
  ],
  grok: [
    { value: 'grok-4.6', label: 'Grok 4.6' },
    { value: 'grok-4.5', label: 'Grok 4.5' },
    { value: 'grok-4.3', label: 'Grok 4.3' },
  ],
  meta: [
    { value: 'muse-spark-1.3', label: 'Muse Spark 1.3 (Latest)' },
    { value: 'muse-spark-1.2', label: 'Muse Spark 1.2' },
    { value: 'muse-spark-1.1', label: 'Muse Spark 1.1' },
  ],
  custom: [],
};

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
  const [monitorList, setMonitorList] = useState<{ name: string; index: number }[]>([]);
  const [dataDirectory, setDataDirectory] = useState<string | null>(null);
  const [autoBackupStatus, setAutoBackupStatus] = useState<{
    state: AutoBackupStatus;
    message: string;
    fileName?: string;
  }>({ state: 'idle', message: '' });

  useEffect(() => {
    getVersion().then(setAppVersion);
    invoke<string>('get_data_dir_path').then(setDataDirectory).catch(console.error);
    availableMonitors()
      .then((monitors: any[]) => {
        setMonitorList(
          monitors.map((m: any, i: number) => ({
            name: m.name || `Monitor ${i + 1}`,
            index: i + 1,
          }))
        );
      })
      .catch(console.error);

    // Initial pause state
    invoke<boolean>('is_clipboard_monitoring_paused').then(setIsPaused).catch(console.error);
    invoke<AppLockStatus>('get_app_lock_status')
      .then((s) => {
        setLockStatus(s);
        setLockMode(s.mode === 'password' ? 'password' : 'pin');
      })
      .catch(console.error);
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

  // Arrow/Home/End navigation across the sidebar tabs (APG tablist pattern):
  // moving focus also activates the tab, matching click behaviour.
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
        // Section entries: reveal the section the heading belongs to.
        row = label.parentElement ?? row;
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

  const handleThemeChange = (newTheme: string) => {
    updateSetting('theme', newTheme);
  };

  const handleLanguageChange = (newLanguage: string) => {
    updateSetting('language', newLanguage);
    // Resolve before changing: passing `auto` straight to i18next falls back to
    // English, which flashes the wrong language until the settings round-trip.
    const target = resolveLanguage(newLanguage);
    i18n.changeLanguage(target);
    localStorage.setItem('cyberpaste_language', target);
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
  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: '',
    message: '',
    action: async () => {},
  });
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
    setConfirmDialog({
      isOpen: true,
      title: t('settings.removeIgnoredAppTitle'),
      message: t('settings.removeIgnoredAppDesc', { app }),
      action: async () => {
        await handleRemoveIgnoredApp(app);
      },
    });
  };

  const handleResetAchievementProgress = () => {
    setConfirmDialog({
      isOpen: true,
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
    setConfirmDialog({
      isOpen: true,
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

    setConfirmDialog({
      isOpen: true,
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
    const defaultValue = target === 'hotkey' ? 'Ctrl+Shift+V' : 'Ctrl+M';
    updateSetting(target, defaultValue);
  };

  return (
    <>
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
                className="no-drag -ml-1.5 flex min-w-0 items-center gap-3 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/60"
                aria-label={t('common.openAbout')}
                onClick={(e) => {
                  e.stopPropagation();
                  invoke('open_about').catch(console.error);
                }}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <img src="/logo.png" alt="" className="h-5 w-5 object-contain" />
                <span className="text-[18px] font-bold tracking-tight text-foreground">
                  CyberPaste
                </span>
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
          <div className="custom-scrollbar flex w-[210px] flex-shrink-0 flex-col overflow-y-auto border-r border-border bg-transparent px-2.5 py-3.5">
            {/* Settings search — sticky so it stays visible while scrolling tabs */}
            <div className="sticky top-0 z-20 bg-background pb-2 pt-0.5">
              <div className="relative">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground/60"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={settingsQuery}
                  onChange={(e) => setSettingsQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={t('settings.searchPlaceholder')}
                  spellCheck={false}
                  aria-label={t('settings.searchPlaceholder')}
                  className="w-full rounded-lg border border-border bg-input py-1.5 pl-8 pr-7 text-[12px] text-foreground transition-all placeholder:text-muted-foreground/70 focus:border-primary/50 focus:bg-background focus:outline-none"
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
              </div>
              {settingsQuery && (
                <p role="status" className="mt-1 px-1 text-[10px] text-muted-foreground/70">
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
              <button
                role="tab"
                id={'settings-tab-general'}
                aria-controls="settings-panel-general"
                aria-selected={activeTab === 'general'}
                data-settings-tab="general"
                onClick={() => selectTab('general')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'general'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <SettingsIcon size={14} className="shrink-0" />
                {t('settings.general')}
              </button>
              <button
                role="tab"
                id={'settings-tab-clipboard'}
                aria-controls="settings-panel-clipboard"
                aria-selected={activeTab === 'clipboard'}
                data-settings-tab="clipboard"
                onClick={() => selectTab('clipboard')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'clipboard'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <Clipboard size={14} className="shrink-0" />
                {t('settings.clipboardTab', {})}
              </button>
              <button
                role="tab"
                id={'settings-tab-security'}
                aria-controls="settings-panel-security"
                aria-selected={activeTab === 'security'}
                data-settings-tab="security"
                onClick={() => selectTab('security')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'security'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <Shield size={14} className="shrink-0" />
                {t('settings.security')}
              </button>
              <button
                role="tab"
                id={'settings-tab-folders'}
                aria-controls="settings-panel-folders"
                aria-selected={activeTab === 'folders'}
                data-settings-tab="folders"
                onClick={() => selectTab('folders')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'folders'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <FolderIcon size={14} className="shrink-0" />
                {t('settings.folders')}
              </button>
              <button
                role="tab"
                id={'settings-tab-compact'}
                aria-controls="settings-panel-compact"
                aria-selected={activeTab === 'compact'}
                data-settings-tab="compact"
                onClick={() => selectTab('compact')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'compact'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <List size={14} className="shrink-0" />
                {t('settings.compactTab')}
              </button>
              <button
                role="tab"
                id={'settings-tab-full'}
                aria-controls="settings-panel-full"
                aria-selected={activeTab === 'full'}
                data-settings-tab="full"
                onClick={() => selectTab('full')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'full'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <LayoutGrid size={14} className="shrink-0" />
                {t('settings.fullTab')}
              </button>
              <button
                role="tab"
                id={'settings-tab-ai'}
                aria-controls="settings-panel-ai"
                aria-selected={activeTab === 'ai'}
                data-settings-tab="ai"
                onClick={() => selectTab('ai')}
                className={clsx(
                  'flex items-center gap-2 rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'ai'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <BrainCircuit size={14} className="shrink-0" />
                {t('settings.ai')}
              </button>
              <button
                role="tab"
                id={'settings-tab-notifications'}
                aria-controls="settings-panel-notifications"
                aria-selected={activeTab === 'notifications'}
                data-settings-tab="notifications"
                onClick={() => selectTab('notifications')}
                className={clsx(
                  'flex items-center gap-2 rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'notifications'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <Bell size={14} className="shrink-0" />
                {t('settings.toasts')}
              </button>
              <button
                role="tab"
                id={'settings-tab-maintenance'}
                aria-controls="settings-panel-maintenance"
                aria-selected={activeTab === 'maintenance'}
                data-settings-tab="maintenance"
                onClick={() => selectTab('maintenance')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'maintenance'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <RotateCcw size={14} className="shrink-0" />
                {t('settings.maintenance')}
              </button>
              <div className="my-2 border-t border-border/70" role="separator" />
              <button
                role="tab"
                id={'settings-tab-achievements'}
                aria-controls="settings-panel-achievements"
                aria-selected={activeTab === 'achievements'}
                data-settings-tab="achievements"
                onClick={() => selectTab('achievements')}
                className={clsx(
                  'flex items-center gap-2 whitespace-nowrap rounded-[4px] px-[9px] py-2 text-[12px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                  activeTab === 'achievements'
                    ? 'border-l-[3px] border-primary bg-primary/10 text-primary shadow-none'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <Trophy size={14} className="shrink-0" />
                {t('settings.achievements')}
              </button>
            </div>

            {/* Saved indicator + close — pinned to the bottom of the sidebar */}
            <div className="relative mt-auto border-t border-border/60 pt-2.5">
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
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-40 blur-[3px]" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <span className="text-[10px] font-semibold tracking-[0.14em] text-muted-foreground">
                  {t('settings.saved')}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex w-full items-center justify-center gap-1.5 rounded-[4px] border border-border bg-transparent py-1.5 text-[10px] font-semibold tracking-[0.14em] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {t('common.close')}
                <span className="flex h-4 min-w-[18px] items-center justify-center rounded-[3px] border border-border bg-secondary/70 px-[3px] text-[9px] font-semibold leading-none">
                  Esc
                </span>
              </button>
            </div>
          </div>

          {/* Content Area */}
          <div
            ref={settingsContentRef}
            className="custom-scrollbar flex-1 overflow-y-auto p-6"
            style={{ scrollbarGutter: 'stable' }}
          >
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
              {/* --- GENERAL TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="general"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['general'])}
                </h2>
              )}
              <SettingsTabPanel tab="general" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'general' || searchMode) && (
                  <>
                    {/* Appearance */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.appearanceSection')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.appearanceSectionDesc')}
                        </p>
                      </div>
                      <div className="divide-y divide-border rounded-xl border border-border bg-card">
                        {/* Row 1: Language */}
                        <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
                          <div className="flex gap-3">
                            <Languages className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                            <div>
                              <span className="block text-[13px] font-medium text-foreground">
                                {t('settings.languageTitle')}
                              </span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {t('settings.languageDesc')}
                              </span>
                            </div>
                          </div>
                          <div className="w-full flex-shrink-0 sm:w-[200px]">
                            <Select
                              aria-label={t('settings.languageTitle')}
                              value={settings.language || 'auto'}
                              onChange={handleLanguageChange}
                              options={[
                                {
                                  value: AUTO_LANGUAGE,
                                  label: `${t('settings.languageAuto')} (${t('settings.languageAutoDesc')})`,
                                },
                                ...LANGUAGES.map((language) => ({
                                  value: language.code,
                                  label: language.nativeName,
                                })),
                              ]}
                            />
                          </div>
                        </div>

                        {/* Row 2: Theme */}
                        <div className="flex flex-col gap-3 p-4">
                          <div className="flex gap-3">
                            <Palette className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                            <div>
                              <span className="block text-[13px] font-medium text-foreground">
                                {t('settings.themeTitle')}
                              </span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {t('settings.themeDesc')}
                              </span>
                            </div>
                          </div>
                          <div
                            role="radiogroup"
                            className="flex flex-shrink-0 flex-wrap gap-3 pt-1 sm:pl-8"
                          >
                            {(['cyberpaste', 'dark', 'light', 'system'] as ThemeMode[]).map(
                              (mode) => {
                                // The theme cards advertise the tint the user picked,
                                // painted on the face that theme would show.
                                const face = mode === 'system' ? effectiveTheme : mode;
                                const tintSet = getTint(settings.tint);
                                const cardFace =
                                  face === 'light' ? tintSet.light : tintSet.cyberpaste;
                                return (
                                  <ThemeCard
                                    key={mode}
                                    mode={mode}
                                    caption={
                                      mode === 'cyberpaste'
                                        ? 'CyberPaste'
                                        : t(
                                            `settings.theme${mode.charAt(0).toUpperCase() + mode.slice(1)}`
                                          )
                                    }
                                    selected={settings.theme === mode}
                                    onSelect={(m) => handleThemeChange(m)}
                                    accent={`hsl(${cardFace.hsl})`}
                                    accentGlow={`rgba(${cardFace.rgb}, 0.5)`}
                                    lightAccent={`hsl(${tintSet.light.hsl})`}
                                  />
                                );
                              }
                            )}
                          </div>
                          <div className="flex flex-col gap-3 border-t border-border/60 pt-4">
                            <div className="flex gap-3">
                              <Palette className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                              <div>
                                <span className="block text-[13px] font-medium text-foreground">
                                  {t('settings.tintTitle')}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  {t('settings.tintDesc')}
                                </span>
                              </div>
                            </div>
                            <div
                              role="radiogroup"
                              aria-label={t('settings.tintTitle')}
                              className="flex flex-wrap gap-2 sm:pl-8"
                              onKeyDown={(event) => {
                                // Arrow keys move cleanly across the tint swatches.
                                if (
                                  !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
                                    event.key
                                  )
                                )
                                  return;
                                const options = [
                                  ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                                    '[role="radio"]:not(:disabled)'
                                  ),
                                ];
                                const index = options.indexOf(
                                  document.activeElement as HTMLButtonElement
                                );
                                if (index < 0) return;
                                event.preventDefault();
                                const step =
                                  event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
                                const next =
                                  options[(index + step + options.length) % options.length];
                                next.focus();
                                next.click();
                              }}
                            >
                              {TINTS.map((tint) => (
                                <Tooltip
                                  key={tint.id}
                                  label={t(`settings.tints.${tint.id}`)}
                                  placement="top"
                                >
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={(settings.tint ?? 'cyan') === tint.id}
                                    aria-label={t(`settings.tints.${tint.id}`)}
                                    onClick={() => updateSetting('tint', tint.id)}
                                    className={`h-7 w-7 rounded-full border transition-transform hover:scale-105 ${
                                      (settings.tint ?? 'cyan') === tint.id
                                        ? 'border-primary ring-2 ring-primary'
                                        : 'border-border'
                                    }`}
                                    style={{
                                      background:
                                        effectiveTheme === 'light'
                                          ? `hsl(${tint.light.hsl})`
                                          : `hsl(${tint.cyberpaste.hsl})`,
                                    }}
                                  />
                                </Tooltip>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.startupWithWindows')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.startupWithWindowsDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={settings.startup_with_windows}
                        onChange={(val) => updateSetting('startup_with_windows', val)}
                        aria-label={t('settings.startupWithWindows')}
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
                      <div>
                        <span className="text-[13px] font-medium">{t('settings.hideOnBlur')}</span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.hideOnBlurDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={settings.hide_on_blur !== false}
                        onChange={(val) => updateSetting('hide_on_blur', val)}
                        aria-label={t('settings.hideOnBlur')}
                      />
                    </div>

                    <div
                      data-el="window-position-setting"
                      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.windowPosition')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.windowPositionDesc')}
                        </p>
                      </div>
                      <div className="w-full shrink-0 sm:w-[240px]">
                        <Select
                          aria-label={t('settings.windowPosition')}
                          value={settings.compact_view_position_mode || 'smart'}
                          onChange={(value) => updateSetting('compact_view_position_mode', value)}
                          options={[
                            { value: 'smart', label: t('settings.positionSmart') },
                            { value: 'cursor', label: t('settings.positionCursor') },
                            { value: 'caret', label: t('settings.positionCaret') },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.titleBarAnimation')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.titleBarAnimationDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={settings.title_bar_animation_enabled ?? true}
                        onChange={(val) => updateSetting('title_bar_animation_enabled', val)}
                        aria-label={t('settings.titleBarAnimation')}
                      />
                    </div>

                    {/* Sounds */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.soundsSection')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.soundsSectionDesc')}
                        </p>
                      </div>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        {/* Clipboard Sound Group */}
                        <div className="flex flex-col gap-2 rounded-[4px] border border-border bg-secondary p-3">
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-[13px] font-medium">
                                {t('settings.clipboardSound')}
                              </span>
                              <p className="text-xs text-muted-foreground">
                                {t('settings.clipboardSoundDesc')}
                              </p>
                            </div>
                            <Switch
                              checked={settings.clipboard_sound_enabled ?? false}
                              onChange={(val) => updateSetting('clipboard_sound_enabled', val)}
                              aria-label={t('settings.clipboardSound')}
                            />
                          </div>
                          {(settings.clipboard_sound_enabled ?? false) && (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                value={settings.clipboard_sound_path || ''}
                                onChange={(e) =>
                                  updateSetting('clipboard_sound_path', e.target.value)
                                }
                                placeholder={t('settings.soundPathPlaceholder')}
                                className="h-8 flex-1 rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                              />
                              <button
                                onClick={async () => {
                                  try {
                                    const path = await invoke<string>('pick_file', {
                                      filterName: 'Sound Files',
                                      extensions: ['wav', 'mp3'],
                                    });
                                    if (path) updateSetting('clipboard_sound_path', path);
                                  } catch (e) {
                                    if (e !== 'No file selected') console.error(e);
                                  }
                                }}
                                className="flex h-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent px-3 text-xs font-medium transition-all hover:bg-accent/80"
                              >
                                {t('common.browse')}
                              </button>
                              <Tooltip label={t('settings.previewSound')} placement="top">
                                <button
                                  onClick={async () => {
                                    try {
                                      await invoke('play_clipboard_sound', {
                                        soundPath:
                                          settings.clipboard_sound_path || 'default_capture',
                                      });
                                    } catch (e) {
                                      console.error('Sound preview failed:', e);
                                    }
                                  }}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80"
                                >
                                  <Volume2 size={14} />
                                </button>
                              </Tooltip>
                              <Tooltip label={t('settings.restoreDefaultSound')} placement="top">
                                <button
                                  type="button"
                                  disabled={!settings.clipboard_sound_path}
                                  onClick={() => updateSetting('clipboard_sound_path', '')}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                                >
                                  <RotateCcw size={14} className="shrink-0" />
                                </button>
                              </Tooltip>
                            </div>
                          )}
                        </div>

                        {/* Startup Sound Group */}
                        <div className="flex flex-col gap-2 rounded-[4px] border border-border bg-secondary p-3">
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-[13px] font-medium">
                                {t('settings.startupSound')}
                              </span>
                              <p className="text-xs text-muted-foreground">
                                {t('settings.startupSoundDesc')}
                              </p>
                            </div>
                            <Switch
                              checked={settings.startup_sound_enabled ?? false}
                              onChange={(val) => updateSetting('startup_sound_enabled', val)}
                              aria-label={t('settings.startupSound')}
                            />
                          </div>
                          {(settings.startup_sound_enabled ?? false) && (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                value={settings.startup_sound_path || ''}
                                onChange={(e) =>
                                  updateSetting('startup_sound_path', e.target.value)
                                }
                                placeholder={t('settings.soundPathPlaceholder')}
                                className="h-8 flex-1 rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                              />
                              <button
                                onClick={async () => {
                                  try {
                                    const path = await invoke<string>('pick_file', {
                                      filterName: 'Sound Files',
                                      extensions: ['wav', 'mp3'],
                                    });
                                    if (path) updateSetting('startup_sound_path', path);
                                  } catch (e) {
                                    if (e !== 'No file selected') console.error(e);
                                  }
                                }}
                                className="flex h-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent px-3 text-xs font-medium transition-all hover:bg-accent/80"
                              >
                                {t('common.browse')}
                              </button>
                              <Tooltip label={t('settings.previewSound')} placement="top">
                                <button
                                  onClick={async () => {
                                    try {
                                      await invoke('play_clipboard_sound', {
                                        soundPath: settings.startup_sound_path || 'default_startup',
                                      });
                                    } catch (e) {
                                      console.error('Sound preview failed:', e);
                                    }
                                  }}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80"
                                >
                                  <Volume2 size={14} />
                                </button>
                              </Tooltip>
                              <Tooltip label={t('settings.restoreDefaultSound')} placement="top">
                                <button
                                  type="button"
                                  disabled={!settings.startup_sound_path}
                                  onClick={() => updateSetting('startup_sound_path', '')}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                                >
                                  <RotateCcw size={14} className="shrink-0" />
                                </button>
                              </Tooltip>
                            </div>
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Shortcuts */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.shortcuts')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.shortcutsDesc')}
                        </p>
                      </div>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">{t('settings.hotkey')}</span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.hotkeyDesc')}
                            </p>
                          </label>
                          {recordingTarget === 'hotkey' ? (
                            <div className="space-y-2">
                              <div className="flex w-full items-center gap-2 rounded-[4px] border border-primary bg-input px-2.5 py-1.5 text-[12px] text-foreground ring-2 ring-primary">
                                <span className="animate-pulse font-mono text-primary">
                                  {shortcut.length > 0
                                    ? formatHotkey(shortcut)
                                    : savedShortcut.length > 0
                                      ? formatHotkey(savedShortcut)
                                      : t('settings.hotkeyRecording')}
                                </span>
                              </div>
                              <div className="flex gap-2">
                                <button
                                  onClick={handleSaveHotkey}
                                  disabled={savedShortcut.length === 0}
                                  className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
                                >
                                  {t('common.save')}
                                </button>
                                <button
                                  onClick={handleCancelRecording}
                                  className="rounded bg-muted px-3 py-1 text-xs text-muted-foreground"
                                >
                                  {t('common.cancel')}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleStartRecording('hotkey')}
                                className="group flex flex-1 items-center gap-2 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground transition-colors hover:border-ring focus:border-ring focus:outline-none focus:ring-0"
                              >
                                <span
                                  className={clsx(
                                    'rounded px-2 py-0.5 font-mono text-xs font-medium transition-colors',
                                    settings.hotkey
                                      ? 'bg-accent group-hover:text-primary'
                                      : 'bg-muted italic text-muted-foreground'
                                  )}
                                >
                                  {settings.hotkey || t('common.none')}
                                </span>
                                <span
                                  className={clsx(
                                    'ml-auto text-[10px] italic text-muted-foreground transition-opacity',
                                    settings.hotkey
                                      ? 'opacity-0 group-hover:opacity-100'
                                      : 'opacity-70 group-hover:opacity-100'
                                  )}
                                >
                                  {t('settings.hotkeyPlaceholder')}
                                </span>
                              </button>
                              <Tooltip label={t('settings.clearHotkey')} placement="top">
                                <button
                                  type="button"
                                  disabled={!settings.hotkey}
                                  onClick={() => handleClearHotkey('hotkey')}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                                >
                                  <X size={14} />
                                </button>
                              </Tooltip>
                              <Tooltip label={t('settings.restoreDefaultHotkey')} placement="top">
                                <button
                                  type="button"
                                  disabled={settings.hotkey === 'Ctrl+Shift+V'}
                                  onClick={() => handleRestoreHotkey('hotkey')}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                                >
                                  <RotateCcw size={14} className="shrink-0" />
                                </button>
                              </Tooltip>
                            </div>
                          )}
                        </div>
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.viewModeHotkey')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.viewModeHotkeyDesc')}
                            </p>
                          </label>
                          {recordingTarget === 'view_mode_hotkey' ? (
                            <div className="space-y-2">
                              <div className="flex w-full items-center gap-2 rounded-[4px] border border-primary bg-input px-2.5 py-1.5 text-[12px] text-foreground ring-2 ring-primary">
                                <span className="animate-pulse font-mono text-primary">
                                  {shortcut.length > 0
                                    ? formatHotkey(shortcut)
                                    : savedShortcut.length > 0
                                      ? formatHotkey(savedShortcut)
                                      : t('settings.hotkeyRecording')}
                                </span>
                              </div>
                              <div className="flex gap-2">
                                <button
                                  onClick={handleSaveHotkey}
                                  disabled={savedShortcut.length === 0}
                                  className="rounded bg-primary px-3 py-1 text-xs text-primary-foreground disabled:opacity-50"
                                >
                                  {t('common.save')}
                                </button>
                                <button
                                  onClick={handleCancelRecording}
                                  className="rounded bg-muted px-3 py-1 text-xs text-muted-foreground"
                                >
                                  {t('common.cancel')}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleStartRecording('view_mode_hotkey')}
                                className="group flex flex-1 items-center gap-2 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground transition-colors hover:border-ring focus:border-ring focus:outline-none focus:ring-0"
                              >
                                <span
                                  className={clsx(
                                    'rounded px-2 py-0.5 font-mono text-xs font-medium transition-colors',
                                    settings.view_mode_hotkey === ''
                                      ? 'bg-muted italic text-muted-foreground'
                                      : 'bg-accent group-hover:text-primary'
                                  )}
                                >
                                  {settings.view_mode_hotkey === ''
                                    ? t('common.none')
                                    : settings.view_mode_hotkey || 'Ctrl+M'}
                                </span>
                                <span
                                  className={clsx(
                                    'ml-auto text-[10px] italic text-muted-foreground transition-opacity',
                                    settings.view_mode_hotkey === ''
                                      ? 'opacity-70 group-hover:opacity-100'
                                      : 'opacity-0 group-hover:opacity-100'
                                  )}
                                >
                                  {t('settings.hotkeyPlaceholder')}
                                </span>
                              </button>
                              <Tooltip label={t('settings.clearHotkey')} placement="top">
                                <button
                                  type="button"
                                  disabled={settings.view_mode_hotkey === ''}
                                  onClick={() => handleClearHotkey('view_mode_hotkey')}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-destructive disabled:pointer-events-none disabled:opacity-30"
                                >
                                  <X size={14} />
                                </button>
                              </Tooltip>
                              <Tooltip label={t('settings.restoreDefaultHotkey')} placement="top">
                                <button
                                  type="button"
                                  disabled={
                                    settings.view_mode_hotkey === 'Ctrl+M' ||
                                    settings.view_mode_hotkey === undefined
                                  }
                                  onClick={() => handleRestoreHotkey('view_mode_hotkey')}
                                  className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[4px] bg-accent text-foreground transition-all hover:bg-accent/80 hover:text-primary disabled:pointer-events-none disabled:opacity-30"
                                >
                                  <RotateCcw size={14} className="shrink-0" />
                                </button>
                              </Tooltip>
                            </div>
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Other Section */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.otherSection', {})}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.otherSectionDesc')}
                        </p>
                      </div>
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
                          <div className="flex min-w-0 gap-3">
                            <Pin className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                            <div>
                              <span className="text-[13px] font-medium">
                                {t('settings.keepVisibleInTray')}
                              </span>
                              <p className="mt-1 text-[11.5px] text-muted-foreground">
                                {t('settings.keepVisibleInTrayDesc')}
                              </p>
                            </div>
                          </div>
                          <Tooltip label={t('settings.keepVisibleInTrayTooltip')} placement="top">
                            <button
                              type="button"
                              onClick={() => invoke('open_tray_icon_settings').catch(console.error)}
                              className="btn btn-primary shrink-0 rounded-[4px] px-3 py-1.5 text-xs"
                            >
                              {t('settings.openWindowsSettings')}
                            </button>
                          </Tooltip>
                        </div>

                        {!IS_PORTABLE_BUILD && (
                          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
                            <div className="min-w-0">
                              <span className="text-[13px] font-medium">
                                {t('settings.autoCheckUpdates')}
                              </span>
                              <p className="mt-1 text-xs text-secondary-foreground">
                                {t('settings.autoCheckUpdatesDesc')}
                              </p>
                            </div>
                            <Switch
                              checked={initialSettings.auto_check_updates ?? true}
                              onChange={changeUpdateNotifications}
                              aria-label={t('settings.autoCheckUpdates')}
                            />
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
                          <div className="flex min-w-0 gap-3">
                            <Sparkles className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                            <div>
                              <span className="text-[13px] font-medium">
                                {t('settings.showAppRecommendations')}
                              </span>
                              <p className="mt-1 text-[11.5px] text-muted-foreground">
                                {t('settings.showAppRecommendationsDesc')}
                              </p>
                            </div>
                          </div>
                          <Switch
                            checked={settings.show_app_recommendations ?? true}
                            onChange={(val) => updateSetting('show_app_recommendations', val)}
                            aria-label={t('settings.showAppRecommendations')}
                          />
                        </div>

                        <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('onboarding.reopenTitle')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('onboarding.reopenDesc')}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="shrink-0 rounded-lg border border-border px-3 py-2 text-xs transition-colors hover:bg-accent"
                            onClick={() =>
                              invoke('open_onboarding').catch(() =>
                                toast.error(t('onboarding.openError'))
                              )
                            }
                          >
                            {t('onboarding.reopen')}
                          </button>
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </SettingsTabPanel>

              {/* --- CLIPBOARD TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="clipboard"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['clipboard'])}
                </h2>
              )}
              <SettingsTabPanel tab="clipboard" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'clipboard' || searchMode) && (
                  <>
                    {/* Limits & Storage */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.clipboardLimitsSection', {})}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.clipboardLimitsSectionDesc')}
                        </p>
                      </div>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        {/* History limit slider */}
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.historyLimit')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.historyLimitDesc')}
                            </p>
                          </label>
                          <div className="flex items-center gap-4 rounded-xl border border-border/40 bg-accent/10 p-3">
                            <input
                              type="range"
                              min="50"
                              max="1000"
                              step="50"
                              value={settings.max_items || 300}
                              onChange={(e) => updateSetting('max_items', parseInt(e.target.value))}
                              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-accent accent-primary"
                            />
                            <span className="min-w-[3rem] rounded-lg border border-primary/20 bg-primary/10 px-2 py-1 text-center font-mono text-sm font-bold text-primary shadow-sm">
                              {settings.max_items || 300}
                            </span>
                          </div>
                        </div>
                        {/* Auto delete */}
                        <div className="flex flex-col gap-3 rounded-[4px] border border-border bg-secondary p-3 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0 pr-4">
                            <span className="text-[13px] font-medium">
                              {t('settings.autoDeleteHistory')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.autoDeleteHistoryDesc')}
                            </p>
                          </div>
                          <div className="w-full flex-shrink-0 sm:w-[180px]">
                            <Select
                              aria-label={t('settings.autoDeleteHistory')}
                              value={String(settings.auto_delete_days ?? 0)}
                              onChange={(value) =>
                                updateSetting('auto_delete_days', parseInt(value, 10))
                              }
                              options={(() => {
                                const currentValStr = String(settings.auto_delete_days ?? 0);
                                const baseOptions = AUTO_DELETE_DAYS_OPTIONS.map((opt) => ({
                                  value: opt.value,
                                  label: t(opt.labelKey),
                                }));
                                if (
                                  AUTO_DELETE_DAYS_OPTIONS.some((o) => o.value === currentValStr)
                                ) {
                                  return baseOptions;
                                }
                                return [
                                  ...baseOptions,
                                  {
                                    value: currentValStr,
                                    label: t('settings.autoDeleteCustomDays', {
                                      days: settings.auto_delete_days,
                                    }),
                                  },
                                ];
                              })()}
                            />
                          </div>
                        </div>
                        {/* Text limit */}
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.clipboardTextLimit')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.clipboardTextLimitDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.clipboardTextLimit')}
                            value={String(
                              Math.round(
                                (settings.max_clipboard_text_bytes ??
                                  DEFAULT_CLIPBOARD_TEXT_LIMIT_BYTES) /
                                  (1024 * 1024)
                              )
                            )}
                            onChange={(value) =>
                              updateSetting(
                                'max_clipboard_text_bytes',
                                parseInt(value, 10) * 1024 * 1024
                              )
                            }
                            options={CLIPBOARD_TEXT_LIMIT_OPTIONS_MB.map((size) => ({
                              value: String(size),
                              label: t('settings.clipboardTextLimitOption', { size }),
                            }))}
                            className="sm:max-w-[180px]"
                          />
                        </div>
                        {/* Image limit */}
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.clipboardImageLimit')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.clipboardImageLimitDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.clipboardImageLimit')}
                            value={String(
                              Math.round(
                                (settings.max_clipboard_image_bytes ??
                                  DEFAULT_CLIPBOARD_IMAGE_LIMIT_BYTES) /
                                  (1024 * 1024)
                              )
                            )}
                            onChange={(value) =>
                              updateSetting(
                                'max_clipboard_image_bytes',
                                parseInt(value, 10) * 1024 * 1024
                              )
                            }
                            options={CLIPBOARD_IMAGE_LIMIT_OPTIONS_MB.map((size) => ({
                              value: String(size),
                              label: t('settings.clipboardImageLimitOption', { size }),
                            }))}
                            className="sm:max-w-[180px]"
                          />
                        </div>
                        {/* Storage quota */}
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.storageQuota')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.storageQuotaDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.storageQuota')}
                            value={String(
                              Math.round(
                                (settings.storage_quota_bytes ?? DEFAULT_STORAGE_QUOTA_BYTES) /
                                  (1024 * 1024 * 1024)
                              )
                            )}
                            onChange={(value) =>
                              updateSetting(
                                'storage_quota_bytes',
                                parseInt(value, 10) * 1024 * 1024 * 1024
                              )
                            }
                            options={STORAGE_QUOTA_OPTIONS_GB.map((size) => ({
                              value: String(size),
                              label: t('settings.storageQuotaOption', { size }),
                            }))}
                            className="sm:max-w-[180px]"
                          />
                        </div>
                      </div>
                    </section>

                    {/* Behavior & Pasting */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.clipboardBehaviorSection', {})}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.clipboardBehaviorSectionDesc')}
                        </p>
                      </div>
                      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                        {/* Pause monitoring */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.pauseMonitoring')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.pauseMonitoringDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={isPaused}
                            onChange={handleTogglePause}
                            aria-label={t('settings.pauseMonitoring')}
                          />
                        </div>
                        {/* Single click paste */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div className="min-w-0 pr-4">
                            <span className="text-[13px] font-medium">
                              {t('settings.singleClickPaste')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.singleClickPasteDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.single_click_paste ?? true}
                            onChange={(val) => updateSetting('single_click_paste', val)}
                            aria-label={t('settings.singleClickPaste')}
                          />
                        </div>
                        {/* Auto paste */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.autoPaste')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.autoPasteDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.auto_paste}
                            onChange={(enabled) => {
                              updateSettings({
                                auto_paste: enabled,
                                ...(!enabled ? { auto_inject_paste: false } : {}),
                              });
                            }}
                            aria-label={t('settings.autoPaste')}
                          />
                        </div>
                        {/* Auto inject paste */}
                        <div className="ml-4 flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div className="min-w-0 flex-1 pr-4">
                            <span className="text-[13px] font-medium">
                              {t('settings.autoInjectPaste')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.autoInjectPasteDesc')}
                            </p>
                          </div>
                          <Switch
                            disabled={!settings.auto_paste}
                            checked={settings.auto_paste && settings.auto_inject_paste}
                            onChange={(val) => updateSetting('auto_inject_paste', val)}
                            aria-label={t('settings.autoInjectPaste')}
                          />
                        </div>
                        {/* Type to search */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.typeToSearch')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.typeToSearchDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.type_to_search ?? true}
                            onChange={(val) => updateSetting('type_to_search', val)}
                            aria-label={t('settings.typeToSearch')}
                          />
                        </div>
                        {/* Reset view on paste */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div className="min-w-0 flex-1 pr-4">
                            <span className="text-[13px] font-medium">
                              {t('settings.resetViewOnPaste')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.resetViewOnPasteDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.reset_view_on_paste}
                            onChange={(val) => updateSetting('reset_view_on_paste', val)}
                            aria-label={t('settings.resetViewOnPaste')}
                          />
                        </div>
                        {/* Preserve rich clipboard flavors */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div className="min-w-0 flex-1 pr-4">
                            <span className="text-[13px] font-medium">
                              {t('settings.preserveRichClipboard')}
                            </span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.preserveRichClipboardDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.preserve_rich_clipboard}
                            onChange={(val) => updateSetting('preserve_rich_clipboard', val)}
                            aria-label={t('settings.preserveRichClipboard')}
                          />
                        </div>
                        {/* External image editor */}
                        <div className="space-y-3 pt-1">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.externalImageEditor')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.externalImageEditorDesc')}
                            </p>
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={settings.image_editor_path || ''}
                              onChange={(e) => updateSetting('image_editor_path', e.target.value)}
                              placeholder={t('settings.externalViewerPlaceholder')}
                              className="flex-1 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                            />
                            <button
                              onClick={async () => {
                                try {
                                  const path = await invoke<string>('pick_file', {
                                    filterName: 'Executables',
                                    extensions: ['exe', 'app'],
                                  });
                                  if (path) updateSetting('image_editor_path', path);
                                } catch (e) {}
                              }}
                              className="rounded-[4px] bg-accent px-3 py-2 text-sm font-medium transition-all hover:bg-accent/80"
                            >
                              {t('common.browse')}
                            </button>
                          </div>
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </SettingsTabPanel>

              {searchMode && (
                <h2
                  data-search-tab="security"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['security'])}
                </h2>
              )}
              <SettingsTabPanel tab="security" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'security' || searchMode) && (
                  <>
                    <section className="space-y-4">
                      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                        {t('settings.appLock')}
                      </h3>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <span className="text-[13px] font-medium">{t('settings.appLock')}</span>
                            <p className="mt-1 text-[11.5px] text-muted-foreground">
                              {t('settings.appLockDesc')}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                          <ShieldAlert size={14} className="mt-0.5 shrink-0 text-warning" />
                          <span>{t('settings.appLockWarning')}</span>
                        </div>
                        <p className="rounded-lg border border-border bg-background/50 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                          {t('settings.appLockRecovery')}
                        </p>
                        <p className="px-1 text-[11px] leading-relaxed text-muted-foreground/80">
                          {t('settings.appLockRecoveryLastResort')}
                        </p>

                        {lockStatus?.enabled ? (
                          <div className="space-y-3">
                            <label className="block">
                              <span className="text-xs font-medium">
                                {t('settings.appLockDisableNeedSecret')}
                              </span>
                              <input
                                type="password"
                                value={lockCurrent}
                                onChange={(e) => setLockCurrent(e.target.value)}
                                className="mt-1 w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground focus:border-ring focus:outline-none"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={lockBusy || !lockCurrent.trim()}
                              onClick={() => void handleDisableLock()}
                              className="rounded-[4px] bg-destructive px-3 py-1.5 text-xs font-semibold text-destructive-foreground disabled:opacity-50"
                            >
                              {t('settings.appLockDisable')}
                            </button>

                            <label className="flex items-center justify-between gap-3 pt-1">
                              <span>
                                <span className="block text-sm">{t('settings.appLockOnHide')}</span>
                                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                                  {t('settings.appLockOnHideDesc')}
                                </span>
                              </span>
                              <Switch
                                checked={settings.app_lock_on_hide ?? true}
                                onChange={(val) => updateSetting('app_lock_on_hide', val)}
                                aria-label={t('settings.appLockOnHide')}
                              />
                            </label>
                            <label className="flex items-center justify-between gap-3">
                              <span>
                                <span className="block text-sm">
                                  {t('settings.appLockOnWindowsLock')}
                                </span>
                                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                                  {t('settings.appLockOnWindowsLockDesc')}
                                </span>
                              </span>
                              <Switch
                                checked={settings.app_lock_on_windows_lock ?? true}
                                onChange={(val) => updateSetting('app_lock_on_windows_lock', val)}
                                aria-label={t('settings.appLockOnWindowsLock')}
                              />
                            </label>
                            <label className="block">
                              <span className="text-sm">{t('settings.appLockIdle')}</span>
                              <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                                {t('settings.appLockIdleDesc')}
                              </span>
                              <div className="mt-1">
                                <Select
                                  aria-label={t('settings.appLockIdle')}
                                  value={String(settings.app_lock_idle_seconds ?? 0)}
                                  onChange={(val) =>
                                    updateSetting('app_lock_idle_seconds', parseInt(val, 10))
                                  }
                                  options={[
                                    { value: '0', label: t('settings.appLockIdleOff') },
                                    { value: '60', label: t('settings.appLockIdle1m') },
                                    { value: '300', label: t('settings.appLockIdle5m') },
                                    { value: '900', label: t('settings.appLockIdle15m') },
                                    { value: '1800', label: t('settings.appLockIdle30m') },
                                    { value: '3600', label: t('settings.appLockIdle1h') },
                                    { value: '7200', label: t('settings.appLockIdle2h') },
                                    { value: '14400', label: t('settings.appLockIdle4h') },
                                    { value: '28800', label: t('settings.appLockIdle8h') },
                                    { value: '43200', label: t('settings.appLockIdle12h') },
                                  ]}
                                />
                              </div>
                            </label>
                            <label className="flex items-center justify-between gap-3">
                              <span>
                                <span className="block text-sm">
                                  {t('settings.appLockPauseCapture')}
                                </span>
                                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                                  {t('settings.appLockPauseCaptureDesc')}
                                </span>
                              </span>
                              <Switch
                                checked={settings.app_lock_pause_capture ?? false}
                                onChange={(val) => updateSetting('app_lock_pause_capture', val)}
                                aria-label={t('settings.appLockPauseCapture')}
                              />
                            </label>
                            <label className="flex items-center justify-between gap-3">
                              <span>
                                <span className="block text-sm">
                                  {t('settings.appLockHideToasts')}
                                </span>
                                <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                                  {t('settings.appLockHideToastsDesc')}
                                </span>
                              </span>
                              <Switch
                                checked={settings.app_lock_hide_toasts ?? false}
                                onChange={(val) => updateSetting('app_lock_hide_toasts', val)}
                                aria-label={t('settings.appLockHideToasts')}
                              />
                            </label>

                            <button
                              type="button"
                              className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                              onClick={() => setShowChangeSecret((v) => !v)}
                            >
                              {t('settings.appLockChangeSecret')}
                            </button>
                            {!lockStatus.has_recovery_key && (
                              <p className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                                {t('settings.appLockRecoveryKeyMissing')}
                              </p>
                            )}
                            <button
                              type="button"
                              disabled={lockBusy}
                              className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                              onClick={() => void handleRotateRecoveryKey()}
                            >
                              {lockStatus.has_recovery_key
                                ? t('settings.appLockRecoveryKeyRotate')
                                : t('settings.appLockRecoveryKeyCreate')}
                            </button>
                            {showChangeSecret && (
                              <div className="space-y-2 rounded-lg border border-border/70 p-3">
                                <Select
                                  aria-label={t('settings.appLockMode')}
                                  value={lockMode}
                                  onChange={(val) =>
                                    setLockMode(val === 'password' ? 'password' : 'pin')
                                  }
                                  options={[
                                    { value: 'pin', label: t('settings.appLockModePin') },
                                    { value: 'password', label: t('settings.appLockModePassword') },
                                  ]}
                                />
                                <input
                                  type="password"
                                  value={lockSecret}
                                  onChange={(e) =>
                                    setLockSecret(
                                      lockMode === 'pin'
                                        ? e.target.value.replace(/\D/g, '').slice(0, 8)
                                        : e.target.value
                                    )
                                  }
                                  placeholder={t('settings.appLockNewSecret')}
                                  className="w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none"
                                />
                                <input
                                  type="password"
                                  value={lockConfirm}
                                  onChange={(e) => setLockConfirm(e.target.value)}
                                  placeholder={t('settings.appLockConfirmSecret')}
                                  aria-invalid={lockMismatch}
                                  aria-describedby={lockMismatch ? 'app-lock-mismatch' : undefined}
                                  className={`w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none ${lockMismatch ? 'border-destructive' : ''}`}
                                />
                                {lockMismatch && (
                                  <p
                                    id="app-lock-mismatch"
                                    role="alert"
                                    className="text-[11px] text-destructive"
                                  >
                                    {t('appLock.errors.mismatch')}
                                  </p>
                                )}
                                <button
                                  type="button"
                                  disabled={
                                    lockBusy ||
                                    !lockCurrent.trim() ||
                                    !lockSecret.trim() ||
                                    !lockConfirm.trim() ||
                                    lockMismatch
                                  }
                                  onClick={() => void handleChangeLockSecret()}
                                  className="rounded-[4px] bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                                >
                                  {t('common.save')}
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <span className="text-xs font-medium">{t('settings.appLockMode')}</span>
                            <Select
                              aria-label={t('settings.appLockMode')}
                              value={lockMode}
                              onChange={(val) =>
                                setLockMode(val === 'password' ? 'password' : 'pin')
                              }
                              options={[
                                { value: 'pin', label: t('settings.appLockModePin') },
                                { value: 'password', label: t('settings.appLockModePassword') },
                              ]}
                            />
                            <input
                              type="password"
                              inputMode={lockMode === 'pin' ? 'numeric' : 'text'}
                              value={lockSecret}
                              onChange={(e) =>
                                setLockSecret(
                                  lockMode === 'pin'
                                    ? e.target.value.replace(/\D/g, '').slice(0, 8)
                                    : e.target.value
                                )
                              }
                              placeholder={
                                lockMode === 'pin'
                                  ? t('appLock.pinPlaceholder')
                                  : t('appLock.passwordPlaceholder')
                              }
                              className="w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none"
                            />
                            <input
                              type="password"
                              value={lockConfirm}
                              onChange={(e) => setLockConfirm(e.target.value)}
                              placeholder={t('settings.appLockConfirmSecret')}
                              aria-invalid={lockMismatch}
                              aria-describedby={lockMismatch ? 'app-lock-mismatch' : undefined}
                              className={`w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] focus:border-ring focus:outline-none ${lockMismatch ? 'border-destructive' : ''}`}
                            />
                            {lockMismatch && (
                              <p
                                id="app-lock-mismatch"
                                role="alert"
                                className="text-[11px] text-destructive"
                              >
                                {t('appLock.errors.mismatch')}
                              </p>
                            )}
                            <button
                              type="button"
                              disabled={
                                lockBusy || !lockSecret.trim() || lockSecret !== lockConfirm
                              }
                              onClick={() => void handleEnableLock()}
                              className="rounded-[4px] bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                            >
                              {t('settings.appLockEnable')}
                            </button>
                          </div>
                        )}
                      </div>
                    </section>

                    <section className="space-y-4">
                      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                        {t('settings.excludedApps')}
                      </h3>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        <p className="text-xs text-muted-foreground">
                          {t('settings.ignoredAppsDesc')}
                        </p>

                        <div className="flex items-stretch gap-2">
                          <input
                            type="text"
                            value={newIgnoredApp}
                            onChange={(e) => setNewIgnoredApp(e.target.value)}
                            placeholder={t('settings.ignoredAppPlaceholder')}
                            className="h-8 flex-1 rounded-[4px] border border-border bg-input px-2.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                            onKeyDown={(e) => e.key === 'Enter' && handleAddIgnoredApp()}
                          />
                          <Tooltip label={t('settings.browseExecutable')} placement="top">
                            <button
                              type="button"
                              onClick={handleBrowseFile}
                              aria-label={t('settings.browseExecutable')}
                              className="flex w-8 shrink-0 items-center justify-center rounded-[4px] border border-border bg-input text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                            >
                              <FolderOpen size={14} />
                            </button>
                          </Tooltip>
                        </div>

                        <div className="custom-scrollbar max-h-40 space-y-1 overflow-y-auto pr-1">
                          {ignoredApps.length === 0 ? (
                            <div className="rounded-lg border border-dashed border-border p-4 text-center">
                              <p className="mt-1 text-[11.5px] text-muted-foreground">
                                {t('settings.noIgnoredApps')}
                              </p>
                            </div>
                          ) : (
                            ignoredApps.map((app) => (
                              <div
                                key={app}
                                className="group flex items-center justify-between rounded-md border border-transparent bg-accent/30 px-3 py-2 text-sm hover:border-border hover:bg-accent/50"
                              >
                                <span className="font-mono text-xs">{app}</span>
                                <button
                                  onClick={() => requestRemoveIgnoredApp(app)}
                                  aria-label={t('settings.removeIgnoredAppTitle', { app })}
                                  className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </SettingsTabPanel>

              {/* --- FOLDERS TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="folders"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['folders'])}
                </h2>
              )}
              <SettingsTabPanel tab="folders" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'folders' || searchMode) && (
                  <>
                    {/* Folders Management */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.manageFolders')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.manageFoldersDesc')}
                        </p>
                      </div>
                      <div className="space-y-3">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newFolderName}
                            onChange={(e) => setNewFolderName(e.target.value)}
                            placeholder={t('settings.newFolderPlaceholder')}
                            className="flex-1 rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                            onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
                          />
                          <button
                            onClick={handleCreateFolder}
                            disabled={!newFolderName.trim()}
                            className="btn btn-secondary flex items-center gap-1 rounded-[4px] px-3 py-1.5 text-xs"
                          >
                            <Plus size={14} />
                            {t('settings.add')}
                          </button>
                        </div>

                        <div className="custom-scrollbar max-h-[252px] space-y-1.5 overflow-y-auto pr-1">
                          {folders.filter((f) => !f.is_system).length === 0 ? (
                            <p className="rounded-lg border border-dashed border-border py-3 text-center text-xs text-muted-foreground">
                              {t('settings.noFolders')}
                            </p>
                          ) : (
                            folders
                              .filter((f) => !f.is_system)
                              .map((folder) => (
                                <div
                                  key={folder.id}
                                  className="flex items-center justify-between rounded-lg border border-border/40 bg-card/30 px-3 py-1.5 text-xs transition-colors hover:border-border hover:bg-card/50"
                                >
                                  {editingFolderId === folder.id ? (
                                    <div className="flex flex-1 items-center gap-2">
                                      <input
                                        type="text"
                                        value={renameValue}
                                        onChange={(e) => setRenameValue(e.target.value)}
                                        className="flex-1 rounded border border-input bg-background px-2 py-0.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                                        autoFocus
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') saveRenameFolder();
                                          if (e.key === 'Escape') setEditingFolderId(null);
                                        }}
                                      />
                                      <button
                                        onClick={saveRenameFolder}
                                        className="text-xs font-semibold text-primary hover:underline"
                                      >
                                        {t('common.save')}
                                      </button>
                                      <button
                                        onClick={() => setEditingFolderId(null)}
                                        className="text-xs text-muted-foreground hover:underline"
                                      >
                                        {t('common.cancel')}
                                      </button>
                                    </div>
                                  ) : (
                                    <>
                                      <div className="flex min-w-0 flex-1 items-center gap-2">
                                        <FolderIcon
                                          size={14}
                                          className="flex-shrink-0 text-blue-400"
                                        />
                                        <span className="truncate font-medium">{folder.name}</span>
                                        <span className="flex-shrink-0 text-[10px] text-muted-foreground">
                                          {t('folders.itemCount', { count: folder.item_count })}
                                        </span>
                                      </div>
                                      <div className="flex flex-shrink-0 items-center gap-1">
                                        <Tooltip label={t('folders.rename')} placement="top">
                                          <button
                                            onClick={() => startRenameFolder(folder)}
                                            className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                                          >
                                            <Pencil size={13} />
                                          </button>
                                        </Tooltip>
                                        <Tooltip label={t('common.delete')} placement="top">
                                          <button
                                            onClick={() => requestDeleteFolder(folder)}
                                            className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                                          >
                                            <Trash2 size={13} />
                                          </button>
                                        </Tooltip>
                                      </div>
                                    </>
                                  )}
                                </div>
                              ))
                          )}
                        </div>
                      </div>
                    </section>

                    {/* Wheel Folder Navigation Option */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.appearanceBehavior')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.appearanceBehaviorDesc')}
                        </p>
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-border bg-card p-4">
                        <div>
                          <span className="text-[13px] font-medium">
                            {t('settings.wheelFolderNavigation')}
                          </span>
                          <p className="mt-1 text-[11.5px] text-muted-foreground">
                            {t('settings.wheelFolderNavigationDesc')}
                          </p>
                        </div>
                        <Switch
                          checked={settings.wheel_folder_navigation ?? false}
                          onChange={(val) => updateSetting('wheel_folder_navigation', val)}
                          aria-label={t('settings.wheelFolderNavigation')}
                        />
                      </div>
                    </section>
                  </>
                )}
              </SettingsTabPanel>

              {/* --- FULL MODE TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="full"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['full'])}
                </h2>
              )}
              <SettingsTabPanel tab="full" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'full' || searchMode) && (
                  <>
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.fullLayout')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.fullLayoutDesc')}
                        </p>
                      </div>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.fullGridScale')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.fullGridScaleDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.fullGridScale')}
                            value={String(settings.full_grid_scale ?? 1)}
                            onChange={(value) => updateSetting('full_grid_scale', Number(value))}
                            options={[
                              { value: '0.6', label: '60%' },
                              { value: '0.75', label: '75%' },
                              { value: '1', label: '100%' },
                              { value: '1.25', label: '125%' },
                              { value: '1.5', label: '150%' },
                              { value: '1.75', label: '175%' },
                            ]}
                          />
                        </div>
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.fullCardFormat')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.fullCardFormatDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.fullCardFormat')}
                            value={settings.full_card_format ?? 'square'}
                            onChange={(value) => updateSetting('full_card_format', value)}
                            options={[
                              { value: 'square', label: t('settings.fullCardFormatSquare') },
                              { value: 'panoramic', label: t('settings.fullCardFormatPanoramic') },
                            ]}
                          />
                        </div>
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.fullGridColumns')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.fullGridColumnsDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.fullGridColumns')}
                            value={String(settings.full_grid_columns ?? 0)}
                            onChange={(value) => updateSetting('full_grid_columns', Number(value))}
                            options={[
                              { value: '0', label: t('settings.fullGridColumnsAuto') },
                              ...[2, 3, 4, 5, 6, 7, 8].map((count) => ({
                                value: String(count),
                                label: t('settings.fullGridColumnsCount', { count }),
                              })),
                            ]}
                          />
                        </div>
                      </div>
                    </section>

                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.fullVisibility')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.fullVisibilityDesc')}
                        </p>
                      </div>
                      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                        {(
                          [
                            ['full_peek_enabled', 'fullPeekEnabled'],
                            ['full_show_hud', 'fullShowHud'],
                            ['full_show_source_icon', 'fullShowSourceIcon'],
                            ['full_show_time', 'fullShowTime'],
                            ['full_show_type_icon', 'fullShowTypeIcon'],
                            ['full_show_number', 'fullShowNumber'],
                            ['full_show_scrollbar', 'fullShowScrollbar'],
                          ] as const
                        ).map(([key, translationKey]) => (
                          <div
                            key={key}
                            className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3"
                          >
                            <div>
                              <span className="text-[13px] font-medium">
                                {t(`settings.${translationKey}`)}
                              </span>
                              <p className="text-xs text-muted-foreground">
                                {t(`settings.${translationKey}Desc`)}
                              </p>
                            </div>
                            <Switch
                              checked={settings[key] ?? true}
                              onChange={(val) => updateSetting(key, val)}
                              aria-label={t(`settings.${translationKey}`)}
                            />
                          </div>
                        ))}
                      </div>
                    </section>
                  </>
                )}
              </SettingsTabPanel>

              {searchMode && (
                <h2
                  data-search-tab="achievements"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['achievements'])}
                </h2>
              )}
              <SettingsTabPanel tab="achievements" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'achievements' || searchMode) && (
                  <AchievementProgressPanel
                    settings={settings}
                    onUpdate={(key, value) => updateSetting(key, value)}
                    onRequestReset={handleResetAchievementProgress}
                  />
                )}
              </SettingsTabPanel>

              {/* --- COMPACT MODE TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="compact"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['compact'])}
                </h2>
              )}
              <SettingsTabPanel tab="compact" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'compact' || searchMode) && (
                  <>
                    {/* Layout & Navigation */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.layoutNavigation')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.layoutNavigationDesc')}
                        </p>
                      </div>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        <div className="space-y-3 border-b border-border/60 pb-4">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.compactFolderLayout')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactFolderLayoutDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.compactFolderLayout')}
                            value={settings.compact_folder_layout || 'horizontal'}
                            onChange={(val) => updateSetting('compact_folder_layout', val)}
                            options={[
                              { value: 'horizontal', label: t('settings.scrollHorizontal') },
                              { value: 'vertical', label: t('settings.scrollVertical') },
                            ]}
                          />
                          {(settings.compact_folder_layout || 'horizontal') === 'vertical' && (
                            <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                              <div>
                                <span className="text-[13px] font-medium">
                                  {t('settings.compactSidebarCollapsed')}
                                </span>
                                <p className="text-xs text-muted-foreground">
                                  {t('settings.compactSidebarCollapsedDesc')}
                                </p>
                              </div>
                              <Switch
                                checked={settings.compact_sidebar_collapsed ?? false}
                                onChange={(val) => updateSetting('compact_sidebar_collapsed', val)}
                                aria-label={t('settings.compactSidebarCollapsed')}
                              />
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-b border-border border-border/60 bg-secondary p-3 pb-4">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.compactPeekEnabled')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactPeekEnabledDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.compact_peek_enabled ?? true}
                            onChange={(val) => updateSetting('compact_peek_enabled', val)}
                            aria-label={t('settings.compactPeekEnabled')}
                          />
                        </div>
                        <div className="space-y-3">
                          <label className="block">
                            <span className="text-[13px] font-medium">
                              {t('settings.clipNumbering')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.clipNumberingDesc')}
                            </p>
                          </label>
                          <Select
                            aria-label={t('settings.clipNumbering')}
                            value={settings.clip_numbering || 'positional'}
                            onChange={(val) => updateSetting('clip_numbering', val)}
                            options={[
                              { value: 'positional', label: t('settings.clipNumberingPositional') },
                              { value: 'countdown', label: t('settings.clipNumberingCountdown') },
                            ]}
                          />
                        </div>
                      </div>
                    </section>

                    {/* Visibility Toggles */}
                    <section className="space-y-4">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.compactVisibility')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.compactVisibilityDesc')}
                        </p>
                      </div>
                      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
                        {/* Show Source Icon */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.compactShowSourceIcon')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactShowSourceIconDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.compact_show_source_icon ?? true}
                            onChange={(val) => updateSetting('compact_show_source_icon', val)}
                            aria-label={t('settings.compactShowSourceIcon')}
                          />
                        </div>

                        {/* Show Capture Time */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.compactShowTime')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactShowTimeDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.compact_show_time ?? true}
                            onChange={(val) => updateSetting('compact_show_time', val)}
                            aria-label={t('settings.compactShowTime')}
                          />
                        </div>

                        {/* Show Type Icon */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.compactShowTypeIcon')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactShowTypeIconDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.compact_show_type_icon ?? true}
                            onChange={(val) => updateSetting('compact_show_type_icon', val)}
                            aria-label={t('settings.compactShowTypeIcon')}
                          />
                        </div>

                        {/* Show Clip Number */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.compactShowNumber')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactShowNumberDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.compact_show_number ?? true}
                            onChange={(val) => updateSetting('compact_show_number', val)}
                            aria-label={t('settings.compactShowNumber')}
                          />
                        </div>

                        {/* Show Scrollbar */}
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                          <div>
                            <span className="text-[13px] font-medium">
                              {t('settings.compactShowScrollbar')}
                            </span>
                            <p className="text-xs text-muted-foreground">
                              {t('settings.compactShowScrollbarDesc')}
                            </p>
                          </div>
                          <Switch
                            checked={settings.compact_show_scrollbar ?? true}
                            onChange={(val) => updateSetting('compact_show_scrollbar', val)}
                            aria-label={t('settings.compactShowScrollbar')}
                          />
                        </div>
                      </div>
                    </section>
                  </>
                )}
              </SettingsTabPanel>

              {/* --- AI PROCESSING TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="ai"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['ai'])}
                </h2>
              )}
              <SettingsTabPanel tab="ai" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'ai' || searchMode) &&
                  (() => {
                    const currentProvider = settings.ai_provider || 'openai';
                    const modelsForProvider = [
                      ...(PROVIDER_MODELS[currentProvider] || []),
                      { value: 'custom', label: t('settings.customModel') },
                    ];
                    const isPredefinedModel = modelsForProvider.some(
                      (m) => m.value === settings.ai_model
                    );
                    const selectedModelValue = isPredefinedModel
                      ? settings.ai_model || ''
                      : 'custom';

                    const PROVIDER_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
                      openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.6-luna' },
                      deepseek: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-flash' },
                      kimi: { baseUrl: 'https://api.moonshot.ai/v1', model: 'kimi-k2.6' },
                      gemini: {
                        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
                        model: 'gemini-3.5-flash',
                      },
                      grok: { baseUrl: 'https://api.x.ai/v1', model: 'grok-4.6' },
                      meta: { baseUrl: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' },
                    };

                    const applyProviderChange = (newProvider: string) => {
                      const updates: Partial<Settings> = { ai_provider: newProvider };
                      const defaults = PROVIDER_DEFAULTS[newProvider];
                      if (defaults) {
                        updates.ai_base_url = defaults.baseUrl;
                        updates.ai_model = defaults.model;
                        setLocalBaseUrl(defaults.baseUrl);
                        setLocalModel(defaults.model);
                        setIsCustomModel(false);
                      } else {
                        setIsCustomModel(true);
                      }
                      updateSettings(updates);
                    };

                    const handleProviderChange = (newProvider: string) => {
                      if (newProvider === currentProvider) return;
                      const currentDefaults = PROVIDER_DEFAULTS[currentProvider];
                      const hasCustomModel =
                        isCustomModel ||
                        Boolean(
                          settings.ai_model &&
                          !(PROVIDER_MODELS[currentProvider] || []).some(
                            (m) => m.value === settings.ai_model
                          )
                        );
                      const hasCustomBaseUrl =
                        localBaseUrl.trim() !== '' &&
                        Boolean(currentDefaults) &&
                        localBaseUrl.trim() !== currentDefaults!.baseUrl;
                      if (hasCustomModel || hasCustomBaseUrl) {
                        setConfirmDialog({
                          isOpen: true,
                          title: t('settings.providerChangeTitle'),
                          message: t('settings.providerChangeDesc'),
                          action: async () => {
                            applyProviderChange(newProvider);
                          },
                        });
                      } else {
                        applyProviderChange(newProvider);
                      }
                    };

                    return (
                      <>
                        <section className="space-y-4">
                          <div>
                            <div className="space-y-2">
                              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                                {t('settings.aiConfiguration')}
                              </h3>
                              <p className="mt-1 text-[11.5px] text-muted-foreground">
                                {t('settings.aiConfigurationDesc')}
                              </p>
                            </div>
                          </div>

                          <div className="space-y-3">
                            <label className="block">
                              <span className="text-[13px] font-medium">
                                {t('settings.provider')}
                              </span>
                              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                                {t('settings.providerDesc')}
                              </p>
                            </label>
                            <Select
                              aria-label={t('settings.provider')}
                              value={settings.ai_provider || 'openai'}
                              onChange={handleProviderChange}
                              options={[
                                { value: 'openai', label: t('settings.providerOpenAI') },
                                { value: 'deepseek', label: t('settings.providerDeepSeek') },
                                { value: 'kimi', label: t('settings.providerKimi') },
                                { value: 'gemini', label: t('settings.providerGemini') },
                                { value: 'grok', label: t('settings.providerGrok') },
                                { value: 'meta', label: t('settings.providerMeta') },
                                { value: 'custom', label: t('settings.providerCustom') },
                              ]}
                            />
                          </div>

                          <div className="space-y-3">
                            <label className="block">
                              <span className="text-[13px] font-medium">
                                {t('settings.apiKey')}
                              </span>
                              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                                {t('settings.apiKeyDesc')}
                              </p>
                            </label>
                            <div className="relative">
                              <input
                                type={showApiKey ? 'text' : 'password'}
                                value={localApiKey}
                                onChange={(e) => {
                                  setApiKeyDirty(true);
                                  setLocalApiKey(e.target.value);
                                }}
                                onBlur={() => {
                                  if (!apiKeyDirty) return;
                                  const trimmed = localApiKey.trim();
                                  setLocalApiKey(trimmed);
                                  updateSetting(
                                    'ai_api_key',
                                    trimmed ? trimmed : '__CYBERPASTE_API_KEY_CLEAR__'
                                  );
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                }}
                                placeholder={
                                  settings.ai_api_key_configured && !apiKeyDirty
                                    ? t('settings.apiKeySaved')
                                    : t('settings.apiKeyPlaceholder')
                                }
                                className="w-full rounded-[4px] border border-border bg-input py-1.5 pl-2.5 pr-10 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                              />
                              <button
                                type="button"
                                onClick={() => setShowApiKey(!showApiKey)}
                                aria-label={
                                  showApiKey ? t('appLock.hideSecret') : t('appLock.showSecret')
                                }
                                aria-pressed={showApiKey}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground"
                              >
                                {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                            {settings.ai_api_key_configured && (
                              <button
                                type="button"
                                className="text-[11.5px] text-muted-foreground underline-offset-2 hover:text-destructive hover:underline"
                                onClick={() =>
                                  setConfirmDialog({
                                    isOpen: true,
                                    title: t('settings.apiKeyClear'),
                                    message: t('settings.deleteApiKeyDesc'),
                                    action: async () => {
                                      setLocalApiKey('');
                                      setApiKeyDirty(false);
                                      updateSetting('ai_api_key', '__CYBERPASTE_API_KEY_CLEAR__');
                                      toast.success(t('settings.apiKeyCleared'));
                                    },
                                  })
                                }
                              >
                                {t('settings.apiKeyClear')}
                              </button>
                            )}
                          </div>

                          <div className="space-y-3">
                            <label className="block">
                              <span className="text-[13px] font-medium">{t('settings.model')}</span>
                              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                                {t('settings.modelDesc')}
                              </p>
                            </label>
                            <Select
                              aria-label={t('settings.model')}
                              value={isCustomModel ? 'custom' : selectedModelValue}
                              onChange={(val) => {
                                if (val === 'custom') {
                                  setIsCustomModel(true);
                                } else {
                                  setIsCustomModel(false);
                                  updateSetting('ai_model', val);
                                  setLocalModel(val);
                                }
                              }}
                              options={modelsForProvider}
                            />
                            {(isCustomModel || currentProvider === 'custom') && (
                              <input
                                type="text"
                                value={localModel}
                                onChange={(e) => setLocalModel(e.target.value)}
                                onBlur={() => updateSetting('ai_model', localModel)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                                }}
                                placeholder={t('settings.modelPlaceholder')}
                                className="mt-2 w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                              />
                            )}
                          </div>

                          <div className="space-y-3">
                            <label className="block">
                              <span className="text-[13px] font-medium">
                                {t('settings.baseUrl')}
                              </span>
                              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                                {t('settings.baseUrlDesc')}
                              </p>
                            </label>
                            <input
                              type="text"
                              value={localBaseUrl}
                              onChange={(e) => setLocalBaseUrl(e.target.value)}
                              onBlur={() => updateSetting('ai_base_url', localBaseUrl)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                              }}
                              placeholder={t('settings.baseUrlPlaceholder')}
                              className="w-full rounded-[4px] border border-border bg-input px-2.5 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-0"
                            />
                          </div>
                        </section>

                        <section className="space-y-4 border-t border-border pt-4">
                          <div>
                            <div className="space-y-2">
                              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                                {t('settings.customPrompts')}
                              </h3>
                              <p className="mt-1 text-[11.5px] text-muted-foreground">
                                {t('settings.customPromptsDesc')}
                              </p>
                            </div>
                          </div>

                          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                            <PromptEditor
                              icon={AlignLeft}
                              label={t('settings.aiSummarize')}
                              value={settings.ai_prompt_summarize || ''}
                              titleValue={settings.ai_title_summarize}
                              onSave={(val) => updateSetting('ai_prompt_summarize', val)}
                              onSaveTitle={(val) => updateSetting('ai_title_summarize', val)}
                              placeholder={t('settings.aiSummarizePlaceholder')}
                            />

                            <PromptEditor
                              icon={Languages}
                              label={t('settings.aiTranslate')}
                              value={settings.ai_prompt_translate || ''}
                              titleValue={settings.ai_title_translate}
                              onSave={(val) => updateSetting('ai_prompt_translate', val)}
                              onSaveTitle={(val) => updateSetting('ai_title_translate', val)}
                              placeholder={t('settings.aiTranslatePlaceholder')}
                            />

                            <PromptEditor
                              icon={Code2}
                              label={t('settings.aiExplainCode')}
                              value={settings.ai_prompt_explain_code || ''}
                              titleValue={settings.ai_title_explain_code}
                              onSave={(val) => updateSetting('ai_prompt_explain_code', val)}
                              onSaveTitle={(val) => updateSetting('ai_title_explain_code', val)}
                              placeholder={t('settings.aiExplainCodePlaceholder')}
                            />

                            <PromptEditor
                              icon={CheckSquare}
                              label={t('settings.aiFixGrammar')}
                              value={settings.ai_prompt_fix_grammar || ''}
                              titleValue={settings.ai_title_fix_grammar}
                              onSave={(val) => updateSetting('ai_prompt_fix_grammar', val)}
                              onSaveTitle={(val) => updateSetting('ai_title_fix_grammar', val)}
                              placeholder={t('settings.aiFixGrammarPlaceholder')}
                            />
                          </div>
                        </section>
                      </>
                    );
                  })()}
              </SettingsTabPanel>

              {/* --- NOTIFICATIONS TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="notifications"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['notifications'])}
                </h2>
              )}
              <SettingsTabPanel tab="notifications" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'notifications' || searchMode) && (
                  <section className="space-y-4">
                    <div className="space-y-2">
                      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                        {t('settings.toasts')}
                      </h3>
                      <p className="mt-1 text-[11.5px] text-muted-foreground">
                        {t('settings.toastsDesc')}
                      </p>
                    </div>

                    {(() => {
                      const until = settings.notifications_pause_until
                        ? new Date(settings.notifications_pause_until)
                        : null;
                      const paused =
                        settings.notifications_pause_permanent ||
                        (until !== null &&
                          !Number.isNaN(until.getTime()) &&
                          until.getTime() > Date.now());
                      if (!paused) return null;
                      const timeLabel = settings.notifications_pause_permanent
                        ? t('settings.pausedPermanently')
                        : t('settings.pausedUntilTime', {
                            time: until?.toLocaleTimeString(i18n.language || 'en', {
                              hour: '2-digit',
                              minute: '2-digit',
                            }),
                          });
                      return (
                        <div className="flex items-center justify-between gap-4 rounded-[4px] border border-amber-500/20 bg-amber-500/5 p-3">
                          <div className="flex items-center gap-2.5">
                            <BellOff size={15} className="shrink-0 text-warning" />
                            <div>
                              <p className="text-xs font-medium text-foreground">
                                {t('settings.notificationsPausedBanner')}
                              </p>
                              <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                                {timeLabel} · {t('settings.notificationsPausedDesc')}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              invoke('tray_menu_action', { action: 'resume_notifications' }).catch(
                                console.error
                              )
                            }
                            className="btn flex-shrink-0 rounded-[4px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-warning hover:bg-amber-500/20"
                          >
                            {t('settings.resumeNow')}
                          </button>
                        </div>
                      );
                    })()}

                    <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.enableToasts')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.enableToastsDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={settings.toast_enabled ?? true}
                        onCheckedChange={(checked) => updateSetting('toast_enabled', checked)}
                        ariaLabel={t('settings.enableToasts')}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.duplicateToasts')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.duplicateToastsDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={settings.duplicate_toast_enabled ?? true}
                        onCheckedChange={(checked) =>
                          updateSetting('duplicate_toast_enabled', checked)
                        }
                        ariaLabel={t('settings.duplicateToasts')}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.showActionMessages')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.showActionMessagesDesc')}
                        </p>
                      </div>
                      <Switch
                        checked={settings.show_action_messages ?? false}
                        onCheckedChange={(checked) =>
                          updateSetting('show_action_messages', checked)
                        }
                        ariaLabel={t('settings.showActionMessages')}
                      />
                    </div>

                    <div className="rounded-[4px] border border-border bg-secondary p-3">
                      <div
                        className={`flex items-center justify-between gap-4 ${!(settings.toast_enabled ?? true) ? 'opacity-50' : ''}`}
                      >
                        <div className="flex gap-3">
                          <Clock className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                          <div>
                            <span className="block text-sm font-medium">
                              {t('settings.quietHoursTitle')}
                            </span>
                            <p className="mt-1 max-w-[480px] text-xs text-muted-foreground">
                              {t('settings.quietHoursDesc')}
                            </p>
                          </div>
                        </div>
                        <Switch
                          checked={Boolean(
                            settings.quiet_hours_enabled && (settings.toast_enabled ?? true)
                          )}
                          disabled={!(settings.toast_enabled ?? true)}
                          onCheckedChange={(checked) =>
                            updateSetting('quiet_hours_enabled', checked)
                          }
                          ariaLabel={t('settings.quietHoursTitle')}
                        />
                      </div>

                      <div
                        className={`mt-3 flex items-center justify-between gap-4 border-t border-border/60 pt-3 ${
                          !(settings.toast_enabled ?? true) || !settings.quiet_hours_enabled
                            ? 'opacity-50'
                            : ''
                        }`}
                      >
                        <div className="flex gap-3">
                          <Clock className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                          <div>
                            <span className="block text-sm font-medium">
                              {t('settings.quietHoursSchedule')}
                            </span>
                            <p className="mt-1 max-w-[480px] text-xs text-muted-foreground">
                              {t('settings.quietHoursScheduleDesc')}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-shrink-0 items-center gap-2">
                          <span className="text-xs text-muted-foreground">
                            {t('settings.quietHoursFrom')}
                          </span>
                          <div className="w-[92px]">
                            <Select
                              aria-label={t('settings.quietHoursFrom')}
                              value={settings.quiet_hours_start || '22:00'}
                              onChange={(value) => updateSetting('quiet_hours_start', value)}
                              options={QUIET_HOURS_TIME_OPTIONS}
                              disabled={
                                !(settings.toast_enabled ?? true) || !settings.quiet_hours_enabled
                              }
                            />
                          </div>
                          <span className="text-xs text-muted-foreground">
                            {t('settings.quietHoursTo')}
                          </span>
                          <div className="w-[92px]">
                            <Select
                              aria-label={t('settings.quietHoursTo')}
                              value={settings.quiet_hours_end || '07:00'}
                              onChange={(value) => updateSetting('quiet_hours_end', value)}
                              options={QUIET_HOURS_TIME_OPTIONS}
                              disabled={
                                !(settings.toast_enabled ?? true) || !settings.quiet_hours_enabled
                              }
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 rounded-[4px] border border-border bg-secondary p-3">
                      <div>
                        <span className="text-[13px] font-medium">
                          {t('settings.toastClickAction')}
                        </span>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.toastClickActionDesc')}
                        </p>
                      </div>
                      <div className="w-[180px] flex-shrink-0">
                        <Select
                          aria-label={t('settings.toastClickAction')}
                          value={settings.toast_click_action || 'close'}
                          onChange={(val) => updateSetting('toast_click_action', val)}
                          options={[
                            { value: 'none', label: t('settings.toastClickActionNone') },
                            { value: 'close', label: t('settings.toastClickActionClose') },
                            { value: 'open', label: t('settings.toastClickActionOpen') },
                            {
                              value: 'system_viewer',
                              label: t('settings.toastClickActionSystemViewer'),
                            },
                            { value: 'toggle_pin', label: t('settings.toastClickActionTogglePin') },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                        {t('settings.locationSection')}
                      </h3>
                      <p className="mt-1 text-[11.5px] text-muted-foreground">
                        {t('settings.locationSectionDesc')}
                      </p>
                    </div>

                    <div className="divide-y divide-border/60 rounded-xl border border-border bg-card p-4">
                      {/* Row 1: Posición de notificación */}
                      <div className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                        <div className="flex gap-3">
                          <Layout className="mt-0.5 h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                          <div>
                            <span className="block text-[13px] font-medium text-foreground">
                              {t('settings.toastPositionTitle')}
                            </span>
                            <p className="mt-1 max-w-[420px] text-xs text-muted-foreground">
                              {t('settings.toastPositionDesc')}
                            </p>
                          </div>
                        </div>
                        <div className="flex-shrink-0">
                          <div className="flex h-[80px] w-[130px] flex-col justify-between rounded-lg border border-border bg-secondary/80 p-1.5 darkface:bg-secondary/40">
                            <div className="grid h-full w-full grid-cols-3 grid-rows-3 gap-1">
                              {[
                                {
                                  value: 'top-left',
                                  label: t('settings.posTopLeft'),
                                  dotClass: 'top-0.5 left-0.5',
                                },
                                {
                                  value: 'top-center',
                                  label: t('settings.posTopCenter'),
                                  dotClass: 'top-0.5 left-1/2 -translate-x-1/2',
                                },
                                {
                                  value: 'top-right',
                                  label: t('settings.posTopRight'),
                                  dotClass: 'top-0.5 right-0.5',
                                },
                                {
                                  value: 'center-left',
                                  label: t('settings.posCenterLeft'),
                                  dotClass: 'top-1/2 -translate-y-1/2 left-0.5',
                                },
                                { value: 'center', label: '', isCenter: true },
                                {
                                  value: 'center-right',
                                  label: t('settings.posCenterRight'),
                                  dotClass: 'top-1/2 -translate-y-1/2 right-0.5',
                                },
                                {
                                  value: 'bottom-left',
                                  label: t('settings.posBottomLeft'),
                                  dotClass: 'bottom-0.5 left-0.5',
                                },
                                {
                                  value: 'bottom-center',
                                  label: t('settings.posBottomCenter'),
                                  dotClass: 'bottom-0.5 left-1/2 -translate-x-1/2',
                                },
                                {
                                  value: 'bottom-right',
                                  label: t('settings.posBottomRight'),
                                  dotClass: 'bottom-0.5 right-0.5',
                                },
                              ].map((pos, idx) => {
                                if (pos.isCenter) {
                                  return (
                                    <div
                                      key={idx}
                                      className="pointer-events-none flex items-center justify-center opacity-20"
                                    >
                                      <div className="h-1.5 w-1.5 rounded-[2px] bg-white/40" />
                                    </div>
                                  );
                                }
                                const activePosition = settings.toast_position || 'bottom-right';
                                const isActive = activePosition === pos.value;
                                return (
                                  <Tooltip key={pos.value} label={pos.label} placement="top">
                                    <button
                                      type="button"
                                      onClick={() => updateSetting('toast_position', pos.value)}
                                      className={`relative rounded-[4px] transition-colors hover:bg-accent focus:outline-none ${isActive ? 'border border-primary bg-primary/10' : 'border border-transparent'}`}
                                    >
                                      <span
                                        className={`absolute h-2 w-2 rounded-[2px] transition-colors ${pos.dotClass} ${isActive ? 'bg-primary shadow-[0_0_8px_var(--primary)]' : 'bg-neutral-400 darkface:bg-white/20'}`}
                                      />
                                    </button>
                                  </Tooltip>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Row 2: Monitor de notificación */}
                      <div className="flex items-center justify-between gap-4 py-4">
                        <div className="flex gap-3">
                          <Monitor className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                          <div>
                            <span className="block text-[13px] font-medium text-foreground">
                              {t('settings.toastMonitorTitle')}
                            </span>
                            <p className="mt-1 max-w-[420px] text-xs text-muted-foreground">
                              {t('settings.toastMonitorDesc')}
                            </p>
                          </div>
                        </div>
                        <div className="w-[180px] flex-shrink-0">
                          <Select
                            aria-label={t('settings.toastMonitorTitle')}
                            value={settings.toast_monitor || 'primary'}
                            onChange={(val) => updateSetting('toast_monitor', val)}
                            options={[
                              { value: 'primary', label: t('settings.toastMonitorPrimary') },
                              ...monitorList.map((m) => ({
                                value: m.index.toString(),
                                label: m.name,
                              })),
                            ]}
                          />
                        </div>
                      </div>

                      {/* Row 3: Duración de notificación */}
                      <div className="flex items-center justify-between gap-4 py-4">
                        <div className="flex gap-3">
                          <Clock className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                          <div>
                            <span className="block text-[13px] font-medium text-foreground">
                              {t('settings.toastDurationTitle')}
                            </span>
                            <p className="mt-1 max-w-[420px] text-xs text-muted-foreground">
                              {t('settings.toastDurationDesc')}
                            </p>
                          </div>
                        </div>
                        <div className="w-[180px] flex-shrink-0">
                          <Select
                            aria-label={t('settings.toastDurationTitle')}
                            value={(settings.toast_duration || 3000).toString()}
                            onChange={(val) => updateSetting('toast_duration', parseInt(val))}
                            options={[
                              { value: '1500', label: t('settings.durationShort') },
                              { value: '3000', label: t('settings.durationNormal') },
                              { value: '5000', label: t('settings.durationLong') },
                              { value: '8000', label: t('settings.durationVeryLong') },
                            ]}
                          />
                        </div>
                      </div>

                      {/* Row 4: Probar notificación */}
                      <div className="flex items-center justify-between gap-4 py-4 last:pb-0">
                        <div className="flex gap-3">
                          <Send className="h-5 w-5 flex-shrink-0 text-muted-foreground/80" />
                          <div>
                            <span className="block text-[13px] font-medium text-foreground">
                              {t('settings.testNotificationTitle')}
                            </span>
                            <p className="mt-1 max-w-[420px] text-xs text-muted-foreground">
                              {t('settings.testNotificationDesc')}
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            import('../utils/toast').then((m) =>
                              m.systemToast.success(t('settings.testToastMsg'), {
                                bypassQuietHours: true,
                              })
                            );
                          }}
                          className="btn btn-primary flex-shrink-0 rounded-[4px] border border-border px-5 py-1.5 text-xs font-semibold"
                        >
                          {t('settings.testToast')}
                        </button>
                      </div>
                    </div>
                  </section>
                )}
              </SettingsTabPanel>

              {/* --- MAINTENANCE TAB --- */}
              {searchMode && (
                <h2
                  data-search-tab="maintenance"
                  className="flex items-center gap-2 border-b border-border pb-2 text-sm font-semibold text-primary"
                >
                  {t(SETTINGS_TAB_LABEL_KEYS['maintenance'])}
                </h2>
              )}
              <SettingsTabPanel tab="maintenance" activeTab={activeTab} searchMode={searchMode}>
                {(activeTab === 'maintenance' || searchMode) && (
                  <div className="space-y-6 duration-500 animate-in fade-in slide-in-from-bottom-4">
                    {/* System & Storage */}
                    <section className="space-y-3">
                      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                        {t('settings.systemDebug')}
                      </h3>
                      <div className="rounded-xl border border-border bg-card p-4">
                        <div className="flex flex-col gap-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex gap-3">
                              <HardDrive className="h-5 w-5 flex-shrink-0 text-primary/80" />
                              <div>
                                <span className="block text-[13px] font-medium text-foreground">
                                  {t('settings.storageUsage')}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  {t('settings.storageUsageDesc')}
                                </span>
                              </div>
                            </div>
                            <span className="font-mono text-sm font-semibold tabular-nums text-primary sm:text-right">
                              {storageUsage == null
                                ? '—'
                                : `${formatDbSize(storageUsage.total_bytes)} / ${formatDbSize(
                                    settings.storage_quota_bytes ?? DEFAULT_STORAGE_QUOTA_BYTES
                                  )}`}
                            </span>
                          </div>
                          <div className="h-px bg-border" />
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex gap-3">
                              <HardDrive className="h-5 w-5 flex-shrink-0 text-warning/80" />
                              <div>
                                <span className="block text-[13px] font-medium text-foreground">
                                  {t('common.databaseSize')}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  {t('settings.databaseSizeDesc')}
                                </span>
                              </div>
                            </div>
                            <span className="font-mono text-sm font-semibold tabular-nums text-warning sm:text-right">
                              {dbSizeBytes == null ? '—' : formatDbSize(dbSizeBytes)}
                            </span>
                          </div>
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex gap-3">
                              <HardDrive className="h-5 w-5 flex-shrink-0 text-cyan-500/80" />
                              <div>
                                <span className="block text-[13px] font-medium text-foreground">
                                  {t('settings.storageImages')}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">
                                  {t('settings.storageImagesDesc')}
                                </span>
                              </div>
                            </div>
                            <span className="font-mono text-sm font-semibold tabular-nums text-info sm:text-right">
                              {storageUsage == null ? '—' : formatDbSize(storageUsage.image_bytes)}
                            </span>
                          </div>
                          <div className="h-px bg-border" />
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <p className="max-w-[520px] text-sm leading-relaxed text-muted-foreground/80">
                              {t('settings.systemDebugDesc')}
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                onClick={openDataDir}
                                className="flex items-center gap-2 rounded-[4px] border border-border bg-input px-3 py-2 text-xs font-medium transition-all hover:bg-white/10"
                              >
                                <FolderOpen size={16} />
                                {t('settings.dataDirectory')}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Data Management */}
                    <section className="space-y-3">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-[13px] font-semibold text-rose-400/80">
                          {t('settings.dataManagement')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.dataManagementDesc')}
                        </p>
                      </div>
                      <div className="rounded-xl border border-destructive/20 bg-card p-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <button
                            onClick={confirmClearHistory}
                            className="btn w-full rounded-[4px] border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20"
                          >
                            <Trash2 size={16} className="mr-2" />
                            {t('settings.clearHistory')}
                          </button>
                          <button
                            onClick={() => {
                              setConfirmDialog({
                                isOpen: true,
                                title: t('settings.loadDemoClipsTitle', {}),
                                message: t('settings.loadDemoClipsMessage'),
                                action: async () => {
                                  await emit('load-demo-data');
                                  toast.success(t('settings.demoClipsLoaded'));
                                },
                              });
                            }}
                            className="btn w-full rounded-[4px] border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
                          >
                            <Eye size={16} className="mr-2" />
                            {t('settings.loadDemoClips')}
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Backup & Restore */}
                    <section className="space-y-3">
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary/80">
                          {t('settings.backupRestore')}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-muted-foreground">
                          {t('settings.backupRestoreDesc')}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-card p-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <button
                            onClick={async () => {
                              const id = toast.loading(t('settings.generatingBackup'));
                              try {
                                await invoke('export_backup_to_file', {
                                  dialogTitle: t('settings.exportBackup'),
                                });
                                toast.success(t('settings.backupSaved'), { id });
                              } catch (error) {
                                if (isExportCancelled(error)) {
                                  toast.dismiss(id);
                                } else {
                                  toast.error(t('settings.exportFailed', { error }), { id });
                                }
                              }
                            }}
                            className="btn rounded-[4px] border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20"
                          >
                            <FolderOpen size={16} className="mr-2" />
                            {t('settings.exportBackup')}
                          </button>

                          <button
                            onClick={() => {
                              setConfirmDialog({
                                isOpen: true,
                                title: t('settings.importBackupTitle'),
                                message: t('settings.importBackupMessage'),
                                action: async () => {
                                  const id = toast.loading(t('settings.generatingBackup'));
                                  try {
                                    await invoke('import_backup_from_file', {
                                      dialogTitle: t('settings.importBackup'),
                                    });
                                    toast.success(t('settings.restoreComplete'), {
                                      id,
                                    });
                                    setTimeout(() => window.location.reload(), 1500);
                                  } catch (error) {
                                    if (isImportCancelled(error)) {
                                      toast.dismiss(id);
                                    } else {
                                      toast.error(t('settings.importFailed', { error }), { id });
                                    }
                                  }
                                },
                              });
                            }}
                            className="btn rounded-[4px] border border-orange-500/20 bg-orange-500/10 text-orange-400 hover:bg-orange-500/20"
                          >
                            <Plus size={16} className="mr-2" />
                            {t('settings.importBackup')}
                          </button>
                        </div>
                        <p className="mt-3 text-[10px] text-muted-foreground">
                          {t('settings.backupDesc')}
                        </p>
                        <div className="mt-4 space-y-3 rounded-lg border border-primary/15 bg-primary/[0.04] p-3">
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <span className="block text-[13px] font-medium text-foreground">
                                {t('settings.autoBackupTitle')}
                              </span>
                              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                {t('settings.autoBackupDesc')}
                              </p>
                            </div>
                            <Switch
                              checked={settings.auto_backup_enabled ?? true}
                              onCheckedChange={(checked) =>
                                updateSetting('auto_backup_enabled', checked)
                              }
                              ariaLabel={t('settings.autoBackupTitle')}
                            />
                          </div>
                          <div className="h-px bg-border/60" />
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <span className="block text-[13px] font-medium text-foreground">
                                {t('settings.autoBackupFolder')}
                              </span>
                              <p
                                className="mt-1 truncate text-xs text-muted-foreground"
                                title={settings.auto_backup_folder || defaultAutoBackupFolder}
                              >
                                {settings.auto_backup_folder || defaultAutoBackupFolder}
                              </p>
                            </div>
                            <div className="flex flex-shrink-0 gap-2">
                              <button
                                onClick={openAutomaticBackupFolder}
                                className="btn rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs font-medium hover:bg-white/10"
                              >
                                <FolderOpen size={14} className="mr-1.5 inline-block" />
                                {t('settings.openAutoBackupFolder')}
                              </button>
                              <button
                                onClick={selectAutoBackupFolder}
                                className="btn rounded-[4px] border border-border bg-input px-3 py-1.5 text-xs font-medium hover:bg-white/10"
                              >
                                {t('settings.chooseAutoBackupFolder')}
                              </button>
                            </div>
                          </div>
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <span className="block text-[13px] font-medium text-foreground">
                                {t('settings.autoBackupRetention')}
                              </span>
                              <p className="mt-1 text-[11.5px] text-muted-foreground">
                                {t('settings.autoBackupRetentionDesc')}
                              </p>
                            </div>
                            <div className="w-full flex-shrink-0 sm:w-[170px]">
                              <Select
                                aria-label={t('settings.autoBackupRetention')}
                                value={String(settings.auto_backup_retention ?? 3)}
                                onChange={(value) =>
                                  updateSetting(
                                    'auto_backup_retention',
                                    Math.max(1, Math.min(20, parseInt(value, 10) || 3))
                                  )
                                }
                                options={[1, 2, 3, 5, 10, 20].map((count) => ({
                                  value: String(count),
                                  label: t('settings.autoBackupRetentionOption', { count }),
                                }))}
                              />
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                            <p className="text-xs text-muted-foreground">
                              {t('settings.autoBackupNowDesc')}
                            </p>
                            <button
                              onClick={handleRunAutomaticBackup}
                              disabled={autoBackupStatus.state === 'working'}
                              aria-busy={autoBackupStatus.state === 'working'}
                              className="btn flex-shrink-0 rounded-[4px] border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/20 disabled:cursor-wait disabled:opacity-60"
                            >
                              {autoBackupStatus.state === 'working'
                                ? t('settings.autoBackupInProgress')
                                : t('settings.autoBackupNow')}
                            </button>
                          </div>
                          {autoBackupStatus.state !== 'idle' && (
                            <div
                              role="status"
                              className={`rounded-md border px-3 py-2 text-xs ${
                                autoBackupStatus.state === 'success'
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-success'
                                  : autoBackupStatus.state === 'error'
                                    ? 'border-red-500/30 bg-red-500/10 text-destructive'
                                    : 'border-primary/20 bg-primary/10 text-primary'
                              }`}
                            >
                              <span>{autoBackupStatus.message}</span>
                              {autoBackupStatus.fileName && (
                                <span className="mt-1 block truncate font-mono text-[10px] opacity-80">
                                  {autoBackupStatus.fileName}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </section>
                  </div>
                )}
              </SettingsTabPanel>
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
                <img
                  src="/logo.png"
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="h-4 w-4 object-contain opacity-80 transition duration-200 group-hover:scale-[1.08] group-hover:opacity-100 group-focus-visible:scale-[1.08] group-focus-visible:opacity-100"
                />
                <span>
                  CyberPaste <span className="opacity-80">v{appVersion || '...'}</span>
                </span>
              </span>
              <span className="text-[10.5px] font-medium text-muted-foreground transition-colors duration-200 group-hover:text-foreground/75">
                © 2026 CyberGems
              </span>
            </button>
          </Tooltip>
        </footer>
      </div>
    </>
  );
}
