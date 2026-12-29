import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  LogOut,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import Select from '../../ui/react/Select';
import DateField from '../../ui/react/DateField';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  $bookings,
  $invoices,
  $patients,
  $services,
  $sessionId,
  $staff,
  addVisitService,
  finishTherapistService,
  logout,
  startTherapistService,
} from '../../../stores/clinic';
import { $settings } from '../../../stores/settings';
import { CLINIC, dateOfBooking } from '../../../stores/seed';
import { addDays, formatDmy, todayIso } from '../../../lib/date';
import { formatIDR } from '../../../lib/format';
import { useI18n } from '../../../lib/i18n';
import {
  buildLocalTherapistHistory,
  fetchTherapistHistory,
  type TherapistHistoryPage,
  type TherapistHistoryRow,
  type TherapistHistoryStatus,
} from '../../../lib/therapistHistory';

type TabKey = 'queue' | 'history';
type DatePreset = 'today' | '7d' | 'month' | 'custom';

const PAGE_SIZES = [25, 50];
const monthStartOf = (iso: string): string => `${iso.slice(0, 8)}01`;

const statusTone = (status: TherapistHistoryStatus): string => {
  if (status === 'paid') return 'bg-ok-bg text-ok-ink';
  if (status === 'waiting') return 'bg-warn-bg text-warn-ink';
  if (status === 'in_progress') return 'bg-info-bg text-info-ink';
  return 'bg-surface-alt text-ink';
};

function rangeOf(
  preset: DatePreset,
  today: string,
  customFrom: string,
  customTo: string,
): { from: string; to: string } {
  if (preset === 'today') return { from: today, to: today };
  if (preset === '7d') return { from: addDays(today, -6), to: today };
  if (preset === 'month') return { from: monthStartOf(today), to: today };
  const from = customFrom || today;
  const to = customTo || today;
  return from > to ? { from: to, to: from } : { from, to };
}

export default function TerapisView() {
  const { lang, t } = useI18n();
  const bookings = useStore($bookings);
  const invoices = useStore($invoices);
  const patients = useStore($patients);
  const services = useStore($services);
  const settings = useStore($settings);
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);

  const { mounted, me, allowed } = useWorkspaceAccess(['terapis', 'superadmin']);

  const today = todayIso(settings.timezone);

  const [tab, setTab] = useState<TabKey>('queue');
  const [addOnPick, setAddOnPick] = useState<Record<string, string>>({});

  const [preset, setPreset] = useState<DatePreset>('today');
  const [customFrom, setCustomFrom] = useState(today);
  const [customTo, setCustomTo] = useState(today);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [therapistFilter, setTherapistFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [history, setHistory] = useState<TherapistHistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailRow, setDetailRow] = useState<TherapistHistoryRow | null>(null);

  const isSuperAdmin = me?.role === 'superadmin';

  useEffect(() => {
    document.title = `${t('nav.terapis')} — ${CLINIC.name} Workspace`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const { from, to } = rangeOf(preset, today, customFrom, customTo);

  useEffect(() => {
    if (!mounted || !allowed || tab !== 'history') return;
    let cancelled = false;
    setLoading(true);
    const effectiveTherapist = isSuperAdmin ? therapistFilter : (me?.id ?? '');
    void fetchTherapistHistory({
      from,
      to,
      q: debouncedQuery,
      therapistId: isSuperAdmin ? therapistFilter : undefined,
      page,
      pageSize,
    }).then((result) => {
      if (cancelled) return;
      if (result) {
        setHistory(result);
        setLoading(false);
        return;
      }
      const local = buildLocalTherapistHistory({
        bookings,
        invoices,
        patients,
        from,
        to,
        q: debouncedQuery,
        therapistId: effectiveTherapist,
        page,
        pageSize,
      });
      setHistory(local);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [
    mounted,
    allowed,
    tab,
    from,
    to,
    debouncedQuery,
    therapistFilter,
    isSuperAdmin,
    me?.id,
    page,
    pageSize,
    bookings,
    invoices,
    patients,
  ]);

  const therapistServices = useMemo(
    () => services.filter((service) => service.active && service.handledBy === 'therapist'),
    [services],
  );

  const todayQueue = useMemo(
    () =>
      bookings
        .filter(
          (booking) =>
            booking.handledBy === 'therapist' &&
            dateOfBooking(booking) === today &&
            (booking.status === 'Checked-In' || booking.status === 'In Room') &&
            (me?.role !== 'terapis' || !booking.therapistId || booking.therapistId === me.id),
        )
        .slice()
        .sort((a, b) => a.time.localeCompare(b.time)),
    [bookings, today, me?.role, me?.id],
  );

  const historyRows = history?.items ?? [];
  const totalCount = history?.totalCount ?? 0;
  const pageCount = history?.pageCount ?? 1;
  const currentPage = history?.page ?? page;
  const start = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const end = Math.min(totalCount, currentPage * pageSize);
  const therapistOptions = [
    { value: '', label: t('terapis.allTherapists') },
    ...(history?.therapists ?? []).map((row) => ({ value: row.id, label: row.name })),
  ];

  const startService = (code: string): void => {
    const updated = startTherapistService(code);
    pushToast(updated ? t('terapis.started', { code }) : t('terapis.errStart'), updated ? 'success' : 'error');
  };

  const finishService = (code: string): void => {
    const updated = finishTherapistService(code);
    pushToast(
      updated ? t('terapis.finished', { code }) : t('terapis.errFinish'),
      updated ? 'success' : 'error',
    );
  };

  const addAddOn = (code: string, patientName: string): void => {
    const serviceId = addOnPick[code] ?? '';
    const service = therapistServices.find((row) => row.id === serviceId);
    if (!service) {
      pushToast(t('terapis.addOnPick'), 'warning');
      return;
    }
    const updated = addVisitService({
      code,
      patient: patientName,
      name: service.name,
      qty: 1,
      unit: service.price,
      serviceId: service.id,
      createdBy: me?.name,
    });
    if (!updated) {
      pushToast(t('terapis.errFinish'), 'error');
      return;
    }
    setAddOnPick((current) => ({ ...current, [code]: '' }));
    pushToast(t('terapis.addOnAdded', { name: service.name }), 'success');
  };

  const resetHistoryFilters = (): void => {
    setPreset('today');
    setCustomFrom(today);
    setCustomTo(today);
    setQuery('');
    setDebouncedQuery('');
    setTherapistFilter('');
    setPage(1);
    setPageSize(25);
  };

  const statusLabel = (status: TherapistHistoryStatus): string =>
    status === 'paid'
      ? t('terapis.statusPaid')
      : status === 'waiting'
        ? t('terapis.statusWaiting')
        : status === 'done'
          ? t('terapis.statusDone')
          : t('terapis.statusInProgress');

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const handleLogout = (): void => {
    void logout().finally(() => {
      window.location.href = '/staff-portal';
    });
  };

  const sessionStaff = staff.find((row) => row.id === sessionId) ?? me;

  return (
    <div className="space-y-4">
      <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
              aria-hidden="true"
            >
              <Sparkles size={16} strokeWidth={1.7} />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t('terapis.eyebrow')}
              </p>
              <h2 className="mt-0.5 text-[15px] font-semibold text-ink">
                {sessionStaff?.name || me.name || t('nav.terapis')}
              </h2>
              <p className="mt-0.5 text-[11px] text-muted">{t('terapis.sessionHint')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-11 w-fit items-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:h-9"
          >
            <LogOut size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('terapis.logout')}
          </button>
        </div>

        <div role="tablist" aria-label={t('nav.terapis')} className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-3">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'queue'}
            onClick={() => setTab('queue')}
            className={`tap inline-flex h-11 items-center gap-1.5 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand sm:h-9 ${
              tab === 'queue'
                ? 'border-brand bg-sand text-sand-ink'
                : 'border-border bg-surface text-ink hover:bg-surface-alt'
            }`}
          >
            <Clock size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('terapis.tabQueue')}
            {todayQueue.length > 0 && (
              <span className="inline-flex h-4 min-w-[18px] items-center justify-center rounded-sm bg-brand px-1 font-mono text-[10px] font-semibold tabular-nums text-white">
                {todayQueue.length}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            onClick={() => setTab('history')}
            className={`tap inline-flex h-11 items-center gap-1.5 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand sm:h-9 ${
              tab === 'history'
                ? 'border-brand bg-sand text-sand-ink'
                : 'border-border bg-surface text-ink hover:bg-surface-alt'
            }`}
          >
            <History size={13} strokeWidth={1.8} aria-hidden="true" />
            {t('terapis.tabHistory')}
          </button>
        </div>
      </section>

      {tab === 'queue' ? (
        <section className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h3 className="text-[13px] font-semibold text-ink">{t('terapis.queueTitle')}</h3>
              <p className="mt-0.5 text-[11px] text-muted">{t('terapis.queueHint')}</p>
            </div>
            <span className="rounded-sm border border-border bg-surface-alt px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted">
              {todayQueue.length}
            </span>
          </div>
          {todayQueue.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-[13px] font-medium text-ink">{t('terapis.emptyQueue')}</p>
              <p className="mt-1 text-[11px] text-muted">{t('terapis.emptyQueueBody')}</p>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {todayQueue.map((booking) => {
                const started = Boolean(booking.therapistStartedAt);
                const invoice = invoices.find(
                  (row) => row.code === booking.code && row.status === 'Open',
                );
                const items = invoice?.items ?? [];
                const mainItem = items.find((item) => !item.visitService);
                const addOns = items.filter((item) => item.visitService);
                const pick = addOnPick[booking.code] ?? '';
                return (
                  <li key={booking.code} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                            {booking.code}
                          </span>
                          <span className="rounded-sm border border-border bg-surface-alt px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-sand-ink">
                            {t('terapis.memberBadge')}
                          </span>
                          <span className="rounded-sm bg-sand px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-sand-ink">
                            {booking.serviceName || t('terapis.therapistBadge')}
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] font-semibold text-ink">{booking.name}</p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
                          {t('terapis.colMemberId')}: {booking.memberNo ?? '—'} · {booking.time}
                        </p>
                      </div>
                      <span
                        className={`inline-flex rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${
                          started ? 'bg-info-bg text-info-ink' : 'bg-warn-bg text-warn-ink'
                        }`}
                      >
                        {started ? t('terapis.statusInProgress') : t('status.checkedIn')}
                      </span>
                    </div>

                    <div className="rounded-sm border border-border bg-surface-alt p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                        {t('terapis.mainService')}
                      </p>
                      <p className="mt-0.5 text-[12px] text-ink">
                        {mainItem?.label || booking.serviceName || t('terapis.noService')}
                      </p>
                      {addOns.length > 0 && (
                        <>
                          <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                            {t('terapis.addOnsTitle')}
                          </p>
                          <ul className="mt-1 space-y-0.5">
                            {addOns.map((item) => (
                              <li
                                key={item.id ?? item.label}
                                className="flex items-center justify-between gap-2 text-[12px] text-ink"
                              >
                                <span>{item.label}</span>
                                <span className="font-mono tabular-nums text-muted">
                                  {formatIDR(item.qty * item.unit)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>

                    {!started ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] text-muted">{t('terapis.sendCashierHint')}</p>
                        <button
                          type="button"
                          onClick={() => startService(booking.code)}
                          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:h-10"
                        >
                          <Play size={14} strokeWidth={1.8} aria-hidden="true" />
                          {t('terapis.start')}
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                          <Select
                            value={pick}
                            ariaLabel={t('terapis.addOnPick')}
                            options={[
                              { value: '', label: t('terapis.addOnPick') },
                              ...therapistServices
                                .filter((service) => service.name !== booking.serviceName)
                                .map((service) => ({
                                  value: service.id,
                                  label: `${service.name} · ${formatIDR(service.price)}`,
                                })),
                            ]}
                            onChange={(next) =>
                              setAddOnPick((current) => ({ ...current, [booking.code]: next }))
                            }
                          />
                          <button
                            type="button"
                            onClick={() => addAddOn(booking.code, booking.name)}
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                          >
                            <Plus size={14} strokeWidth={1.8} aria-hidden="true" />
                            {t('terapis.addOnAdd')}
                          </button>
                        </div>
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => finishService(booking.code)}
                            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:h-10"
                          >
                            <Send size={14} strokeWidth={1.8} aria-hidden="true" />
                            {t('terapis.finish')}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <section className="anim-fade-up space-y-3">
          <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
            <div className="flex flex-col gap-3">
              <div className="relative w-full">
                <Search
                  size={15}
                  strokeWidth={1.7}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                  placeholder={t('terapis.searchPlaceholder')}
                  aria-label={t('terapis.searchAria')}
                  className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
                <div>
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    {t('terapis.filterDate')}
                  </span>
                  <Select
                    value={preset}
                    ariaLabel={t('terapis.filterDate')}
                    options={[
                      { value: 'today', label: t('terapis.today') },
                      { value: '7d', label: t('terapis.last7') },
                      { value: 'month', label: t('terapis.thisMonth') },
                      { value: 'custom', label: t('terapis.custom') },
                    ]}
                    onChange={(next) => {
                      setPreset(next as DatePreset);
                      setPage(1);
                    }}
                  />
                </div>
                {isSuperAdmin && (
                  <div>
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      {t('terapis.filterTherapist')}
                    </span>
                    <Select
                      value={therapistFilter}
                      ariaLabel={t('terapis.filterTherapist')}
                      options={therapistOptions}
                      onChange={(next) => {
                        setTherapistFilter(next);
                        setPage(1);
                      }}
                    />
                  </div>
                )}
                <button
                  type="button"
                  onClick={resetHistoryFilters}
                  className="tap flex h-10 items-center justify-center gap-1.5 self-end rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                  {t('terapis.reset')}
                </button>
              </div>
              {preset === 'custom' && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      {t('terapis.from')}
                    </span>
                    <DateField
                      value={customFrom || null}
                      min="2000-01-01"
                      max={customTo || today}
                      ariaLabel={t('terapis.from')}
                      onChange={(iso) => {
                        setCustomFrom(iso ?? today);
                        setPage(1);
                      }}
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      {t('terapis.to')}
                    </span>
                    <DateField
                      value={customTo || null}
                      min={customFrom || '2000-01-01'}
                      max={today}
                      ariaLabel={t('terapis.to')}
                      onChange={(iso) => {
                        setCustomTo(iso ?? today);
                        setPage(1);
                      }}
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
            {loading && !history ? (
              <p className="px-4 py-12 text-center text-[12px] text-muted">{t('terapis.loading')}</p>
            ) : historyRows.length === 0 ? (
              <p className="px-4 py-12 text-center text-[12px] text-muted">
                {t('terapis.emptyHistory')}
              </p>
            ) : (
              <>
                <div className="scroll-slim hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colDate')}
                        </th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colTime')}
                        </th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colMember')}
                        </th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colMemberId')}
                        </th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colServices')}
                        </th>
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colAddons')}
                        </th>
                        {isSuperAdmin && (
                          <th scope="col" className="px-4 py-2.5 font-semibold">
                            {t('terapis.colTherapist')}
                          </th>
                        )}
                        <th scope="col" className="px-4 py-2.5 font-semibold">
                          {t('terapis.colStatus')}
                        </th>
                        <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                          {t('terapis.colAction')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyRows.map((row) => (
                        <tr
                          key={`${row.code}-${row.createdAt ?? ''}`}
                          className="border-b border-border last:border-b-0 hover:bg-surface-alt"
                        >
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                            {row.serviceDate ? formatDmy(row.serviceDate) : '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                            {row.serviceTime || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-[12px] font-medium text-ink">
                            {row.memberName}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                            {row.memberId}
                          </td>
                          <td className="px-4 py-2.5 text-[12px] text-ink">{row.mainService}</td>
                          <td className="px-4 py-2.5 text-[12px] text-muted">
                            {row.addOns.length ? row.addOns.join(', ') : '—'}
                          </td>
                          {isSuperAdmin && (
                            <td className="px-4 py-2.5 text-[12px] text-ink">
                              {row.therapistName}
                            </td>
                          )}
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-flex rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ${statusTone(
                                row.status,
                              )}`}
                            >
                              {statusLabel(row.status)}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setDetailRow(row)}
                              aria-label={`${t('terapis.detail')} ${row.memberName}`}
                              className="tap inline-flex h-11 items-center justify-center rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand sm:h-8"
                            >
                              {t('terapis.detail')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-border md:hidden">
                  {historyRows.map((row) => (
                    <li key={`${row.code}-${row.createdAt ?? ''}`} className="space-y-1.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-ink">{row.memberName}</p>
                          <p className="font-mono text-[10.5px] tabular-nums text-muted">
                            {row.memberId} · {row.serviceDate ? formatDmy(row.serviceDate) : '—'}{' '}
                            {row.serviceTime}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ${statusTone(
                            row.status,
                          )}`}
                        >
                          {statusLabel(row.status)}
                        </span>
                      </div>
                      <p className="text-[12px] text-ink">{row.mainService}</p>
                      {row.addOns.length > 0 && (
                        <p className="text-[11px] text-muted">
                          {t('terapis.colAddons')}: {row.addOns.join(', ')}
                        </p>
                      )}
                      {isSuperAdmin && (
                        <p className="text-[11px] text-muted">
                          {t('terapis.colTherapist')}: {row.therapistName}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="tap mt-1 inline-flex h-11 items-center justify-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand sm:h-9"
                      >
                        {t('terapis.detail')}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5">
              <p className="font-mono text-[11px] tabular-nums text-ink">
                {t('terapis.pageInfo', { from: start, to: end, total: totalCount })}
              </p>
              <div className="flex items-center gap-1.5">
                <Select
                  value={String(pageSize)}
                  ariaLabel={t('logTx.perPage', { count: pageSize })}
                  size="sm"
                  className="w-[140px]"
                  options={PAGE_SIZES.map((size) => ({
                    value: String(size),
                    label: t('logTx.perPage', { count: size }),
                  }))}
                  onChange={(next) => {
                    setPageSize(Number(next) || 25);
                    setPage(1);
                  }}
                />
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={currentPage <= 1}
                  aria-label={t('terapis.prev')}
                  className="tap inline-flex h-11 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-50 sm:h-8"
                >
                  <ChevronLeft size={12} strokeWidth={2} aria-hidden="true" />
                  {t('terapis.prev')}
                </button>
                <span className="font-mono text-[11px] tabular-nums text-ink">
                  {currentPage}/{pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                  disabled={currentPage >= pageCount}
                  aria-label={t('terapis.next')}
                  className="tap inline-flex h-11 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand disabled:cursor-not-allowed disabled:opacity-50 sm:h-8"
                >
                  {t('terapis.next')}
                  <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      <Drawer
        open={detailRow !== null}
        onClose={() => setDetailRow(null)}
        eyebrow={t('terapis.eyebrow')}
        title={t('terapis.detailTitle')}
        widthClass="sm:w-[480px]"
        closeLabel={t('terapis.close')}
        footer={
          detailRow ? (
            <button
              type="button"
              onClick={() => setDetailRow(null)}
              className="h-10 w-full rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
            >
              {t('terapis.close')}
            </button>
          ) : undefined
        }
      >
        {detailRow && (
          <div className="space-y-3 text-[12px]">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <p className="font-mono text-[11px] tabular-nums text-muted">{detailRow.code}</p>
                <p className="mt-0.5 text-[14px] font-semibold text-ink">{detailRow.memberName}</p>
                <p className="font-mono text-[11px] tabular-nums text-muted">
                  {t('terapis.colMemberId')}: {detailRow.memberId}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-sm px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ${statusTone(
                  detailRow.status,
                )}`}
              >
                {statusLabel(detailRow.status)}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('terapis.colDate')}
                </dt>
                <dd className="mt-0.5 font-mono tabular-nums text-ink">
                  {detailRow.serviceDate ? formatDmy(detailRow.serviceDate) : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('terapis.colTime')}
                </dt>
                <dd className="mt-0.5 font-mono tabular-nums text-ink">
                  {detailRow.serviceTime || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('terapis.mainService')}
                </dt>
                <dd className="mt-0.5 text-ink">{detailRow.mainService}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">
                  {t('terapis.colTherapist')}
                </dt>
                <dd className="mt-0.5 text-ink">{detailRow.therapistName}</dd>
              </div>
            </dl>
            <div className="border-t border-border pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                {t('terapis.colAddons')}
              </p>
              {detailRow.addOns.length === 0 ? (
                <p className="mt-1 text-[11px] text-muted">{t('terapis.addOnEmpty')}</p>
              ) : (
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink">
                  {detailRow.addOns.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ToastHost />
    </div>
  );
}
