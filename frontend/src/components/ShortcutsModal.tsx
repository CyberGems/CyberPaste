import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Search, X } from 'lucide-react';
import { ContextMenu } from './ContextMenu';
import { EscGlyph, useDialogFocusTrap } from './ModalActions';
import { ModalIcon } from './ModalIcon';
import Tooltip from './Tooltip';
import { useTextFieldContextMenu } from '../hooks/useTextFieldContextMenu';
import { OPEN_SHORTCUTS_CHORD, resolveShortcutSheet } from '../lib/shortcutsSheet';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Current global show/hide hotkey; undefined while settings load shows the default. */
  hotkey?: string;
  /** Current view-toggle hotkey; undefined while settings load shows the default. */
  viewModeHotkey?: string;
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function KeyChips({ chord }: { chord: string }) {
  const parts = chord.split('+');
  return (
    <span className="inline-flex items-center gap-1">
      {parts.map((part, index) => (
        <span key={`${part}-${index}`} className="inline-flex items-center gap-1">
          {index > 0 && (
            <span className="text-[10px] text-muted-foreground/50" aria-hidden="true">
              +
            </span>
          )}
          <kbd className="inline-flex h-5 min-w-[22px] items-center justify-center rounded border border-border bg-secondary/70 px-1.5 font-mono text-[10px] font-semibold leading-none text-foreground shadow-sm">
            {part}
          </kbd>
        </span>
      ))}
    </span>
  );
}

export function ShortcutsModal({ isOpen, onClose, hotkey, viewModeHotkey }: ShortcutsModalProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const titleId = useId();
  const subtitleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Escape is owned by the shared trap. Keep its callback stable so the trap
  // does not re-run (and lose its opener) while the user types.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const queryRef = useRef(query);
  queryRef.current = query;

  const { menuPos, options, closeMenu, onContextMenu, handleChange, resetHistory } =
    useTextFieldContextMenu(searchInputRef, query, setQuery);
  const menuPosRef = useRef(menuPos);
  menuPosRef.current = menuPos;
  const closeMenuRef = useRef(closeMenu);
  closeMenuRef.current = closeMenu;

  const handleEscape = useCallback(() => {
    if (menuPosRef.current) {
      closeMenuRef.current();
      return;
    }
    if (queryRef.current.trim()) {
      setQuery('');
      return;
    }
    onCloseRef.current();
  }, []);

  // Capture the opener before focusing the search field (initialFocus none;
  // the effect below runs after the trap has recorded document.activeElement).
  useDialogFocusTrap(panelRef, {
    enabled: isOpen,
    onEscape: handleEscape,
    initialFocus: 'none',
  });

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    resetHistory('');
    searchInputRef.current?.focus({ preventScroll: true });
  }, [isOpen, resetHistory]);

  const resolvedGroups = useMemo(
    () => resolveShortcutSheet({ hotkey, viewModeHotkey }),
    [hotkey, viewModeHotkey]
  );
  const needle = normalize(query.trim());
  const groups = useMemo(
    () =>
      resolvedGroups
        .map((group) => {
          const entries = group.entries
            .map((entry) => ({
              id: entry.id,
              label: t(entry.labelKey),
              chords: entry.chords,
            }))
            .filter((entry) => {
              if (!needle) return true;
              return (
                normalize(entry.label).includes(needle) ||
                entry.chords.some((chord) => normalize(chord).includes(needle))
              );
            });
          return { id: group.id, label: t(group.labelKey), entries };
        })
        .filter((group) => group.entries.length > 0),
    [needle, resolvedGroups, t]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm duration-200 animate-in fade-in sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitleId}
        tabIndex={-1}
        data-shortcuts-sheet="true"
        className="flex max-h-[calc(100vh-16px)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-primary/20 bg-card text-foreground shadow-[0_0_20px_rgba(var(--primary-rgb),0.07),0_20px_50px_rgba(0,0,0,0.55)] outline-none duration-200 animate-in zoom-in-95 sm:rounded-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            <ModalIcon className="mt-0.5 h-9 w-9">
              <Keyboard size={17} />
            </ModalIcon>
            <div className="min-w-0">
              <h2
                id={titleId}
                className="text-base font-bold tracking-tight text-foreground sm:text-lg"
              >
                {t('shortcutsSheet.title')}
              </h2>
              <p id={subtitleId} className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {t('shortcutsSheet.subtitle')}
              </p>
            </div>
          </div>
          <Tooltip label={t('common.close')} placement="bottom">
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X size={16} />
            </button>
          </Tooltip>
        </div>

        <div className="flex shrink-0 border-b border-border px-4 py-2.5 sm:px-5" role="search">
          <div className="search-field flex min-w-0 flex-1 items-center gap-2 rounded-lg px-3 py-1.5">
            <Search size={14} className="search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={handleChange}
              onContextMenu={onContextMenu}
              placeholder={t('shortcutsSheet.searchPlaceholder')}
              aria-label={t('shortcutsSheet.searchLabel')}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground"
            />
            {query && (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label={t('shortcutsSheet.clearSearch')}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-accent hover:text-foreground"
              >
                <X size={13} />
              </button>
            )}
            <span className="search-underline" aria-hidden="true" />
          </div>
        </div>

        <div className="custom-scrollbar flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {groups.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {t('shortcutsSheet.noResults')}
            </p>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <section key={group.id} aria-label={group.label}>
                  <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-primary/90">
                    {group.label}
                  </h3>
                  <dl className="divide-y divide-border/60 rounded-lg border border-border/70 bg-background/40">
                    {group.entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-start justify-between gap-4 px-3 py-2"
                      >
                        <dt className="min-w-0 text-[13px] font-medium leading-snug text-foreground/90">
                          {entry.label}
                        </dt>
                        <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                          {entry.chords.length === 0 ? (
                            <span className="text-[11px] italic text-muted-foreground/70">
                              {t('shortcutsSheet.notSet')}
                            </span>
                          ) : (
                            entry.chords.map((chord, index) => (
                              <span
                                key={`${chord}-${index}`}
                                className="inline-flex items-center gap-1.5"
                              >
                                {index > 0 && (
                                  <span
                                    className="text-[10px] text-muted-foreground/50"
                                    aria-hidden="true"
                                  >
                                    /
                                  </span>
                                )}
                                <KeyChips chord={chord} />
                              </span>
                            ))
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/40 px-4 py-2.5 sm:px-5">
          <span className="text-[11px] text-muted-foreground/80">
            {t('shortcutsSheet.footerHint', { hotkey: OPEN_SHORTCUTS_CHORD })}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center gap-2 rounded-lg border border-border bg-transparent px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('common.close')}
            <EscGlyph compact />
          </button>
        </div>

        {menuPos && (
          <ContextMenu x={menuPos.x} y={menuPos.y} options={options} onClose={closeMenu} />
        )}
      </div>
    </div>
  );
}
