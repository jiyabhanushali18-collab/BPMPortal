// src/i18n.js — English / Gujarati language support.
//
// The English interface text is the translation key, so every screen can keep
// one component tree and the two locale files (src/locales/en/translation.json
// and src/locales/gu/translation.json) hold the wording for each language.
// Components use the `tr()` function from useTranslation() (aliased so it never
// clashes with local variables); helper functions and callbacks use i18nT().
//
// The chosen language is saved in localStorage ('bpm-lang') and kept when the
// page is refreshed, reopened or the person moves between pages. English is the
// default when nothing has been chosen.

import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { useCallback } from 'react';
import en from './locales/en/translation.json';
import gu from './locales/gu/translation.json';

export const LANGUAGES = [
  { code: 'en', name: 'English', flag: '🇬🇧' },
  { code: 'gu', name: 'ગુજરાતી', flag: '🇮🇳' },
];

const STORAGE_KEY = 'bpm-lang';

export function readStoredLanguage() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'gu' ? 'gu' : 'en';
  } catch {
    return 'en';
  }
}

function applyToDocument(lng) {
  const lang = lng === 'gu' ? 'gu' : 'en';
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.documentElement.classList.toggle('lang-gu', lang === 'gu');
  }
  return lang;
}

const initialLanguage = applyToDocument(readStoredLanguage());

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    gu: { translation: gu },
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  // Keys are full English phrases (they contain spaces, dots and colons), so
  // turn off the key/namespace separators and read them literally.
  keySeparator: false,
  nsSeparator: false,
  returnNull: false,
  returnEmptyString: false,
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
  initImmediate: false,
});

i18n.on('languageChanged', (lng) => {
  const lang = lng === 'gu' ? 'gu' : 'en';
  applyToDocument(lang);
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* storage unavailable: the choice still applies for this visit */
  }
});

export function changeLanguage(lng) {
  if (lng !== 'gu' && lng !== 'en') return Promise.resolve();
  if (i18n.language === lng) return Promise.resolve();
  return i18n.changeLanguage(lng);
}

// Function form for helpers, callbacks and option lists (no React hook).
// Non-text values (numbers, React elements, null) are returned unchanged, so a
// wrapped prop that holds markup or a figure never turns into "[object Object]".
export const i18nT = (key, options) => (typeof key === 'string' ? i18n.t(key, options) : key);

// Hook form used by components: const tr = useTr();
// Keeps the component subscribed, so it re-renders when the language changes,
// and translates plain text only.
export function useTr() {
  const { t } = useTranslation();
  return useCallback((key, options) => (typeof key === 'string' ? t(key, options) : key), [t]);
}

export default i18n;
