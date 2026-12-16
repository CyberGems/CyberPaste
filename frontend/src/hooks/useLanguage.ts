import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTO_LANGUAGE, resolveLanguageSetting } from '../i18n/languages';

/** Language the operating system asks for, reduced to a shipped code. */
export function resolveAutoLanguage(): string {
  return resolveLanguageSetting(
    AUTO_LANGUAGE,
    typeof navigator !== 'undefined' ? navigator.language : null
  );
}

/**
 * Resolve a stored setting into a shipped code.
 *
 * Every path goes through the registry, so a code from an older profile (the
 * removed `ja` and `zh`, or a regional `es-MX`) resolves to a language this
 * build can render instead of reaching i18next unchanged.
 */
export function resolveLanguage(lang?: string | null): string {
  return resolveLanguageSetting(lang, typeof navigator !== 'undefined' ? navigator.language : null);
}

export function useLanguage(language?: string) {
  const { i18n } = useTranslation();

  useEffect(() => {
    // Undefined means the window has not received its settings yet. Resolving
    // it would follow the system language and persist it over the user's
    // choice before the real setting arrives; 'auto' is the explicit way to
    // ask for the system language.
    if (language === undefined) return;
    const target = resolveLanguage(language);
    document.documentElement.lang = target;
    if (i18n.language !== target) {
      i18n.changeLanguage(target);
    }
    localStorage.setItem('cyberpaste_language', target);
  }, [language, i18n]);

  const changeLanguage = useCallback(
    async (newLang: string) => {
      // `auto` resolves before it reaches i18next, so the UI never flashes the
      // fallback language on the way to the system one.
      const target = resolveLanguage(newLang);
      await i18n.changeLanguage(target);
      localStorage.setItem('cyberpaste_language', target);
    },
    [i18n]
  );

  return {
    currentLanguage: i18n.language,
    changeLanguage,
    t: i18n.t,
  };
}
