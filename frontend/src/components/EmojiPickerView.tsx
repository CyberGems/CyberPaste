import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  Clock,
  Smile,
  ThumbsUp,
  Laptop,
  Sparkles,
  ArrowRight,
  Search,
  type LucideIcon,
} from 'lucide-react';
import {
  EMOJI_CATEGORIES,
  EMOJI_LIST,
  emojiBaseOf,
  emojiTones,
  getRecentEmojis,
  saveRecentEmoji,
  searchEmojis,
  type EmojiItem,
} from '../data/emojis';
import Tooltip from './Tooltip';

const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  Clock,
  Smile,
  ThumbsUp,
  Laptop,
  Sparkles,
  ArrowRight,
};

interface EmojiPickerViewProps {
  mode: 'compact' | 'full';
  searchQuery?: string;
  selectedCategory?: string;
  onSelectCategory?: (categoryId: string) => void;
  onPasteEmoji: (emoji: string) => void;
  showCategoryTabs?: boolean;
}

export const EmojiPickerView: React.FC<EmojiPickerViewProps> = ({
  mode,
  searchQuery = '',
  selectedCategory: propCategory,
  onSelectCategory: propOnSelectCategory,
  onPasteEmoji,
  showCategoryTabs = true,
}) => {
  const { t, i18n } = useTranslation();
  // The catalog carries an English name plus a Spanish one; every other
  // shipped locale falls back to the English name for display.
  const emojiName = useCallback(
    (item: EmojiItem) =>
      i18n.language?.toLowerCase().startsWith('es') ? item.nameEs || item.name : item.name,
    [i18n.language]
  );

  const [internalCategory, setInternalCategory] = useState<string>('recent');
  const activeCategory = propCategory !== undefined ? propCategory : internalCategory;
  const setActiveCategory = useCallback(
    (cat: string) => {
      if (propOnSelectCategory) {
        propOnSelectCategory(cat);
      } else {
        setInternalCategory(cat);
      }
    },
    [propOnSelectCategory]
  );

  // Stable snapshot of recent emojis to prevent jumping/missclicks while clicking multiple emojis in 'recent'
  const [frozenRecentEmojis, setFrozenRecentEmojis] = useState<string[]>(() => getRecentEmojis());
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [hoveredEmoji, setHoveredEmoji] = useState<EmojiItem | null>(null);
  /** The exact character the last click inserted: a tone variant, or the base. */
  const [selectedChar, setSelectedChar] = useState<string | null>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  // Refresh recent snapshot only when switching to 'recent' category
  useEffect(() => {
    if (activeCategory === 'recent') {
      setFrozenRecentEmojis(getRecentEmojis());
    }
  }, [activeCategory]);

  // Reset internal category and refresh recents snapshot on view reset
  useEffect(() => {
    const handleReset = () => {
      setInternalCategory('recent');
      setFrozenRecentEmojis(getRecentEmojis());
    };
    window.addEventListener('cyberpaste-reset-view', handleReset);
    return () => window.removeEventListener('cyberpaste-reset-view', handleReset);
  }, []);

  // Compute displayed emojis
  const displayedEmojis = useMemo(() => {
    const query = searchQuery.trim();
    if (query) {
      return searchEmojis(query);
    }

    if (activeCategory === 'recent') {
      // A recent may be a skin-tone variant, which folds into its family row;
      // resolve it so the chip keeps showing the exact emoji that was used.
      const recentsSet = new Set(frozenRecentEmojis.map((char) => emojiBaseOf(char)));
      const matched = EMOJI_LIST.filter((item) => recentsSet.has(item.char));
      // Sort in order of frozenRecentEmojis array
      matched.sort(
        (a, b) =>
          frozenRecentEmojis.findIndex((char) => emojiBaseOf(char) === a.char) -
          frozenRecentEmojis.findIndex((char) => emojiBaseOf(char) === b.char)
      );
      // If no recents recorded yet, return a starter selection
      if (matched.length === 0) {
        return EMOJI_LIST.slice(0, 24);
      }
      return matched;
    }

    return searchEmojis('', activeCategory);
  }, [searchQuery, activeCategory, frozenRecentEmojis]);

  // Reset keyboard selected index when list changes
  useEffect(() => {
    setSelectedIndex(0);
    setHoveredEmoji(displayedEmojis[0] || null);
    setSelectedChar(null);
  }, [displayedEmojis]);

  // Handle keyboard navigation inside emoji grid
  const handleSelectEmoji = useCallback(
    (char: string) => {
      setSelectedChar(char);
      saveRecentEmoji(char);
      onPasteEmoji(char);
    },
    [onPasteEmoji]
  );
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (displayedEmojis.length === 0) return;

      // Measure the real first row: the full grid switches columns at
      // breakpoints, so a hardcoded count sends arrows to the wrong row.
      let cols = mode === 'full' ? 10 : 6;
      const grid = gridContainerRef.current;
      const first = grid?.querySelector<HTMLElement>('[data-emoji-index="0"]');
      if (grid && first) {
        const top = first.offsetTop;
        const measured = Array.from(
          grid.querySelectorAll<HTMLElement>('[data-emoji-index]')
        ).filter((el) => el.offsetTop === top).length;
        if (measured > 0) cols = measured;
      }
      let nextIndex = selectedIndex;

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        nextIndex = (selectedIndex + 1) % displayedEmojis.length;
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        nextIndex = (selectedIndex - 1 + displayedEmojis.length) % displayedEmojis.length;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nextIndex = Math.min(selectedIndex + cols, displayedEmojis.length - 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (selectedIndex < cols) {
          const searchInput = document.getElementById('search-input') as HTMLInputElement;
          if (searchInput) {
            searchInput.focus();
            searchInput.select();
            return;
          }
        }
        nextIndex = Math.max(selectedIndex - cols, 0);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = displayedEmojis[selectedIndex];
        if (item) {
          handleSelectEmoji(item.char);
        }
        return;
      } else {
        return;
      }

      setSelectedIndex(nextIndex);
      setHoveredEmoji(displayedEmojis[nextIndex] || null);

      // Scroll into view
      const targetEl = gridContainerRef.current?.querySelector(`[data-emoji-index="${nextIndex}"]`);
      if (targetEl) {
        targetEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    },
    [displayedEmojis, selectedIndex, mode, handleSelectEmoji]
  );

  return (
    <div
      tabIndex={0}
      data-emoji-grid="true"
      onKeyDown={handleKeyDown}
      className="flex h-full w-full flex-col overflow-hidden bg-background/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {/* Category Pills Bar (Horizontal) */}
      {showCategoryTabs && !searchQuery.trim() && (
        <div className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/40 px-3 py-1.5 backdrop-blur-md">
          {EMOJI_CATEGORIES.map((cat) => {
            const Icon = CATEGORY_ICON_MAP[cat.icon] || Smile;
            const isSelected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={clsx(
                  'flex shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1 text-[11px] font-medium transition-all',
                  isSelected
                    ? 'bg-primary/15 text-primary'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                <Icon size={12} className={isSelected ? 'text-primary' : 'opacity-70'} />
                <span>{t(cat.labelKey)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Emoji Grid */}
      <div
        ref={gridContainerRef}
        className={clsx(
          'flex-1 overflow-y-auto overflow-x-hidden p-2',
          mode === 'full'
            ? 'lg:grid-cols-13 grid grid-cols-7 gap-2 p-4 sm:grid-cols-9 md:grid-cols-11'
            : 'grid grid-cols-6 gap-1 p-2'
        )}
      >
        {displayedEmojis.length === 0 ? (
          <div className="col-span-full flex flex-col items-center justify-center gap-2 py-12 text-center text-muted-foreground">
            <Search size={24} className="opacity-40" />
            <p className="text-xs font-medium">{t('emoji.noResults')}</p>
          </div>
        ) : (
          displayedEmojis.map((item, index) => {
            const isSelected = index === selectedIndex;
            const title = emojiName(item);

            return (
              <Tooltip key={`${item.char}-${index}`} label={title} placement="top">
                <button
                  data-emoji-index={index}
                  type="button"
                  style={{
                    fontFamily:
                      '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif',
                  }}
                  onClick={() => handleSelectEmoji(item.char)}
                  onMouseEnter={() => {
                    setSelectedIndex(index);
                    setHoveredEmoji(item);
                  }}
                  onFocus={() => {
                    setSelectedIndex(index);
                    setHoveredEmoji(item);
                  }}
                  className={clsx(
                    'group relative flex select-none items-center justify-center rounded-xl border border-transparent transition-all duration-150 active:scale-90',
                    mode === 'full'
                      ? 'hover:scale-115 h-12 w-12 text-2xl'
                      : 'h-10 w-10 text-xl hover:scale-110',
                    isSelected ? 'bg-primary/20' : 'hover:bg-accent/60'
                  )}
                >
                  <span>{item.char}</span>
                </button>
              </Tooltip>
            );
          })
        )}
      </div>

      {/* Footer Info Strip */}
      <div className="flex shrink-0 items-center justify-between border-t border-border/40 bg-secondary/30 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2 truncate">
          {hoveredEmoji ? (
            <>
              <span className="text-base leading-none">{selectedChar ?? hoveredEmoji.char}</span>
              <span className="truncate font-medium text-foreground">
                {selectedChar ? t('emoji.tonesTitle') : emojiName(hoveredEmoji)}
              </span>
            </>
          ) : (
            <span className="opacity-70">{t('emoji.hint')}</span>
          )}
        </div>
        {/* Skin tones fold into their family row, so the grid stays scannable;
            the variants stay one click away here. */}
        {hoveredEmoji && hoveredEmoji.tones.length > 0 && (
          <div
            className="flex shrink-0 items-center gap-0.5"
            role="group"
            aria-label={t('emoji.tones')}
          >
            {emojiTones(hoveredEmoji).map((tone) => (
              <button
                key={tone}
                type="button"
                aria-pressed={selectedChar === tone}
                title={t('emoji.tonesTitle')}
                onClick={() => handleSelectEmoji(tone)}
                className={clsx(
                  'flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-base transition-colors',
                  selectedChar === tone ? 'border-primary bg-primary/20' : 'hover:bg-accent/60'
                )}
              >
                {tone}
              </button>
            ))}
          </div>
        )}
        <span className="shrink-0 text-[10px] tabular-nums opacity-60">
          {t('emoji.count', { count: displayedEmojis.length })}
        </span>
      </div>
    </div>
  );
};
