import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogIn, LogOut, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { fetchMySessionLog, type AuditEntry } from '../../../lib/api';
import { ROLE_LABEL } from '../../../stores/seed';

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

const actionOf = (entry: AuditEntry): 'login' | 'logout' =>
  entry.action === 'Login' ? 'login' : 'logout';

export default function SessionLogView() {
  const { mounted, me, allowed } = useWorkspaceAccess([
    'register',
    'dokter',
    'apoteker',
    'superadmin',
  ]);
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshedAt, setRefreshedAt] = useState('');
  const [query, setQuery] = useState('');
  const [action, setAction] = useState<'' | 'Login' | 'Logout'>('');

  const load = useCallback(async () => {
    setLoading(true);
    const data = await fetchMySessionLog(100);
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
      if (action && entry.action !== action) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        (entry.detail ?? '').toLowerCase().includes(q) ||
        timeOf(entry.at).toLowerCase().includes(q)
      );
    });
  }, [items, q, action]);

  const page = usePagination(rows.length);
  const visibleRows = rows.slice(page.start, page.end);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4">
      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <ShieldCheck size={15} strokeWidth={1.7} aria-hidden="true" />
              Log Sesi Login
            </h2>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
              Riwayat masuk dan keluar akun{' '}
              <span className="font-mono text-ink">{me.id}</span> · {ROLE_LABEL[me.role]}. Log ini
              hanya menampilkan sesi milik akun Anda.
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-[230px]">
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
                placeholder="Cari waktu atau perangkat"
                aria-label="Cari log sesi"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-sm border border-border bg-surface-alt p-1" role="group" aria-label="Filter aksi sesi">
              {[
                { value: '', label: 'Semua' },
                { value: 'Login', label: 'Masuk' },
                { value: 'Logout', label: 'Keluar' },
              ].map((option) => (
                <button
                  key={option.value || 'all'}
                  type="button"
                  aria-pressed={action === option.value}
                  onClick={() => {
                    setAction(option.value as '' | 'Login' | 'Logout');
                    page.setPage(1);
                  }}
                  className={`tap h-8 rounded-sm px-2 text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-brand ${
                    action === option.value
                      ? 'bg-brand text-white'
                      : 'text-muted hover:bg-surface hover:text-ink'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-busy={loading}
              className="tap inline-flex h-10 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-wait disabled:opacity-60"
            >
              <RefreshCw
                size={14}
                strokeWidth={1.7}
                aria-hidden="true"
                className={loading ? 'animate-spin' : undefined}
              />
              Muat ulang
            </button>
          </div>
        </div>

        {loading && items === null ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">Memuat log sesi…</p>
        ) : items === null ? (
          <p className="px-4 py-12 text-center text-[12px] leading-relaxed text-muted">
            Log sesi membutuhkan backend lokal. Jalankan <span className="font-mono">npm run dev</span>{' '}
            atau <span className="font-mono">npm start</span>.
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">
            Belum ada sesi login yang tercatat untuk akun ini.
          </p>
        ) : (
          <>
            {/* Tampilan desktop */}
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">Waktu</th>
                    <th className="px-4 py-2.5 font-semibold">Aktivitas</th>
                    <th className="px-4 py-2.5 font-semibold">Perangkat / Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((entry) => {
                    const kind = actionOf(entry);
                    return (
                      <tr key={entry.id} className="border-b border-border last:border-b-0 hover:bg-surface-alt">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">
                          {timeOf(entry.at)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[10.5px] font-medium ${
                              kind === 'login'
                                ? 'bg-ok-bg text-ok-ink'
                                : 'bg-surface-alt text-muted'
                            }`}
                          >
                            {kind === 'login' ? (
                              <LogIn size={11} strokeWidth={1.9} aria-hidden="true" />
                            ) : (
                              <LogOut size={11} strokeWidth={1.9} aria-hidden="true" />
                            )}
                            {kind === 'login' ? 'Masuk' : 'Keluar'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-[12px] text-muted">
                          {entry.detail?.replace(/^Staff ID [^·]+·\s*/, '') || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Tampilan mobile / tablet kecil */}
            <ul className="divide-y divide-border md:hidden">
              {visibleRows.map((entry) => {
                const kind = actionOf(entry);
                return (
                  <li key={entry.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-[10.5px] font-medium ${
                          kind === 'login' ? 'bg-ok-bg text-ok-ink' : 'bg-surface-alt text-muted'
                        }`}
                      >
                        {kind === 'login' ? (
                          <LogIn size={11} strokeWidth={1.9} aria-hidden="true" />
                        ) : (
                          <LogOut size={11} strokeWidth={1.9} aria-hidden="true" />
                        )}
                        {kind === 'login' ? 'Masuk' : 'Keluar'}
                      </span>
                      <span className="font-mono text-[10.5px] tabular-nums text-muted">
                        {timeOf(entry.at)}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-[11.5px] text-muted">
                      {entry.detail?.replace(/^Staff ID [^·]+·\s*/, '') || '—'}
                    </p>
                  </li>
                );
              })}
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
          noun="sesi"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 text-[11px] text-muted">
          <span>
            {items?.length ?? 0} aktivitas terakhir · {rows.length} ditampilkan
          </span>
          {refreshedAt && <span>Diperbarui {refreshedAt}</span>}
        </div>
      </section>
    </div>
  );
}
