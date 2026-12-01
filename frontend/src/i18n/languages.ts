import registry from './languages.json';
import type { Locale } from 'date-fns';
import { de, enUS, es, fr, it, ptBR } from 'date-fns/locale';

/**
 * Single source of truth for the languages the UI can render.
 *
 * `languages.json` is read by three runtimes: this module (typed, for React),
 * Node scripts (parity and smoke checks) and Rust (`onboarding.rs`, through
 * `include_str!`). Adding a language is one entry there plus its locale file,
 * so the app and every guard agree by construction.
 *
 * `code` is the bare ISO 639-1 code used as the locale file name and the stored
 * setting value. `intlLocale` drives Intl formatting; `dateFnsLocale` names the
 * date-fns locale module, which cannot travel in JSON.
 */
export interface LanguageEntry {
  code: string;
  nativeName: string;
  htmlLang: string;
  intlLocale: string;
  dateFnsLocale: string;
  nsisLanguage: string;
}

interface Registry {
  defaultLanguage: string;
  auto: string;
  languages: LanguageEntry[];
}

const registryData = registry as Registry;

/** Stored value that means "follow the operating system language". */
export const AUTO_LANGUAGE = registryData.auto;

/** Language used when the setting is missing, unknown or unsupported. */
export const DEFAULT_LANGUAGE = registryData.defaultLanguage;

export const LANGUAGES: readonly LanguageEntry[] = registryData.languages;

/** Shipped codes, in menu order. */
export const LANGUAGE_CODES: readonly string[] = LANGUAGES.map((language) => language.code);

/** Bare lowercase language subtag, with the region dropped ("es-419" -> "es"). */
export function baseCode(value?: string | null): string {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase().split(/[-_]/)[0];
}

/** True when `value` names a language the UI ships translations for. */
export function isSupportedLanguage(value?: string | null): boolean {
  return LANGUAGE_CODES.includes(baseCode(value));
}

/** Shipped bare code for `value`, or '' when it is not one of ours. */
export function normalizeLanguage(value?: string | null): string {
  const base = baseCode(value);
  return LANGUAGE_CODES.includes(base) ? base : '';
}

/**
 * Resolve a stored setting (a code or AUTO) into a shipped bare code.
 * `systemLanguage` is used for AUTO and as the last resort.
 */
export function resolveLanguageSetting(
  value?: string | null,
  systemLanguage?: string | null
): string {
  if (!value || value === AUTO_LANGUAGE) {
    return normalizeLanguage(systemLanguage) || DEFAULT_LANGUAGE;
  }
  return normalizeLanguage(value) || normalizeLanguage(systemLanguage) || DEFAULT_LANGUAGE;
}

/** Entry for a code, or the default entry when the code is unknown. */
export function languageInfo(value?: string | null): LanguageEntry {
  return (
    LANGUAGES.find((language) => language.code === normalizeLanguage(value)) ||
    LANGUAGES.find((language) => language.code === DEFAULT_LANGUAGE) ||
    LANGUAGES[0]
  );
}

/** True when `value` may be written to settings. AUTO and every shipped code are valid. */
export function isValidLanguageSetting(value?: string | null): boolean {
  if (value === AUTO_LANGUAGE) return true;
  return isSupportedLanguage(value);
}

/**
 * date-fns locales by the name stored in the registry. date-fns locales are
 * modules, not data, so `languages.json` names one and this map resolves it.
 * `Record<LanguageEntry['dateFnsLocale']` is not usable here because the JSON
 * widens those names to `string`, so an unknown name falls back to English
 * instead of shipping an empty date.
 */
const DATE_FNS_LOCALES: Record<string, Locale> = { de, enUS, es, fr, it, ptBR };

/** date-fns locale for the active language, never undefined. */
export function dateFnsLocale(value?: string | null): Locale {
  return DATE_FNS_LOCALES[languageInfo(value).dateFnsLocale] || enUS;
}
