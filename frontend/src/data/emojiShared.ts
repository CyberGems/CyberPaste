/**
 * Emoji categories and the bits of state that do not need the catalog.
 *
 * Kept apart from `emojis.ts` on purpose: the tab bar and the app shell only
 * need these, while the catalog is ~420 KB of rows. Importing this module from
 * the shell keeps the catalog in the picker's own chunk, so it loads the first
 * time the picker opens instead of on every launch.
 */
export interface EmojiCategory {
  id: string;
  labelKey: string;
  icon: string;
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  { id: 'recent', labelKey: 'emoji.categories.recent', icon: 'Clock' },
  { id: 'smileys', labelKey: 'emoji.categories.smileys', icon: 'Smile' },
  { id: 'gestures', labelKey: 'emoji.categories.gestures', icon: 'ThumbsUp' },
  { id: 'work', labelKey: 'emoji.categories.work', icon: 'Laptop' },
  { id: 'symbols', labelKey: 'emoji.categories.symbols', icon: 'Sparkles' },
  { id: 'arrows', labelKey: 'emoji.categories.arrows', icon: 'ArrowRight' },
];

const RECENT_KEY = 'cyberpaste_recent_emojis';
const MAX_RECENTS = 28;

export function getRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) {
      return ['👍', '✅', '🔥', '🚀', '✨', '💡', '❤️', '👀', '⭐', '👏', '🎉', '💯'];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return ['👍', '✅', '🔥', '🚀', '✨', '💡', '❤️', '👀'];
  }
}

export function saveRecentEmoji(char: string): string[] {
  try {
    const current = getRecentEmojis().filter((c) => c !== char);
    const updated = [char, ...current].slice(0, MAX_RECENTS);
    localStorage.setItem(RECENT_KEY, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('cyberpaste-recent-emojis-changed', { detail: updated }));
    return updated;
  } catch {
    return [char];
  }
}

const RECENT_EMOJI_SEARCHES_KEY = 'cyberpaste_recent_emoji_searches';
const MAX_SEARCH_HISTORY = 10;

export function getRecentEmojiSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_EMOJI_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentEmojiSearch(query: string): string[] {
  const q = query.trim();
  if (!q) return getRecentEmojiSearches();
  try {
    const current = getRecentEmojiSearches().filter((s) => s.toLowerCase() !== q.toLowerCase());
    const updated = [q, ...current].slice(0, MAX_SEARCH_HISTORY);
    localStorage.setItem(RECENT_EMOJI_SEARCHES_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [q];
  }
}

export function clearRecentEmojiSearches(): void {
  try {
    localStorage.removeItem(RECENT_EMOJI_SEARCHES_KEY);
  } catch {
    /* storage may be unavailable */
  }
}
