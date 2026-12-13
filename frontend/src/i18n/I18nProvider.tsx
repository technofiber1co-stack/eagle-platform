'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { dictionaries, LOCALE_DIR, type Locale } from './dictionaries';

interface I18nContextValue {
  locale: Locale;
  dir: 'rtl' | 'ltr';
  t: (typeof dictionaries)[Locale];
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const STORAGE_KEY = 'wisp_locale';

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>('ar');

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY) as Locale | null;
    if (saved && saved in dictionaries) {
      setLocaleState(saved);
    }
  }, []);

  useEffect(() => {
    const dir = LOCALE_DIR[locale];
    document.documentElement.lang = locale;
    document.documentElement.dir = dir;
    window.localStorage.setItem(STORAGE_KEY, locale);
  }, [locale]);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
  };

  return (
    <I18nContext.Provider
      value={{
        locale,
        dir: LOCALE_DIR[locale],
        t: dictionaries[locale],
        setLocale,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
