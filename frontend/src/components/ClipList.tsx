import React, { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
// @ts-ignore
import { Grid, GridImperativeAPI, CellComponentProps } from 'react-window';
import { invoke } from '@tauri-apps/api/core';
import { createPeekReentryGate, dismissPeekOnMove, keepsPeekOpen } from '../utils/peekInteraction';
import { textOverflowsCard } from '../utils/fullPeek';
import { listen } from '@tauri-apps/api/event';
import { ClipCard } from './ClipCard';
import { FullPeek } from './FullPeek';
import { resolveImageSrc } from '../utils/image';
import { ClipboardItem, type ClipFilterCategory } from '../types';
import { LAYOUT } from '../constants';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { usePeekPointerArm } from '../hooks/usePeekPointerArm';
import { isListHoverLocked, subscribeListHoverLock } from '../hooks/useListHoverLock';
import { useMarqueeSelection } from '../hooks/useMarqueeSelection';
import { gridMarqueeIds } from '../utils/compactMarquee';
import { SEARCH_HISTORY_EVENT } from './SearchHistoryMenu';

interface ClipListProps {
  clips: ClipboardItem[];
  isLoading: boolean;
  loadFailed?: boolean;
  onRetryLoad?: () => void;
  hasMore: boolean;
  onLoadMore: () => void;
  onPaste: (id: string, forcePaste?: boolean) => void;
  onCopy?: (id: string) => void;
  onDragStart: (clipId: string, startX: number, startY: number) => void;
  selectedClipId: string | null;
  onCardContextMenu?: (e: React.MouseEvent, id: string) => void;
  resetToken?: number;
  peekContextKey: string;
  viewMode?: 'full' | 'compact';
  reorderTargetClipId?: string | null;
  reorderTargetPosition?: 'before' | 'after' | null;
  reorderTargetBlocked?: boolean;
  reorderEnabled?: boolean;
  draggingClipId?: string | null;
  clipNumbering?: 'positional' | 'countdown';
  gridScale?: number;
  gridColumns?: number;
  showSourceIcon?: boolean;
  showTime?: boolean;
  showTypeIcon?: boolean;
  showNumber?: boolean;
  showScrollbar?: boolean;
  fullPeekEnabled?: boolean;
  emptyLabel?: string;
  emptyDescription?: string;
  actionTooltip?: string;
  singleClickPaste?: boolean;
  onRequestPreview?: (id: string) => void;
  bulkSelectedIds?: Set<string>;
  onBulkSelectChange?: (ids: Set<string>) => void;
  onClipClick?: (id: string, e: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>) => void;
  onToggleBulkSelect?: (id: string) => void;
  onRequestOcr?: (id: string) => void;
  onColumnsChange?: (columns: number) => void;
  onFilterByApp?: (app: string) => void;
  onFilterByType?: (type: ClipFilterCategory) => void;
  typeFilter?: string;
  cardFormat?: 'square' | 'panoramic';
}

const BASE_CARD_WIDTH = 230;
const BASE_CARD_WIDTH_PANORAMIC = 250;
const BASE_ROW_HEIGHT = 230;
const MIN_COLUMNS = 2;
const MAX_COLUMNS = 12;
const SIDE_PADDING = 16;

type ClipGridCellProps = {
  columnCount: number;
  clips: ClipboardItem[];
  cardFormat?: 'square' | 'panoramic';
  clipNumbering?: 'positional' | 'countdown';
  selectedClipId: string | null;
  bulkSelectedIds?: Set<string>;
  onToggleBulkSelect?: (clipId: string) => void;
  onClipClick?: (id: string, e: Pick<React.MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>) => void;
  onPaste: (id: string, forcePaste?: boolean) => void;
  onCopy?: (id: string) => void;
  onDragStart: (clipId: string, startX: number, startY: number) => void;
  onCardContextMenu?: (e: React.MouseEvent, id: string) => void;
  reorderTargetClipId?: string | null;
  reorderTargetPosition?: 'before' | 'after' | null;
  reorderTargetBlocked?: boolean;
  reorderEnabled?: boolean;
  draggingClipId?: string | null;
  onRequestPreview?: (id: string) => void;
  onRequestOcr?: (id: string) => void;
  showSourceIcon?: boolean;
  showTime?: boolean;
  showTypeIcon?: boolean;
  showNumber?: boolean;
  actionTooltip?: string;
  singleClickPaste?: boolean;
  onCardMouseEnter?: (e: React.MouseEvent, clip: ClipboardItem) => void;
  onCardMouseMove?: (e: React.MouseEvent, clip: ClipboardItem) => void;
  onCardMouseLeave?: () => void;
  onCardFocus?: (clip: ClipboardItem, el: HTMLElement) => void;
  onCardBlur?: () => void;
  onCancelPeek?: () => void;
  onFilterByApp?: (app: string) => void;
  onFilterByType?: (type: ClipFilterCategory) => void;
  typeFilter?: string;
};

function ClipGridCell({
  columnIndex,
  rowIndex,
  style,
  ariaAttributes,
  columnCount,
  clips,
  cardFormat,
  clipNumbering,
  selectedClipId,
  bulkSelectedIds,
  onToggleBulkSelect,
  onClipClick,
  onPaste,
  onCopy,
  onDragStart,
  onCardContextMenu,
  reorderTargetClipId,
  reorderTargetPosition,
  reorderTargetBlocked,
  reorderEnabled,
  draggingClipId,
  onRequestPreview,
  onRequestOcr,
  showSourceIcon,
  showTime,
  showTypeIcon,
  showNumber,
  actionTooltip,
  singleClickPaste,
  onCardMouseEnter,
  onCardMouseMove,
  onCardMouseLeave,
  onCardFocus,
  onCardBlur,
  onCancelPeek,
  onFilterByApp,
  onFilterByType,
  typeFilter,
}: CellComponentProps<ClipGridCellProps>) {
  const index = rowIndex * columnCount + columnIndex;
  const clip = clips[index];
  if (!clip) return null;

  const cellWidth = style.width;
  const calculatedStyle = {
    ...style,
    left: (style.left as number) + SIDE_PADDING / 2,
    width: cellWidth,
  };

  return (
    <div
      data-el="clip-cell"
      data-clip-cell-id={clip.id}
      style={calculatedStyle}
      {...ariaAttributes}
      // ClipCard already reserves the vertical gutter inside this cell.
      className="flex items-center justify-center px-2"
    >
      <ClipCard
        clip={clip}
        cardFormat={cardFormat}
        clipIndex={clipNumbering === 'positional' ? index + 1 : clips.length - index}
        isSelected={selectedClipId === clip.id && !bulkSelectedIds?.size}
        isBulkSelected={bulkSelectedIds?.has(clip.id)}
        onToggleBulkSelect={onToggleBulkSelect}
        onCardClick={onClipClick}
        onPaste={onPaste}
        onCopy={onCopy}
        onDragStart={onDragStart}
        onContextMenu={onCardContextMenu}
        reorderDropIndicator={reorderTargetClipId === clip.id ? reorderTargetPosition : null}
        reorderTargetBlocked={reorderTargetBlocked}
        reorderEnabled={reorderEnabled}
        isDragging={draggingClipId === clip.id}
        onPreview={onRequestPreview}
        onRunOcr={onRequestOcr}
        showSourceIcon={showSourceIcon}
        showTime={showTime}
        showTypeIcon={showTypeIcon}
        showNumber={showNumber}
        actionTooltip={actionTooltip}
        singleClickPaste={singleClickPaste}
        onCardMouseEnter={onCardMouseEnter}
        onCardMouseMove={onCardMouseMove}
        onCardMouseLeave={onCardMouseLeave}
        onCardFocus={onCardFocus}
        onCardBlur={onCardBlur}
        onCancelPeek={onCancelPeek}
        onFilterByApp={onFilterByApp}
        onFilterByType={onFilterByType}
        typeFilter={typeFilter}
      />
    </div>
  );
}

export const ClipList: React.FC<ClipListProps> = ({
  clips,
  isLoading,
  loadFailed = false,
  onRetryLoad,
  hasMore,
  onLoadMore,
  onPaste,
  onCopy,
  onDragStart,
  selectedClipId,
  onCardContextMenu,
  onFilterByApp,
  onFilterByType,
  typeFilter,
  cardFormat = 'square',
  resetToken = 0,
  peekContextKey,
  reorderTargetClipId,
  reorderTargetPosition,
  reorderTargetBlocked,
  reorderEnabled,
  draggingClipId,
  clipNumbering = 'positional',
  gridScale = 1,
  gridColumns = 0,
  showSourceIcon = true,
  showTime = true,
  showTypeIcon = true,
  showNumber = true,
  showScrollbar = true,
  fullPeekEnabled = true,
  emptyLabel,
  emptyDescription,
  actionTooltip,
  singleClickPaste = true,
  onRequestPreview,
  bulkSelectedIds,
  onBulkSelectChange,
  onClipClick,
  onToggleBulkSelect,
  onRequestOcr,
  onColumnsChange,
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(1000);
  const [containerHeight, setContainerHeight] = useState(
    LAYOUT.FULL_HEIGHT - LAYOUT.CONTROL_BAR_HEIGHT
  );
  const gridRef = useRef<GridImperativeAPI>(null);

  // Full Mode Peek State
  const [peekClip, setPeekClip] = useState<ClipboardItem | null>(null);
  const [peekAnchor, setPeekAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const peekRequestRef = useRef(0);
  const peekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekOriginMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const searchHistoryOpenRef = useRef(false);
  const peekReentry = useMemo(() => createPeekReentryGate(), []);

  const cancelPendingPeek = useCallback(() => {
    peekRequestRef.current++;
    peekOriginMousePosRef.current = null;
    if (peekTimerRef.current) {
      clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
  }, []);
  const closePeek = useCallback(() => {
    cancelPendingPeek();
    setPeekClip(null);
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

  const handleCancelPeek = useCallback(() => {
    if (peekTimerRef.current) {
      clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
    closePeek();
  }, [closePeek]);

  const armPeekForCard = useCallback(
    (e: React.MouseEvent, clip: ClipboardItem) => {
      if (e.buttons || isListHoverLocked()) return;
      if (searchHistoryOpenRef.current) return;
      if (!fullPeekEnabled || !!draggingClipId) return;

      const target = e.target as HTMLElement;
      // Solo activar peek si el cursor está en el área central (clip-card-content)
      // Nunca activar en el header, footer ni botones
      if (
        !target.closest('[data-el="clip-card-content"]') ||
        target.closest('[data-el="clip-card-header"]') ||
        target.closest('[data-el="clip-card-footer"]') ||
        target.closest('button') ||
        target.closest('[data-el="clip-card-hover-actions"]')
      ) {
        return;
      }

      notePeekPointer(e.screenX, e.screenY);
      if (!peekArmedRef.current) return;
      if (!peekReentry.canOpen(clip.id, { x: e.clientX, y: e.clientY })) return;

      if (peekTimerRef.current) clearTimeout(peekTimerRef.current);

      const isTextType = ['text', 'code', 'url', 'rtf'].includes(clip.clip_type);
      if (clip.clip_type === 'file') {
        const label = (clip.preview || clip.content || '').trim();
        if (label.length <= 50 && !/[\r\n]/.test(label)) return;
      }
      const contentEl = target.closest<HTMLElement>('[data-el="clip-card-content"]');
      const request = ++peekRequestRef.current;

      const cardEl =
        (e.currentTarget as HTMLElement).closest('[data-clip-id]') ||
        (e.currentTarget as HTMLElement);
      const rect = cardEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      peekOriginMousePosRef.current = { x: startX, y: startY };

      peekTimerRef.current = setTimeout(async () => {
        // Evitar activar peek si el cursor ya no está en el área central
        const checkX = peekOriginMousePosRef.current?.x ?? startX;
        const checkY = peekOriginMousePosRef.current?.y ?? startY;
        const elUnderPoint = document.elementFromPoint(checkX, checkY);
        if (
          !elUnderPoint ||
          !cardEl.contains(elUnderPoint) ||
          !elUnderPoint.closest('[data-el="clip-card-content"]') ||
          elUnderPoint.closest('[data-el="clip-card-header"]') ||
          elUnderPoint.closest('[data-el="clip-card-footer"]') ||
          elUnderPoint.closest('button') ||
          elUnderPoint.closest('[data-el="clip-card-hover-actions"]')
        ) {
          return;
        }
        let fullClip = clip;
        if (isTextType) {
          try {
            // List queries intentionally omit full content; do not peek the truncated preview.
            if (
              !clip.content &&
              (clip.content_length ?? 0) > Array.from(clip.preview || '').length
            ) {
              fullClip = await invoke<ClipboardItem>('get_clip', { clipId: clip.id });
            }
            if (
              request !== peekRequestRef.current ||
              !contentEl?.isConnected ||
              !textOverflowsCard(contentEl, fullClip.content || fullClip.preview || '')
            )
              return;
          } catch (error) {
            console.warn('Full peek content unavailable:', error);
            return;
          }
        }
        if (request !== peekRequestRef.current) return;
        peekTimerRef.current = null;
        peekReentry.shown(clip.id, () =>
          cardEl.isConnected && cardEl.getAttribute('data-clip-id') === clip.id
            ? cardEl.getBoundingClientRect()
            : null
        );
        setPeekClip(fullClip);
        setPeekAnchor({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
        peekOriginMousePosRef.current = { x: startX, y: startY };
      }, 750);
    },
    [fullPeekEnabled, draggingClipId, notePeekPointer, peekArmedRef, peekReentry]
  );

  const handleCardMouseMove = useCallback(
    (e: React.MouseEvent, clip?: ClipboardItem) => {
      const target = e.target as HTMLElement;
      const isOverNonContent = Boolean(
        target.closest('button') ||
        target.closest('[data-el="clip-card-hover-actions"]') ||
        target.closest('[data-el="clip-card-header"]') ||
        target.closest('[data-el="clip-card-footer"]') ||
        !target.closest('[data-el="clip-card-content"]')
      );

      if (isOverNonContent) {
        handleCancelPeek();
      } else if (clip && !peekClip && !peekTimerRef.current) {
        armPeekForCard(e, clip);
      }
    },
    [handleCancelPeek, peekClip, armPeekForCard]
  );

  const handleCardMouseEnter = useCallback(
    (e: React.MouseEvent, clip: ClipboardItem) => {
      // Invalidate the previous card's pending timer/read, even on a header entry.
      cancelPendingPeek();
      setPeekClip((prev) => {
        if (prev && prev.id !== clip.id) {
          setPeekAnchor(null);
          return null;
        }
        return prev;
      });

      armPeekForCard(e, clip);
    },
    [armPeekForCard, cancelPendingPeek]
  );

  const handleCardMouseLeave = useCallback(() => {
    peekRequestRef.current++;
    if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
    peekTimerRef.current = null;
  }, []);

  // Keyboard peek: same eligibility and delay as the hover peek, armed by
  // focus instead of the pointer. It closes on blur via onCardBlur.
  const armPeekForCardFocus = useCallback(
    (clip: ClipboardItem, anchorEl: HTMLElement) => {
      if (!fullPeekEnabled || draggingClipId || searchHistoryOpenRef.current) return;
      const isTextType = ['text', 'code', 'url', 'rtf'].includes(clip.clip_type);
      if (clip.clip_type === 'file') {
        const label = (clip.preview || clip.content || '').trim();
        if (label.length <= 50 && !/[\r\n]/.test(label)) return;
      }
      const cardEl = (anchorEl.closest('[data-clip-id]') as HTMLElement | null) || anchorEl;
      const contentEl = cardEl.querySelector<HTMLElement>('[data-el="clip-card-content"]');
      if (peekTimerRef.current) clearTimeout(peekTimerRef.current);
      const request = ++peekRequestRef.current;
      peekTimerRef.current = setTimeout(async () => {
        if (!cardEl.isConnected || cardEl.getAttribute('data-clip-id') !== clip.id) return;
        let fullClip = clip;
        if (isTextType) {
          try {
            if (
              !clip.content &&
              (clip.content_length ?? 0) > Array.from(clip.preview || '').length
            ) {
              fullClip = await invoke<ClipboardItem>('get_clip', { clipId: clip.id });
            }
            if (request !== peekRequestRef.current) return;
            if (
              contentEl &&
              !textOverflowsCard(contentEl, fullClip.content || fullClip.preview || '')
            )
              return;
          } catch (error) {
            console.warn('Full peek content unavailable:', error);
            return;
          }
        }
        if (request !== peekRequestRef.current) return;
        peekTimerRef.current = null;
        peekReentry.shown(clip.id, () =>
          cardEl.isConnected && cardEl.getAttribute('data-clip-id') === clip.id
            ? cardEl.getBoundingClientRect()
            : null
        );
        const rect = cardEl.getBoundingClientRect();
        setPeekClip(fullClip);
        setPeekAnchor({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
      }, 750);
    },
    [fullPeekEnabled, draggingClipId, peekReentry]
  );

  const handleCardFocus = useCallback(
    (clip: ClipboardItem, el: HTMLElement) => {
      onClipClick?.(clip.id, { ctrlKey: false, metaKey: false, shiftKey: false });
      armPeekForCardFocus(clip, el);
    },
    [onClipClick, armPeekForCardFocus]
  );

  // Arrow-key navigation moves the selection; when focus already lives on a
  // card, move DOM focus with it so the ring follows the selection.
  useEffect(() => {
    if (!selectedClipId) return;
    const active = document.activeElement as HTMLElement | null;
    if (!active?.closest?.('[data-el="clip-card-inner"]')) return;
    containerRef.current
      ?.querySelector<HTMLElement>(
        `[data-clip-id="${CSS.escape(selectedClipId)}"] [data-el="clip-card-inner"]`
      )
      ?.focus({ preventScroll: true });
  }, [selectedClipId]);

  // Al aparecer el peek en vista full, desaparece suavemente al mover el cursor o hacer scroll
  useEffect(() => {
    if (!peekClip) return;

    const origin = peekOriginMousePosRef.current;

    const onWindowMouseMove = (e: MouseEvent) => {
      const overPeek = Boolean((e.target as Element).closest('[data-el="full-peek"]'));
      if (dismissPeekOnMove(peekClip.clip_type, origin, { x: e.clientX, y: e.clientY }, overPeek))
        closePeek();
    };
    const onWindowWheel = (e: WheelEvent) => {
      if (
        !keepsPeekOpen(
          peekClip.clip_type,
          Boolean((e.target as Element).closest('[data-el="full-peek"]'))
        )
      )
        closePeek();
    };
    const onWindowMouseDown = (e: MouseEvent) => {
      if (
        !keepsPeekOpen(
          peekClip.clip_type,
          Boolean((e.target as Element).closest('[data-el="full-peek"]'))
        )
      )
        closePeek();
    };

    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    window.addEventListener('wheel', onWindowWheel, { passive: true });
    window.addEventListener('mousedown', onWindowMouseDown, { passive: true });

    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('wheel', onWindowWheel);
      window.removeEventListener('mousedown', onWindowMouseDown);
    };
  }, [peekClip, closePeek]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let raf1 = 0;
    let raf2 = 0;
    let raf3 = 0;
    let visTimer: ReturnType<typeof setTimeout> | undefined;

    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      // Tauri hide/show often reports 0 on a transient frame; keep the last good size.
      if (w <= 0 || h <= 0) return;
      cancelAnimationFrame(raf3);
      raf3 = requestAnimationFrame(() => {
        setContainerWidth((prev) => (prev === w ? prev : w));
        setContainerHeight((prev) => (prev === h ? prev : h));
      });
    };

    updateSize();
    raf1 = requestAnimationFrame(() => {
      updateSize();
      raf2 = requestAnimationFrame(updateSize);
    });

    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    window.addEventListener('resize', updateSize);

    const unlistenVis = listen<boolean>('window-visibility', (event) => {
      if (!event.payload) return;
      updateSize();
      requestAnimationFrame(() => {
        requestAnimationFrame(updateSize);
      });
      // Layout can settle a frame or two after the webview is shown again.
      clearTimeout(visTimer);
      visTimer = setTimeout(updateSize, 50);
    });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      cancelAnimationFrame(raf3);
      clearTimeout(visTimer);
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
      unlistenVis.then((f) => f());
    };
  }, [isLoading, clips.length]);

  // Adaptive column count: fit as many columns as the container allows.
  const isPanoramic = cardFormat === 'panoramic';
  const effectiveCardWidth =
    (isPanoramic ? BASE_CARD_WIDTH_PANORAMIC : BASE_CARD_WIDTH) * gridScale;
  const usableWidth = Math.max(0, containerWidth - SIDE_PADDING);
  const columnCount =
    gridColumns > 0
      ? Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, gridColumns))
      : Math.min(MAX_COLUMNS, Math.max(1, Math.floor(usableWidth / effectiveCardWidth)));
  const rowCount = Math.ceil(clips.length / columnCount);
  const calculatedColumnWidth = usableWidth / columnCount;
  const effectiveRowHeight = isPanoramic
    ? Math.max(120, Math.min(420, Math.round(calculatedColumnWidth * (9 / 16))))
    : Math.round(BASE_ROW_HEIGHT * gridScale);

  const marquee = useMarqueeSelection({
    containerRef,
    getScroller: () => gridRef.current?.element ?? null,
    ids: clips.map((clip) => clip.id),
    rowHeight: effectiveRowHeight,
    resetToken,
    selectedIds: bulkSelectedIds,
    onChange: onBulkSelectChange,
    onStart: closePeek,
    faceSelector: '[data-el="clip-card-inner"]',
    selectRect: (rect, initial) =>
      gridMarqueeIds(
        clips.map((clip) => clip.id),
        columnCount,
        calculatedColumnWidth,
        effectiveRowHeight,
        SIDE_PADDING / 2,
        rect,
        initial
      ),
  });

  useEffect(() => {
    onColumnsChange?.(columnCount);
  }, [columnCount, onColumnsChange]);

  const selectedClipIndex = clips.findIndex((c) => c.id === selectedClipId);

  useLayoutEffect(() => {
    if (gridRef.current && selectedClipIndex >= 0) {
      gridRef.current.scrollToRow({
        index: Math.floor(selectedClipIndex / columnCount),
        align: 'auto',
        behavior: 'auto',
      });
    }
  }, [selectedClipIndex, columnCount, containerWidth, containerHeight]);

  // Reset scroll position on view change or data refresh
  useEffect(() => {
    if (containerRef.current) {
      const scrollable = containerRef.current.querySelector<HTMLElement>('.no-scrollbar');
      if (scrollable) {
        scrollable.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
    }
    if (gridRef.current?.element) {
      gridRef.current.element.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [resetToken, cardFormat]);

  const handleCellsRendered = (visibleCells: any) => {
    if (!hasMore) return;
    const lastIndex = visibleCells.rowStopIndex * columnCount + visibleCells.columnStopIndex;
    if (lastIndex >= clips.length - columnCount * 2) {
      onLoadMore();
    }
  };

  const cellProps = useMemo<ClipGridCellProps>(
    () => ({
      columnCount,
      clips,
      cardFormat,
      clipNumbering,
      selectedClipId,
      bulkSelectedIds,
      onToggleBulkSelect,
      onClipClick,
      onPaste,
      onCopy,
      onDragStart,
      onCardContextMenu,
      reorderTargetClipId,
      reorderTargetPosition,
      reorderTargetBlocked,
      reorderEnabled,
      draggingClipId,
      onRequestPreview,
      onRequestOcr,
      showSourceIcon,
      showTime,
      showTypeIcon,
      showNumber,
      actionTooltip: peekClip ? undefined : actionTooltip,
      singleClickPaste,
      onCardMouseEnter: handleCardMouseEnter,
      onCardMouseMove: handleCardMouseMove,
      onCardMouseLeave: handleCardMouseLeave,
      onCardFocus: handleCardFocus,
      onCardBlur: handleCancelPeek,
      onCancelPeek: handleCancelPeek,
      onFilterByApp,
      onFilterByType,
      typeFilter,
    }),
    [
      columnCount,
      clips,
      cardFormat,
      clipNumbering,
      selectedClipId,
      bulkSelectedIds,
      onToggleBulkSelect,
      onClipClick,
      onPaste,
      onCopy,
      onDragStart,
      onCardContextMenu,
      reorderTargetClipId,
      reorderTargetPosition,
      reorderTargetBlocked,
      reorderEnabled,
      draggingClipId,
      onRequestPreview,
      onRequestOcr,
      showSourceIcon,
      showTime,
      showTypeIcon,
      showNumber,
      peekClip,
      actionTooltip,
      singleClickPaste,
      handleCardMouseEnter,
      handleCardMouseMove,
      handleCardMouseLeave,
      handleCardFocus,
      handleCancelPeek,
      onFilterByApp,
      onFilterByType,
      typeFilter,
    ]
  );

  const showLoading = isLoading && clips.length === 0;
  const showLoadError = !showLoading && loadFailed && clips.length === 0;
  const showEmpty = !showLoading && !showLoadError && clips.length === 0;

  const gridHeight = containerHeight;

  return (
    <div
      ref={containerRef}
      data-clip-list="true"
      className="relative h-full w-full flex-1 select-none overflow-hidden"
      onScrollCapture={(event) => {
        if (!(event.target as HTMLElement).closest('[data-el="full-peek"]')) closePeek();
      }}
      onMouseDownCapture={marquee.onMouseDownCapture}
      onClickCapture={marquee.onClickCapture}
    >
      {showLoading ? (
        <div className="flex h-full w-full items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
            <p className="text-sm text-muted-foreground">{t('clipList.loadingClips')}</p>
          </div>
        </div>
      ) : showLoadError ? (
        <div
          role="alert"
          className="flex h-full w-full flex-col items-center justify-center p-8 text-center"
        >
          <h3 className="mb-2 text-lg font-semibold text-destructive">
            {t('clipList.loadErrorTitle')}
          </h3>
          <p className="max-w-xs text-sm text-muted-foreground">{t('clipList.loadErrorDesc')}</p>
          {onRetryLoad && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {t('common.retry')}
            </button>
          )}
        </div>
      ) : showEmpty ? (
        <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
          <h3 className="mb-2 text-lg font-semibold text-muted-foreground">
            {emptyLabel ?? t('clipList.empty')}
          </h3>
          <p className="max-w-xs text-sm text-muted-foreground">
            {emptyDescription ??
              (emptyLabel ? t('clipList.noResultsDesc') : t('clipList.emptyDesc'))}
          </p>
        </div>
      ) : (
        <Grid
          data-el="clip-list"
          cellComponent={ClipGridCell}
          cellProps={cellProps}
          className={clsx('no-scrollbar', showScrollbar && 'full-mode-scrollbar')}
          style={{
            height: gridHeight,
            width: containerWidth,
            position: 'relative',
            overflowX: 'hidden',
          }}
          defaultHeight={gridHeight}
          defaultWidth={containerWidth}
          gridRef={gridRef}
          rowCount={rowCount}
          rowHeight={effectiveRowHeight}
          columnCount={columnCount}
          columnWidth={calculatedColumnWidth}
          overscanCount={4}
          onCellsRendered={handleCellsRendered}
        />
      )}

      {/* Full Mode Expanded Hover Peek Popover */}
      <FullPeek
        clip={peekClip}
        anchorRect={peekAnchor}
        resolveImageSrc={resolveImageSrc}
        onClose={closePeek}
      />

      {/* Marquee Selection Rectangle Overlay */}
      {marquee.box && (
        <div
          data-el="marquee-selection-box"
          style={{
            position: 'absolute',
            left: marquee.box.left,
            top: marquee.box.top,
            width: marquee.box.right - marquee.box.left,
            height: marquee.box.bottom - marquee.box.top,
            pointerEvents: 'none',
            zIndex: 9999,
          }}
          className="rounded-[4px] border border-primary/80 bg-primary/15 shadow-[0_0_14px_rgba(var(--primary-rgb),0.3)] backdrop-blur-[0.5px]"
        />
      )}
    </div>
  );
};
