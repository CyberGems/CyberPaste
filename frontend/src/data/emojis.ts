import rawCatalog from './emoji-catalog.json';
import rawNames from './emoji-names.json';
import { EMOJI_KEYWORD_TRANSLATIONS } from './emojiKeywords';

export {
  EMOJI_CATEGORIES,
  getRecentEmojis,
  saveRecentEmoji,
  getRecentEmojiSearches,
  saveRecentEmojiSearch,
  clearRecentEmojiSearches,
} from './emojiShared';
export type { EmojiCategory } from './emojiShared';

/** Languages whose display names live in `emoji-names.json` (CLDR). */
export const EMOJI_NAME_LANGUAGES = ['de', 'fr', 'it', 'pt'] as const;
export type EmojiNameLanguage = (typeof EMOJI_NAME_LANGUAGES)[number];

export interface EmojiItem {
  char: string;
  name: string;
  nameEs: string;
  /** Localized display names (de/fr/it/pt), keyed by character in the names file. */
  names: Partial<Record<EmojiNameLanguage, string>>;
  category: string;
  /** Skin-tone variants folded under this emoji, base excluded. */
  tones: string[];
  /** Pre-normalized search text built when the catalog was generated. */
  search: string;
}

interface CatalogRow {
  char: string;
  name: string;
  nameEs: string;
  group: number;
  search: string;
  tones: string[];
}

interface CatalogFile {
  version: string;
  license: string;
  groups: string[];
  rows: CatalogRow[];
}

interface EmojiNamesFile {
  version: string;
  license: string;
  source: string;
  names: Record<EmojiNameLanguage, Record<string, string>>;
}

const CATALOG = rawCatalog as CatalogFile;
const EMOJI_NAMES = (rawNames as EmojiNamesFile).names;

/**
 * The Unicode groups the catalog ships, mapped onto this picker's coarser
 * categories. Keeping the user-facing tabs stable matters more than mirroring
 * every Unicode group, and the search box still covers all of them.
 */
const GROUP_TO_CATEGORY: Record<number, string> = {
  0: 'smileys', // Smileys & Emotion
  1: 'gestures', // People & Body
  2: 'symbols', // Animals & Nature
  3: 'symbols', // Food & Drink
  4: 'symbols', // Travel & Places
  5: 'symbols', // Activities
  6: 'work', // Objects
  7: 'symbols', // Symbols
  8: 'arrows', // Flags
};

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * The catalog row, widened with its translated keyword spellings so the search
 * box keeps honouring the language picked in the rest of the UI.
 */
function toItem(row: CatalogRow): EmojiItem {
  const category = GROUP_TO_CATEGORY[row.group] ?? 'symbols';
  const translated: string[] = [];
  for (const keyword of row.search.split(' ')) {
    const entry = EMOJI_KEYWORD_TRANSLATIONS[keyword];
    if (entry) translated.push(...Object.values(entry));
  }
  const names: Partial<Record<EmojiNameLanguage, string>> = {};
  for (const lang of EMOJI_NAME_LANGUAGES) {
    const localized = EMOJI_NAMES[lang][row.char];
    if (localized) names[lang] = localized;
  }
  const extraSearch = [...translated, ...Object.values(names)];
  const search = extraSearch.length
    ? `${row.search} ${normalize(extraSearch.join(' '))}`
    : row.search;
  return {
    char: row.char,
    name: row.name,
    nameEs: row.nameEs,
    names,
    category,
    tones: row.tones,
    search,
  };
}

const ITEMS: EmojiItem[] = CATALOG.rows.map(toItem);
const BY_CHAR = new Map(ITEMS.map((item) => [item.char, item]));
const TONE_TO_BASE = new Map<string, string>();
for (const item of ITEMS) {
  for (const tone of item.tones) TONE_TO_BASE.set(tone, item.char);
}

export const EMOJI_CATALOG_VERSION = CATALOG.version;
export const EMOJI_CATALOG_LICENSE = CATALOG.license;

/** Every emoji, one row per family; `tones` holds the variants. */
export const EMOJI_LIST: EmojiItem[] = ITEMS;

/** The tone variants that belong to an emoji, base first. */
export function emojiTones(item: EmojiItem): string[] {
  return [item.char, ...item.tones];
}

/** The base emoji a tone variant belongs to, or the value itself. */
export function emojiBaseOf(char: string): string {
  return TONE_TO_BASE.get(char) ?? char;
}

/** Look one up by exact character, tone variants included. */
export function findEmoji(char: string): EmojiItem | undefined {
  return BY_CHAR.get(char) ?? BY_CHAR.get(emojiBaseOf(char));
}

/**
 * Emoji search needs the base character, its tone variants and its name in any
 * shipped language. Tone variants keep their family's row, so searching
 * `thumbs up` returns the base and the picker offers its tones.
 */
export function emojiMatches(item: EmojiItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  if (item.char.includes(normalizedQuery)) return true;
  if (item.search.includes(normalizedQuery)) return true;
  return item.tones.some((tone) => tone.includes(normalizedQuery));
}

export function searchEmojis(query: string, category?: string | null): EmojiItem[] {
  const raw = query.trim().toLowerCase();
  // Strip a leading ':' so a typed `:fire` still matches.
  const normalizedQuery = normalize(raw.startsWith(':') ? raw.slice(1) : raw);

  if (normalizedQuery) {
    return ITEMS.filter((item) => emojiMatches(item, normalizedQuery));
  }
  if (category && category !== 'all' && category !== 'recent') {
    return ITEMS.filter((item) => item.category === category);
  }
  return ITEMS;
}

/** Kept for callers that need the raw terms rather than a search result. */
export function emojiSearchTerms(item: EmojiItem): string[] {
  return [
    ...item.name.split(' '),
    item.nameEs,
    ...Object.values(item.names),
    ...item.search.split(' '),
  ];
}

/**
 * The name to show for an emoji in the UI language: Spanish from the catalog,
 * de/fr/it/pt from the CLDR names file, English for everything else (and as
 * the fallback when a localized name is missing).
 */
export function emojiDisplayName(item: EmojiItem, language?: string | null): string {
  const lang = language?.toLowerCase() ?? '';
  if (lang.startsWith('es')) return item.nameEs || item.name;
  for (const code of EMOJI_NAME_LANGUAGES) {
    if (lang.startsWith(code)) return item.names[code] || item.name;
  }
  return item.name;
}
