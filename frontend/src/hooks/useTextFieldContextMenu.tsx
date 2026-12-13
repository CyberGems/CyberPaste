import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { ClipboardPaste, Copy, Redo2, Scissors, TextSelect, Trash2, Undo2 } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import type { ContextMenuOption } from '../components/ContextMenu';

type TextFieldElement = HTMLInputElement | HTMLTextAreaElement;

interface HistoryState {
  stack: string[];
  index: number;
}

interface SelectionSnapshot {
  start: number;
  end: number;
  selected: string;
  current: string;
}

async function clipboardWrite(text: string) {
  try {
    await invoke('write_clipboard_text', { text });
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

async function clipboardRead(): Promise<string> {
  try {
    return await invoke<string>('read_clipboard_text');
  } catch {
    return navigator.clipboard.readText();
  }
}

export function useTextFieldContextMenu(
  fieldRef: RefObject<TextFieldElement | null>,
  value: string,
  setValue: (next: string) => void
) {
  const { t } = useTranslation();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [snapshot, setSnapshot] = useState<SelectionSnapshot | null>(null);
  const [clipboardAvailable, setClipboardAvailable] = useState(false);
  useEffect(() => {
    const closeOnViewReset = () => setMenuPos(null);
    window.addEventListener('cyberpaste-reset-view', closeOnViewReset);
    return () => window.removeEventListener('cyberpaste-reset-view', closeOnViewReset);
  }, []);
  const historyRef = useRef<HistoryState>({ stack: [value], index: 0 });
  const clipboardTextRef = useRef<string | null>(null);

  const resetHistory = useCallback((initial: string) => {
    historyRef.current = { stack: [initial], index: 0 };
  }, []);

  const commit = useCallback(
    (next: string, recordHistory: boolean) => {
      if (recordHistory) {
        const h = historyRef.current;
        const truncated = h.stack.slice(0, h.index + 1);
        if (truncated[truncated.length - 1] !== next) {
          truncated.push(next);
          if (truncated.length > 120) truncated.shift();
          h.stack = truncated;
          h.index = truncated.length - 1;
        }
      }
      setValue(next);
    },
    [setValue]
  );

  const restoreSelection = useCallback(
    (start: number, end: number) => {
      requestAnimationFrame(() => {
        const el = fieldRef.current;
        if (!el) return;
        el.focus();
        try {
          el.setSelectionRange(start, end);
        } catch {
          /* some input types reject selection */
        }
      });
    },
    [fieldRef]
  );

  const replaceRange = useCallback(
    (start: number, end: number, insertion: string, current: string) => {
      const next = current.slice(0, start) + insertion + current.slice(end);
      commit(next, true);
      const caret = start + insertion.length;
      restoreSelection(caret, caret);
    },
    [commit, restoreSelection]
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<TextFieldElement>) => {
      commit(e.target.value, true);
    },
    [commit]
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = fieldRef.current;
      const current = el?.value ?? value;
      const start = el?.selectionStart ?? 0;
      const end = el?.selectionEnd ?? 0;
      setSnapshot({
        start,
        end,
        selected: current.slice(start, end),
        current,
      });
      clipboardTextRef.current = null;
      setClipboardAvailable(false);
      setMenuPos({ x: e.clientX, y: e.clientY });
      void clipboardRead()
        .then((text) => {
          clipboardTextRef.current = text;
          setClipboardAvailable(text.length > 0);
        })
        .catch(() => {
          clipboardTextRef.current = null;
          setClipboardAvailable(false);
        });
    },
    [fieldRef, value]
  );

  const closeMenu = useCallback(() => {
    setMenuPos(null);
    setSnapshot(null);
    clipboardTextRef.current = null;
    setClipboardAvailable(false);
  }, []);

  const options: ContextMenuOption[] = (() => {
    if (!snapshot) return [];
    const { start, end, selected, current } = snapshot;
    const hasSelection = end > start;
    const h = historyRef.current;
    const canUndo = h.index > 0;
    const canRedo = h.index < h.stack.length - 1;

    return [
      {
        label: t('contextMenu.undo'),
        icon: <Undo2 size={14} />,
        disabled: !canUndo,
        onClick: () => {
          if (!canUndo) return;
          h.index -= 1;
          const prev = h.stack[h.index];
          commit(prev, false);
          restoreSelection(prev.length, prev.length);
        },
      },
      {
        label: t('contextMenu.redo'),
        icon: <Redo2 size={14} />,
        disabled: !canRedo,
        onClick: () => {
          if (!canRedo) return;
          h.index += 1;
          const next = h.stack[h.index];
          commit(next, false);
          restoreSelection(next.length, next.length);
        },
      },
      {
        label: t('contextMenu.cut'),
        icon: <Scissors size={14} />,
        disabled: !hasSelection,
        onClick: async () => {
          if (!hasSelection) return;
          try {
            await clipboardWrite(selected);
          } catch {
            /* still delete selection locally */
          }
          replaceRange(start, end, '', current);
        },
      },
      {
        label: t('contextMenu.copy'),
        icon: <Copy size={14} />,
        disabled: !hasSelection,
        onClick: async () => {
          if (!hasSelection) return;
          try {
            await clipboardWrite(selected);
          } catch {
            /* ignore */
          }
        },
      },
      {
        label: t('contextMenu.paste'),
        icon: <ClipboardPaste size={14} />,
        disabled: !clipboardAvailable,
        onClick: () => {
          const text = clipboardTextRef.current;
          if (text === null) return;
          replaceRange(start, end, text, current);
        },
      },
      {
        label: t('contextMenu.selectAll'),
        icon: <TextSelect size={14} />,
        disabled: current.length === 0,
        onClick: () => {
          restoreSelection(0, current.length);
        },
      },
      {
        label: t('contextMenu.delete'),
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: !hasSelection,
        onClick: () => {
          if (!hasSelection) return;
          replaceRange(start, end, '', current);
        },
      },
    ];
  })();

  return {
    menuPos,
    options,
    closeMenu,
    onContextMenu,
    handleChange,
    resetHistory,
  };
}

type FieldElement = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

interface DelegatedSnapshot {
  el: FieldElement;
  start: number;
  end: number;
  selected: string;
  current: string;
}

// Input types whose value is not free text; they keep their native handling.
const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'file',
  'range',
  'color',
  'hidden',
  'submit',
  'button',
  'reset',
  'image',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
]);

function fieldValue(el: FieldElement): string {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    ? el.value
    : (el.textContent ?? '');
}

/**
 * Sets a field's value bypassing React's value tracker, then dispatches a
 * bubbling `input` event so the owner's onChange runs with the new value.
 */
function applyFieldValue(el: FieldElement, next: string) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto =
      el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, next);
    else el.value = next;
  } else {
    el.textContent = next;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function restoreFieldSelection(el: FieldElement, start: number, end: number) {
  requestAnimationFrame(() => {
    if (!el.isConnected) return;
    el.focus();
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      try {
        el.setSelectionRange(start, end);
      } catch {
        /* some input types reject selection */
      }
    }
  });
}

/**
 * Delegated variant for surfaces with many fields (Settings, App Lock):
 * attach `onContextMenu` to the surface container and render one menu.
 * Actions operate on the field that opened the menu and notify React
 * through a bubbling input event; undo/redo history is kept per field.
 */
export function useDelegatedTextFieldContextMenu() {
  const { t } = useTranslation();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [snapshot, setSnapshot] = useState<DelegatedSnapshot | null>(null);
  const [clipboardAvailable, setClipboardAvailable] = useState(false);
  const historyRef = useRef(new WeakMap<FieldElement, HistoryState>());
  const clipboardTextRef = useRef<string | null>(null);

  useEffect(() => {
    const closeOnViewReset = () => setMenuPos(null);
    window.addEventListener('cyberpaste-reset-view', closeOnViewReset);
    return () => window.removeEventListener('cyberpaste-reset-view', closeOnViewReset);
  }, []);

  const historyFor = useCallback((el: FieldElement, current: string): HistoryState => {
    const map = historyRef.current;
    let h = map.get(el);
    if (!h) {
      h = { stack: [current], index: 0 };
      map.set(el, h);
      return h;
    }
    if (h.stack[h.index] !== current) {
      const truncated = h.stack.slice(0, h.index + 1);
      truncated.push(current);
      h.stack = truncated;
      h.index = truncated.length - 1;
    }
    return h;
  }, []);

  const commit = useCallback(
    (el: FieldElement, next: string, recordHistory: boolean) => {
      if (recordHistory) {
        const h = historyFor(el, fieldValue(el));
        if (h.stack[h.index] !== next) {
          const truncated = h.stack.slice(0, h.index + 1);
          truncated.push(next);
          if (truncated.length > 120) truncated.shift();
          h.stack = truncated;
          h.index = truncated.length - 1;
        }
      }
      applyFieldValue(el, next);
    },
    [historyFor]
  );

  const replaceRange = useCallback(
    (snap: DelegatedSnapshot, insertion: string) => {
      const next = snap.current.slice(0, snap.start) + insertion + snap.current.slice(snap.end);
      commit(snap.el, next, true);
      const caret = snap.start + insertion.length;
      restoreFieldSelection(snap.el, caret, caret);
    },
    [commit]
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const el = target?.closest(
        'input, textarea, [contenteditable="true"]'
      ) as FieldElement | null;
      if (!el) return;
      if (el instanceof HTMLInputElement) {
        if (el.disabled || el.readOnly || NON_TEXT_INPUT_TYPES.has(el.type)) return;
      } else if (el instanceof HTMLTextAreaElement) {
        if (el.disabled || el.readOnly) return;
      } else if (!el.isContentEditable) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      const current = fieldValue(el);
      let start: number;
      let end: number;
      let selected: string;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        start = el.selectionStart ?? current.length;
        end = el.selectionEnd ?? start;
        selected = current.slice(start, end);
      } else {
        selected = window.getSelection()?.toString() ?? '';
        start = selected ? Math.max(0, current.indexOf(selected)) : current.length;
        end = start + selected.length;
      }
      historyFor(el, current);
      setSnapshot({ el, start, end, selected, current });
      clipboardTextRef.current = null;
      setClipboardAvailable(false);
      setMenuPos({ x: e.clientX, y: e.clientY });
      void clipboardRead()
        .then((text) => {
          clipboardTextRef.current = text;
          setClipboardAvailable(text.length > 0);
        })
        .catch(() => {
          clipboardTextRef.current = null;
          setClipboardAvailable(false);
        });
    },
    [historyFor]
  );

  const closeMenu = useCallback(() => {
    setMenuPos(null);
    setSnapshot(null);
    clipboardTextRef.current = null;
    setClipboardAvailable(false);
  }, []);

  const options: ContextMenuOption[] = (() => {
    if (!snapshot) return [];
    const { el, start, end, selected, current } = snapshot;
    const hasSelection = end > start;
    const h = historyRef.current.get(el) ?? { stack: [current], index: 0 };
    const canUndo = h.index > 0;
    const canRedo = h.index < h.stack.length - 1;

    return [
      {
        label: t('contextMenu.undo'),
        icon: <Undo2 size={14} />,
        disabled: !canUndo,
        onClick: () => {
          if (!canUndo) return;
          const live = historyRef.current.get(el);
          if (!live) return;
          live.index -= 1;
          const prev = live.stack[live.index];
          commit(el, prev, false);
          restoreFieldSelection(el, prev.length, prev.length);
        },
      },
      {
        label: t('contextMenu.redo'),
        icon: <Redo2 size={14} />,
        disabled: !canRedo,
        onClick: () => {
          if (!canRedo) return;
          const live = historyRef.current.get(el);
          if (!live) return;
          live.index += 1;
          const next = live.stack[live.index];
          commit(el, next, false);
          restoreFieldSelection(el, next.length, next.length);
        },
      },
      {
        label: t('contextMenu.cut'),
        icon: <Scissors size={14} />,
        disabled: !hasSelection,
        onClick: async () => {
          if (!hasSelection) return;
          try {
            await clipboardWrite(selected);
          } catch {
            /* still delete selection locally */
          }
          replaceRange(snapshot, '');
        },
      },
      {
        label: t('contextMenu.copy'),
        icon: <Copy size={14} />,
        disabled: !hasSelection,
        onClick: async () => {
          if (!hasSelection) return;
          try {
            await clipboardWrite(selected);
          } catch {
            /* ignore */
          }
        },
      },
      {
        label: t('contextMenu.paste'),
        icon: <ClipboardPaste size={14} />,
        disabled: !clipboardAvailable,
        onClick: () => {
          const text = clipboardTextRef.current;
          if (text === null) return;
          replaceRange(snapshot, text);
        },
      },
      {
        label: t('contextMenu.selectAll'),
        icon: <TextSelect size={14} />,
        disabled: current.length === 0,
        onClick: () => restoreFieldSelection(el, 0, current.length),
      },
      {
        label: t('contextMenu.delete'),
        icon: <Trash2 size={14} />,
        danger: true,
        disabled: !hasSelection,
        onClick: () => {
          if (!hasSelection) return;
          replaceRange(snapshot, '');
        },
      },
    ];
  })();

  return { menuPos, options, closeMenu, onContextMenu };
}
