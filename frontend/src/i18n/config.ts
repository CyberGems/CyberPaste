import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import de from './locales/de.json';
import en from './locales/en.json';
import es from './locales/es.json';
import fr from './locales/fr.json';
import it from './locales/it.json';
import pt from './locales/pt.json';
import { DEFAULT_LANGUAGE, LANGUAGE_CODES } from './languages';

/**
 * Catalogs keyed by language code. The shipped code list comes from
 * `languages.ts`; this file only maps each code to its bundled JSON.
 */
const CATALOGS: Record<string, Record<string, unknown>> = { de, en, es, fr, it, pt };

const resources = Object.fromEntries(
  LANGUAGE_CODES.map((code) => [code, { translation: CATALOGS[code] }])
);

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: DEFAULT_LANGUAGE,
    // Without these, i18next keeps a regional tag such as `es-MX` and the
    // persisted value can drift from the shipped code list.
    supportedLngs: [...LANGUAGE_CODES],
    load: 'languageOnly',
    interpolation: {
      escapeValue: false, // React already escapes
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
      lookupLocalStorage: 'cyberpaste_language',
    },
  });

export default i18n;
