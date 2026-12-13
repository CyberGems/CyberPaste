import { ClipDropIndicator } from './ClipDropIndicator';
import React, {
  lazy,
  Suspense,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  memo,
  useCallback,
} from 'react';
import {
  ClipboardItem as AppClip,
  FolderItem,
  SourceAppItem,
  getFilterForClipType,
} from '../types';
import {
  Search,
  Maximize2,
  Minimize2,
  Clock,
  MoreVertical,
  Folder as FolderIcon,
  X,
  Pin,
  ChevronDown,
  Check,
  Zap,
  Flame,
  Star,
  Leaf,
  Droplets,
  Cloud,
  Moon,
  Music,
  Shield,
  Cpu,
  Database,
  Globe,
  Lock,
  Terminal,
  Code,
  Command,
  Compass,
  HardDrive,
  Ghost,
  Activity,
  FolderHeart,
  FolderSync,
  FolderOpen,
  FolderLock,
  Archive,
  Briefcase,
  Bookmark,
  Tag,
  Inbox,
  Layers,
  Layout,
  Library,
  Package,
  Paperclip,
  Puzzle,
  Settings,
  Share2,
  Smile,
  Sparkles,
  Sun,
  LayoutGrid,
  MoveHorizontal,
  MoveVertical,
  PanelLeftOpen,
  PanelTop,
  ChevronLeft,
  ChevronRight,
  Plus,
  FileText,
  Link,
  File as LucideFile,
  Image as ImageIcon,
  Eye,
  Pause,
  Play,
  ThumbsUp,
  Laptop,
  ArrowRight,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
// The picker carries the emoji catalog, so it loads the first time it opens.
const EmojiPickerView = lazy(() =>
  import('./EmojiPickerView').then((module) => ({ default: module.EmojiPickerView }))
);
import { MarqueeHint } from './MarqueeHint';
import { useMarqueeSelection } from '../hooks/useMarqueeSelection';
import { EMOJI_CATEGORIES } from '../data/emojiShared';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import { formatDistanceToNow } from 'date-fns';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { convertFileSrc } from '@tauri-apps/api/core';
import Tooltip, { dismissAllTooltips } from './Tooltip';
import { ContextMenu } from './ContextMenu';
import { SEARCH_HISTORY_EVENT, SearchHistoryMenu } from './SearchHistoryMenu';
import { useTextFieldContextMenu } from '../hooks/useTextFieldContextMenu';
import { TitleBarMenu } from './TitleBarMenu';
import { TitleBarUpdateButton } from './TitleBarUpdateButton';
import { UndoButton } from './UndoButton';
import { AppFilterDropdown } from './AppFilterDropdown';
import {
  TITLEBAR_BTN_DANGER,
  TITLEBAR_BTN_IDLE,
  TITLEBAR_BTN_IDLE_SOFT,
  TITLEBAR_BTN_MODE_TOGGLE,
  TITLEBAR_BTN_ON_AMBER,
  TITLEBAR_BTN_ON_PRIMARY,
  TITLEBAR_BTN_ON_PRIMARY_STRONG,
  TITLEBAR_ICON_BUTTON,
} from './ui/titlebarButtons';
import { TITLEBAR_HOTKEYS } from '../hooks/useKeyboard';
import {
  buildCompactFooterHints,
  buildEmojiHints,
  buildShortcutHints,
  hintWithHotkey,
} from '../utils/shortcutHints';
import { dateFnsLocale } from '../i18n/languages';
import { List, useListRef, type RowComponentProps } from 'react-window';
import { CONTEXT_MENU_EVENT, type ContextMenuEventDetail } from '../utils/contextMenuEvents';
import { LAYOUT } from '../constants';
import { CompactBulkBar } from './CompactBulkBar';
import { formatCompactText, textOverflowsCompactRow } from '../utils/compactPeek';
import { createPeekContentLoader } from '../utils/peekContent';
import { createPeekReentryGate, dismissPeekOnMove, keepsPeekOpen } from '../utils/peekInteraction';
import { CompactPeek } from './CompactPeek';
import { usePinFlash } from '../hooks/usePinFlash';
import { useFolderFlash } from '../hooks/useFolderFlash';
import { useHoldToScroll } from '../hooks/useHoldToScroll';
import { useSmoothWheelScroll } from '../hooks/useSmoothWheelScroll';
import { useDeleteFlash } from '../hooks/useDeleteFlash';
import { useClipboardMonitoring } from '../hooks/useClipboardMonitoring';
import { usePeekPointerArm } from '../hooks/usePeekPointerArm';
import { useRotatingIndex } from '../hooks/useRotatingIndex';
import { useTitlebarNarrow } from '../hooks/useTitlebarNarrow';
import {
  isListHoverLocked,
  subscribeListHoverLock,
  useListHoverLocked,
} from '../hooks/useListHoverLock';

const getRelativeTime = (dateStr: string, lang: string) => {
  const locale = dateFnsLocale(lang);
  try {
    let formatted = formatDistanceToNow(new Date(dateStr), { addSuffix: true, locale });
    // Replace verbal approximations with "~"
    formatted = formatted.replace(/\b(alrededor de|about|environ|ca\.?|etwa|almost|casi)\b/gi, '~');
    // Remove extra space after "~"
    formatted = formatted.replace(/~\s+/g, '~');
    formatted = formatted.replace('menos de un minuto', 'segundos');
    formatted = formatted.replace('less than a minute', 'seconds');
    return formatted;
  } catch (err) {
    console.error(err);
    return '';
  }
};

const COMPACT_TIME_CLOCK_PX = 10;
/** Tailwind `gap-1` = 0.25rem. */
const COMPACT_TIME_GAP_REM = 0.25;

let compactTimeMeasureEl: HTMLSpanElement | null = null;
const compactTimeLabelWidthCache = new Map<string, number>();

function measureCompactTimeLabel(label: string): number {
  if (!label) return 0;
  const cached = compactTimeLabelWidthCache.get(label);
  if (cached != null) return cached;
  if (typeof document === 'undefined') return label.length * 6;
  if (!compactTimeMeasureEl || !compactTimeMeasureEl.isConnected) {
    compactTimeMeasureEl = document.createElement('span');
    compactTimeMeasureEl.setAttribute('aria-hidden', 'true');
    compactTimeMeasureEl.style.cssText =
      'position:absolute;left:-9999px;top:0;pointer-events:none;white-space:nowrap;font-size:10px;font-variant-numeric:tabular-nums;';
    document.body.appendChild(compactTimeMeasureEl);
  }
  compactTimeMeasureEl.style.fontFamily = getComputedStyle(document.body).fontFamily;
  compactTimeMeasureEl.textContent = label;
  const width = compactTimeMeasureEl.getBoundingClientRect().width;
  if (width <= 0) return label.length * 6;
  compactTimeLabelWidthCache.set(label, width);
  return width;
}

function getCompactTimeColumnWidth(clips: { created_at: string }[], lang: string): number {
  let maxLabel = 0;
  const seen = new Set<string>();
  for (const clip of clips) {
    const label = getRelativeTime(clip.created_at, lang);
    if (seen.has(label)) continue;
    seen.add(label);
    maxLabel = Math.max(maxLabel, measureCompactTimeLabel(label));
  }
  if (maxLabel <= 0) return 0;
  const rem =
    typeof document === 'undefined'
      ? 16
      : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return Math.ceil(maxLabel + COMPACT_TIME_CLOCK_PX + rem * COMPACT_TIME_GAP_REM);
}

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type CompactTypeFilter = 'all' | 'text' | 'code' | 'image' | 'url' | 'file';

const TYPE_FILTER_OPTIONS: {
  value: CompactTypeFilter;
  labelKey: string;
  fallback: string;
  icon: LucideIcon;
}[] = [
  { value: 'all', labelKey: 'compact.filterAll', fallback: 'All', icon: Layers },
  { value: 'text', labelKey: 'compact.filterText', fallback: 'Text', icon: FileText },
  { value: 'code', labelKey: 'compact.filterCode', fallback: 'Code', icon: Code },
  { value: 'image', labelKey: 'compact.filterImage', fallback: 'Image', icon: ImageIcon },
  { value: 'url', labelKey: 'compact.filterUrl', fallback: 'URL', icon: Link },
  { value: 'file', labelKey: 'compact.filterFile', fallback: 'File', icon: LucideFile },
];

const TypeFilterDropdown: React.FC<{
  value: CompactTypeFilter;
  onChange: (v: CompactTypeFilter) => void;
  t: (k: string, opts?: any) => string;
  counts: Record<CompactTypeFilter, number>;
}> = ({ value, onChange, t, counts }) => {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 170,
  });

  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target)) return;
      const menuEl = document.getElementById('compact-type-filter-menu');
      if (menuEl?.contains(target)) return;
      setIsOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  const openMenu = () => {
    if (!buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const width = 170;
    const viewportRight = window.innerWidth - 6;
    let left = rect.right - width;
    if (left + width > viewportRight) left = viewportRight - width;
    if (left < 6) left = 6;
    setMenuPos({ top: rect.bottom + 4, left, width });
    setIsOpen(true);
  };

  const selected = TYPE_FILTER_OPTIONS.find((o) => o.value === value) ?? TYPE_FILTER_OPTIONS[0];
  const SelectedIcon = selected.icon;
  const isActive = value !== 'all';
  const label =
    t(selected.labelKey) === selected.labelKey ? selected.fallback : t(selected.labelKey);

  return (
    <>
      <Tooltip
        label={`${t('compact.filterTitle') === 'compact.filterTitle' ? 'Filter by type' : t('compact.filterTitle')}: ${label}`}
        placement="bottom"
      >
        <button
          ref={buttonRef}
          type="button"
          onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
          className={cn(
            TITLEBAR_ICON_BUTTON,
            'h-8 flex-shrink-0 gap-1 rounded-lg px-2 text-[11px] font-medium transition-all',
            isActive
              ? TITLEBAR_BTN_ON_PRIMARY
              : isOpen
                ? 'border-transparent bg-accent text-foreground'
                : TITLEBAR_BTN_IDLE_SOFT
          )}
        >
          <SelectedIcon size={12} />
          <ChevronDown
            size={11}
            className={cn('opacity-70 transition-transform', isOpen && 'rotate-180')}
          />
        </button>
      </Tooltip>
      {isOpen && (
        <div
          id="compact-type-filter-menu"
          className="fixed z-[200] overflow-hidden rounded-lg border border-border bg-popover py-1 shadow-[0_8px_24px_rgba(0,0,0,0.25)] backdrop-blur-md"
          style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width }}
        >
          {TYPE_FILTER_OPTIONS.map((opt) => {
            const OptIcon = opt.icon;
            const isSel = opt.value === value;
            const optLabel = t(opt.labelKey) === opt.labelKey ? opt.fallback : t(opt.labelKey);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={cn(
                  'flex w-full items-center gap-2 px-2.5 py-1.5 text-[11px] transition-colors',
                  isSel
                    ? 'bg-primary/15 text-primary'
                    : 'text-foreground/75 hover:bg-accent hover:text-foreground'
                )}
              >
                <OptIcon
                  size={12}
                  className={cn(isSel ? 'text-primary' : 'text-muted-foreground/80')}
                />
                <span className="flex-1 text-left">{optLabel}</span>
                <span
                  className={cn(
                    'px-1 font-mono text-[9px] opacity-40',
                    isSel && 'text-primary opacity-85'
                  )}
                >
                  ({counts[opt.value]})
                </span>
                {isSel && <Check size={11} className="text-primary" />}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};

export const matchesTypeFilter = (clipType: string, filter: CompactTypeFilter): boolean => {
  if (filter === 'all') return true;
  if (filter === 'code') return clipType === 'code' || clipType === 'rtf';
  if (filter === 'text') return clipType === 'text';
  return clipType === filter;
};

export const IconMap: Record<string, any> = {
  Zap,
  Flame,
  Star,
  Leaf,
  Droplets,
  Cloud,
  Moon,
  Music,
  Shield,
  Cpu,
  Database,
  Globe,
  Lock,
  Terminal,
  Code,
  Command,
  Compass,
  HardDrive,
  Ghost,
  Activity,
  Folder: FolderIcon,
  FolderHeart,
  FolderSync,
  FolderOpen,
  FolderLock,
  Archive,
  Briefcase,
  Bookmark,
  Tag,
  Inbox,
  Layers,
  Layout,
  Library,
  Package,
  Paperclip,
  Puzzle,
  Settings,
  Share2,
  Smile,
  Sun,
};

interface CompactViewProps {
  clips: AppClip[];
  folders: FolderItem[];
  selectedFolder: string | null;
  selectedClipId: string | null;
  onSelectFolder: (id: string | null) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSearchCommit: (query: string) => void;
  recentSearches: string[];
  searchHistoryToggleToken?: number;
  onSelectSearchHistory: (query: string) => void;
  onClearSearchHistory: () => void;
  onPaste: (id: string) => void;
  onSelectClip?: (
    id: string,
    event: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>
  ) => void;
  singleClickPaste?: boolean;
  onDelete: (id: string) => void;
  onToggleMode: () => void;
  isMaximized: boolean;
  onToggleMaximize: () => void;
  onOpenSettings: () => void;
  isLoading: boolean;
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  theme: 'light' | 'dark' | 'cyberpaste';
  totalClipCount: number;
  isPinned?: boolean;
  onTogglePin?: () => void;
  lockEnabled?: boolean;
  onLockNow?: () => void;
  onFolderContextMenu?: (e: React.MouseEvent, id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onDragStart: (clipId: string, startX: number, startY: number) => void;
  onDragHover: (folderId: string | null) => void;
  onDragLeave: () => void;
  isDragging: boolean;
  draggingClipId?: string | null;
  reorderTargetClipId?: string | null;
  reorderTargetPosition?: 'before' | 'after' | null;
  reorderTargetBlocked?: boolean;
  reorderEnabled?: boolean;
  dragTargetFolderId: string | null | undefined;
  compactFolderLayout?: 'horizontal' | 'vertical';
  compactSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onToggleLayout?: () => void;
  onAddFolder?: () => void;
  onLoadMore?: () => void;
  onReorderFolder?: (folderId: string, targetId: string, position: 'before' | 'after') => void;
  typeFilter?: CompactTypeFilter;
  onTypeFilterChange?: (v: CompactTypeFilter) => void;
  appFilter?: string | null;
  onAppFilterChange?: (app: string | null) => void;
  sourceApps?: SourceAppItem[];
  searchFocusToken?: number;
  resetToken?: number;
  peekContextKey: string;
  clipNumbering?: 'positional' | 'countdown';
  isWindowActive?: boolean;
  // NUEVO: densidad de fila
  rowHeight?: number;
  // NUEVO: selección múltiple compact
  selectedClipIds?: Set<string>;
  onBulkSelectChange?: (ids: Set<string>) => void;
  onToggleClipSelect?: (id: string, multi: boolean) => void;
  onClearSelection?: () => void;
  onBulkCopy?: () => void;
  onBulkDelete?: () => void;
  onBulkMove?: (folderId: string | null) => void;
  // NUEVO: peek y pin
  onPinClip?: (id: string) => void;
  // NUEVO: micro-animación de entrada
  entranceAnim?: boolean;
  compactPeekEnabled?: boolean;
  onTogglePeek?: () => void;
  peekHotkey?: string;
  toggleModeHotkey?: string;
  compactLayoutHotkey?: string;
  canUndo?: boolean;
  onUndo?: () => void;
  compactShowSourceIcon?: boolean;
  compactShowTime?: boolean;
  compactShowTypeIcon?: boolean;
  compactShowNumber?: boolean;
  compactShowScrollbar?: boolean;
  wheelFolderNavigation?: boolean;
  titleBarAnimationEnabled?: boolean;
  updateAvailable?: boolean;
  updateVersion?: string;
  onShowUpdate?: () => void;
  onRequestClose?: () => void;
  isEmojiMode?: boolean;
  onToggleEmojiMode?: () => void;
  emojiHotkey?: string;
  onPasteEmoji?: (emoji: string) => void;
}

interface CompactSidebarFolderItemProps {
  folder: FolderItem;
  isSelected: boolean;
  isDragTarget: boolean;
  contextMenuFolderId: string | null;
  draggingFolderId: string | null;
  dragTargetFolderId: string | null | undefined;
  onMouseDown: (e: React.MouseEvent, id: string) => void;
  onMouseMove: (e: React.MouseEvent, id: string, isSidebar: boolean) => void;
  onMouseLeave: () => void;
  onClick: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onMouseEnter: (id: string) => void;
  suppressHover: boolean;
}

const CompactSidebarFolderItem: React.FC<CompactSidebarFolderItemProps> = ({
  folder,
  isSelected,
  isDragTarget,
  contextMenuFolderId,
  draggingFolderId,
  dragTargetFolderId,
  onMouseDown,
  onMouseMove,
  onMouseLeave,
  onClick,
  onContextMenu,
  onMouseEnter,
  suppressHover,
}) => {
  const { t } = useTranslation();
  const isFlashing = useFolderFlash(folder.id);
  const Icon = IconMap[folder.icon || 'Folder'] || FolderIcon;

  return (
    <Tooltip
      label={t('common.tooltipWithHotkey', { label: folder.name, hotkey: '←/→' })}
      placement="right"
      disabled={suppressHover}
    >
      <button
        data-folder-id={folder.id}
        onMouseDown={(e) => onMouseDown(e, folder.id)}
        onMouseMove={(e) => onMouseMove(e, folder.id, true)}
        onMouseLeave={onMouseLeave}
        onClick={() => onClick(folder.id)}
        data-selected={isSelected}
        onContextMenu={(e) => onContextMenu?.(e, folder.id)}
        className={cn(
          'mx-1.5 flex flex-row items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2 py-1.5 text-[11px] font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          isFlashing && 'folder-soft-flash',
          isSelected && dragTargetFolderId === undefined
            ? 'border-transparent bg-primary/15 font-semibold text-foreground'
            : isDragTarget
              ? 'border-transparent bg-primary/30 text-foreground'
              : contextMenuFolderId === folder.id
                ? 'border-transparent bg-accent text-foreground'
                : cn(
                    'border-transparent text-muted-foreground/80',
                    !suppressHover && 'hover:bg-accent hover:text-foreground'
                  ),
          draggingFolderId === folder.id && 'pointer-events-none scale-95 opacity-40'
        )}
        onMouseEnter={() => onMouseEnter(folder.id)}
      >
        <Icon
          size={11}
          style={{ color: folder.color || undefined }}
          className={isSelected ? 'text-primary' : 'flex-shrink-0 text-muted-foreground/60'}
        />
        <span className="min-w-0 flex-1 truncate text-left">{folder.name}</span>
        <span
          className={cn(
            'flex-shrink-0 text-[10px] tabular-nums opacity-35',
            isSelected && 'opacity-70'
          )}
        >
          ({folder.item_count || 0})
        </span>
      </button>
    </Tooltip>
  );
};

interface CompactTopFolderItemProps {
  folder: FolderItem;
  isSelected: boolean;
  isDragTarget: boolean;
  contextMenuFolderId: string | null;
  draggingFolderId: string | null;
  folderTabClass: (
    isSelected: boolean,
    isDragTarget: boolean,
    isMenuHighlighted?: boolean,
    isFlashing?: boolean,
    suppressHover?: boolean
  ) => string;
  onMouseDown: (e: React.MouseEvent, id: string) => void;
  onMouseMove: (e: React.MouseEvent, id: string, isSidebar: boolean) => void;
  onMouseLeave: () => void;
  onClick: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onMouseEnter: (id: string) => void;
  suppressHover: boolean;
}

const CompactTopFolderItem: React.FC<CompactTopFolderItemProps> = ({
  folder,
  isSelected,
  isDragTarget,
  contextMenuFolderId,
  draggingFolderId,
  folderTabClass,
  onMouseDown,
  onMouseMove,
  onMouseLeave,
  onClick,
  onContextMenu,
  onMouseEnter,
  suppressHover,
}) => {
  const { t } = useTranslation();
  const isFlashing = useFolderFlash(folder.id);
  const Icon = IconMap[folder.icon || 'Folder'] || FolderIcon;

  return (
    <Tooltip
      label={t('common.tooltipWithHotkey', { label: folder.name, hotkey: '←/→' })}
      placement="bottom"
      disabled={suppressHover}
    >
      <button
        data-folder-id={folder.id}
        onMouseDown={(e) => onMouseDown(e, folder.id)}
        onMouseMove={(e) => onMouseMove(e, folder.id, false)}
        onMouseLeave={onMouseLeave}
        onClick={() => onClick(folder.id)}
        data-selected={isSelected}
        onContextMenu={(e) => onContextMenu?.(e, folder.id)}
        className={cn(
          folderTabClass(
            isSelected,
            isDragTarget,
            contextMenuFolderId === folder.id,
            isFlashing,
            suppressHover
          ),
          draggingFolderId === folder.id && 'pointer-events-none scale-95 opacity-40'
        )}
        onMouseEnter={() => onMouseEnter(folder.id)}
      >
        <Icon
          size={11}
          style={{ color: folder.color || undefined }}
          className={isSelected ? 'text-primary' : 'text-muted-foreground/60'}
        />
        {folder.name}
        <span
          className={cn(
            'flex-shrink-0 text-[10px] tabular-nums opacity-35',
            isSelected && 'opacity-70'
          )}
        >
          ({folder.item_count || 0})
        </span>
      </button>
    </Tooltip>
  );
};

export const CompactView: React.FC<CompactViewProps> = ({
  isWindowActive = true,
  clips,
  folders,
  selectedFolder,
  selectedClipId,
  onSelectFolder,
  searchQuery,
  onSearchChange,
  onSearchCommit,
  recentSearches,
  searchHistoryToggleToken,
  onSelectSearchHistory,
  onClearSearchHistory,
  onPaste,
  onSelectClip,
  singleClickPaste = true,
  onDelete,
  onToggleMode,
  isMaximized,
  onToggleMaximize,
  onOpenSettings,
  isLoading,
  loadFailed = false,
  onRetryLoad,
  theme,
  totalClipCount,
  isPinned = false,
  onTogglePin,
  lockEnabled = false,
  onLockNow,
  onFolderContextMenu,
  onContextMenu,
  onDragStart,
  onDragHover,
  onDragLeave,
  isDragging,
  draggingClipId,
  reorderTargetClipId,
  reorderTargetPosition,
  reorderTargetBlocked,
  reorderEnabled,
  dragTargetFolderId,
  compactFolderLayout = 'vertical',
  compactSidebarCollapsed = false,
  onToggleSidebar,
  onToggleLayout,
  onAddFolder,
  onLoadMore,
  onReorderFolder,
  typeFilter = 'all',
  onTypeFilterChange,
  appFilter = null,
  onAppFilterChange,
  sourceApps = [],
  searchFocusToken,
  resetToken = 0,
  peekContextKey,
  clipNumbering = 'positional',
  // NUEVO
  rowHeight = 40,
  selectedClipIds,
  onBulkSelectChange,
  onToggleClipSelect,
  onClearSelection,
  onBulkCopy: _onBulkCopy,
  onBulkDelete,
  onBulkMove,
  onPinClip: _onPinClip,
  entranceAnim = true,
  compactPeekEnabled = true,
  onTogglePeek,
  peekHotkey = TITLEBAR_HOTKEYS.peek,
  toggleModeHotkey = TITLEBAR_HOTKEYS.mode,
  compactLayoutHotkey = TITLEBAR_HOTKEYS.compactLayout,
  canUndo = false,
  onUndo,
  compactShowSourceIcon = true,
  compactShowTime = true,
  compactShowTypeIcon = true,
  compactShowNumber = true,
  compactShowScrollbar = true,
  wheelFolderNavigation = false,
  titleBarAnimationEnabled = true,
  updateAvailable = false,
  updateVersion,
  onShowUpdate,
  onRequestClose,
  isEmojiMode = false,
  onToggleEmojiMode,
  emojiHotkey = TITLEBAR_HOTKEYS.emoji,
  onPasteEmoji,
}) => {
  const { t } = useTranslation();
  const hints = buildShortcutHints(t);
  const [emojiCategory, setEmojiCategory] = useState<string>('recent');

  useEffect(() => {
    if (!isEmojiMode) {
      setEmojiCategory('recent');
    }
  }, [isEmojiMode]);

  useEffect(() => {
    setEmojiCategory('recent');
  }, [resetToken]);

  useEffect(() => {
    const handleReset = () => {
      setEmojiCategory('recent');
    };
    window.addEventListener('cyberpaste-reset-view', handleReset);
    return () => window.removeEventListener('cyberpaste-reset-view', handleReset);
  }, []);

  // Auto-focus search input when emoji mode is toggled on
  useEffect(() => {
    if (isEmojiMode) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isEmojiMode]);

  const { isPaused, toggleMonitoring } = useClipboardMonitoring();
  // Footer and emoji rotators come from the shared hint module, like the Full
  // window's HUD, so one file defines every hint of the app.
  const footerHints = useMemo(() => buildCompactFooterHints(t, lockEnabled), [t, lockEnabled]);
  const emojiHints = useMemo(() => buildEmojiHints(t, isPinned), [t, isPinned]);
  const footerHintIndex = useRotatingIndex(
    (isEmojiMode ? emojiHints : footerHints).length,
    6000,
    isWindowActive,
    isEmojiMode
  );

  const brandingDragRef = useRef({ isDown: false, startX: 0, startY: 0, dragged: false });

  const handleBrandingPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    brandingDragRef.current = {
      isDown: true,
      startX: e.screenX,
      startY: e.screenY,
      dragged: false,
    };
  }, []);

  const handleBrandingPointerMove = useCallback((e: React.PointerEvent) => {
    if (!brandingDragRef.current.isDown || brandingDragRef.current.dragged) return;
    const dx = e.screenX - brandingDragRef.current.startX;
    const dy = e.screenY - brandingDragRef.current.startY;
    if (dx * dx + dy * dy > 9) {
      brandingDragRef.current.dragged = true;
      getCurrentWindow()
        .startDragging()
        .catch(() => {});
    }
  }, []);

  const handleBrandingPointerUp = useCallback(() => {
    brandingDragRef.current.isDown = false;
  }, []);

  const handleBrandingClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (brandingDragRef.current.dragged) {
      e.preventDefault();
      return;
    }
    invoke('open_about').catch(console.error);
  }, []);
  const folderScrollRef = useRef<HTMLDivElement>(null);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const isVertical = compactFolderLayout === 'vertical';
  const {
    handleWheel: handleWheelScroll,
    isScrolling: isWheelScrolling,
    reset: resetWheelScroll,
  } = useSmoothWheelScroll({
    containerRef: folderScrollRef,
    axis: isVertical ? 'y' : 'x',
    speed: isVertical ? 1 : 1.5,
    enabled: !wheelFolderNavigation,
  });
  useEffect(() => {
    resetWheelScroll();
  }, [resetWheelScroll, selectedFolder]);
  const currentFolderName = selectedFolder
    ? folders.find((folder) => folder.id === selectedFolder)?.name || t('detailPanel.folder')
    : t('folders.clipboard');

  const updateScrollState = useCallback(() => {
    if (isVertical) {
      setHasOverflow(false);
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    const el = folderScrollRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const overflow = scrollWidth > clientWidth + 2;
    setHasOverflow(overflow);
    setCanScrollLeft(overflow && scrollLeft > 2);
    setCanScrollRight(overflow && scrollLeft + clientWidth < scrollWidth - 2);
  }, [isVertical]);

  const scrollLeftHandlers = useHoldToScroll({
    containerRef: folderScrollRef,
    direction: 'left',
    disabled: !canScrollLeft,
    onScrollChanged: updateScrollState,
    stepDistance: () => Math.max((folderScrollRef.current?.clientWidth || 300) * 0.65, 140),
  });

  const scrollRightHandlers = useHoldToScroll({
    containerRef: folderScrollRef,
    direction: 'right',
    disabled: !canScrollRight,
    onScrollChanged: updateScrollState,
    stepDistance: () => Math.max((folderScrollRef.current?.clientWidth || 300) * 0.65, 140),
  });

  useEffect(() => {
    if (isVertical) return;
    const el = folderScrollRef.current;
    if (!el) return;

    updateScrollState();

    const ro = new ResizeObserver(() => {
      updateScrollState();
    });
    ro.observe(el);

    const handleResize = () => updateScrollState();
    window.addEventListener('resize', handleResize);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [updateScrollState, isVertical, folders, totalClipCount]);

  const clipListApiRef = useListRef(null);
  const isClipboardFlashing = useFolderFlash(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBarRef = useRef<HTMLDivElement>(null);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const brandButtonRef = useRef<HTMLButtonElement>(null);
  const trailingActionsRef = useRef<HTMLDivElement>(null);
  const titlebarNarrow = useTitlebarNarrow(
    titlebarRef,
    brandButtonRef as React.RefObject<HTMLElement | null>,
    trailingActionsRef
  );
  const didFocusRef = useRef(false);
  const clearSearchFocus = useCallback(() => {
    searchInputRef.current?.blur();
  }, []);
  const handleSearchScopePointerDown = useCallback(
    (event: React.PointerEvent<HTMLLabelElement>) => {
      if (document.activeElement === searchInputRef.current) {
        event.stopPropagation();
      }
    },
    []
  );
  const {
    menuPos: searchMenuPos,
    options: searchMenuOptions,
    closeMenu: closeSearchMenu,
    onContextMenu: onSearchContextMenu,
    handleChange: handleSearchChange,
  } = useTextFieldContextMenu(searchInputRef, searchQuery, onSearchChange);

  // NUEVO: estado para peek popover
  const [peekClipId, setPeekClipId] = useState<string | null>(null);
  const [loadedPeekClip, setLoadedPeekClip] = useState<AppClip | null>(null);
  const peekContentLoader = useMemo(
    () => createPeekContentLoader((clipId) => invoke<AppClip>('get_clip', { clipId })),
    []
  );
  const [peekAnchor, setPeekAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const isPeekVisible = !!peekClipId;
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekOriginMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const searchHistoryOpenRef = useRef(false);
  const peekReentry = useMemo(() => createPeekReentryGate(), []);

  const cancelPendingPeek = useCallback(() => {
    peekContentLoader.cancel();
    peekOriginMousePosRef.current = null;
    if (peekTimerRef.current) {
      clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
  }, [peekContentLoader]);
  const closePeek = useCallback(() => {
    cancelPendingPeek();
    setLoadedPeekClip(null);
    setPeekClipId(null);
    setPeekAnchor(null);
  }, [cancelPendingPeek]);
  const resetPeek = useCallback(() => {
    peekReentry.reset();
    closePeek();
  }, [peekReentry, closePeek]);
  const { armedRef: peekArmedRef, notePointer: notePeekPointer } = usePeekPointerArm(
    resetPeek,
    cancelPendingPeek,
    peekContextKey
  );

  useEffect(() => {
    const trackPointer = (event: MouseEvent) => {
      peekReentry.observePointer({ x: event.clientX, y: event.clientY });
    };
    window.addEventListener('mousemove', trackPointer, { capture: true, passive: true });
    return () => window.removeEventListener('mousemove', trackPointer, true);
  }, [peekReentry]);

  useEffect(
    () =>
      subscribeListHoverLock((locked) => {
        if (locked) closePeek();
      }),
    [closePeek]
  );

  useEffect(() => {
    const handleSearchHistory = (event: Event) => {
      const isOpen = (event as CustomEvent<{ open?: boolean }>).detail?.open;
      searchHistoryOpenRef.current = Boolean(isOpen);
      if (isOpen) closePeek();
    };

    window.addEventListener(SEARCH_HISTORY_EVENT, handleSearchHistory);
    return () => window.removeEventListener(SEARCH_HISTORY_EVENT, handleSearchHistory);
  }, [closePeek]);

  // NUEVO: micro-animación de entrada
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!entranceAnim) {
      setMounted(true);
      return;
    }
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, [entranceAnim]);

  useEffect(() => {
    if (!didFocusRef.current) {
      didFocusRef.current = true;
      return;
    }
    if (searchInputRef.current) {
      searchInputRef.current.focus();
      searchInputRef.current.setSelectionRange(
        searchInputRef.current.value.length,
        searchInputRef.current.value.length
      );
    }
  }, [searchFocusToken]);

  useEffect(() => {
    if (!isWindowActive) {
      clearSearchFocus();
    }
  }, [isWindowActive, clearSearchFocus]);

  const filteredClips = useMemo(() => {
    let res =
      typeFilter === 'all'
        ? clips
        : clips.filter((c) => matchesTypeFilter(c.clip_type, typeFilter));
    if (appFilter) {
      if (appFilter === '__unknown__' || appFilter.toLowerCase() === 'unknown') {
        res = res.filter((c) => !c.source_app || !c.source_app.trim());
      } else {
        const q = appFilter.toLowerCase();
        res = res.filter((c) => c.source_app?.toLowerCase() === q);
      }
    }
    return res;
  }, [clips, typeFilter, appFilter]);
  const isFiltering = typeFilter !== 'all' || Boolean(appFilter);

  const activeFilterText = useMemo(() => {
    const typeKey = `compact.filter${typeFilter.charAt(0).toUpperCase() + typeFilter.slice(1)}`;
    const typeText = t(typeKey) === typeKey ? typeFilter : t(typeKey);
    const appText = appFilter
      ? appFilter === '__unknown__' || appFilter.toLowerCase() === 'unknown'
        ? t('compact.unknownApp', { defaultValue: 'Sin aplicación detectada' })
        : appFilter
      : null;

    if (appText) {
      return `${typeText} + ${appText}`;
    }
    return typeText;
  }, [typeFilter, appFilter, t]);

  // NUEVO: selección múltiple
  const selectedCount = selectedClipIds?.size ?? 0;
  const hasSelection = selectedCount > 0;

  const filterCounts = useMemo(() => {
    let all = clips.length;
    let text = 0;
    let code = 0;
    let image = 0;
    let url = 0;
    let file = 0;
    clips.forEach((c) => {
      if (c.clip_type === 'text') text++;
      else if (c.clip_type === 'code' || c.clip_type === 'rtf') code++;
      else if (c.clip_type === 'image') image++;
      else if (c.clip_type === 'url') url++;
      else if (c.clip_type === 'file') file++;
    });
    return { all, text, code, image, url, file };
  }, [clips]);

  // Folder Reorder Drag State (Simulated)
  const [draggingFolderId, setDraggingFolderId] = React.useState<string | null>(null);
  const [folderReorderTargetId, setFolderReorderTargetId] = React.useState<string | null>(null);
  const [folderReorderTargetPosition, setFolderReorderTargetPosition] = React.useState<
    'before' | 'after' | null
  >(null);

  const pendingFolderDragRef = useRef<{ id: string; startX: number; startY: number } | null>(null);
  const wasFolderDraggingRef = useRef<boolean>(false);

  // Highlighted folder for smooth wheel navigation
  const [highlightedFolderId, setHighlightedFolderId] = React.useState<string | null>(
    selectedFolder
  );
  const isWheelNavigatingRef = useRef(false);
  const wheelTimeoutRef = useRef<any>(null);
  const wheelCooldownRef = useRef(false);
  const wheelAccumulatorRef = useRef(0);
  const wheelResetTimeoutRef = useRef<any>(null);

  // Sync highlightedFolderId with selectedFolder when not wheel scrolling
  useEffect(() => {
    if (!isWheelNavigatingRef.current) {
      setHighlightedFolderId(selectedFolder);
    }
  }, [selectedFolder]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (wheelTimeoutRef.current) clearTimeout(wheelTimeoutRef.current);
      if (wheelResetTimeoutRef.current) clearTimeout(wheelResetTimeoutRef.current);
    };
  }, []);

  const handleWheel = (e: React.WheelEvent) => {
    if (!wheelFolderNavigation) {
      handleWheelScroll(e);
      return;
    }

    e.preventDefault();

    if (wheelCooldownRef.current) return;

    // Accumulate delta
    wheelAccumulatorRef.current += e.deltaY;

    // Reset accumulator after 150ms of inactivity
    if (wheelResetTimeoutRef.current) clearTimeout(wheelResetTimeoutRef.current);
    wheelResetTimeoutRef.current = setTimeout(() => {
      wheelAccumulatorRef.current = 0;
    }, 150);

    // If accumulated delta is less than threshold (40), wait for more scroll
    if (Math.abs(wheelAccumulatorRef.current) < 40) return;

    const direction = wheelAccumulatorRef.current > 0 ? 1 : -1;
    wheelAccumulatorRef.current = 0; // Reset accumulator immediately upon step
    if (wheelResetTimeoutRef.current) clearTimeout(wheelResetTimeoutRef.current);

    const allFolderIds = [null, ...folders.map((f) => f.id)];
    const currentIndex = allFolderIds.indexOf(highlightedFolderId);

    let nextIndex = currentIndex + direction;
    if (nextIndex < 0) nextIndex = 0;
    if (nextIndex > allFolderIds.length - 1) nextIndex = allFolderIds.length - 1;

    if (nextIndex === currentIndex) return;

    isWheelNavigatingRef.current = true;
    const targetFolderId = allFolderIds[nextIndex];
    setHighlightedFolderId(targetFolderId);

    // Auto-scroll folder button into view
    setTimeout(() => {
      const targetIdAttr = targetFolderId === null ? 'clipboard' : targetFolderId;
      const activeBtn = folderScrollRef.current?.querySelector(
        `[data-folder-id="${targetIdAttr}"]`
      );
      if (activeBtn) {
        activeBtn.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'nearest',
        });
      }
    }, 0);

    // Cooldown spacing (100ms) to prevent too fast successive transitions
    wheelCooldownRef.current = true;
    setTimeout(() => {
      wheelCooldownRef.current = false;
    }, 100);

    // Debounce the actual selectedFolder transition (300ms)
    if (wheelTimeoutRef.current) clearTimeout(wheelTimeoutRef.current);
    wheelTimeoutRef.current = setTimeout(() => {
      isWheelNavigatingRef.current = false;
      onSelectFolder(targetFolderId);
    }, 300);
  };

  const handleFolderMouseDown = (e: React.MouseEvent, folderId: string) => {
    if (e.button !== 0) return; // Left click only
    pendingFolderDragRef.current = {
      id: folderId,
      startX: e.clientX,
      startY: e.clientY,
    };
    wasFolderDraggingRef.current = false;
  };

  useEffect(() => {
    let reorderScrollRaf: number | null = null;
    let reorderScrollSpeed = 0;

    const stopReorderScroll = () => {
      if (reorderScrollRaf !== null) {
        cancelAnimationFrame(reorderScrollRaf);
        reorderScrollRaf = null;
      }
      reorderScrollSpeed = 0;
    };

    const startReorderScroll = () => {
      if (reorderScrollRaf !== null) return;
      const step = () => {
        if (!wasFolderDraggingRef.current || !folderScrollRef.current) {
          stopReorderScroll();
          return;
        }
        if (reorderScrollSpeed !== 0) {
          if (isVertical) {
            folderScrollRef.current.scrollTop += reorderScrollSpeed;
          } else {
            folderScrollRef.current.scrollLeft += reorderScrollSpeed;
          }
        }
        reorderScrollRaf = requestAnimationFrame(step);
      };
      reorderScrollRaf = requestAnimationFrame(step);
    };

    const handleGlobalMouseMove = (e: MouseEvent) => {
      const pending = pendingFolderDragRef.current;
      if (!pending) return;

      if (!wasFolderDraggingRef.current) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 5) {
          wasFolderDraggingRef.current = true;
          setDraggingFolderId(pending.id);
          document.body.classList.add('is-dragging-folder');
        }
      }

      if (wasFolderDraggingRef.current && folderScrollRef.current) {
        const el = folderScrollRef.current;
        const rect = el.getBoundingClientRect();
        const EDGE_THRESHOLD = isVertical ? 45 : 50;
        const MAX_SPEED = 8;
        const MIN_SPEED = 2;

        if (isVertical) {
          if (e.clientY <= rect.top + EDGE_THRESHOLD && el.scrollTop > 0) {
            const dist = Math.max(0, e.clientY - rect.top);
            const factor = Math.max(0, Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD));
            reorderScrollSpeed = -Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
            startReorderScroll();
          } else if (
            e.clientY >= rect.bottom - EDGE_THRESHOLD &&
            el.scrollTop + el.clientHeight < el.scrollHeight - 1
          ) {
            const dist = Math.max(0, rect.bottom - e.clientY);
            const factor = Math.max(0, Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD));
            reorderScrollSpeed = Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
            startReorderScroll();
          } else {
            reorderScrollSpeed = 0;
          }
        } else {
          if (e.clientX <= rect.left + EDGE_THRESHOLD && el.scrollLeft > 0) {
            const dist = Math.max(0, e.clientX - rect.left);
            const factor = Math.max(0, Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD));
            reorderScrollSpeed = -Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
            startReorderScroll();
          } else if (
            e.clientX >= rect.right - EDGE_THRESHOLD &&
            el.scrollLeft + el.clientWidth < el.scrollWidth - 1
          ) {
            const dist = Math.max(0, rect.right - e.clientX);
            const factor = Math.max(0, Math.min(1, (EDGE_THRESHOLD - dist) / EDGE_THRESHOLD));
            reorderScrollSpeed = Math.max(MIN_SPEED, Math.round(MAX_SPEED * factor));
            startReorderScroll();
          } else {
            reorderScrollSpeed = 0;
          }
        }
      }
    };

    const handleGlobalMouseUp = () => {
      stopReorderScroll();
      const pending = pendingFolderDragRef.current;
      if (pending) {
        const isDragging = wasFolderDraggingRef.current;
        pendingFolderDragRef.current = null;

        if (isDragging) {
          if (draggingFolderId && folderReorderTargetId && folderReorderTargetPosition) {
            if (onReorderFolder) {
              onReorderFolder(draggingFolderId, folderReorderTargetId, folderReorderTargetPosition);
            }
          }
          setDraggingFolderId(null);
          setFolderReorderTargetId(null);
          setFolderReorderTargetPosition(null);
          document.body.classList.remove('is-dragging-folder');
          setTimeout(() => {
            wasFolderDraggingRef.current = false;
          }, 50);
        }
      }
    };

    window.addEventListener('mousemove', handleGlobalMouseMove);
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => {
      stopReorderScroll();
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [
    draggingFolderId,
    folderReorderTargetId,
    folderReorderTargetPosition,
    isVertical,
    onReorderFolder,
  ]);

  const handleFolderMouseMove = (
    e: React.MouseEvent,
    folderId: string,
    isVerticalLayout: boolean
  ) => {
    if (
      !wasFolderDraggingRef.current ||
      !pendingFolderDragRef.current ||
      pendingFolderDragRef.current.id === folderId
    )
      return;

    const rect = e.currentTarget.getBoundingClientRect();
    let position: 'before' | 'after';
    if (isVerticalLayout) {
      const midY = rect.top + rect.height / 2;
      position = e.clientY < midY ? 'before' : 'after';
    } else {
      const midX = rect.left + rect.width / 2;
      position = e.clientX < midX ? 'before' : 'after';
    }

    setFolderReorderTargetId(folderId);
    setFolderReorderTargetPosition(position);
  };

  const handleFolderMouseLeave = () => {
    if (!wasFolderDraggingRef.current || !pendingFolderDragRef.current) return;
    setFolderReorderTargetId(null);
    setFolderReorderTargetPosition(null);
  };

  // Auto-scroll selected folder into view
  useEffect(() => {
    const targetIdAttr = selectedFolder === null ? 'clipboard' : selectedFolder;
    const selectedBtn = folderScrollRef.current?.querySelector(
      `[data-folder-id="${targetIdAttr}"]`
    );
    if (selectedBtn) {
      selectedBtn.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    }
  }, [selectedFolder, isVertical]);

  const getClipImageSrc = useCallback((content: string) => {
    if (!content) return '';
    const isAbsolutePath = content.startsWith('/') || /^[A-Za-z]:[\\/]/.test(content);
    if (
      content.startsWith('data:') ||
      content.startsWith('http://') ||
      content.startsWith('https://') ||
      content.startsWith('asset:') ||
      content.startsWith('tauri://')
    ) {
      return content;
    }
    if (isAbsolutePath) {
      return convertFileSrc(content);
    }
    return `data:image/png;base64,${content}`;
  }, []);

  const handleResetSize = async () => {
    try {
      await invoke('reset_window_size');
    } catch (error) {
      console.error('Failed to reset window size:', error);
    }
  };

  // Follow keyboard/selection moves only. Do not run when the clip array is
  // patched in place (pin, metadata, …) or the list jumps back to the selected row.
  useLayoutEffect(() => {
    if (!selectedClipId) return;
    const idx = filteredClips.findIndex((c) => c.id === selectedClipId);
    if (idx >= 0) {
      clipListApiRef.current?.scrollToRow({ index: idx, align: 'auto', behavior: 'auto' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filteredClips is read, not a trigger
  }, [selectedClipId]);

  const handleRowsRendered = useCallback(
    (visible: { startIndex: number; stopIndex: number }) => {
      if (!onLoadMore) return;
      if (visible.stopIndex >= filteredClips.length - 15) {
        onLoadMore();
      }
    },
    [onLoadMore, filteredClips.length]
  );

  // Shared by the hover peek and the keyboard (focus) peek: schedules the
  // 750ms load for a row element whose clip is already resolved.
  const scheduleCompactPeek = useCallback(
    (clip: AppClip, rowEl: HTMLElement) => {
      const isTextType = ['text', 'code', 'url', 'rtf'].includes(clip.clip_type);
      if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
      const startX = peekOriginMousePosRef.current?.x ?? rowEl.getBoundingClientRect().left;
      const startY = peekOriginMousePosRef.current?.y ?? rowEl.getBoundingClientRect().top;
      peekTimerRef.current = setTimeout(async () => {
        try {
          const complete = await peekContentLoader.load(clip, (full) => {
            if (!rowEl.isConnected || rowEl.getAttribute('data-clip-id') !== clip.id) return false;
            return (
              !isTextType || textOverflowsCompactRow(rowEl, full.content || full.preview || '')
            );
          });
          if (!complete || !rowEl.isConnected || rowEl.getAttribute('data-clip-id') !== clip.id)
            return;
          peekTimerRef.current = null;
          peekReentry.shown(clip.id, () =>
            rowEl.isConnected && rowEl.getAttribute('data-clip-id') === clip.id
              ? rowEl.getBoundingClientRect()
              : null
          );
          setLoadedPeekClip(complete);
          setPeekClipId(clip.id);
          const currentRect = rowEl.getBoundingClientRect();
          setPeekAnchor({
            x: currentRect.left,
            y: currentRect.top,
            width: currentRect.width,
            height: currentRect.height,
          });
          peekOriginMousePosRef.current = { x: startX, y: startY };
        } catch (error) {
          console.warn('Compact peek content unavailable:', error);
        }
      }, 750);
    },
    [peekContentLoader, peekReentry]
  );

  // NUEVO: handlers para peek popover
  const handleRowMouseEnter = useCallback(
    (clip: AppClip, e: React.MouseEvent) => {
      if (isListHoverLocked()) return;
      if (searchHistoryOpenRef.current) return;
      if (!compactPeekEnabled || isDragging) return;

      notePeekPointer(e.screenX, e.screenY);
      if (!peekArmedRef.current) return;
      if (!peekReentry.canOpen(clip.id, { x: e.clientX, y: e.clientY })) return;

      peekContentLoader.cancel();
      setLoadedPeekClip((previous) => (previous?.id === clip.id ? previous : null));
      // Si pasamos a un clip diferente, cerramos el peek activo inmediatamente
      setPeekClipId((prevId) => {
        if (prevId && prevId !== clip.id) {
          setPeekAnchor(null);
          return null;
        }
        return prevId;
      });

      // Evitar iniciar el peek si el cursor está sobre la zona de botones/iconos de la derecha
      const target = e.target as HTMLElement;
      if (target.closest('.pr-2') || target.closest('button')) {
        if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
        return;
      }

      // File previews retain their existing eligibility; images always allow a peek.
      if (clip.clip_type === 'file') {
        const label = (clip.preview || '').trim();
        if (label.length <= 50 && !/[\n\r]/.test(label)) {
          if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
          return;
        }
      }

      const rowEl =
        ((e.currentTarget as HTMLElement).closest('[data-clip-id]') as HTMLElement | null) ||
        (e.currentTarget as HTMLElement);
      peekOriginMousePosRef.current = { x: e.clientX, y: e.clientY };
      scheduleCompactPeek(clip, rowEl);
    },
    [
      compactPeekEnabled,
      isDragging,
      notePeekPointer,
      peekArmedRef,
      peekContentLoader,
      peekReentry,
      scheduleCompactPeek,
    ]
  );

  const handleRowMouseLeave = useCallback(() => {
    peekContentLoader.cancel();
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
    peekTimerRef.current = null;
  }, [peekContentLoader]);

  // Keyboard peek: focusing a row selects it and arms the same peek the
  // hover path uses; blurring the row closes it.
  const handleRowFocus = useCallback(
    (clip: AppClip, rowEl: HTMLElement) => {
      onSelectClip?.(clip.id, { ctrlKey: false, metaKey: false, shiftKey: false });
      if (!compactPeekEnabled || isDragging || searchHistoryOpenRef.current) return;
      peekContentLoader.cancel();
      setLoadedPeekClip((previous) => (previous?.id === clip.id ? previous : null));
      setPeekClipId((prevId) => {
        if (prevId && prevId !== clip.id) {
          setPeekAnchor(null);
          return null;
        }
        return prevId;
      });
      if (clip.clip_type === 'file') {
        const label = (clip.preview || '').trim();
        if (label.length <= 50 && !/[\n\r]/.test(label)) return;
      }
      const rect = rowEl.getBoundingClientRect();
      peekOriginMousePosRef.current = { x: rect.left, y: rect.top };
      scheduleCompactPeek(clip, rowEl);
    },
    [compactPeekEnabled, isDragging, onSelectClip, peekContentLoader, scheduleCompactPeek]
  );

  const handleRowBlur = useCallback(() => {
    closePeek();
  }, [closePeek]);

  const peekClip = useMemo(() => {
    const row = peekClipId ? filteredClips.find((clip) => clip.id === peekClipId) : null;
    return row ? (loadedPeekClip?.id === row.id ? loadedPeekClip : row) : null;
  }, [peekClipId, filteredClips, loadedPeekClip]);

  useEffect(() => {
    if (!peekClip) return;
    const origin = peekOriginMousePosRef.current;
    const overTextPeek = (event: MouseEvent) => {
      if ((event.target as Element).closest('[data-el="compact-peek"]')) return true;
      const rect = document.querySelector('[data-el="compact-peek"]')?.getBoundingClientRect();
      // Bridge the small gap from the source row to the text panel.
      return Boolean(
        rect &&
        event.clientX >= rect.left - 6 &&
        event.clientX <= rect.right + 6 &&
        event.clientY >= rect.top - 6 &&
        event.clientY <= rect.bottom + 6
      );
    };
    const onMove = (event: MouseEvent) => {
      if (
        dismissPeekOnMove(
          peekClip.clip_type,
          origin,
          { x: event.clientX, y: event.clientY },
          overTextPeek(event)
        )
      )
        closePeek();
    };
    const onInteraction = (event: MouseEvent | WheelEvent) => {
      if (
        !keepsPeekOpen(
          peekClip.clip_type,
          Boolean((event.target as Element).closest('[data-el="compact-peek"]'))
        )
      )
        closePeek();
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('wheel', onInteraction, { passive: true });
    window.addEventListener('mousedown', onInteraction);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('wheel', onInteraction);
      window.removeEventListener('mousedown', onInteraction);
    };
  }, [peekClip, closePeek]);

  const handleFolderHover = useCallback(
    (folderId: string | null) => {
      if (isWheelScrolling) return;
      if (peekClipId) closePeek();
      if (isDragging) onDragHover(folderId);
    },
    [closePeek, isDragging, isWheelScrolling, onDragHover, peekClipId]
  );

  // Limpiar peek al cambiar isDragging
  useEffect(() => {
    if (isDragging) {
      closePeek();
    }
  }, [isDragging, closePeek]);

  // Limpiar peek al abrir cualquier menú contextual
  useEffect(() => {
    const onMenu = (e: Event) => {
      const detail = (e as CustomEvent<ContextMenuEventDetail>).detail;
      if (detail && detail.open) {
        closePeek();
      }
    };
    window.addEventListener(CONTEXT_MENU_EVENT, onMenu);
    return () => window.removeEventListener(CONTEXT_MENU_EVENT, onMenu);
  }, [closePeek]);

  const [contextMenuFolderId, setContextMenuFolderId] = useState<string | null>(null);

  useEffect(() => {
    const onMenu = (e: Event) => {
      const detail = (e as CustomEvent<ContextMenuEventDetail>).detail;
      if (detail && detail.open && detail.highlightId) {
        setContextMenuFolderId(detail.highlightId);
      } else {
        setContextMenuFolderId(null);
      }
    };
    window.addEventListener(CONTEXT_MENU_EVENT, onMenu);
    return () => window.removeEventListener(CONTEXT_MENU_EVENT, onMenu);
  }, []);

  const folderTabClass = (
    isSelected: boolean,
    isDragTarget: boolean,
    isMenuHighlighted = false,
    isFlashing = false,
    suppressHover = false
  ) =>
    cn(
      'flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2 text-[11px] font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
      isFlashing && 'folder-soft-flash',
      isSelected && dragTargetFolderId === undefined
        ? 'border-transparent bg-primary/15 font-semibold text-foreground'
        : isDragTarget && isDragging
          ? 'border-transparent bg-primary/30 text-foreground'
          : isMenuHighlighted
            ? 'border-transparent bg-accent text-foreground'
            : cn(
                'border-transparent text-muted-foreground/80',
                !suppressHover && 'hover:bg-accent hover:text-foreground'
              )
    );

  const SIDEBAR_EXPANDED_W = 148;
  const SIDEBAR_COLLAPSED_W = 16;
  const sidebarWidth = isVertical
    ? compactSidebarCollapsed
      ? SIDEBAR_COLLAPSED_W
      : SIDEBAR_EXPANDED_W
    : 0;

  return (
    <div
      className={cn(
        'clip-text-font relative flex h-full w-full select-none flex-col overflow-hidden',
        theme === 'light' ? 'text-slate-800' : 'text-white/90'
      )}
      style={{ border: '1px solid rgba(var(--primary-rgb), 0.15)' }}
    >
      <style>{`
        @keyframes compact-scan {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(400%); }
        }
      `}</style>
      {/* Header */}
      <div
        ref={titlebarRef}
        onMouseDownCapture={clearSearchFocus}
        className={cn(
          'relative flex h-12 flex-shrink-0 items-stretch justify-between overflow-hidden border-b border-border bg-card/65 px-3 backdrop-blur-sm',
          titlebarNarrow && 'titlebar-narrow'
        )}
      >
        {/* Scan-line sweep (CSS-only, GPU-composited) - 50% opacity of full view */}
        {titleBarAnimationEnabled && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div
              className="absolute inset-y-0 w-[25%]"
              style={{
                background:
                  'linear-gradient(90deg, transparent, rgba(var(--primary-rgb),0.025), transparent)',
                animation: isWindowActive
                  ? 'compact-scan 6.5s ease-in-out infinite alternate'
                  : 'none',
              }}
            />
          </div>
        )}
        <div
          data-tauri-drag-region
          className="flex min-w-0 flex-1 cursor-move items-center gap-2 self-stretch"
        >
          <Tooltip
            label={t('common.tooltipWithHotkey', {
              label: t('common.openAbout'),
              hotkey: TITLEBAR_HOTKEYS.about,
            })}
            placement="bottom"
          >
            <button
              ref={brandButtonRef}
              type="button"
              className="-ml-1.5 flex min-w-0 cursor-pointer select-none items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/60 active:cursor-grabbing"
              aria-label={t('common.openAbout')}
              aria-keyshortcuts={TITLEBAR_HOTKEYS.about}
              onPointerDown={handleBrandingPointerDown}
              onPointerMove={handleBrandingPointerMove}
              onPointerUp={handleBrandingPointerUp}
              onClick={handleBrandingClick}
            >
              <img src="/logo.png" alt="" className="h-5 w-5 shrink-0 select-none object-contain" />
              <span className="titlebar-brand-label truncate text-sm font-bold leading-5 tracking-tight text-foreground">
                CyberPaste
              </span>
              <span className="titlebar-brand-badge inline-flex shrink-0 items-center justify-center rounded border border-primary/30 bg-primary/10 px-1 py-px text-[8px] font-semibold uppercase leading-none tracking-wide text-primary shadow-[0_0_8px_rgba(var(--primary-rgb),0.15)]">
                {t('compact.badge')}
              </span>
            </button>
          </Tooltip>
          <div data-tauri-drag-region className="min-h-full min-w-0 flex-1 self-stretch" />
        </div>
        <div ref={trailingActionsRef} className="flex cursor-default items-center gap-0.5">
          <TitleBarUpdateButton
            visible={updateAvailable}
            version={updateVersion}
            onClick={() => onShowUpdate?.()}
            iconSize={14}
          />
          {lockEnabled && onLockNow && (
            <Tooltip
              label={t('common.tooltipWithHotkey', {
                label: t('common.lockNow'),
                hotkey: TITLEBAR_HOTKEYS.lock,
              })}
              placement="bottom"
            >
              <button
                type="button"
                onClick={onLockNow}
                className={cn(
                  TITLEBAR_ICON_BUTTON,
                  'titlebar-secondary-action h-8 w-8 rounded-lg',
                  TITLEBAR_BTN_IDLE
                )}
              >
                <Lock size={14} />
              </button>
            </Tooltip>
          )}
          {onToggleLayout && (
            <Tooltip
              label={t('common.tooltipWithHotkey', {
                label: isVertical ? t('compact.switchHorizontal') : t('compact.switchVertical'),
                hotkey: compactLayoutHotkey,
              })}
              placement="bottom"
            >
              <button
                onClick={onToggleLayout}
                className={cn(
                  TITLEBAR_ICON_BUTTON,
                  'titlebar-secondary-action h-8 w-8 rounded-lg',
                  TITLEBAR_BTN_IDLE
                )}
              >
                {isVertical ? <PanelTop size={14} /> : <PanelLeftOpen size={14} />}
              </button>
            </Tooltip>
          )}
          <Tooltip
            label={
              isPaused
                ? t('common.tooltipWithHotkey', {
                    label: t('common.resumeMonitoring'),
                    hotkey: TITLEBAR_HOTKEYS.pauseMonitoring,
                  })
                : t('common.tooltipWithHotkey', {
                    label: t('common.pauseMonitoring'),
                    hotkey: TITLEBAR_HOTKEYS.pauseMonitoring,
                  })
            }
            placement="bottom"
          >
            <button
              type="button"
              onClick={toggleMonitoring}
              aria-label={isPaused ? t('common.resumeMonitoring') : t('common.pauseMonitoring')}
              className={cn(
                TITLEBAR_ICON_BUTTON,
                'titlebar-secondary-action h-8 w-8 rounded-lg',
                isPaused ? TITLEBAR_BTN_ON_AMBER : TITLEBAR_BTN_IDLE
              )}
            >
              {isPaused ? <Play size={14} className="fill-amber-500/30" /> : <Pause size={14} />}
            </button>
          </Tooltip>

          <Tooltip
            label={t('common.tooltipWithHotkey', {
              label: t('common.settings'),
              hotkey: TITLEBAR_HOTKEYS.settings,
            })}
            placement="bottom"
          >
            <button
              onClick={onOpenSettings}
              className={cn(
                TITLEBAR_ICON_BUTTON,
                'titlebar-secondary-action h-8 w-8 rounded-lg',
                TITLEBAR_BTN_IDLE
              )}
            >
              <Settings size={14} />
            </button>
          </Tooltip>

          <TitleBarMenu
            iconSize={14}
            hotkey={TITLEBAR_HOTKEYS.more}
            onResetSize={handleResetSize}
            onAddFolder={onAddFolder}
            canUndo={canUndo}
            onUndo={onUndo}
          />

          {/* Divider between app actions and window controls */}
          <div className="mx-1 h-4 w-px shrink-0 bg-foreground/15" aria-hidden="true" />

          {onTogglePin && (
            <Tooltip
              label={hintWithHotkey(t, isPinned ? hints.unpinWindow : hints.pinWindow)}
              placement="bottom"
            >
              <button
                onClick={onTogglePin}
                className={cn(
                  TITLEBAR_ICON_BUTTON,
                  'h-8 w-8 rounded-lg',
                  isPinned ? TITLEBAR_BTN_ON_PRIMARY_STRONG : TITLEBAR_BTN_IDLE
                )}
              >
                <Pin
                  size={14}
                  className={cn(
                    'transition-transform duration-300',
                    isPinned ? 'fill-primary text-primary' : 'rotate-45'
                  )}
                />
              </button>
            </Tooltip>
          )}

          {/* View-toggle — primary action pill */}
          <Tooltip
            label={
              toggleModeHotkey
                ? t('common.tooltipWithHotkey', {
                    label: t('common.switchToFull'),
                    hotkey: toggleModeHotkey,
                  })
                : t('common.switchToFull')
            }
            placement="bottom"
          >
            <button
              onClick={onToggleMode}
              className={cn(TITLEBAR_ICON_BUTTON, 'h-8 w-8 rounded-lg', TITLEBAR_BTN_MODE_TOGGLE)}
            >
              <LayoutGrid size={13} className="flex-shrink-0" />
            </button>
          </Tooltip>

          <Tooltip
            label={t('common.tooltipWithHotkey', {
              label: isMaximized ? t('common.restore') : t('common.maximize'),
              hotkey: isMaximized ? TITLEBAR_HOTKEYS.restore : TITLEBAR_HOTKEYS.maximize,
            })}
            placement="bottom"
          >
            <button
              onClick={onToggleMaximize}
              aria-label={isMaximized ? t('common.restore') : t('common.maximize')}
              className={cn(TITLEBAR_ICON_BUTTON, 'h-8 w-8 rounded-lg', TITLEBAR_BTN_IDLE)}
            >
              {isMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </Tooltip>

          <Tooltip
            label={t('common.tooltipWithHotkey', {
              label: t('common.closeCompact'),
              hotkey: 'Esc',
            })}
            placement="bottom"
          >
            <button
              onClick={() => {
                if (onRequestClose) {
                  onRequestClose();
                } else {
                  invoke('hide_window').catch(() =>
                    (window as any).__TAURI_INTERNALS__?.invoke('hide_window')
                  );
                }
              }}
              className={cn(
                'ml-0.5',
                TITLEBAR_ICON_BUTTON,
                'h-8 w-8 rounded-lg',
                TITLEBAR_BTN_DANGER
              )}
            >
              <X size={14} />
            </button>
          </Tooltip>
        </div>
      </div>

      {isVertical ? (
        /* === VERTICAL LAYOUT === */
        <div className="flex flex-1 flex-row overflow-hidden">
          {/* Sidebar */}
          <div
            className={cn(
              'group/sidebar relative flex-shrink-0 overflow-hidden border-r border-sidebar-border bg-sidebar transition-all duration-200',
              compactSidebarCollapsed && 'hover:bg-accent/60',
              isPeekVisible && 'blur-[3px]'
            )}
            style={{ width: sidebarWidth }}
          >
            {compactSidebarCollapsed ? (
              onToggleSidebar && (
                <Tooltip label={t('common.expandSidebar')} placement="right">
                  <button
                    onClick={onToggleSidebar}
                    className="flex h-full w-full items-center justify-center text-muted-foreground/60 transition-colors hover:text-primary"
                    aria-label={t('common.expandSidebar')}
                  >
                    <ChevronRight size={12} strokeWidth={2} />
                  </button>
                </Tooltip>
              )
            ) : (
              <>
                <div
                  className="flex h-full flex-col overflow-hidden"
                  style={{ width: SIDEBAR_EXPANDED_W }}
                >
                  <div
                    ref={folderScrollRef}
                    data-folder-container="vertical"
                    onWheel={handleWheel}
                    className="no-scrollbar flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-2"
                  >
                    {isEmojiMode ? (
                      EMOJI_CATEGORIES.map((cat) => {
                        const iconMap: Record<string, LucideIcon> = {
                          Clock,
                          Smile,
                          ThumbsUp,
                          Laptop,
                          Sparkles,
                          ArrowRight,
                        };
                        const Icon = iconMap[cat.icon] || Smile;
                        const isSelected = emojiCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setEmojiCategory(cat.id)}
                            className={cn(
                              'mx-1.5 flex flex-row items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2 py-1.5 text-[11px] font-medium transition-all focus:outline-none',
                              isSelected
                                ? 'border-transparent bg-primary/15 font-semibold text-foreground shadow-[0_0_8px_rgba(var(--primary-rgb),0.15)]'
                                : cn(
                                    'border-transparent text-muted-foreground/80',
                                    !isWheelScrolling && 'hover:bg-accent hover:text-foreground'
                                  )
                            )}
                          >
                            <Icon
                              size={11}
                              className={
                                isSelected
                                  ? 'text-primary'
                                  : 'flex-shrink-0 text-muted-foreground/60'
                              }
                            />
                            <span className="min-w-0 flex-1 truncate text-left">
                              {t(cat.labelKey)}
                            </span>
                          </button>
                        );
                      })
                    ) : (
                      <>
                        <Tooltip
                          label={t('common.folderNavHintCompact')}
                          placement="right"
                          disabled={isWheelScrolling}
                        >
                          <button
                            onClick={() => onSelectFolder(null)}
                            data-folder-id="clipboard"
                            data-selected={highlightedFolderId === null}
                            className={cn(
                              'mx-1.5 flex flex-row items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-2 py-1.5 text-[11px] font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                              isClipboardFlashing && 'folder-soft-flash',
                              highlightedFolderId === null && dragTargetFolderId === undefined
                                ? 'border-transparent bg-primary/15 font-semibold text-foreground'
                                : dragTargetFolderId === null && isDragging
                                  ? 'border-transparent bg-primary/30 text-foreground'
                                  : cn(
                                      'border-transparent text-muted-foreground/80',
                                      !isWheelScrolling && 'hover:bg-accent hover:text-foreground'
                                    )
                            )}
                            onMouseEnter={() => handleFolderHover(null)}
                            onMouseLeave={onDragLeave}
                          >
                            <Clock size={11} className="flex-shrink-0" />
                            <span className="min-w-0 flex-1 truncate text-left">
                              {t('folders.clipboard')}
                            </span>
                            <span
                              className={cn(
                                'flex-shrink-0 text-[10px] tabular-nums opacity-35',
                                selectedFolder === null && 'opacity-70'
                              )}
                            >
                              ({totalClipCount})
                            </span>
                          </button>
                        </Tooltip>
                        {folders.map((folder) => {
                          const isSelected = highlightedFolderId === folder.id;
                          return (
                            <React.Fragment key={folder.id}>
                              {folderReorderTargetId === folder.id &&
                                folderReorderTargetPosition === 'before' && (
                                  <div className="mx-2 h-0.5 flex-shrink-0 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.6)]" />
                                )}
                              <CompactSidebarFolderItem
                                folder={folder}
                                isSelected={isSelected}
                                isDragTarget={dragTargetFolderId === folder.id && isDragging}
                                contextMenuFolderId={contextMenuFolderId}
                                draggingFolderId={draggingFolderId}
                                dragTargetFolderId={dragTargetFolderId}
                                onMouseDown={handleFolderMouseDown}
                                onMouseMove={handleFolderMouseMove}
                                onMouseLeave={() => {
                                  handleFolderMouseLeave();
                                  onDragLeave();
                                }}
                                onClick={(id) => {
                                  if (wasFolderDraggingRef.current) return;
                                  onSelectFolder(id);
                                }}
                                onContextMenu={onFolderContextMenu}
                                onMouseEnter={(id) => handleFolderHover(id)}
                                suppressHover={isWheelScrolling}
                              />
                              {folderReorderTargetId === folder.id &&
                                folderReorderTargetPosition === 'after' && (
                                  <div className="mx-2 h-0.5 flex-shrink-0 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.6)]" />
                                )}
                            </React.Fragment>
                          );
                        })}
                        {folders.length === 0 && (
                          <div className="mx-1.5 mt-6 flex flex-col items-center gap-2 rounded-lg border border-dashed border-border/40 bg-muted/20 px-3 py-5 text-center">
                            <FolderIcon size={18} className="opacity-20" />
                            <p className="text-[10px] leading-snug text-muted-foreground/60">
                              {t('folders.noFoldersCreated', {
                                defaultValue: 'No folders yet — drag clips to organize',
                              })}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  {onAddFolder && !isEmojiMode && (
                    <div className="flex-shrink-0 border-t border-sidebar-border/60 bg-sidebar p-1.5">
                      <Tooltip label={t('folders.addFolderBtn')} placement="right">
                        <button
                          onClick={onAddFolder}
                          className="flex w-full flex-row items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-dashed border-border bg-transparent px-2 py-1.5 text-[11px] font-medium text-muted-foreground/70 transition-all hover:border-muted hover:text-foreground"
                        >
                          <Plus size={11} />
                          <span className="min-w-0 flex-1 truncate text-left">
                            {t('folders.newFolder')}
                          </span>
                        </button>
                      </Tooltip>
                    </div>
                  )}
                </div>

                {/* Tiny edge chevron — no full-height rail */}
                {onToggleSidebar && (
                  <Tooltip label={t('common.collapseSidebar')} placement="right">
                    <button
                      onClick={onToggleSidebar}
                      className="absolute right-0 top-1/2 z-10 flex h-6 w-3 -translate-y-1/2 items-center justify-center rounded-l-sm text-muted-foreground/0 opacity-0 transition-opacity duration-150 hover:text-primary group-hover/sidebar:text-muted-foreground/60 group-hover/sidebar:opacity-100"
                      aria-label={t('common.collapseSidebar')}
                    >
                      <ChevronLeft size={12} strokeWidth={2} />
                    </button>
                  </Tooltip>
                )}
              </>
            )}
          </div>

          {/* Content Area */}
          <div className="flex flex-1 flex-col overflow-hidden">
            {/* Search */}
            <div className={cn('flex-shrink-0 p-2', isPeekVisible && 'blur-[3px]')}>
              <div className="flex items-center gap-1.5">
                <div
                  ref={searchBarRef}
                  className="group relative flex min-w-0 flex-1 items-center rounded-lg border border-border bg-input transition-all focus-within:border-primary/50 focus-within:bg-background"
                >
                  <Search
                    className="ml-2.5 shrink-0 text-muted-foreground/60 transition-all group-focus-within:text-primary group-focus-within:opacity-100"
                    size={14}
                  />
                  <input
                    type="text"
                    name="cyberpaste-search"
                    id="search-input"
                    data-clip-search
                    ref={searchInputRef}
                    aria-haspopup="listbox"
                    aria-controls="search-history-listbox"
                    aria-label={isEmojiMode ? t('emoji.searchPlaceholder') : t('common.search')}
                    placeholder={isEmojiMode ? t('emoji.searchPlaceholder') : undefined}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={searchQuery}
                    onChange={handleSearchChange}
                    onContextMenu={onSearchContextMenu}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        if (isEmojiMode) {
                          e.preventDefault();
                          const hasEmojis = Boolean(document.querySelector('[data-emoji-index]'));
                          if (hasEmojis) {
                            const grid = document.querySelector(
                              '[data-emoji-grid="true"]'
                            ) as HTMLElement;
                            if (grid) {
                              grid.focus();
                            }
                          }
                          return;
                        }
                        if (filteredClips.length === 0) {
                          e.preventDefault();
                          return;
                        }
                      }
                      if (e.key === 'Enter') {
                        if (e.ctrlKey || e.metaKey || e.shiftKey) {
                          return;
                        }
                        e.preventDefault();
                        e.stopPropagation();
                        onSearchCommit(searchQuery);
                        const targetId =
                          selectedClipId && filteredClips.some((c) => c.id === selectedClipId)
                            ? selectedClipId
                            : filteredClips[0]?.id;
                        if (targetId) {
                          onPaste(targetId);
                        }
                      }
                    }}
                    className={cn(
                      'min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/70',
                      isEmojiMode && 'pr-8'
                    )}
                  />
                  {!isEmojiMode && (
                    <label
                      htmlFor="search-input"
                      onPointerDown={handleSearchScopePointerDown}
                      className="ml-2 mr-8 flex min-w-0 max-w-[45%] shrink-0 cursor-text items-center gap-1 whitespace-nowrap text-[10px] text-muted-foreground/70"
                    >
                      <span className="shrink-0">{t('common.searchIn')}</span>
                      <Tooltip label={currentFolderName} placement="bottom">
                        <span className="min-w-0 truncate transition-colors group-focus-within:text-primary/80">
                          {currentFolderName}
                        </span>
                      </Tooltip>
                    </label>
                  )}
                  {searchQuery && (
                    <Tooltip label={t('common.clearSearch') || 'Clear search'} placement="bottom">
                      <button
                        onClick={() => onSearchChange('')}
                        className="absolute right-2 top-1/2 flex min-h-[32px] min-w-[32px] -translate-y-1/2 items-center justify-center rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      >
                        <X size={14} />
                      </button>
                    </Tooltip>
                  )}
                  <SearchHistoryMenu
                    focusRef={searchInputRef}
                    anchorRef={searchBarRef}
                    enabled={isWindowActive}
                    history={recentSearches}
                    toggleToken={searchHistoryToggleToken}
                    onSelect={onSelectSearchHistory}
                    onClear={onClearSearchHistory}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {onTogglePeek && (
                    <Tooltip
                      label={t(
                        compactPeekEnabled ? 'settings.disablePeek' : 'settings.enablePeek',
                        {
                          hotkey: peekHotkey,
                        }
                      )}
                      placement="top"
                    >
                      <button
                        type="button"
                        onClick={onTogglePeek}
                        aria-label={t(
                          compactPeekEnabled ? 'settings.disablePeek' : 'settings.enablePeek',
                          {
                            hotkey: peekHotkey,
                          }
                        )}
                        aria-pressed={compactPeekEnabled}
                        className={cn(
                          TITLEBAR_ICON_BUTTON,
                          'h-8 w-8 shrink-0 rounded-lg',
                          compactPeekEnabled ? TITLEBAR_BTN_ON_PRIMARY : TITLEBAR_BTN_IDLE_SOFT
                        )}
                      >
                        <Eye size={14} />
                      </button>
                    </Tooltip>
                  )}
                  {onToggleEmojiMode && (
                    <Tooltip
                      label={t('emoji.toggle', {
                        hotkey: emojiHotkey,
                      })}
                      placement="top"
                    >
                      <button
                        type="button"
                        onClick={onToggleEmojiMode}
                        aria-label={t('emoji.toggle', {
                          hotkey: emojiHotkey,
                        })}
                        aria-pressed={isEmojiMode}
                        className={cn(
                          TITLEBAR_ICON_BUTTON,
                          'h-8 w-8 shrink-0 rounded-lg',
                          isEmojiMode ? TITLEBAR_BTN_ON_PRIMARY : TITLEBAR_BTN_IDLE_SOFT
                        )}
                      >
                        <Smile size={14} />
                      </button>
                    </Tooltip>
                  )}
                  <UndoButton canUndo={canUndo} onUndo={onUndo} size="compact" />
                  {onTypeFilterChange && (
                    <TypeFilterDropdown
                      value={typeFilter}
                      onChange={onTypeFilterChange}
                      t={t}
                      counts={filterCounts}
                    />
                  )}
                  {onAppFilterChange && sourceApps && sourceApps.length > 0 && (
                    <AppFilterDropdown
                      value={appFilter}
                      onChange={onAppFilterChange}
                      apps={sourceApps}
                      variant="compact"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* List */}
            <div data-clip-list="true" className="min-h-0 flex-1 overflow-hidden px-0 pb-0">
              {isEmojiMode ? (
                <Suspense fallback={null}>
                  <EmojiPickerView
                    mode="compact"
                    searchQuery={searchQuery}
                    selectedCategory={emojiCategory}
                    onSelectCategory={setEmojiCategory}
                    onPasteEmoji={(emoji) => {
                      if (onPasteEmoji) {
                        onPasteEmoji(emoji);
                      }
                    }}
                    showCategoryTabs={false}
                  />
                </Suspense>
              ) : (
                <CompactClipList
                  clips={filteredClips}
                  listRef={clipListApiRef}
                  resetToken={resetToken}
                  peekClipId={peekClipId}
                  selectedClipId={selectedClipId}
                  selectedFolder={selectedFolder}
                  onPaste={onPaste}
                  onSelectClip={onSelectClip}
                  singleClickPaste={singleClickPaste}
                  onDelete={onDelete}
                  onContextMenu={onContextMenu}
                  onDragStart={onDragStart}
                  reorderEnabled={reorderEnabled}
                  reorderTargetClipId={reorderTargetClipId}
                  reorderTargetPosition={reorderTargetPosition}
                  reorderTargetBlocked={reorderTargetBlocked}
                  getClipImageSrc={getClipImageSrc}
                  t={t}
                  draggingClipId={draggingClipId}
                  clipNumbering={clipNumbering}
                  isLoading={isLoading}
                  loadFailed={loadFailed}
                  onRetryLoad={onRetryLoad}
                  isFiltering={isFiltering}
                  isPeekVisible={!!peekClipId}
                  onClosePeek={closePeek}
                  compactShowSourceIcon={compactShowSourceIcon}
                  compactShowTime={compactShowTime}
                  compactShowTypeIcon={compactShowTypeIcon}
                  compactShowNumber={compactShowNumber}
                  showScrollbar={compactShowScrollbar}
                  emptyLabel={
                    searchQuery.trim()
                      ? t('clipList.noResults')
                      : isFiltering && clips.length > 0
                        ? t('compact.noMatchFilter') === 'compact.noMatchFilter'
                          ? 'No clips match this filter'
                          : t('compact.noMatchFilter')
                        : t('clipList.empty')
                  }
                  onRowsRendered={handleRowsRendered}
                  selectedClipIds={selectedClipIds}
                  onBulkSelectChange={onBulkSelectChange}
                  onToggleClipSelect={onToggleClipSelect}
                  rowHeight={rowHeight}
                  onRowMouseEnter={handleRowMouseEnter}
                  onRowFocus={handleRowFocus}
                  onRowBlur={handleRowBlur}
                  onRowMouseLeave={handleRowMouseLeave}
                  appFilter={appFilter}
                  onAppFilterChange={onAppFilterChange}
                />
              )}
            </div>

            {/* Footer */}
            <div
              className={cn(
                'flex flex-shrink-0 items-center justify-between border-t border-border/60 bg-secondary/40 px-3 py-1.5 text-[10px] font-medium tracking-normal text-muted-foreground/80 backdrop-blur-md transition-opacity darkface:bg-black/25',
                entranceAnim && !mounted ? 'opacity-0' : 'opacity-100',
                isPeekVisible && 'blur-[3px]'
              )}
            >
              <span className="flex-shrink-0 select-none">
                {isEmojiMode
                  ? t('emoji.enterToInsert')
                  : hasSelection
                    ? t('compact.footerWithSelection', { count: selectedCount })
                    : t('compact.enterToPaste')}
              </span>
              <MarqueeHint
                animKey={
                  isEmojiMode
                    ? `emoji-${footerHintIndex}`
                    : isFiltering || searchQuery || selectedFolder
                      ? `filter-${filteredClips.length}`
                      : `hint-${footerHintIndex}`
                }
                text={
                  isEmojiMode
                    ? emojiHints[footerHintIndex % emojiHints.length]
                    : isFiltering || searchQuery || selectedFolder
                      ? isFiltering
                        ? `${t('compact.footerTotalClips', { count: filteredClips.length })} · ${t('compact.footerFilteredBy', { type: activeFilterText })}`
                        : t('compact.footerTotalClips', { count: filteredClips.length })
                      : footerHints[footerHintIndex % footerHints.length]
                }
              />
              <span className="flex-shrink-0 select-none">
                {isEmojiMode ? t('emoji.escToExit') : t('compact.escToHide')}
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* === HORIZONTAL LAYOUT (existing) === */
        <>
          <div className={cn('flex-shrink-0 space-y-2 p-2', isPeekVisible && 'blur-[3px]')}>
            <div className="flex items-center gap-1.5">
              <div
                ref={searchBarRef}
                className="group relative flex min-w-0 flex-1 items-center rounded-lg border border-border bg-input transition-all focus-within:border-primary/50 focus-within:bg-background"
              >
                <Search
                  className="ml-2.5 shrink-0 text-muted-foreground/60 transition-all group-focus-within:text-primary group-focus-within:opacity-100"
                  size={14}
                />
                <input
                  type="text"
                  name="cyberpaste-search"
                  id="search-input"
                  data-clip-search
                  ref={searchInputRef}
                  aria-haspopup="listbox"
                  aria-controls="search-history-listbox"
                  aria-label={isEmojiMode ? t('emoji.searchPlaceholder') : t('common.search')}
                  placeholder={isEmojiMode ? t('emoji.searchPlaceholder') : undefined}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={searchQuery}
                  onChange={handleSearchChange}
                  onContextMenu={onSearchContextMenu}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      if (isEmojiMode) {
                        e.preventDefault();
                        const hasEmojis = Boolean(document.querySelector('[data-emoji-index]'));
                        if (hasEmojis) {
                          const grid = document.querySelector(
                            '[data-emoji-grid="true"]'
                          ) as HTMLElement;
                          if (grid) {
                            grid.focus();
                          }
                        }
                        return;
                      }
                      if (filteredClips.length === 0) {
                        e.preventDefault();
                        return;
                      }
                    }
                    if (e.key === 'Enter') {
                      if (e.ctrlKey || e.metaKey || e.shiftKey) {
                        return;
                      }
                      e.preventDefault();
                      e.stopPropagation();
                      onSearchCommit(searchQuery);
                      const targetId =
                        selectedClipId && filteredClips.some((c) => c.id === selectedClipId)
                          ? selectedClipId
                          : filteredClips[0]?.id;
                      if (targetId) {
                        onPaste(targetId);
                      }
                    }
                  }}
                  className={cn(
                    'min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground/70',
                    isEmojiMode && 'pr-8'
                  )}
                />
                {!isEmojiMode && (
                  <label
                    htmlFor="search-input"
                    onPointerDown={handleSearchScopePointerDown}
                    className="ml-2 mr-8 flex min-w-0 max-w-[45%] shrink-0 cursor-text items-center gap-1 whitespace-nowrap text-[10px] text-muted-foreground/70"
                  >
                    <span className="shrink-0">{t('common.searchIn')}</span>
                    <Tooltip label={currentFolderName} placement="bottom">
                      <span className="min-w-0 truncate transition-colors group-focus-within:text-primary/80">
                        {currentFolderName}
                      </span>
                    </Tooltip>
                  </label>
                )}
                {searchQuery && (
                  <Tooltip label={t('common.clearSearch') || 'Clear search'} placement="bottom">
                    <button
                      onClick={() => onSearchChange('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <X size={14} />
                    </button>
                  </Tooltip>
                )}
                <SearchHistoryMenu
                  focusRef={searchInputRef}
                  anchorRef={searchBarRef}
                  enabled={isWindowActive}
                  history={recentSearches}
                  toggleToken={searchHistoryToggleToken}
                  onSelect={onSelectSearchHistory}
                  onClear={onClearSearchHistory}
                />
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onTogglePeek && (
                  <Tooltip
                    label={t(compactPeekEnabled ? 'settings.disablePeek' : 'settings.enablePeek', {
                      hotkey: peekHotkey,
                    })}
                    placement="top"
                  >
                    <button
                      type="button"
                      onClick={onTogglePeek}
                      aria-label={t(
                        compactPeekEnabled ? 'settings.disablePeek' : 'settings.enablePeek',
                        {
                          hotkey: peekHotkey,
                        }
                      )}
                      aria-pressed={compactPeekEnabled}
                      className={cn(
                        TITLEBAR_ICON_BUTTON,
                        'h-8 w-8 shrink-0 rounded-lg',
                        compactPeekEnabled ? TITLEBAR_BTN_ON_PRIMARY : TITLEBAR_BTN_IDLE_SOFT
                      )}
                    >
                      <Eye size={14} />
                    </button>
                  </Tooltip>
                )}
                {onToggleEmojiMode && (
                  <Tooltip
                    label={t('emoji.toggle', {
                      hotkey: emojiHotkey,
                    })}
                    placement="top"
                  >
                    <button
                      type="button"
                      onClick={onToggleEmojiMode}
                      aria-label={t('emoji.toggle', {
                        hotkey: emojiHotkey,
                      })}
                      aria-pressed={isEmojiMode}
                      className={cn(
                        TITLEBAR_ICON_BUTTON,
                        'h-8 w-8 shrink-0 rounded-lg',
                        isEmojiMode ? TITLEBAR_BTN_ON_PRIMARY : TITLEBAR_BTN_IDLE_SOFT
                      )}
                    >
                      <Smile size={14} />
                    </button>
                  </Tooltip>
                )}
                <UndoButton canUndo={canUndo} onUndo={onUndo} size="compact" />
                {onTypeFilterChange && (
                  <TypeFilterDropdown
                    value={typeFilter}
                    onChange={onTypeFilterChange}
                    t={t}
                    counts={filterCounts}
                  />
                )}
                {onAppFilterChange && sourceApps && sourceApps.length > 0 && (
                  <AppFilterDropdown
                    value={appFilter}
                    onChange={onAppFilterChange}
                    apps={sourceApps}
                    variant="compact"
                  />
                )}
              </div>
            </div>

            {!isEmojiMode && (
              <div className="flex items-center gap-1">
                {hasOverflow && (
                  <div className="flex-shrink-0">
                    <Tooltip
                      label={canScrollLeft ? t('folders.scrollBack') : ''}
                      placement="bottom"
                    >
                      <button
                        type="button"
                        disabled={!canScrollLeft}
                        aria-label={t('folders.scrollBack')}
                        {...scrollLeftHandlers}
                        className={cn(
                          'flex h-7 w-5 items-center justify-center rounded-md border transition-all',
                          canScrollLeft
                            ? 'cursor-pointer border-border/40 bg-muted/30 text-muted-foreground hover:bg-muted hover:text-foreground'
                            : 'pointer-events-none cursor-default border-transparent bg-transparent text-muted-foreground/30 opacity-40'
                        )}
                      >
                        <ChevronLeft size={13} strokeWidth={2.2} />
                      </button>
                    </Tooltip>
                  </div>
                )}
                <div
                  ref={folderScrollRef}
                  data-folder-container="horizontal"
                  onWheel={handleWheel}
                  onScroll={updateScrollState}
                  className="no-scrollbar flex min-w-0 flex-1 gap-1 overflow-x-auto"
                >
                  <Tooltip
                    label={t('common.folderNavHintCompact')}
                    placement="bottom"
                    disabled={isWheelScrolling}
                  >
                    <button
                      onClick={() => onSelectFolder(null)}
                      data-folder-id="clipboard"
                      data-selected={highlightedFolderId === null}
                      className={folderTabClass(
                        highlightedFolderId === null,
                        dragTargetFolderId === null,
                        false,
                        isClipboardFlashing,
                        isWheelScrolling
                      )}
                      onMouseEnter={() => handleFolderHover(null)}
                      onMouseLeave={onDragLeave}
                    >
                      <Clock size={11} />
                      {t('folders.clipboard')}
                      <span
                        className={cn(
                          'flex-shrink-0 text-[10px] tabular-nums opacity-35',
                          selectedFolder === null && 'opacity-70'
                        )}
                      >
                        ({totalClipCount})
                      </span>
                    </button>
                  </Tooltip>
                  {folders.map((folder) => {
                    const isSelected = highlightedFolderId === folder.id;
                    return (
                      <React.Fragment key={folder.id}>
                        {folderReorderTargetId === folder.id &&
                          folderReorderTargetPosition === 'before' && (
                            <div
                              className="mx-0.5 h-6 w-0.5 flex-shrink-0 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.6)]"
                              style={{ alignSelf: 'center' }}
                            />
                          )}
                        <CompactTopFolderItem
                          folder={folder}
                          isSelected={isSelected}
                          isDragTarget={dragTargetFolderId === folder.id && isDragging}
                          contextMenuFolderId={contextMenuFolderId}
                          draggingFolderId={draggingFolderId}
                          folderTabClass={folderTabClass}
                          onMouseDown={handleFolderMouseDown}
                          onMouseMove={handleFolderMouseMove}
                          onMouseLeave={() => {
                            handleFolderMouseLeave();
                            onDragLeave();
                          }}
                          onClick={(id) => {
                            if (wasFolderDraggingRef.current) return;
                            onSelectFolder(id);
                          }}
                          onContextMenu={onFolderContextMenu}
                          onMouseEnter={(id) => handleFolderHover(id)}
                          suppressHover={isWheelScrolling}
                        />
                        {folderReorderTargetId === folder.id &&
                          folderReorderTargetPosition === 'after' && (
                            <div
                              className="mx-0.5 h-6 w-0.5 flex-shrink-0 animate-pulse rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.6)]"
                              style={{ alignSelf: 'center' }}
                            />
                          )}
                      </React.Fragment>
                    );
                  })}
                </div>
                {hasOverflow && (
                  <div className="flex-shrink-0">
                    <Tooltip
                      label={canScrollRight ? t('folders.scrollForward') : ''}
                      placement="bottom"
                    >
                      <button
                        type="button"
                        disabled={!canScrollRight}
                        aria-label={t('folders.scrollForward')}
                        {...scrollRightHandlers}
                        className={cn(
                          'flex h-7 w-5 items-center justify-center rounded-md border transition-all',
                          canScrollRight
                            ? 'cursor-pointer border-border/40 bg-muted/30 text-muted-foreground hover:bg-muted hover:text-foreground'
                            : 'pointer-events-none cursor-default border-transparent bg-transparent text-muted-foreground/30 opacity-40'
                        )}
                      >
                        <ChevronRight size={13} strokeWidth={2.2} />
                      </button>
                    </Tooltip>
                  </div>
                )}
                {onAddFolder && (
                  <div className="flex-shrink-0">
                    <Tooltip label={t('folders.addFolderBtn')} placement="bottom">
                      <button
                        type="button"
                        onClick={onAddFolder}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-dashed border-border bg-transparent text-muted-foreground/70 transition-all hover:border-muted hover:text-foreground"
                      >
                        <Plus size={13} strokeWidth={2.2} />
                      </button>
                    </Tooltip>
                  </div>
                )}
              </div>
            )}
          </div>

          <div data-clip-list="true" className="min-h-0 flex-1 overflow-hidden">
            {isEmojiMode ? (
              <Suspense fallback={null}>
                <EmojiPickerView
                  mode="compact"
                  searchQuery={searchQuery}
                  selectedCategory={emojiCategory}
                  onSelectCategory={setEmojiCategory}
                  onPasteEmoji={(emoji) => {
                    if (onPasteEmoji) {
                      onPasteEmoji(emoji);
                    }
                  }}
                  showCategoryTabs={true}
                />
              </Suspense>
            ) : (
              <CompactClipList
                clips={filteredClips}
                listRef={clipListApiRef}
                resetToken={resetToken}
                peekClipId={peekClipId}
                selectedClipId={selectedClipId}
                selectedFolder={selectedFolder}
                onPaste={onPaste}
                onSelectClip={onSelectClip}
                singleClickPaste={singleClickPaste}
                onDelete={onDelete}
                onContextMenu={(e, id) => {
                  closePeek();
                  onContextMenu?.(e, id);
                }}
                onDragStart={onDragStart}
                reorderEnabled={reorderEnabled}
                reorderTargetClipId={reorderTargetClipId}
                reorderTargetPosition={reorderTargetPosition}
                reorderTargetBlocked={reorderTargetBlocked}
                getClipImageSrc={getClipImageSrc}
                t={t}
                draggingClipId={draggingClipId}
                clipNumbering={clipNumbering}
                isLoading={isLoading}
                loadFailed={loadFailed}
                onRetryLoad={onRetryLoad}
                isFiltering={isFiltering}
                emptyLabel={
                  searchQuery.trim()
                    ? t('clipList.noResults')
                    : isFiltering && clips.length > 0
                      ? t('compact.noMatchFilter') === 'compact.noMatchFilter'
                        ? 'No clips match this filter'
                        : t('compact.noMatchFilter')
                      : t('clipList.empty')
                }
                onRowsRendered={handleRowsRendered}
                selectedClipIds={selectedClipIds}
                onBulkSelectChange={onBulkSelectChange}
                onToggleClipSelect={onToggleClipSelect}
                rowHeight={rowHeight}
                onRowMouseEnter={handleRowMouseEnter}
                onRowFocus={handleRowFocus}
                onRowBlur={handleRowBlur}
                onRowMouseLeave={handleRowMouseLeave}
                isPeekVisible={!!peekClipId}
                onClosePeek={closePeek}
                compactShowSourceIcon={compactShowSourceIcon}
                compactShowTime={compactShowTime}
                compactShowTypeIcon={compactShowTypeIcon}
                compactShowNumber={compactShowNumber}
                showScrollbar={compactShowScrollbar}
                appFilter={appFilter}
                onAppFilterChange={onAppFilterChange}
                typeFilter={typeFilter}
                onTypeFilterChange={onTypeFilterChange}
              />
            )}
          </div>

          {/* Footer */}
          <div
            className={cn(
              'flex flex-shrink-0 items-center justify-between border-t border-border/60 bg-secondary/40 px-3 py-1.5 text-[10px] font-medium tracking-normal text-muted-foreground/80 backdrop-blur-md transition-opacity darkface:bg-black/25',
              entranceAnim && !mounted ? 'opacity-0' : 'opacity-100',
              isPeekVisible && 'blur-[3px]'
            )}
          >
            <span className="flex-shrink-0 select-none">
              {isEmojiMode
                ? t('emoji.enterToInsert')
                : hasSelection
                  ? t('compact.footerWithSelection', { count: selectedCount })
                  : t('compact.enterToPaste')}
            </span>
            <MarqueeHint
              animKey={
                isEmojiMode
                  ? `emoji-${footerHintIndex}`
                  : isFiltering || searchQuery || selectedFolder
                    ? `filter-${filteredClips.length}`
                    : `hint-${footerHintIndex}`
              }
              text={
                isEmojiMode
                  ? emojiHints[footerHintIndex % emojiHints.length]
                  : isFiltering || searchQuery || selectedFolder
                    ? isFiltering
                      ? `${t('compact.footerTotalClips', { count: filteredClips.length })} · ${t('compact.footerFilteredBy', { type: activeFilterText })}`
                      : t('compact.footerTotalClips', { count: filteredClips.length })
                    : footerHints[footerHintIndex % footerHints.length]
              }
            />
            <span className="flex-shrink-0 select-none">
              {isEmojiMode
                ? t('emoji.escToExit')
                : hasSelection
                  ? t('compact.escToClear')
                  : t('compact.escToHide')}
            </span>
          </div>
        </>
      )}

      {/* Bulk action bar flotante */}
      <CompactBulkBar
        count={selectedCount}
        folders={folders}
        currentFolderId={selectedFolder}
        onMoveToFolder={(folderId) => {
          onBulkMove?.(folderId);
          onClearSelection?.();
        }}
        onDelete={() => {
          onBulkDelete?.();
          onClearSelection?.();
        }}
        onClear={() => onClearSelection?.()}
      />

      {/* Peek popover */}
      <CompactPeek
        clip={peekClip}
        anchorRect={peekAnchor}
        sidebarWidth={sidebarWidth}
        resolveImageSrc={getClipImageSrc}
        onClose={closePeek}
      />
      {searchMenuPos && (
        <ContextMenu
          x={searchMenuPos.x}
          y={searchMenuPos.y}
          options={searchMenuOptions}
          onClose={closeSearchMenu}
        />
      )}
    </div>
  );
};

// Extracted clip row component to avoid duplication between horizontal and vertical layouts
const ClipRow = memo(function ClipRow({
  clip,
  index,
  totalCount,
  isNavigationSelected = false,
  isDefaultFirst = false,
  selectedFolder,
  onPaste,
  onSelectClip,
  singleClickPaste = true,
  onContextMenu,
  onDragStart,
  reorderEnabled,
  reorderTargetClipId,
  reorderTargetPosition,
  reorderTargetBlocked,
  getClipImageSrc,
  t,
  isDragging,
  clipNumbering,
  isSelected = false,
  onToggleSelect,
  isPeekVisible,
  peekClipId,
  onRowMouseEnter,
  onRowFocus,
  onRowBlur,
  onRowMouseLeave,
  onClosePeek,
  compactShowSourceIcon = true,
  compactShowTime = true,
  compactShowTypeIcon = true,
  compactShowNumber = true,
  timeColWidth = 0,
  appFilter = null,
  onAppFilterChange,
  typeFilter,
  onTypeFilterChange,
}: {
  clip: AppClip;
  index: number;
  totalCount: number;
  isNavigationSelected?: boolean;
  isDefaultFirst?: boolean;
  selectedFolder: string | null;
  onPaste: (id: string) => void;
  onSelectClip?: (
    id: string,
    event: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>
  ) => void;
  singleClickPaste?: boolean;
  onDelete: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onDragStart: (clipId: string, startX: number, startY: number) => void;
  reorderEnabled?: boolean;
  reorderTargetClipId?: string | null;
  reorderTargetPosition?: 'before' | 'after' | null;
  reorderTargetBlocked?: boolean;
  getClipImageSrc: (content: string) => string;
  t: (key: string, opts?: any) => string;
  isDragging?: boolean;
  clipNumbering?: 'positional' | 'countdown';
  isSelected?: boolean;
  onToggleSelect?: (id: string, multi: boolean) => void;
  isPeekVisible?: boolean;
  peekClipId?: string | null;
  onRowMouseEnter?: (clip: AppClip, e: React.MouseEvent) => void;
  onRowFocus?: (clip: AppClip, el: HTMLElement) => void;
  onRowBlur?: () => void;
  onRowMouseLeave?: () => void;
  onClosePeek?: () => void;
  compactShowSourceIcon?: boolean;
  compactShowTime?: boolean;
  compactShowTypeIcon?: boolean;
  compactShowNumber?: boolean;
  timeColWidth?: number;
  appFilter?: string | null;
  onAppFilterChange?: (app: string | null) => void;
  typeFilter?: CompactTypeFilter;
  onTypeFilterChange?: (v: CompactTypeFilter) => void;
}) {
  const { i18n } = useTranslation();
  const typeLabel = useMemo(() => {
    if (clip.clip_type === 'image') return t('common.image') || 'Image';
    if (clip.clip_type === 'file') return t('common.file') || 'File';
    if (clip.clip_type === 'url')
      return t('compact.filterUrl') === 'compact.filterUrl' ? 'URL' : t('compact.filterUrl');
    if (clip.clip_type === 'code' || clip.clip_type === 'rtf')
      return t('compact.filterCode') === 'compact.filterCode' ? 'Code' : t('compact.filterCode');
    return t('compact.filterText') === 'compact.filterText' ? 'Text' : t('compact.filterText');
  }, [clip.clip_type, t]);

  const imageMeta = useMemo(() => {
    if (clip.clip_type !== 'image' || !clip.metadata) return null;
    try {
      return JSON.parse(clip.metadata) as {
        size_bytes?: number;
        width?: number;
        height?: number;
      };
    } catch {
      return null;
    }
  }, [clip.clip_type, clip.metadata]);

  const absoluteTimeLabel = useMemo(
    () =>
      new Date(clip.created_at).toLocaleString(i18n.language || undefined, {
        dateStyle: 'full',
        timeStyle: 'medium',
      }),
    [clip.created_at, i18n.language]
  );

  const relativeTimeLabel = useMemo(
    () => getRelativeTime(clip.created_at, i18n.language),
    [clip.created_at, i18n.language]
  );

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const hoverLocked = useListHoverLocked();
  const [menuHighlight, setMenuHighlight] = useState(false);
  const menuHighlightRef = useRef(false);
  const leftWhileMenuRef = useRef(false);
  const foreignMenuOpenRef = useRef(false);
  menuHighlightRef.current = menuHighlight;
  const isNavTarget = isNavigationSelected && !(isPeekVisible && index === 0);
  const pointerHover = hovered && !hoverLocked && !foreignMenuOpenRef.current;
  const isDeleting = useDeleteFlash(clip.id);
  const isActiveTarget = !isDeleting && (isNavTarget || isDefaultFirst || menuHighlight);
  const isHovered = !isDeleting && pointerHover && !isActiveTarget && !isSelected;
  const showActions = !isDeleting && (menuHighlight || pointerHover || isNavTarget || focused);
  const shouldBlurForPeek = isPeekVisible && peekClipId !== clip.id;
  const pinFlash = usePinFlash(clip.id);

  useEffect(() => {
    const onMenu = (e: Event) => {
      const detail = (e as CustomEvent<ContextMenuEventDetail>).detail;
      if (!detail) return;
      if (detail.open && detail.highlightId === clip.id) {
        foreignMenuOpenRef.current = false;
        leftWhileMenuRef.current = false;
        setMenuHighlight(true);
        setHovered(true);
      } else if (detail.open) {
        foreignMenuOpenRef.current = true;
        setMenuHighlight(false);
        setHovered(false);
      } else {
        foreignMenuOpenRef.current = false;
        setMenuHighlight(false);
        if (leftWhileMenuRef.current) setHovered(false);
      }
    };
    window.addEventListener(CONTEXT_MENU_EVENT, onMenu);
    return () => window.removeEventListener(CONTEXT_MENU_EVENT, onMenu);
  }, [clip.id]);

  useEffect(() => {
    if (hoverLocked) setHovered(false);
  }, [hoverLocked]);

  return (
    <div className="relative h-full">
      {reorderEnabled && reorderTargetClipId === clip.id && reorderTargetPosition === 'before' && (
        <ClipDropIndicator position="before" blocked={reorderTargetBlocked} />
      )}
      <div
        data-clip-id={clip.id}
        tabIndex={isNavigationSelected ? 0 : -1}
        role="option"
        aria-selected={isNavigationSelected}
        onFocus={(e) => {
          setFocused(true);
          setHovered(true);
          onRowFocus?.(clip, e.currentTarget);
        }}
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setFocused(false);
          setHovered(false);
          onRowBlur?.();
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if ((e.ctrlKey || e.metaKey) && onToggleSelect) {
            onToggleSelect(clip.id, true);
          } else if (!singleClickPaste && onSelectClip) {
            onSelectClip(clip.id, {
              ctrlKey: e.ctrlKey,
              metaKey: e.metaKey,
              shiftKey: e.shiftKey,
            });
          } else {
            onPaste(clip.id);
          }
        }}
        onClick={(e) => {
          if ((e.ctrlKey || e.metaKey) && onToggleSelect) {
            e.stopPropagation();
            onToggleSelect(clip.id, true);
          } else if (e.shiftKey && onSelectClip) {
            e.stopPropagation();
            onSelectClip(clip.id, e);
          } else if (!singleClickPaste && onSelectClip) {
            onSelectClip(clip.id, e);
          } else {
            onPaste(clip.id);
          }
        }}
        onDoubleClick={!singleClickPaste ? () => onPaste(clip.id) : undefined}
        onContextMenu={(e) => {
          setMenuHighlight(true);
          setHovered(true);
          onContextMenu?.(e, clip.id);
        }}
        onMouseDown={(e) => {
          if (e.button === 0) {
            onDragStart(clip.id, e.clientX, e.clientY);
          }
        }}
        onMouseEnter={() => {
          if (hoverLocked || isListHoverLocked() || foreignMenuOpenRef.current) return;
          leftWhileMenuRef.current = false;
          setHovered(true);
        }}
        onMouseMove={() => {
          if (hoverLocked || isListHoverLocked() || foreignMenuOpenRef.current) return;
          setHovered(true);
        }}
        onMouseLeave={() => {
          if (menuHighlightRef.current) leftWhileMenuRef.current = true;
          else setHovered(false);
          onRowMouseLeave?.();
        }}
        draggable="false"
        className={clsx(
          'relative flex h-full w-full cursor-pointer items-center gap-3 overflow-hidden rounded-lg border bg-card px-2 py-0.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          !hoverLocked && 'group',
          isDeleting &&
            'clip-deleting-row pointer-events-none border-destructive/70 bg-destructive/15 shadow-[0_0_16px_rgba(239,68,68,0.25)]',
          isSelected
            ? pointerHover
              ? 'border-[rgba(var(--selection-accent-rgb,var(--primary-rgb)),1)] text-foreground'
              : 'border-[rgba(var(--selection-accent-rgb,var(--primary-rgb)),0.7)] text-foreground'
            : isActiveTarget
              ? pointerHover
                ? 'border-[rgba(var(--selection-accent-rgb,var(--primary-rgb)),0.8)] text-foreground'
                : 'border-[rgba(var(--selection-accent-rgb,var(--primary-rgb)),0.5)] text-foreground'
              : isHovered
                ? 'border-border/80 text-foreground'
                : 'border-border/50 text-foreground/90',
          shouldBlurForPeek && 'blur-[3px]',
          reorderEnabled && !isDragging && 'cursor-grab',
          isDragging && 'pointer-events-none scale-95 cursor-grabbing opacity-40'
        )}
      >
        {/* Solid base layer state tints (layered on top of opaque bg-card) */}
        {(isSelected || isActiveTarget) && (
          <div
            className={clsx(
              'pointer-events-none absolute inset-0 z-0 transition-colors duration-150',
              pointerHover
                ? 'bg-[rgba(var(--selection-accent-rgb,var(--primary-rgb)),0.1)]'
                : 'bg-[rgba(var(--selection-accent-rgb,var(--primary-rgb)),0.05)]'
            )}
          />
        )}
        {isHovered && <div className="pointer-events-none absolute inset-0 z-0 bg-accent/60" />}

        {/* Selected target left accent bar (subtle yet distinctive identifier for active target item) */}
        {(isActiveTarget || isSelected) && (
          <div className="pointer-events-none absolute bottom-1.5 left-0 top-1.5 z-10 w-[3px] rounded-r-full bg-gradient-to-b from-[rgb(var(--selection-accent-rgb,var(--primary-rgb)))] to-transparent" />
        )}

        {pinFlash && (
          <div className="clip-pin-flash pointer-events-none absolute inset-0 z-20 rounded-lg bg-primary/30 shadow-[inset_0_0_0_1px_rgba(var(--primary-rgb),0.75),0_0_16px_rgba(var(--primary-rgb),0.35)]" />
        )}
        <div
          className="relative z-10 flex min-w-0 flex-1 items-center gap-3"
          onMouseEnter={(e) => {
            if (clip.clip_type !== 'image') {
              onRowMouseEnter?.(clip, e);
            }
          }}
          onMouseLeave={() => {
            onRowMouseLeave?.();
          }}
        >
          {compactShowNumber && (
            <div className="flex w-8 flex-shrink-0 items-center justify-center">
              <span
                className={clsx(
                  'font-mono text-[10px] transition-all',
                  isActiveTarget || isSelected
                    ? 'font-bold text-primary opacity-85'
                    : isHovered
                      ? 'text-foreground/70 opacity-60'
                      : 'opacity-30'
                )}
              >
                #{clipNumbering === 'positional' ? index + 1 : totalCount - index}
              </span>
            </div>
          )}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {clip.clip_type === 'image' ? (
              <>
                <div
                  className="flex h-7 w-9 flex-shrink-0 items-center justify-center overflow-hidden rounded border border-border bg-muted/40"
                  onMouseEnter={(e) => {
                    e.stopPropagation();
                    onRowMouseEnter?.(clip, e);
                  }}
                  onMouseLeave={() => {
                    onRowMouseLeave?.();
                  }}
                >
                  {clip.content ? (
                    <img
                      src={getClipImageSrc(clip.content)}
                      alt={t('a11y.clip')}
                      draggable="false"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-[10px] opacity-40">{t('common.image')}</span>
                  )}
                </div>
                {(() => {
                  const w = imageMeta?.width || 0;
                  const h = imageMeta?.height || 0;
                  const kb = imageMeta?.size_bytes ? Math.round(imageMeta.size_bytes / 1024) : 0;
                  if (w && h && kb) {
                    return (
                      <span className="flex items-center gap-1.5 whitespace-nowrap text-[10px] opacity-40">
                        <span className="flex items-center gap-0.5">
                          <MoveHorizontal size={9} />
                          {w}
                        </span>
                        <span className="opacity-50">×</span>
                        <span className="flex items-center gap-0.5">
                          <MoveVertical size={9} />
                          {h}
                        </span>
                        <span className="opacity-50">•</span>
                        <span>{kb}KB</span>
                      </span>
                    );
                  }
                  return null;
                })()}
              </>
            ) : clip.clip_type === 'file' ? (
              <span className="flex items-center gap-2 truncate">
                <span className="flex-shrink-0 text-[10px] font-bold uppercase text-warning">
                  {t('common.file')}
                </span>
                <Tooltip label={clip.preview} placement="top">
                  <span className="truncate py-0.5 text-xs leading-normal text-muted-foreground/80">
                    {clip.preview}
                  </span>
                </Tooltip>
              </span>
            ) : (
              <span
                data-el="compact-clip-text"
                className="min-w-0 flex-1 truncate py-0.5 text-xs font-medium leading-normal"
              >
                {formatCompactText(clip.preview)}
              </span>
            )}
          </div>
        </div>

        <div
          className="relative z-10 -my-1 flex flex-shrink-0 items-center gap-1 self-stretch py-1 pr-0.5"
          onMouseOver={(e) => {
            e.stopPropagation();
            onClosePeek?.();
          }}
        >
          <span className="flex items-center gap-2 whitespace-nowrap text-[10px] text-muted-foreground/80">
            {index === 0 && !selectedFolder && (
              <Tooltip label={t('common.latest')} placement="top">
                <span className="flex items-center text-primary opacity-90">
                  <Zap size={11} className="fill-primary/20" />
                </span>
              </Tooltip>
            )}
            {clip.is_pinned &&
              (() => {
                const currentSlot = index + 1;
                const targetSlot = clip.pinned_slot ?? currentSlot;
                const label =
                  targetSlot > currentSlot
                    ? t('common.pinnedClipSlotShifted', { slot: targetSlot, current: currentSlot })
                    : t('common.pinnedClipSlot', { slot: targetSlot });
                return (
                  <Tooltip label={label} placement="top" disabled={isPeekVisible}>
                    <span className="flex items-center text-primary opacity-90">
                      <Pin size={10} className="-rotate-45 fill-primary/20" />
                    </span>
                  </Tooltip>
                );
              })()}
            {compactShowTypeIcon &&
              (() => {
                const TypeIcon =
                  clip.clip_type === 'image'
                    ? ImageIcon
                    : clip.clip_type === 'rtf' || clip.clip_type === 'code'
                      ? Code
                      : clip.clip_type === 'url'
                        ? Link
                        : clip.clip_type === 'file'
                          ? LucideFile
                          : FileText;
                const filterCategory = getFilterForClipType(clip.clip_type);
                const isFilterActive = typeFilter === filterCategory;
                const tooltipText = isFilterActive
                  ? t('compact.clearTypeFilter', { defaultValue: 'Quitar filtro de tipo' })
                  : t('compact.filterByType', {
                      type: typeLabel,
                      defaultValue: `Filtrar por ${typeLabel}`,
                    });
                return (
                  <Tooltip
                    label={tooltipText}
                    placement="top"
                    disabled={isPeekVisible || isDeleting}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        if (onTypeFilterChange) {
                          e.stopPropagation();
                          onTypeFilterChange(isFilterActive ? 'all' : filterCategory);
                        }
                      }}
                      className={clsx(
                        'flex min-h-[32px] min-w-[32px] items-center justify-center rounded p-0.5 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        onTypeFilterChange &&
                          'cursor-pointer hover:scale-110 hover:text-foreground active:scale-95',
                        isFilterActive
                          ? 'bg-primary/20 text-primary ring-1 ring-primary/40'
                          : 'text-muted-foreground/60 hover:text-foreground'
                      )}
                      aria-label={tooltipText}
                    >
                      <TypeIcon size={11} className="transition-opacity group-hover:opacity-100" />
                    </button>
                  </Tooltip>
                );
              })()}
            {compactShowSourceIcon && clip.source_icon && (
              <Tooltip
                label={
                  clip.source_app
                    ? t('compact.filterByApp', {
                        app: clip.source_app,
                        defaultValue: `Filter by app: ${clip.source_app}`,
                      })
                    : 'App'
                }
                placement="top"
                disabled={isPeekVisible || isDeleting}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (clip.source_app && onAppFilterChange) {
                      onAppFilterChange(
                        appFilter?.toLowerCase() === clip.source_app.toLowerCase()
                          ? null
                          : clip.source_app
                      );
                    }
                  }}
                  className={cn(
                    'flex min-h-[32px] min-w-[32px] items-center justify-center rounded p-0.5 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    clip.source_app &&
                      onAppFilterChange &&
                      'hover:scale-115 cursor-pointer active:scale-95'
                  )}
                >
                  <img
                    src={`data:image/png;base64,${clip.source_icon}`}
                    alt=""
                    draggable="false"
                    className="h-3.5 w-3.5 object-contain opacity-80 transition-opacity group-hover:opacity-100"
                  />
                </button>
              </Tooltip>
            )}
            {compactShowTime && (
              <Tooltip
                label={absoluteTimeLabel}
                placement="left"
                disabled={isPeekVisible || isDeleting}
              >
                <span
                  className="flex shrink-0 items-center gap-1 overflow-hidden tabular-nums"
                  style={timeColWidth > 0 ? { width: timeColWidth } : undefined}
                >
                  <Clock size={10} className="shrink-0 text-current" />
                  {relativeTimeLabel}
                </span>
              </Tooltip>
            )}
          </span>

          <div
            className={clsx(
              'flex min-w-[32px] flex-shrink-0 items-center justify-center transition-opacity duration-150',
              showActions ? 'opacity-100' : 'pointer-events-none opacity-0'
            )}
          >
            <Tooltip
              label={t('common.moreActionsHint')}
              placement="left"
              disabled={isPeekVisible || isDeleting}
            >
              <button
                type="button"
                aria-label={t('common.moreActionsHint')}
                aria-keyshortcuts="Space Shift+F10"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  dismissAllTooltips();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  dismissAllTooltips();
                  onContextMenu?.(e, clip.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  dismissAllTooltips();
                  onContextMenu?.(e, clip.id);
                }}
                className="flex h-8 min-w-[32px] items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-white/10 hover:text-foreground active:scale-95"
              >
                <MoreVertical size={14} className="pointer-events-none" />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
      {reorderEnabled && reorderTargetClipId === clip.id && reorderTargetPosition === 'after' && (
        <ClipDropIndicator position="after" blocked={reorderTargetBlocked} />
      )}
    </div>
  );
});

type CompactListRowProps = {
  clips: AppClip[];
  selectedClipId: string | null;
  selectedFolder: string | null;
  onPaste: (id: string) => void;
  onSelectClip?: (
    id: string,
    event: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>
  ) => void;
  singleClickPaste?: boolean;
  onDelete: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onDragStart: (clipId: string, startX: number, startY: number) => void;
  reorderEnabled?: boolean;
  reorderTargetClipId?: string | null;
  reorderTargetPosition?: 'before' | 'after' | null;
  reorderTargetBlocked?: boolean;
  getClipImageSrc: (content: string) => string;
  t: (key: string) => string;
  draggingClipId?: string | null;
  clipNumbering?: 'positional' | 'countdown';
  selectedClipIds?: Set<string>;
  onToggleClipSelect?: (id: string, multi: boolean) => void;
  onRowMouseEnter?: (clip: AppClip, e: React.MouseEvent) => void;
  onRowFocus?: (clip: AppClip, el: HTMLElement) => void;
  onRowBlur?: () => void;
  onRowMouseLeave?: () => void;
  isPeekVisible?: boolean;
  peekClipId?: string | null;
  onClosePeek?: () => void;
  compactShowSourceIcon?: boolean;
  compactShowTime?: boolean;
  compactShowTypeIcon?: boolean;
  compactShowNumber?: boolean;
  timeColWidth?: number;
  appFilter?: string | null;
  onAppFilterChange?: (app: string | null) => void;
  typeFilter?: CompactTypeFilter;
  onTypeFilterChange?: (v: CompactTypeFilter) => void;
};

function CompactListRow({
  index,
  style,
  ariaAttributes,
  clips,
  selectedClipId,
  selectedFolder,
  onPaste,
  onSelectClip,
  singleClickPaste,
  onDelete,
  onContextMenu,
  onDragStart,
  reorderEnabled,
  reorderTargetClipId,
  reorderTargetPosition,
  reorderTargetBlocked,
  getClipImageSrc,
  t,
  draggingClipId,
  clipNumbering,
  selectedClipIds,
  onToggleClipSelect,
  onRowMouseEnter,
  onRowFocus,
  onRowBlur,
  onRowMouseLeave,
  isPeekVisible,
  peekClipId,
  onClosePeek,
  compactShowSourceIcon,
  compactShowTime,
  compactShowTypeIcon,
  compactShowNumber,
  timeColWidth,
  appFilter,
  onAppFilterChange,
  typeFilter,
  onTypeFilterChange,
}: RowComponentProps<CompactListRowProps>) {
  const clip = clips[index];
  if (!clip) return null;
  const isNavigationSelected = selectedClipId === clip.id;
  const isDefaultFirst = !selectedClipId && index === 0;
  return (
    <div
      style={style}
      {...ariaAttributes}
      className="box-border py-px pl-2 pr-1"
      onMouseLeave={() => onRowMouseLeave?.()}
    >
      <ClipRow
        clip={clip}
        index={index}
        totalCount={clips.length}
        isNavigationSelected={isNavigationSelected}
        isDefaultFirst={isDefaultFirst}
        selectedFolder={selectedFolder}
        onPaste={onPaste}
        onSelectClip={onSelectClip}
        singleClickPaste={singleClickPaste}
        onDelete={onDelete}
        onContextMenu={onContextMenu}
        onDragStart={onDragStart}
        reorderEnabled={reorderEnabled}
        reorderTargetClipId={reorderTargetClipId}
        reorderTargetPosition={reorderTargetPosition}
        reorderTargetBlocked={reorderTargetBlocked}
        getClipImageSrc={getClipImageSrc}
        t={t}
        isDragging={clip.id === draggingClipId}
        clipNumbering={clipNumbering}
        isSelected={selectedClipIds?.has(clip.id) ?? false}
        onToggleSelect={onToggleClipSelect}
        isPeekVisible={isPeekVisible}
        peekClipId={peekClipId}
        onRowMouseEnter={onRowMouseEnter}
        onRowMouseLeave={onRowMouseLeave}
        onRowFocus={onRowFocus}
        onRowBlur={onRowBlur}
        onClosePeek={onClosePeek}
        compactShowSourceIcon={compactShowSourceIcon}
        compactShowTime={compactShowTime}
        compactShowTypeIcon={compactShowTypeIcon}
        compactShowNumber={compactShowNumber}
        timeColWidth={timeColWidth}
        appFilter={appFilter}
        onAppFilterChange={onAppFilterChange}
        typeFilter={typeFilter}
        onTypeFilterChange={onTypeFilterChange}
      />
    </div>
  );
}

function CompactClipList({
  clips,
  listRef,
  resetToken,
  selectedClipId,
  selectedFolder,
  onPaste,
  onSelectClip,
  singleClickPaste = true,
  onDelete,
  onContextMenu,
  onDragStart,
  reorderEnabled,
  reorderTargetClipId,
  reorderTargetPosition,
  reorderTargetBlocked,
  getClipImageSrc,
  t,
  draggingClipId,
  clipNumbering,
  isLoading,
  loadFailed = false,
  onRetryLoad,
  emptyLabel,
  onRowsRendered,
  selectedClipIds,
  onBulkSelectChange,
  onToggleClipSelect,
  rowHeight,
  onRowMouseEnter,
  onRowFocus,
  onRowBlur,
  onRowMouseLeave,
  isPeekVisible,
  peekClipId,
  onClosePeek,
  compactShowSourceIcon = true,
  compactShowTime = true,
  compactShowTypeIcon = true,
  compactShowNumber = true,
  showScrollbar = true,
  appFilter = null,
  onAppFilterChange,
  typeFilter,
  onTypeFilterChange,
}: {
  clips: AppClip[];
  listRef: React.RefObject<import('react-window').ListImperativeAPI>;
  resetToken: number;
  selectedClipId: string | null;
  selectedFolder: string | null;
  onPaste: (id: string) => void;
  onSelectClip?: (
    id: string,
    event: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>
  ) => void;
  singleClickPaste?: boolean;
  onDelete: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  onDragStart: (clipId: string, startX: number, startY: number) => void;
  reorderEnabled?: boolean;
  reorderTargetClipId?: string | null;
  reorderTargetPosition?: 'before' | 'after' | null;
  reorderTargetBlocked?: boolean;
  getClipImageSrc: (content: string) => string;
  t: (key: string, opts?: any) => string;
  draggingClipId?: string | null;
  clipNumbering?: 'positional' | 'countdown';
  isLoading: boolean;
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  isFiltering?: boolean;
  emptyLabel: string;
  onRowsRendered?: (
    visible: { startIndex: number; stopIndex: number },
    all: { startIndex: number; stopIndex: number }
  ) => void;
  selectedClipIds?: Set<string>;
  onBulkSelectChange?: (ids: Set<string>) => void;
  onToggleClipSelect?: (id: string, multi: boolean) => void;
  rowHeight?: number;
  onRowMouseEnter?: (clip: AppClip, e: React.MouseEvent) => void;
  onRowFocus?: (clip: AppClip, el: HTMLElement) => void;
  onRowBlur?: () => void;
  onRowMouseLeave?: () => void;
  isPeekVisible: boolean;
  peekClipId?: string | null;
  onClosePeek?: () => void;
  compactShowSourceIcon?: boolean;
  compactShowTime?: boolean;
  compactShowTypeIcon?: boolean;
  compactShowNumber?: boolean;
  showScrollbar?: boolean;
  appFilter?: string | null;
  onAppFilterChange?: (app: string | null) => void;
  typeFilter?: CompactTypeFilter;
  onTypeFilterChange?: (v: CompactTypeFilter) => void;
}) {
  const { i18n } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);

  // Arrow-key navigation moves the selection; when focus already lives on
  // a row, move DOM focus with it so the ring follows the selection.
  useEffect(() => {
    if (!selectedClipId) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active?.closest?.('[data-clip-id]')) return;
    containerRef.current
      ?.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(selectedClipId)}"]`)
      ?.focus({ preventScroll: true });
  }, [selectedClipId]);

  // Start with a sensible fallback so the list paints before the first ResizeObserver tick
  // (Tauri windows often measure as 0px on the initial hidden/layout frame).
  const [height, setHeight] = useState(() => Math.max(120, LAYOUT.COMPACT_HEIGHT - 140));
  const lastScrolledResetTokenRef = useRef<number | null>(null);
  const marquee = useMarqueeSelection({
    containerRef,
    getScroller: () => listRef.current?.element ?? null,
    ids: clips.map((clip) => clip.id),
    rowHeight: rowHeight ?? 40,
    selectedIds: selectedClipIds,
    onChange: onBulkSelectChange,
    onStart: onClosePeek,
    resetToken,
  });

  const timeColWidth = useMemo(
    () => (compactShowTime ? getCompactTimeColumnWidth(clips, i18n.language) : 0),
    [clips, compactShowTime, i18n.language]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let raf1 = 0;
    let raf2 = 0;
    const update = () => {
      const next = el.clientHeight;
      if (next > 0) {
        setHeight((prev) => (prev === next ? prev : next));
      }
    };

    update();
    raf1 = requestAnimationFrame(() => {
      update();
      raf2 = requestAnimationFrame(update);
    });

    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [clips.length]);

  // Resetting the view must be immediate on explicit resets (e.g. view switch or visibility reset).
  // Keep it separate from the selection-following effect, which preserves position during edits/deletions.
  useEffect(() => {
    // react-window rejects index 0 while the list is still empty. This happens
    // during the initial render before the first clipboard query completes.
    if (clips.length === 0) return;
    if (lastScrolledResetTokenRef.current === resetToken) return;
    lastScrolledResetTokenRef.current = resetToken;

    listRef.current?.scrollToRow({
      index: 0,
      align: 'start',
      behavior: 'instant',
    });
  }, [clips.length, listRef, resetToken]);

  const rowProps = useMemo(
    () => ({
      clips,
      selectedClipId,
      selectedFolder,
      onPaste,
      onSelectClip,
      singleClickPaste,
      onDelete,
      onContextMenu,
      onDragStart,
      reorderEnabled,
      reorderTargetClipId,
      reorderTargetPosition,
      reorderTargetBlocked,
      getClipImageSrc,
      t,
      draggingClipId,
      clipNumbering,
      selectedClipIds,
      onToggleClipSelect,
      onRowMouseEnter: marquee.selecting ? undefined : onRowMouseEnter,
      onRowFocus,
      onRowBlur,
      onRowMouseLeave,
      isPeekVisible,
      peekClipId,
      onClosePeek,
      compactShowSourceIcon,
      compactShowTime,
      compactShowTypeIcon,
      compactShowNumber,
      timeColWidth,
      appFilter,
      onAppFilterChange,
      typeFilter,
      onTypeFilterChange,
    }),
    [
      clips,
      selectedClipId,
      selectedFolder,
      onPaste,
      onSelectClip,
      singleClickPaste,
      onDelete,
      onContextMenu,
      onDragStart,
      reorderEnabled,
      reorderTargetClipId,
      reorderTargetPosition,
      reorderTargetBlocked,
      getClipImageSrc,
      t,
      draggingClipId,
      clipNumbering,
      selectedClipIds,
      onToggleClipSelect,
      marquee.selecting,
      onRowMouseEnter,
      onRowFocus,
      onRowBlur,
      onRowMouseLeave,
      isPeekVisible,
      peekClipId,
      onClosePeek,
      compactShowSourceIcon,
      compactShowTime,
      compactShowTypeIcon,
      compactShowNumber,
      timeColWidth,
      appFilter,
      onAppFilterChange,
      typeFilter,
      onTypeFilterChange,
    ]
  );

  if (clips.length === 0 && !isLoading && loadFailed) {
    return (
      <div
        role="alert"
        className="flex h-full flex-col items-center justify-center px-4 text-center"
      >
        <p className="text-sm font-semibold text-destructive">{t('clipList.loadErrorTitle')}</p>
        <p className="mt-1 text-xs text-muted-foreground">{t('clipList.loadErrorDesc')}</p>
        {onRetryLoad && (
          <button
            type="button"
            onClick={onRetryLoad}
            className="mt-3 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t('common.retry')}
          </button>
        )}
      </div>
    );
  }

  if (clips.length === 0 && !isLoading) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-2 text-sm text-muted-foreground">
        <p>{emptyLabel}</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-el="compact-clip-list"
      className="relative h-full min-h-0 w-full overflow-hidden"
      onMouseDownCapture={marquee.onMouseDownCapture}
      onClickCapture={marquee.onClickCapture}
    >
      <List
        className={cn('no-scrollbar', showScrollbar && 'compact-mode-scrollbar')}
        rowComponent={CompactListRow}
        rowCount={clips.length}
        rowHeight={rowHeight ?? 40}
        rowProps={rowProps}
        listRef={listRef}
        style={{ height: Math.max(height, 1), width: '100%' }}
        defaultHeight={Math.max(height, 120)}
        overscanCount={12}
        onRowsRendered={onRowsRendered}
      />
      {marquee.box && (
        <div
          data-el="marquee-selection-box"
          data-selection-mode="compact"
          className="pointer-events-none absolute z-50 rounded border border-primary/80 bg-primary/15"
          style={{
            left: marquee.box.left,
            top: marquee.box.top,
            width: marquee.box.right - marquee.box.left,
            height: marquee.box.bottom - marquee.box.top,
            boxShadow: '0 0 12px hsl(var(--primary) / 0.25)',
          }}
        />
      )}
      {isLoading && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-cyan-500/30 border-t-cyan-500" />
        </div>
      )}
    </div>
  );
}
