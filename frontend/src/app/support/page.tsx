'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plus, RefreshCw, Search, Terminal, Ticket, Wrench } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useI18n } from '@/i18n/I18nProvider';
import { getStoredToken, wispApi } from '@/lib/api';
import type {
  AuthUser,
  AutoDiagnoseResponse,
  SupportInstallation,
  SupportTicket,
} from '@/lib/types';

const STAGES = [
  'programming',
  'customer',
  'installation_manager',
  'field',
  'review',
  'archived',
] as const;

export default function SupportPage() {
  const { t } = useI18n();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<'tickets' | 'installations'>('tickets');
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [installs, setInstalls] = useState<SupportInstallation[]>([]);
  const [stageFilter, setStageFilter] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(null);
  const [autoDiag, setAutoDiag] = useState<AutoDiagnoseResponse | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stageLabel = (st: string): string => {
    switch (st) {
      case 'programming':
        return t.stageProgramming;
      case 'customer':
        return t.stageCustomer;
      case 'installation_manager':
        return t.stageInstallationManager;
      case 'field':
        return t.stageField;
      case 'review':
        return t.stageReview;
      case 'archived':
        return t.stageArchived;
      default:
        return st;
    }
  };

  const workStateLabel = (state?: string): string => {
    switch (state) {
      case 'received':
        return t.workReceived;
      case 'working':
        return t.workWorking;
      case 'completed':
        return t.workCompleted;
      default:
        return t.workPending;
    }
  };

  // Create form state
  const [subject, setSubject] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [tower, setTower] = useState('');
  const [subUsername, setSubUsername] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const meRes = user ? { user } : await wispApi.me();
      if (!user) {
        if (meRes.user.primary_role === 'wisp-field-tech') {
          router.replace('/tech');
          return;
        }
        setUser(meRes.user);
      }

      const [tRes, iRes] = await Promise.all([
        wispApi.tickets({ stage: stageFilter || undefined, search: search || undefined }),
        wispApi.installations(),
      ]);
      setTickets(tRes.tickets);
      setInstalls(iRes.installations);
    } catch {
      router.replace('/login');
    } finally {
      setLoading(false);
    }
  }, [router, search, stageFilter, user]);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace('/login');
      return;
    }
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageFilter]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim()) return;
    setErrorMsg(null);
    try {
      await wispApi.createTicket({
        subject: subject.trim(),
        customer_name: customerName.trim() || null,
        phone: phone.trim() || null,
        tower: tower.trim() || null,
        subscriber_username: subUsername.trim() || null,
      });
      setSubject('');
      setCustomerName('');
      setPhone('');
      setTower('');
      setSubUsername('');
      setShowCreate(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create ticket');
    }
  };

  const handleCreateInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !phone.trim()) return;
    setErrorMsg(null);
    try {
      await wispApi.createInstallation({
        customer_name: customerName.trim(),
        phone: phone.trim(),
        location: tower.trim() || null,
        subscriber_username: subUsername.trim() || null,
        installation_date: new Date().toISOString().slice(0, 10),
      });
      setCustomerName('');
      setPhone('');
      setTower('');
      setSubUsername('');
      setShowCreate(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create installation');
    }
  };

  const handleAck = async (itemCode: string, ev: 'received' | 'started' | 'completed') => {
    setErrorMsg(null);
    try {
      await wispApi.ackWork(itemCode, ev);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Acknowledge failed');
    }
  };

  const handleStageChange = async (ticketId: number, stage: string) => {
    setErrorMsg(null);
    try {
      const res = await wispApi.updateTicket(ticketId, { stage });
      setSelectedTicket(res.ticket);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Stage update failed');
    }
  };

  const handleTicketDiagnose = async (ticket: SupportTicket) => {
    if (!ticket.device_id && !ticket.subscriber_username) return;
    setErrorMsg(null);
    try {
      const res = await wispApi.autoDiagnose({
        ...(ticket.device_id ? { device_id: ticket.device_id } : {}),
        ...(ticket.subscriber_username ? { subscriber_username: ticket.subscriber_username } : {}),
      });
      setAutoDiag(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Auto-diagnose failed');
    }
  };

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0c0e] text-xs text-zinc-400">
        {t.loading}
      </div>
    );
  }

  return (
    <AppShell user={user}>
      <div className="space-y-3 text-xs">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#242832] bg-[#131519] px-3 py-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('tickets')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold ${
                tab === 'tickets' ? 'bg-brand-500 text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Ticket className="h-3.5 w-3.5" />
              {t.ticketsTab} ({tickets.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('installations')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 font-semibold ${
                tab === 'installations'
                  ? 'bg-brand-500 text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Wrench className="h-3.5 w-3.5" />
              {t.installationsTab} ({installs.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1 rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
            >
              <Plus className="h-3.5 w-3.5" />
              {tab === 'tickets' ? t.newTicketBtn : t.newInstallBtn}
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] px-2.5 py-1.5 text-zinc-200 hover:border-brand-500"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              {t.refresh}
            </button>
          </div>
        </div>

        {/* Manual Creation Form */}
        {errorMsg && (
          <div className="rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-rose-200">
            {errorMsg}
          </div>
        )}

        {showCreate && (
          <form
            onSubmit={tab === 'tickets' ? handleCreateTicket : handleCreateInstall}
            className="grid gap-2 rounded border border-[#242832] bg-[#131519] p-3 sm:grid-cols-5"
          >
            {tab === 'tickets' && (
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder={t.subjectLabel}
                className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
              />
            )}
            <input
              type="text"
              required={tab === 'installations'}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={t.customerNameLabel}
              className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 text-white"
            />
            <input
              type="text"
              required={tab === 'installations'}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t.phoneLabel}
              className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
            />
            <input
              type="text"
              value={subUsername}
              onChange={(e) => setSubUsername(e.target.value)}
              placeholder={t.pppoeUsernameLabel}
              className="rounded border border-[#2d323e] bg-[#07080a] px-2.5 py-1.5 font-mono text-white"
            />
            <button
              type="submit"
              className="rounded bg-brand-500 px-3 py-1.5 font-bold text-white hover:bg-brand-600"
            >
              {t.saveChanges}
            </button>
          </form>
        )}

        {/* Tickets Workspace (6 Stages + Split Pane Inspector) */}
        {tab === 'tickets' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1 rounded border border-[#242832] bg-[#131519] p-1">
                <button
                  type="button"
                  onClick={() => setStageFilter('')}
                  className={`rounded px-2.5 py-1 ${
                    stageFilter === '' ? 'bg-brand-500 text-white' : 'text-zinc-400'
                  }`}
                >
                  {t.filterAll}
                </button>
                {STAGES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStageFilter(st)}
                    className={`rounded px-2.5 py-1 ${
                      stageFilter === st ? 'bg-brand-500 text-white' : 'text-zinc-400'
                    }`}
                  >
                    {stageLabel(st)}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void loadData()}
                  placeholder={t.searchDevices}
                  className="rounded border border-[#242832] bg-[#131519] py-1.5 pe-3 ps-8 text-white outline-none focus:border-brand-500"
                />
              </div>
            </div>

            <div
              className={`grid gap-3 ${
                selectedTicket ? 'lg:grid-cols-[1fr_400px]' : 'grid-cols-1'
              }`}
            >
              <div className="overflow-x-auto rounded border border-[#242832] bg-[#131519]">
                <table className="w-full border-collapse text-start">
                  <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                    <tr>
                      <th className="px-3 py-2 text-start">ID</th>
                      <th className="px-3 py-2 text-start">{t.subjectLabel}</th>
                      <th className="px-3 py-2 text-start">{t.customerNameLabel}</th>
                      <th className="px-3 py-2 text-start">{t.stageLabel}</th>
                      <th className="px-3 py-2 text-end">{t.workColLabel}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242832]">
                    {tickets.map((tk) => (
                      <tr
                        key={tk.id}
                        onClick={() => {
                          setSelectedTicket(tk);
                          setAutoDiag(null);
                        }}
                        className={`cursor-pointer ${
                          selectedTicket?.id === tk.id
                            ? 'bg-brand-500/10'
                            : 'hover:bg-[#1b1e24]/60'
                        }`}
                      >
                        <td className="px-3 py-2 font-mono font-bold text-brand-500">
                          {tk.ticket_number}
                        </td>
                        <td className="px-3 py-2 text-white">{tk.subject}</td>
                        <td className="px-3 py-2 text-zinc-300">
                          {tk.customer_name || tk.subscriber_username || '—'}
                        </td>
                        <td className="px-3 py-2 text-zinc-400">{stageLabel(tk.stage)}</td>
                        <td className="px-3 py-2 text-end text-zinc-400">
                          {workStateLabel(tk.work_item?.state)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedTicket && (
                <aside className="space-y-3 rounded border border-[#242832] bg-[#131519] p-3.5">
                  <div className="flex items-center justify-between border-b border-[#242832] pb-2">
                    <span className="font-mono text-sm font-bold text-brand-500">
                      {selectedTicket.ticket_number}
                    </span>
                    <select
                      value={selectedTicket.stage}
                      onChange={(e) => void handleStageChange(selectedTicket.id, e.target.value)}
                      className="rounded border border-[#2d323e] bg-[#07080a] px-2 py-1 text-white"
                    >
                      {STAGES.map((st) => (
                        <option key={st} value={st}>
                          {stageLabel(st)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="font-bold text-white">{selectedTicket.subject}</div>
                  <div className="space-y-1 rounded border border-[#242832] bg-[#07080a] p-2.5 text-zinc-300">
                    <div>
                      {t.customerNameLabel}: {selectedTicket.customer_name || '—'}
                    </div>
                    <div className="font-mono">
                      PPPoE (RADIUS): {selectedTicket.subscriber_username || '—'}
                    </div>
                    <div>
                      {t.towerLabel}: {selectedTicket.tower || '—'}
                    </div>
                  </div>

                  {/* Work Follow-Up Acknowledgements */}
                  <div>
                    <div className="mb-1.5 font-semibold text-zinc-300">{t.workAckTitle}</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAck(selectedTicket.ticket_number, 'received')}
                        className="inline-flex items-center justify-center gap-1 rounded border border-[#2d323e] bg-[#1b1e24] py-1.5 hover:border-brand-500"
                      >
                        <Check className="h-3 w-3" />
                        {t.ackReceived}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAck(selectedTicket.ticket_number, 'started')}
                        className="rounded border border-[#2d323e] bg-[#1b1e24] py-1.5 hover:border-brand-500"
                      >
                        {t.ackStarted}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAck(selectedTicket.ticket_number, 'completed')}
                        className="rounded border border-emerald-500/40 bg-emerald-950/30 py-1.5 text-emerald-300"
                      >
                        {t.ackCompleted}
                      </button>
                    </div>
                  </div>

                  {/* RADIUS & Device Auto-Diagnose */}
                  {(selectedTicket.subscriber_username || selectedTicket.device_id) && (
                    <button
                      type="button"
                      onClick={() => void handleTicketDiagnose(selectedTicket)}
                      className="flex w-full items-center justify-center gap-1.5 rounded bg-brand-500 py-2 font-bold text-white hover:bg-brand-600"
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      {t.autoDiagnoseBtn}
                    </button>
                  )}

                  {autoDiag && (
                    <div className="rounded border border-[#242832] bg-[#07080a] p-2.5 font-mono text-[11px]">
                      <div className="font-sans font-bold text-white">
                        {autoDiag.verdict_summary}
                      </div>
                      {autoDiag.radius && (
                        <div className="mt-1.5 text-zinc-400">
                          RADIUS IP: {autoDiag.radius.current_ip || '—'} · Sessions:{' '}
                          {autoDiag.radius.sessions.length}
                        </div>
                      )}
                    </div>
                  )}
                </aside>
              )}
            </div>
          </>
        )}

        {/* Daily Installations Table */}
        {tab === 'installations' && (
          <div className="overflow-x-auto rounded border border-[#242832] bg-[#131519]">
            <table className="w-full border-collapse text-start">
              <thead className="border-b border-[#242832] bg-[#0e1014] text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-start">ID</th>
                  <th className="px-3 py-2 text-start">{t.customerNameLabel}</th>
                  <th className="px-3 py-2 text-start">{t.phoneLabel}</th>
                  <th className="px-3 py-2 text-start">{t.stageLabel}</th>
                  <th className="px-3 py-2 text-end">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242832]">
                {installs.map((ins) => (
                  <tr key={ins.id} className="hover:bg-[#1b1e24]/60">
                    <td className="px-3 py-2 font-mono font-bold text-brand-500">
                      {ins.install_number}
                    </td>
                    <td className="px-3 py-2 text-white">{ins.customer_name}</td>
                    <td className="px-3 py-2 font-mono text-zinc-300">{ins.phone}</td>
                    <td className="px-3 py-2 text-zinc-400">{stageLabel(ins.stage)}</td>
                    <td className="px-3 py-2 text-end font-mono text-zinc-400">
                      {ins.installation_date}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
