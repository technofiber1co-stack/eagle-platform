'use client';

import { Globe } from 'lucide-react';
import { LOCALE_LABELS, type Locale } from '@/i18n/dictionaries';
import { useI18n } from '@/i18n/I18nProvider';

const LOCALES: Locale[] = ['ar', 'en', 'tr'];

export function LanguageSwitcher() {
  const { locale, setLocale } = useI18n();

  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/80 p-1">
      <Globe className="mx-1.5 h-3.5 w-3.5 text-slate-400" />
      {LOCALES.map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => setLocale(item)}
          className={`rounded-md px-2 py-1 text-xs font-medium transition ${
            locale === item
              ? 'bg-brand-600 text-white shadow-sm'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          {LOCALE_LABELS[item]}
        </button>
      ))}
    </div>
  );
}
