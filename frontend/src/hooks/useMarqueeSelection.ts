import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react';
import { compactMarqueeIds, sameSelection, type MarqueeRect } from '../utils/compactMarquee';

interface Options {
  containerRef: RefObject<HTMLDivElement>;
  getScroller: () => HTMLElement | null;
  ids: string[];
  rowHeight: number;
  selectedIds?: Set<string>;
  onChange?: (ids: Set<string>) => void;
  onStart?: () => void;
  resetToken: number;
  horizontal?: boolean;
  faceSelector?: string;
  selectRect?: (rect: MarqueeRect, initial: ReadonlySet<string>) => Set<string>;
}

interface Gesture {
  x: number;
  y: number;
  originX: number;
  originY: number;
  pointerX: number;
  pointerY: number;
  additive: boolean;
  fromRow: boolean;
  dragged: boolean;
  cancelled: boolean;
  original: Set<string>;
  lastSelection: Set<string>;
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

export function useMarqueeSelection(options: Options) {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const [box, setBox] = useState<MarqueeRect | null>(null);
  const [selecting, setSelecting] = useState(false);
  const scope = options.ids.join('\0');

  useEffect(() => {
    const stopFrame = () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
    const finish = (restore: boolean, release = true) => {
      const state = gesture.current;
      stopFrame();
      if (restore && state) latest.current.onChange?.(new Set(state.original));
      if (release) gesture.current = null;
      setBox(null);
      setSelecting(false);
    };
    const update = () => {
      const state = gesture.current;
      const { getScroller, containerRef, ids, rowHeight, onChange } = latest.current;
      const scroll = getScroller();
      const container = containerRef.current;
      if (!state || state.cancelled || !scroll || !container) return;
      const rect = scroll.getBoundingClientRect();
      const x = clamp(state.pointerX - rect.left, scroll.clientWidth) + scroll.scrollLeft;
      const y = clamp(state.pointerY - rect.top, scroll.clientHeight) + scroll.scrollTop;
      const content = {
        left: Math.min(state.originX, x),
        right: Math.max(state.originX, x),
        top: Math.min(state.originY, y),
        bottom: Math.max(state.originY, y),
      };
      const selected = latest.current.selectRect
        ? latest.current.selectRect(content, state.additive ? state.original : new Set())
        : compactMarqueeIds(
            ids,
            rowHeight,
            content,
            8,
            scroll.clientWidth - 4,
            state.additive ? state.original : undefined
          );
      if (!sameSelection(selected, state.lastSelection)) {
        state.lastSelection = selected;
        onChange?.(selected);
      }
      const parent = container.getBoundingClientRect();
      const nextBox = {
        left: rect.left - parent.left + clamp(content.left - scroll.scrollLeft, scroll.clientWidth),
        right:
          rect.left - parent.left + clamp(content.right - scroll.scrollLeft, scroll.clientWidth),
        top: rect.top - parent.top + clamp(content.top - scroll.scrollTop, scroll.clientHeight),
        bottom:
          rect.top - parent.top + clamp(content.bottom - scroll.scrollTop, scroll.clientHeight),
      };
      setBox((previous) =>
        previous &&
        Object.keys(nextBox).every(
          (key) => previous[key as keyof MarqueeRect] === nextBox[key as keyof MarqueeRect]
        )
          ? previous
          : nextBox
      );
    };
    let previousTime = 0;
    const animate = (time: number) => {
      const state = gesture.current;
      const scroll = latest.current.getScroller();
      if (!state?.dragged || state.cancelled || !scroll) {
        frame.current = null;
        return;
      }
      const rect = scroll.getBoundingClientRect();
      const edge = 20;
      const distance =
        state.pointerY < rect.top + edge
          ? state.pointerY - rect.top - edge
          : state.pointerY > rect.bottom - edge
            ? state.pointerY - rect.bottom + edge
            : 0;
      const elapsed = Math.min(32, Math.max(0, time - previousTime));
      previousTime = time;
      scroll.scrollTop += (Math.max(-1, Math.min(1, distance / edge)) * 480 * elapsed) / 1000;
      if (latest.current.horizontal) {
        const dx =
          state.pointerX < rect.left + edge
            ? state.pointerX - rect.left - edge
            : state.pointerX > rect.right - edge
              ? state.pointerX - rect.right + edge
              : 0;
        scroll.scrollLeft += (Math.max(-1, Math.min(1, dx / edge)) * 480 * elapsed) / 1000;
      }
      update();
      frame.current = requestAnimationFrame(animate);
    };
    const move = (event: globalThis.MouseEvent) => {
      const state = gesture.current;
      if (!state || state.cancelled) return;
      state.pointerX = event.clientX;
      state.pointerY = event.clientY;
      if (!state.dragged && Math.hypot(event.clientX - state.x, event.clientY - state.y) < 5)
        return;
      if (!state.dragged) {
        state.dragged = true;
        latest.current.onStart?.();
        setSelecting(true);
        previousTime = performance.now();
        frame.current = requestAnimationFrame(animate);
      }
      event.preventDefault();
      update();
    };
    const up = () => {
      const state = gesture.current;
      if (!state) return;
      if (state.dragged) {
        suppressClick.current = true;
      } else if (!state.fromRow && !state.additive) {
        latest.current.onChange?.(new Set());
      }
      finish(false);
    };
    const key = (event: KeyboardEvent) => {
      const state = gesture.current;
      if (event.key !== 'Escape' || !state) return;
      event.preventDefault();
      event.stopPropagation();
      state.cancelled = true;
      state.dragged = true;
      finish(true, false);
    };
    const blur = () => finish(true);
    window.addEventListener('mousemove', move, { capture: true });
    window.addEventListener('mouseup', up, { capture: true });
    document.addEventListener('keydown', key, { capture: true });
    window.addEventListener('blur', blur);
    return () => {
      stopFrame();
      gesture.current = null;
      window.removeEventListener('mousemove', move, { capture: true });
      window.removeEventListener('mouseup', up, { capture: true });
      document.removeEventListener('keydown', key, { capture: true });
      window.removeEventListener('blur', blur);
    };
  }, []);

  useEffect(() => {
    gesture.current = null;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setBox(null);
    setSelecting(false);
  }, [scope, options.rowHeight, options.resetToken]);

  const onMouseDownCapture = (event: MouseEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    const scroll = latest.current.getScroller();
    const target = event.target as HTMLElement;
    if (
      event.button !== 0 ||
      !scroll ||
      !latest.current.onChange ||
      !latest.current.ids.length ||
      target.closest(
        'input, textarea, button, select, a, [role="menu"], [contenteditable="true"], [data-el="full-peek"]'
      )
    )
      return;
    const fromRow = Boolean(target.closest(latest.current.faceSelector ?? '[data-clip-id]'));
    if (fromRow && !event.shiftKey) return;
    const rect = scroll.getBoundingClientRect();
    if (event.clientX >= rect.left + scroll.clientWidth) return;
    event.preventDefault();
    event.stopPropagation();
    const original = new Set(latest.current.selectedIds);
    gesture.current = {
      x: event.clientX,
      y: event.clientY,
      originX: event.clientX - rect.left + scroll.scrollLeft,
      originY: event.clientY - rect.top + scroll.scrollTop,
      pointerX: event.clientX,
      pointerY: event.clientY,
      additive: event.ctrlKey || event.metaKey || event.shiftKey,
      fromRow,
      dragged: false,
      cancelled: false,
      original,
      lastSelection: new Set(original),
    };
    latest.current.onStart?.();
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current) return;
    suppressClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  };
  return { box, selecting, onMouseDownCapture, onClickCapture };
}
