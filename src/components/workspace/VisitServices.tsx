import { useEffect, useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Layers3, Plus, Search, Trash2 } from 'lucide-react';
import Drawer from '../ui/react/Drawer';
import ConfirmDialog from '../ui/react/ConfirmDialog';
import { pushToast } from '../ui/react/Toast';
import {
  $invoices,
  $services,
  addVisitService,
  removeVisitService,
  updateVisitService,
  visitServicesOf,
} from '../../stores/clinic';
import { formatIDR } from '../../lib/format';
import { focusFirstInvalid } from '../../lib/formFocus';
import type { InvoiceItem } from '../../stores/seed';

const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const moneyDigits = (value: string): string => value.replace(/\D/g, '');
const moneyOf = (digits: string): string => (digits ? idr.format(Number(digits)) : '');

interface Props {
  code: string;
  patient: string;
  createdBy?: string;
  /** Hanya dokter, apoteker, dan superadmin yang boleh menambah layanan. */
  canManage: boolean;
}

interface ServiceForm {
  name: string;
  serviceId: string;
  qty: string;
  price: string;
  note: string;
}

const EMPTY_FORM: ServiceForm = { name: '', serviceId: '', qty: '1', price: '', note: '' };

function useLineState(item: InvoiceItem, code: string) {
  const [qty, setQty] = useState(String(item.qty));
  const [price, setPrice] = useState(String(item.unit));
  const [note, setNote] = useState(item.note ?? '');

  const commit = (patch: { qty?: number; unit?: number; note?: string }) => {
    updateVisitService(code, item.id ?? '', patch);
  };

  const updateQty = (raw: string) => {
    const next = moneyDigits(raw).slice(0, 3) || '1';
    setQty(next);
    commit({ qty: Number(next) });
  };

  const updatePrice = (raw: string) => {
    const next = moneyDigits(raw);
    setPrice(next);
    commit({ unit: Number(next) || 0 });
  };

  const subtotal = Math.max(1, Number(qty) || 1) * Math.max(0, Number(price) || 0);
  return { qty, price, note, setNote, updateQty, updatePrice, commit, subtotal };
}

function LineEditor({
  item,
  code,
  onDelete,
}: {
  item: InvoiceItem;
  code: string;
  onDelete: (item: InvoiceItem) => void;
}) {
  const { qty, price, note, setNote, updateQty, updatePrice, commit, subtotal } = useLineState(
    item,
    code,
  );

  return (
      <tr className="align-top">
        <td className="px-3 py-2">
          <p className="text-[12px] font-medium text-ink">{item.label}</p>
          {item.serviceId && <p className="text-[10px] text-muted">Dari katalog layanan</p>}
        </td>
        <td className="px-3 py-2">
          <input
            value={qty}
            inputMode="numeric"
            aria-label={`Kuantitas ${item.label}`}
            onChange={(event) => updateQty(event.target.value)}
            className="h-8 w-14 rounded-sm border border-border bg-surface px-2 font-mono text-[11px] tabular-nums text-ink focus:border-brand"
          />
        </td>
        <td className="px-3 py-2">
          <div className="relative w-[130px]">
            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted">
              Rp
            </span>
            <input
              value={moneyOf(price)}
              inputMode="numeric"
              aria-label={`Harga satuan ${item.label}`}
              onChange={(event) => updatePrice(event.target.value)}
              className="h-8 w-full rounded-sm border border-border bg-surface pl-7 pr-2 font-mono text-[11px] tabular-nums text-ink focus:border-brand"
            />
          </div>
        </td>
        <td className="px-3 py-2 text-right font-mono text-[11px] tabular-nums text-ink">
          {formatIDR(subtotal)}
        </td>
        <td className="px-3 py-2">
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => commit({ note })}
            placeholder="Catatan"
            aria-label={`Catatan ${item.label}`}
            className="h-8 w-full min-w-[120px] rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted focus:border-brand"
          />
        </td>
        <td className="px-3 py-2 text-right">
          <button
            type="button"
            onClick={() => onDelete(item)}
            aria-label={`Hapus ${item.label}`}
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-muted hover:bg-danger-bg hover:text-danger-ink"
          >
            <Trash2 size={12} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </td>
      </tr>
  );
}

function LineCard({
  item,
  code,
  onDelete,
}: {
  item: InvoiceItem;
  code: string;
  onDelete: (item: InvoiceItem) => void;
}) {
  const { qty, price, note, setNote, updateQty, updatePrice, commit, subtotal } = useLineState(
    item,
    code,
  );

  return (
      <li className="rounded-sm border border-border p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-ink">{item.label}</p>
            {item.serviceId && <p className="text-[10px] text-muted">Dari katalog layanan</p>}
          </div>
          <button
            type="button"
            onClick={() => onDelete(item)}
            aria-label={`Hapus ${item.label}`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-danger-bg hover:text-danger-ink"
          >
            <Trash2 size={12} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 grid grid-cols-[64px_minmax(0,1fr)] gap-2">
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-medium text-muted">Qty</span>
            <input
              value={qty}
              inputMode="numeric"
              aria-label={`Kuantitas ${item.label}`}
                          onChange={(event) => updateQty(event.target.value)}
              className="h-8 w-full rounded-sm border border-border bg-surface px-2 font-mono text-[11px] tabular-nums text-ink focus:border-brand"
            />
          </label>
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-medium text-muted">Harga satuan</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted">
                Rp
              </span>
              <input
                value={moneyOf(price)}
                inputMode="numeric"
                aria-label={`Harga satuan ${item.label}`}
                onChange={(event) => updatePrice(event.target.value)}
                className="h-8 w-full rounded-sm border border-border bg-surface pl-7 pr-2 font-mono text-[11px] tabular-nums text-ink focus:border-brand"
              />
            </div>
          </label>
        </div>
        <label className="mt-2 block">
          <span className="mb-0.5 block text-[10px] font-medium text-muted">Catatan</span>
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => commit({ note })}
            placeholder="Catatan"
            aria-label={`Catatan ${item.label}`}
            className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[11px] text-ink placeholder:text-muted focus:border-brand"
          />
        </label>
        <p className="mt-2 text-right font-mono text-[11px] tabular-nums text-ink">
          Subtotal <span className="font-semibold">{formatIDR(subtotal)}</span>
        </p>
      </li>
  );
}

export default function VisitServices({ code, patient, createdBy, canManage }: Props) {
  const services = useStore($services);
  useStore($invoices);
  const lines = visitServicesOf(code);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<ServiceForm>(EMPTY_FORM);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'name' | 'price' | null>(null);
  const [pendingDelete, setPendingDelete] = useState<InvoiceItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const suggestions = useMemo(() => {
    const key = debouncedQuery.trim().toLowerCase();
    const active = services.filter((service) => service.active);
    if (!key) return active.slice(0, 8);
    return active
      .filter(
        (service) =>
          service.name.toLowerCase().includes(key) ||
          service.category.toLowerCase().includes(key),
      )
      .slice(0, 8);
  }, [services, debouncedQuery]);

  const subtotal =
    Math.max(1, Number(form.qty) || 1) * Math.max(0, Number(moneyDigits(form.price)) || 0);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setQuery('');
    setDebouncedQuery('');
    setError('');
    setInvalidField(null);
  };

  const close = () => {
    resetForm();
    setOpen(false);
  };

  const chooseService = (id: string, name: string, price: number) => {
    setForm((current) => ({
      ...current,
      serviceId: id,
      name,
      price: String(price),
    }));
    setQuery(name);
    setError('');
    setInvalidField(null);
  };

  const save = () => {
    const name = form.name.trim();
    if (!name) {
      setError('Nama layanan wajib diisi.');
      setInvalidField('name');
      focusFirstInvalid();
      return;
    }
    const qty = Math.max(1, Math.round(Number(form.qty) || 1));
    const unit = Number(moneyDigits(form.price)) || 0;
    if (!Number.isFinite(unit) || unit < 0) {
      setError('Harga satuan tidak valid.');
      setInvalidField('price');
      focusFirstInvalid();
      return;
    }
    const saved = addVisitService({
      code,
      patient,
      name,
      qty,
      unit,
      note: form.note,
      serviceId: form.serviceId || undefined,
      createdBy,
    });
    if (!saved) {
      setError('Tagihan kunjungan sudah dibayar; layanan tidak bisa ditambah.');
      return;
    }
    pushToast(`${name} ditambahkan ke layanan kunjungan.`);
    // Drawer tetap terbuka supaya kasir/dokter bisa menambah beberapa layanan
    // berurutan. Hanya isian yang direset, daftar item di bawah tetap tampil.
    resetForm();
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    removeVisitService(code, pendingDelete.id ?? '');
    pushToast(`${pendingDelete.label} dihapus dari layanan kunjungan.`);
    setPendingDelete(null);
  };

  if (!canManage) return null;

  return (
    <section className="anim-fade-up overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            <Layers3 size={11} strokeWidth={1.9} aria-hidden="true" /> Layanan &amp; tindakan
          </p>
          <p className="mt-0.5 text-[14px] font-semibold text-ink">
            Layanan kunjungan{' '}
            <span className="font-mono text-[11px] font-normal tabular-nums text-muted">
              {lines.length} item
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm(EMPTY_FORM);
            setQuery('');
            setOpen(true);
          }}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
        >
          <Plus size={13} strokeWidth={2} aria-hidden="true" /> Tambah Layanan
        </button>
      </div>

      <div className="border-t border-border">
        {lines.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-muted">
            Belum ada layanan ditambahkan untuk kunjungan ini.
          </p>
        ) : (
          <>
            <table className="hidden w-full border-collapse sm:table">
              <thead>
                <tr className="border-b border-border text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                  <th className="px-3 py-2">Layanan</th>
                  <th className="px-3 py-2">Qty</th>
                  <th className="px-3 py-2">Harga</th>
                  <th className="px-3 py-2 text-right">Subtotal</th>
                  <th className="px-3 py-2">Catatan</th>
                  <th className="px-3 py-2" aria-label="Aksi" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((item) => (
                  <LineEditor
                    key={item.id}
                    item={item}
                    code={code}
                    onDelete={setPendingDelete}
                  />
                ))}
              </tbody>
            </table>
            <ul className="space-y-2 p-3 sm:hidden">
              {lines.map((item) => (
                <LineCard
                  key={item.id}
                  item={item}
                  code={code}
                  onDelete={setPendingDelete}
                />
              ))}
            </ul>
            <p className="border-t border-border px-4 py-2 text-right text-[11px] text-muted">
              Subtotal layanan{' '}
              <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">
                {formatIDR(lines.reduce((sum, item) => sum + item.qty * item.unit, 0))}
              </span>
            </p>
          </>
        )}
      </div>

      <Drawer
        open={open}
        onClose={close}
        eyebrow="Layanan kunjungan"
        title="Tambah layanan"
        widthClass="sm:w-[440px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={close} className="btn btn-ghost">
              Selesai
            </button>
            <button type="button" onClick={save} className="btn btn-primary">
              <Plus size={13} strokeWidth={2} aria-hidden="true" /> Tambah
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          {lines.length > 0 && (
            <div className="rounded-sm border border-border bg-surface-alt p-2.5">
              <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                Sudah ditambahkan ({lines.length})
              </p>
              <ul className="scroll-slim max-h-[150px] space-y-1 overflow-y-auto">
                {lines.map((item) => (
                  <li
                    key={item.id ?? item.label}
                    className="flex items-center justify-between gap-2 rounded-sm bg-surface px-2 py-1.5"
                  >
                    <span className="min-w-0 truncate text-[11px] text-ink">
                      {item.qty} × {item.label}
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-muted">
                      {formatIDR(item.qty * item.unit)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="block" data-invalid={invalidField === 'name' || undefined}>
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Nama layanan
            </span>
            <div className="relative">
              <Search
                size={13}
                strokeWidth={1.8}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={form.name}
                onChange={(event) => {
                  setForm({ ...form, name: event.target.value, serviceId: '' });
                  setQuery(event.target.value);
                  setError('');
                  setInvalidField(null);
                }}
                placeholder="Cari layanan atau ketik nama bebas"
                aria-invalid={invalidField === 'name'}
                className="h-10 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand"
              />
            </div>
          </label>

          <div className="rounded-sm border border-border bg-surface-alt p-2">
            <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
              Katalog layanan
            </p>
            <ul className="scroll-slim max-h-[220px] overflow-y-auto">
              {suggestions.length === 0 ? (
                <li className="px-2 py-2 text-[11px] text-muted">
                  Tidak ada layanan yang cocok. Nama bebas bisa langsung disimpan.
                </li>
              ) : (
                suggestions.map((service) => (
                  <li key={service.id}>
                    <button
                      type="button"
                      onClick={() => chooseService(service.id, service.name, service.price)}
                      className={`flex w-full items-start justify-between gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-sand ${
                        form.serviceId === service.id ? 'bg-sand' : ''
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[11.5px] font-medium text-ink">
                          {service.name}
                        </span>
                        <span className="block truncate text-[10px] text-muted">
                          {service.category}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink">
                        {formatIDR(service.price)}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="grid grid-cols-[80px_minmax(0,1fr)] gap-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Kuantitas
              </span>
              <input
                value={form.qty}
                inputMode="numeric"
                min={1}
                onChange={(event) => {
                  setForm({ ...form, qty: moneyDigits(event.target.value).slice(0, 3) || '1' });
                  setError('');
                }}
                className="h-10 w-full rounded-sm border border-border bg-surface px-2 font-mono text-[12px] tabular-nums text-ink focus:border-brand"
              />
            </label>
            <label className="block" data-invalid={invalidField === 'price' || undefined}>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Harga satuan
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted">
                  Rp
                </span>
                <input
                  value={moneyOf(moneyDigits(form.price))}
                  inputMode="numeric"
                  onChange={(event) => {
                    setForm({ ...form, price: moneyDigits(event.target.value) });
                    setError('');
                    setInvalidField(null);
                  }}
                  placeholder="0"
                  aria-invalid={invalidField === 'price'}
                  className="h-10 w-full rounded-sm border border-border bg-surface pl-8 pr-2 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand"
                />
              </div>
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Catatan <span className="font-normal normal-case">(opsional)</span>
            </span>
            <input
              value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
              placeholder="Mis. area pipi kiri, sesi ke-2"
              className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand"
            />
          </label>

          <div className="flex items-center justify-between rounded-sm border border-border bg-surface-alt px-3 py-2">
            <span className="text-[11px] font-medium text-muted">Subtotal</span>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">
              {formatIDR(subtotal)}
            </span>
          </div>

          {error && <p className="text-[11px] text-danger-ink">{error}</p>}
          <p className="text-[10.5px] leading-relaxed text-muted">
            Layanan disimpan pada kunjungan ini dan ikut ditagihkan di langkah Bayar.
            Layanan dengan nama sama akan menambah kuantitas baris yang sudah ada.
          </p>
        </div>
      </Drawer>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Hapus layanan?"
        body={`${pendingDelete?.label ?? 'Layanan'} akan dihapus dari kunjungan ${code} dan tidak ditagihkan.`}
        confirmLabel="Hapus"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  );
}
