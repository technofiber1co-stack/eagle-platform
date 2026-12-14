'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { VortexLogo } from '@/components/AppShell';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useI18n } from '@/i18n/I18nProvider';
import { wispApi } from '@/lib/api';

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await wispApi.login(username.trim(), password);
      if (res.user.primary_role === 'wisp-field-tech') {
        router.replace('/tech');
      } else {
        router.replace('/');
      }
    } catch {
      setError(t.invalidCredentials);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="dot-grid flex min-h-screen flex-col items-center justify-center bg-[#0b0c0e] px-4 py-8">
      <div className="mb-5">
        <LanguageSwitcher />
      </div>

      <div className="w-full max-w-sm rounded border border-[#242832] bg-[#131519] p-6 shadow-2xl">
        <div className="mb-6 flex items-center gap-3 border-b border-[#242832] pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded border border-brand-500/40 bg-brand-500/15">
            <VortexLogo />
          </div>
          <div>
            <h1 className="font-mono text-lg font-bold text-white">{t.brandName}</h1>
            <p className="text-xs text-zinc-400">{t.brandSubtitle}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              {t.username}
            </label>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded border border-[#2d323e] bg-[#07080a] px-3 py-2 text-xs text-white outline-none transition focus:border-brand-500"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              {t.password}
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded border border-[#2d323e] bg-[#07080a] px-3 py-2 text-xs text-white outline-none transition focus:border-brand-500"
            />
          </div>

          {error && (
            <div className="rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded bg-brand-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-600 disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? t.signingIn : t.signIn}
          </button>
        </form>
      </div>
    </div>
  );
}
