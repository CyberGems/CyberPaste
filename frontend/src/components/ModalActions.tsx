import { useEffect, type RefObject } from 'react';

export function EnterGlyph({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex ${
        compact ? 'h-4 px-1 text-[9px]' : 'h-5 px-1.5 text-[10px]'
      } items-center justify-center rounded-[4px] border border-current leading-tight opacity-85`}
    >
      <svg
        className={`${compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} flex-none`}
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2 10.5 L7 5.2 L4.8 9 L14.6 9 L14.6 2.5 L17.4 2.5 L17.4 9 A2.8 2.8 0 0 1 14.6 11.8 L4.8 11.8 L7 15.8 Z"
          fill="currentColor"
          stroke="none"
        />
      </svg>
    </span>
  );
}

export function EscGlyph({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex ${
        compact ? 'h-4 px-1 text-[9px]' : 'h-5 px-1.5 text-[10px]'
      } items-center justify-center rounded-[4px] border border-current font-bold leading-tight tracking-wide opacity-85`}
    >
      Esc
    </span>
  );
}

export function SpaceGlyph({
  label = 'Space',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <span
      className={`inline-flex ${
        compact ? 'h-4 min-w-[2.75rem] px-1 text-[9px]' : 'h-5 min-w-[3.25rem] px-1.5 text-[10px]'
      } items-center justify-center rounded-[4px] border border-current text-center font-bold leading-tight tracking-wide opacity-85`}
    >
      {label}
    </span>
  );
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Focus trap + restore for dialog panels. On mount it moves focus to the
 * first focusable control (unless focus is already inside, e.g. an
 * autofocused input), keeps Tab cycling inside the panel, optionally owns
 * Escape (capture phase, so window-level handlers behind the dialog never
 * see it), and restores focus to the opener on unmount.
 */
export function useDialogFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  {
    enabled = true,
    onEscape,
    initialFocus = 'first',
  }: {
    enabled?: boolean;
    onEscape?: () => void;
    initialFocus?: 'first' | 'container' | 'none';
  } = {}
) {
  useEffect(() => {
    if (!enabled) return;
    const container = containerRef.current;
    if (!container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.getClientRects().length > 0
      );

    if (initialFocus !== 'none' && !container.contains(document.activeElement)) {
      const first = initialFocus === 'container' ? null : focusables()[0];
      (first ?? container).focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onEscape) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onEscape();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement as HTMLElement | null;
      const index = active ? items.indexOf(active) : -1;
      if (event.getModifierState('Shift')) {
        if (index <= 0) {
          event.preventDefault();
          items[items.length - 1].focus({ preventScroll: true });
        }
      } else if (index === -1 || index === items.length - 1) {
        event.preventDefault();
        items[0].focus({ preventScroll: true });
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (
        previouslyFocused &&
        previouslyFocused !== document.body &&
        previouslyFocused.isConnected
      ) {
        try {
          previouslyFocused.focus({ preventScroll: true });
        } catch {
          /* opener already gone */
        }
      }
    };
  }, [containerRef, enabled, initialFocus, onEscape]);
}

export function useModalKeys({
  enabled,
  onEsc,
  onEnter,
  onSpace,
}: {
  enabled: boolean;
  onEsc?: () => void;
  onEnter?: () => void;
  onSpace?: () => void;
}) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      // Never steal Enter from a focused control that activates natively;
      // this holds even in dialogs that predate role="dialog".
      const isButton = Boolean(target?.closest('button, a[href], [role="button"]'));
      const isSpaceKey =
        event.code === 'Space' ||
        event.key === ' ' ||
        event.key === 'Spacebar' ||
        event.key.toLowerCase() === 'space';

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onEsc?.();
        return;
      }

      if (onEnter && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        if (isButton || target?.tagName === 'SELECT' || target?.isContentEditable) return;
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onEnter?.();
        return;
      }

      if (
        onSpace &&
        isSpaceKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !isButton &&
        target?.tagName !== 'INPUT' &&
        target?.tagName !== 'TEXTAREA' &&
        target?.tagName !== 'SELECT'
      ) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onSpace();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, onEnter, onEsc, onSpace]);
}
