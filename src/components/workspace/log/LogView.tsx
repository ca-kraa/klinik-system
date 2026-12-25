import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ScrollText, Search } from 'lucide-react';
import Select from '../../ui/react/Select';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { fetchAuditLog, type AuditEntry } from '../../../lib/api';
import { ROLE_LABEL, type StaffRole } from '../../../stores/seed';

const ROLE_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Semua peran' },
  ...(['register', 'dokter', 'apoteker', 'terapis', 'superadmin'] as StaffRole[]).map((role) => ({
    value: role,
    label: ROLE_LABEL[role],
  })),
  { value: 'public', label: 'Publik / booking online' },
];

const roleLabel = (role?: string): string => {
  if (!role) return '—';
  if (role === 'public') return 'Publik';
  return ROLE_LABEL[role as StaffRole] ?? role;
};

const timeOf = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

export default function LogView() {
  const { mounted, me, allowed } = useWorkspaceAccess(['superadmin']);
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshedAt, setRefreshedAt] = useState<string>('');
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const data = await fetchAuditLog(300);
    setItems(data);
    setLoading(false);
    setRefreshedAt(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
  }, []);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const list = items ?? [];
    return list.filter((entry) => {
      if (role && entry.actor?.role !== role) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        (entry.actor?.name ?? '').toLowerCase().includes(q) ||
        (entry.actor?.id ?? '').toLowerCase().includes(q) ||
        (entry.detail ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, q, role]);

  const page = usePagination(rows.length);
  const visibleRows = rows.slice(page.start, page.end);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  return (
    <div className="space-y-4">
      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <ScrollText size={15} strokeWidth={1.7} aria-hidden="true" />
              Log aktivitas
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              Setiap aksi yang mengubah data dan login staf tercatat di sini. Membuka halaman tidak dicatat.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-[240px]">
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
                  page.setPage(1);
                }}
                placeholder="Cari aktor, aksi, atau detail"
                aria-label="Cari log aktivitas"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </div>
            <Select
              value={role}
              ariaLabel="Filter peran"
              className="w-full sm:w-[190px]"
              options={ROLE_FILTERS}
              onChange={(next) => {
                setRole(next);
                page.setPage(1);
              }}
            />
            <button
              type="button"
              onClick={() => void load()}
              className="tap flex h-10 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <RefreshCw size={14} strokeWidth={1.7} aria-hidden="true" />
              Muat ulang
            </button>
          </div>
        </div>

        {loading && items === null ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">Memuat log aktivitas…</p>
        ) : items === null ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">
            Log aktivitas membutuhkan backend lokal. Jalankan <span className="font-mono">npm run dev</span> atau{' '}
            <span className="font-mono">npm start</span>.
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">Belum ada aktivitas yang cocok.</p>
        ) : (
          <>
          <div className="scroll-slim hidden overflow-x-auto md:block">
            <table className="w-full min-w-[840px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  <th className="px-4 py-2.5 font-semibold">Waktu</th>
                  <th className="px-4 py-2.5 font-semibold">Aktor</th>
                  <th className="px-4 py-2.5 font-semibold">Peran</th>
                  <th className="px-4 py-2.5 font-semibold">Aksi</th>
                  <th className="px-4 py-2.5 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((entry) => (
                  <tr key={entry.id} className="border-b border-border last:border-b-0 hover:bg-surface-alt">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                      {timeOf(entry.at)}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-ink">
                      {entry.actor?.name ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-muted">{roleLabel(entry.actor?.role)}</td>
                    <td className="px-4 py-2.5 text-[12px] text-ink">{entry.action}</td>
                    <td className="px-4 py-2.5 text-[12px] text-muted">{entry.detail ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {visibleRows.map((entry) => (
              <li key={entry.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-ink">{entry.action}</span>
                  <span className="font-mono text-[10.5px] tabular-nums text-muted">
                    {timeOf(entry.at)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-muted">
                  {entry.actor?.name ?? '—'} · {roleLabel(entry.actor?.role)}
                </p>
                {entry.detail && (
                  <p className="mt-0.5 break-words text-[11px] text-muted">{entry.detail}</p>
                )}
              </li>
            ))}
          </ul>
          </>
        )}

        <TablePagination
          page={page.page}
          pageCount={page.pageCount}
          start={page.start}
          end={page.end}
          total={rows.length}
          onPageChange={page.setPage}
          noun="entri"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[11px] text-muted">
          <span>
            {items?.length ?? 0} entri terakhir (maks. 500) · {rows.length} ditampilkan
          </span>
          {refreshedAt && <span>Diperbarui {refreshedAt}</span>}
        </div>
      </section>
    </div>
  );
}
