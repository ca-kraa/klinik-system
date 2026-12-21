import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ImageOff, Images, Search } from 'lucide-react';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import Modal from '../../ui/react/Modal';
import RefreshButton from '../../ui/react/RefreshButton';
import Skeleton from '../../ui/react/Skeleton';
import { fetchRecipePhotos, type RecipePhoto } from '../../../lib/api';

const dateOf = (value: string | null): string => {
  if (!value) return 'Tanggal tidak tercatat';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
};

const isoOf = (value: string | null): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
};

export default function RecipeArchiveView() {
  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);
  const [items, setItems] = useState<RecipePhoto[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<RecipePhoto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await fetchRecipePhotos();
    setItems(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const list = items ?? [];
    if (!q) return list;
    return list.filter((item) => {
      const haystack = [
        item.patientName ?? '',
        item.ticketCode ?? '',
        dateOf(item.uploadedAt),
        isoOf(item.uploadedAt),
        item.dispensed ? 'sudah ditebus' : 'belum ditebus',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, q]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  return (
    <div className="space-y-4">
      <section className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-sand text-sand-ink"
              aria-hidden="true"
            >
              <Images size={16} strokeWidth={1.7} />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Arsip Foto Resep</h2>
              <p className="mt-0.5 text-[12px] text-muted">
                Foto resep yang diunggah pasien dan tersimpan di penyimpanan praktik.
              </p>
            </div>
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
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari pasien, kode tiket, atau tanggal"
                aria-label="Cari arsip foto resep"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </div>
            <RefreshButton />
          </div>
        </div>

        <div className="p-4">
          {loading && items === null ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
                <div key={item} className="rounded-md border border-border p-2">
                  <Skeleton className="aspect-[4/3] w-full" />
                  <Skeleton className="mt-2 h-3 w-3/4" />
                  <Skeleton className="mt-1.5 h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : items === null ? (
            <div className="flex flex-col items-center gap-2 rounded-sm border border-dashed border-border px-4 py-12 text-center">
              <ImageOff size={22} strokeWidth={1.6} className="text-muted" aria-hidden="true" />
              <p className="text-[12px] text-muted">
                Arsip foto resep belum bisa dimuat. Pastikan penyimpanan Cloudflare R2 sudah
                dikonfigurasi di server.
              </p>
            </div>
          ) : rows.length === 0 ? (
            <p className="rounded-sm border border-dashed border-border px-4 py-12 text-center text-[12px] text-muted">
              {items.length === 0
                ? 'Belum ada foto resep di arsip.'
                : 'Tidak ada foto resep yang cocok dengan pencarian.'}
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {rows.map((item) => (
                <li
                  key={item.key}
                  className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline"
                >
                  <button
                    type="button"
                    onClick={() => setActive(item)}
                    aria-label={`Perbesar foto resep ${item.patientName ?? item.ticketCode ?? ''}`}
                    className="group block w-full overflow-hidden border-b border-border bg-surface-alt focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
                  >
                    <img
                      src={item.url}
                      alt={`Foto resep ${item.patientName ?? item.ticketCode ?? ''}`}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02]"
                    />
                  </button>
                  <div className="space-y-1.5 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-[12.5px] font-medium text-ink">
                        {item.patientName ?? 'Pasien tidak tertaut'}
                      </p>
                      <span
                        className={`shrink-0 rounded-sm px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-[0.05em] ${
                          item.dispensed
                            ? 'bg-ok-bg text-ok-ink'
                            : 'bg-warn-bg text-warn-ink'
                        }`}
                      >
                        {item.dispensed ? 'Sudah Ditebus' : 'Belum Ditebus'}
                      </span>
                    </div>
                    <p className="flex items-center gap-1.5 font-mono text-[10.5px] tabular-nums text-muted">
                      {item.ticketCode && (
                        <>
                          <span className="text-ink">{item.ticketCode}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <CalendarDays size={11} strokeWidth={1.8} aria-hidden="true" />
                      {dateOf(item.uploadedAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <Modal
        open={active !== null}
        onClose={() => setActive(null)}
        label="Pratinjau foto resep"
        closeOnEscape
        closeOnBackdrop
        zClass="z-[80]"
        panelClassName="flex max-h-[calc(100dvh-2rem)] w-full max-w-[860px] flex-col overflow-hidden rounded-md border border-border bg-surface shadow-hairline"
      >
        {active && (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-ink">
                  {active.patientName ?? 'Pasien tidak tertaut'}
                </p>
                <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                  {active.ticketCode ? `${active.ticketCode} · ` : ''}
                  {dateOf(active.uploadedAt)} ·{' '}
                  {active.dispensed ? 'Sudah Ditebus' : 'Belum Ditebus'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                aria-label="Tutup pratinjau"
                className="h-8 shrink-0 rounded-sm border border-border bg-surface px-3 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
              >
                Tutup
              </button>
            </div>
            <div className="scroll-slim flex min-h-0 flex-1 items-center justify-center overflow-auto bg-surface-alt p-3 sm:p-5">
              <img
                src={active.url}
                alt={`Foto resep ${active.patientName ?? active.ticketCode ?? ''}`}
                className="max-h-[72vh] max-w-full rounded-sm border border-border object-contain"
              />
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
