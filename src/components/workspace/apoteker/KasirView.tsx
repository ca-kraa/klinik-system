import { useMemo, useState, type ReactNode } from 'react';
import { useStore } from '@nanostores/react';
import { Banknote, Receipt, Search, Wallet } from 'lucide-react';
import RefreshButton from '../../ui/react/RefreshButton';
import TablePagination from '../../ui/react/TablePagination';
import { usePagination } from '../../../lib/usePagination';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { $invoices } from '../../../stores/clinic';
import { formatIDR } from '../../../lib/format';
import type { Invoice } from '../../../stores/seed';

const localIso = (value?: string): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
};

const todayIso = (): string => localIso(new Date().toISOString());

const timeOf = (value?: string): string =>
  value
    ? new Date(value).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    : '—';

const dateOf = (value?: string): string => {
  if (!value) return '—';
  const date = new Date(value);
  return `${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}`;
};

const totalOf = (invoice: Invoice): number =>
  invoice.total ?? invoice.items.reduce((sum, item) => sum + item.qty * item.unit, 0);

function Stat({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return (
    <div className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline">
      <div className="flex items-start justify-between gap-2">
        <p className="font-mono text-[22px] font-semibold leading-none tabular-nums text-ink">{value}</p>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-alt text-brand">
          {icon}
        </span>
      </div>
      <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{label}</p>
    </div>
  );
}

export default function KasirView() {
  const invoices = useStore($invoices);
  const [query, setQuery] = useState('');
  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);

  const today = todayIso();
  const paid = useMemo(
    () =>
      invoices
        .filter((invoice) => invoice.status === 'Paid')
        .sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? '')),
    [invoices],
  );

  const paidToday = paid.filter((invoice) => localIso(invoice.paidAt) === today);
  const revenueToday = paidToday.reduce((sum, invoice) => sum + totalOf(invoice), 0);
  const openCount = invoices.filter((invoice) => invoice.status === 'Open').length;

  const q = query.trim().toLowerCase();
  const rows = q
    ? paid.filter(
        (invoice) =>
          (invoice.transactionId ?? '').toLowerCase().includes(q) ||
          invoice.invoiceNo.toLowerCase().includes(q) ||
          invoice.patient.toLowerCase().includes(q) ||
          invoice.code.toLowerCase().includes(q),
      )
    : paid;

  const page = usePagination(rows.length);
  const visibleRows = rows.slice(page.start, page.end);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  return (
    <div className="space-y-4">
      <section className="grid gap-3 sm:grid-cols-3">
        <Stat label="Transaksi hari ini" value={String(paidToday.length)} icon={<Receipt size={15} strokeWidth={1.7} />} />
        <Stat
          label="Pendapatan hari ini"
          value={formatIDR(revenueToday)}
          icon={<Wallet size={15} strokeWidth={1.7} />}
        />
        <Stat label="Tagihan belum dibayar" value={String(openCount)} icon={<Banknote size={15} strokeWidth={1.7} />} />
      </section>

      <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-[13px] font-semibold text-ink">Log transaksi apotek</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              Pembayaran yang diterima di meja apotek, lengkap dengan ID transaksi.
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative w-full sm:w-[280px]">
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
                placeholder="Cari ID transaksi, invoice, pasien"
                aria-label="Cari transaksi"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </div>
            <RefreshButton />
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-[12px] text-muted">
            {paid.length === 0
              ? 'Belum ada transaksi. Pembayaran dilakukan lewat drawer “Serah obat & pembayaran” di halaman Apoteker.'
              : 'Tidak ada transaksi yang cocok dengan pencarian.'}
          </p>
        ) : (
          <>
          <div className="scroll-slim hidden overflow-x-auto md:block">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  <th className="px-4 py-2.5 font-semibold">ID Transaksi</th>
                  <th className="px-4 py-2.5 font-semibold">Invoice</th>
                  <th className="px-4 py-2.5 font-semibold">Kode</th>
                  <th className="px-4 py-2.5 font-semibold">Pasien</th>
                  <th className="px-4 py-2.5 font-semibold">Metode</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Total</th>
                  <th className="px-4 py-2.5 font-semibold">Waktu</th>
                  <th className="px-4 py-2.5 font-semibold">Kasir</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((invoice) => (
                  <tr key={invoice.id} className="border-b border-border last:border-b-0 hover:bg-surface-alt">
                    <td className="px-4 py-2.5 font-mono text-[12px] tabular-nums text-ink">
                      {(invoice.transactionId ?? '—').toUpperCase()}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-muted">{invoice.invoiceNo}</td>
                    <td className="px-4 py-2.5 font-mono text-[12px] tabular-nums text-ink">{invoice.code}</td>
                    <td className="px-4 py-2.5 text-[13px] text-ink">{invoice.patient}</td>
                    <td className="px-4 py-2.5 text-[12px] text-muted">{invoice.method ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-[12px] tabular-nums text-ink">
                      {formatIDR(totalOf(invoice))}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-muted">
                      {dateOf(invoice.paidAt)} · {timeOf(invoice.paidAt)}
                    </td>
                    <td className="px-4 py-2.5 text-[12px] text-muted">{invoice.cashier ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-border md:hidden">
            {visibleRows.map((invoice) => (
              <li key={invoice.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                    {(invoice.transactionId ?? '—').toUpperCase()}
                  </span>
                  <span className="font-mono text-[12px] tabular-nums text-ink">
                    {formatIDR(totalOf(invoice))}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] text-ink">{invoice.patient}</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {invoice.invoiceNo} · {invoice.code} · {invoice.method ?? '—'}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {dateOf(invoice.paidAt)} · {timeOf(invoice.paidAt)} · {invoice.cashier ?? '—'}
                </p>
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
          noun="transaksi"
        />
      </section>

      <p className="text-[11px] text-muted">
        Semua pembayaran diproses di meja apotek (serah obat & pelunasan). ID transaksi dibuat otomatis
        saat pembayaran disimpan.
      </p>
    </div>
  );
}
