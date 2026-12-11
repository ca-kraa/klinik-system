import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Layers3, Plus, Search } from 'lucide-react';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { $services, addClinicService, setClinicServiceActive } from '../../../stores/clinic';
import { formatIDR } from '../../../lib/format';

const moneyDigits = (value: string): string => value.replace(/\D/g, '');
const moneyOf = (digits: string): string =>
  digits ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(digits)) : '';

export default function ServicesView() {
  const services = useStore($services);
  const { mounted, me, allowed } = useWorkspaceAccess(['dokter', 'superadmin']);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const categories = useMemo(
    () => [...new Set(services.map((service) => service.category))].sort(),
    [services],
  );
  const filtered = useMemo(() => {
    const key = query.trim().toLowerCase();
    if (!key) return services;
    return services.filter(
      (service) =>
        service.name.toLowerCase().includes(key) ||
        service.category.toLowerCase().includes(key),
    );
  }, [services, query]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const submit = () => {
    const value = Number(moneyDigits(price));
    if (!name.trim() || !category.trim()) {
      setError('Nama layanan dan kategori wajib diisi.');
      return;
    }
    if (!Number.isFinite(value) || value < 0) {
      setError('Harga layanan tidak valid.');
      return;
    }
    addClinicService({ name, category, price: value, note });
    pushToast(`Layanan ${name.trim()} ditambahkan.`);
    setName('');
    setPrice('');
    setNote('');
    setError('');
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4">
      <section className="anim-fade-up rounded-md border border-border bg-surface p-5 shadow-hairline">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              <Layers3 size={12} strokeWidth={1.9} aria-hidden="true" /> Katalog layanan
            </p>
            <h2 className="mt-1 text-[16px] font-semibold text-ink">Layanan &amp; Tarif</h2>
            <p className="mt-1 text-[12px] text-muted">
              {services.length} layanan · {categories.length} kategori. Layanan aktif bisa dipilih
              dokter dan kasir.
            </p>
          </div>
          <label className="relative w-full sm:w-[280px]">
            <span className="sr-only">Cari layanan</span>
            <Search
              size={14}
              strokeWidth={1.8}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari layanan atau kategori"
              className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </label>
        </div>

        <div className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Nama layanan
            </span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Facial Glow"
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Kategori
            </span>
            <input
              list="service-categories"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              placeholder="Pilih atau ketik kategori"
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
            <datalist id="service-categories">
              {categories.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Harga
            </span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-muted">
                Rp
              </span>
              <input
                value={moneyOf(moneyDigits(price))}
                onChange={(event) => setPrice(moneyDigits(event.target.value))}
                inputMode="numeric"
                placeholder="0"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </div>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Keterangan <span className="font-normal normal-case">(opsional)</span>
            </span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Catatan singkat layanan"
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </label>
        </div>
        {error && <p className="mt-2 text-[11px] text-danger-ink">{error}</p>}
        <button type="button" onClick={submit} className="btn btn-primary btn-sm mt-3">
          <Plus size={13} strokeWidth={2} aria-hidden="true" /> Tambah layanan
        </button>
      </section>

      <section className="anim-fade-up anim-delay-1 space-y-3">
        {filtered.length === 0 ? (
          <p className="rounded-md border border-dashed border-border bg-surface px-4 py-10 text-center text-[12px] text-muted">
            Tidak ada layanan yang cocok.
          </p>
        ) : (
          [...new Set(filtered.map((service) => service.category))].map((group) => (
            <div key={group} className="rounded-md border border-border bg-surface shadow-hairline">
              <p className="border-b border-border px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {group}
              </p>
              <ul className="divide-y divide-border">
                {filtered
                  .filter((service) => service.category === group)
                  .map((service) => (
                    <li key={service.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <p
                          className={`text-[12px] font-medium ${
                            service.active ? 'text-ink' : 'text-muted line-through'
                          }`}
                        >
                          {service.name}
                        </p>
                        {service.note && (
                          <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
                            {service.note}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[12px] tabular-nums text-ink">
                          {formatIDR(service.price)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setClinicServiceActive(service.id, !service.active)}
                          className="rounded-sm border border-border px-2 py-1 text-[10px] font-medium text-muted hover:bg-sand hover:text-ink"
                        >
                          {service.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          ))
        )}
      </section>
      <ToastHost />
    </div>
  );
}
