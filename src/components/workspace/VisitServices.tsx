import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { Check, Layers3, Plus, Search, Trash2, X } from 'lucide-react';
import Drawer from '../ui/react/Drawer';
import ConfirmDialog from '../ui/react/ConfirmDialog';
import { pushToast } from '../ui/react/Toast';
import { focusFirstInvalid } from '../../lib/formFocus';
import {
  $invoices,
  $services,
  addVisitServices,
  removeVisitService,
  updateVisitService,
  visitServicesOf,
} from '../../stores/clinic';
import { formatIDR } from '../../lib/format';
import type { ClinicService, InvoiceItem } from '../../stores/seed';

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

interface SelectedService {
  key: string;
  serviceId?: string;
  name: string;
  qty: string;
  price: string;
  note: string;
  manual: boolean;
}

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

function ServiceDetails({
  item,
  onChange,
  onRemove,
}: {
  item: SelectedService;
  onChange: (patch: Partial<SelectedService>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="mt-2.5 grid grid-cols-[68px_minmax(0,1fr)] gap-2 border-t border-border pt-2.5">
      {item.manual && (
        <label className="col-span-2 block">
          <span className="mb-1 block text-[10px] font-medium text-muted">Nama layanan</span>
          <input
            value={item.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="Nama layanan"
            className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[11.5px] text-ink placeholder:text-muted focus:border-brand"
          />
        </label>
      )}
      <label className="block">
        <span className="mb-1 block text-[10px] font-medium text-muted">Qty</span>
        <input
          value={item.qty}
          inputMode="numeric"
          aria-label={`Kuantitas ${item.name}`}
          onChange={(event) =>
            onChange({ qty: moneyDigits(event.target.value).slice(0, 3) || '1' })
          }
          className="h-8 w-full rounded-sm border border-border bg-surface px-2 font-mono text-[11px] tabular-nums text-ink focus:border-brand"
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-[10px] font-medium text-muted">Harga satuan</span>
        <div className="relative">
          <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-muted">
            Rp
          </span>
          <input
            value={moneyOf(moneyDigits(item.price))}
            inputMode="numeric"
            aria-label={`Harga satuan ${item.name}`}
            onChange={(event) => onChange({ price: moneyDigits(event.target.value) })}
            placeholder="0"
            className="h-8 w-full rounded-sm border border-border bg-surface pl-7 pr-2 font-mono text-[11px] tabular-nums text-ink placeholder:text-muted focus:border-brand"
          />
        </div>
      </label>
      <label className="col-span-2 block">
        <span className="mb-1 block text-[10px] font-medium text-muted">
          Catatan <span className="font-normal">(opsional)</span>
        </span>
        <input
          value={item.note}
          onChange={(event) => onChange({ note: event.target.value })}
          placeholder="Mis. area pipi kiri, sesi ke-2"
          className="h-8 w-full rounded-sm border border-border bg-surface px-2 text-[11.5px] text-ink placeholder:text-muted focus:border-brand"
        />
      </label>
      {item.manual && (
        <button
          type="button"
          onClick={onRemove}
          className="col-span-2 inline-flex h-8 w-fit items-center gap-1.5 rounded-sm px-1.5 text-[11px] font-medium text-muted transition-colors duration-200 ease-out hover:text-danger-ink focus-visible:ring-2 focus-visible:ring-brand"
        >
          <X size={12} strokeWidth={2} aria-hidden="true" />
          Hapus layanan manual
        </button>
      )}
    </div>
  );
}

export default function VisitServices({ code, patient, createdBy, canManage }: Props) {
  const services = useStore($services);
  useStore($invoices);
  const lines = visitServicesOf(code);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Record<string, SelectedService>>({});
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<InvoiceItem | null>(null);

  const activeServices = services.filter((service) => service.active);
  const q = query.trim().toLowerCase();
  const suggestions = q
    ? activeServices.filter(
        (service) =>
          service.name.toLowerCase().includes(q) || service.category.toLowerCase().includes(q),
      )
    : activeServices;

  const selectedList = Object.values(selected);
  const selectedCount = selectedList.length;
  const subtotal = selectedList.reduce(
    (sum, item) =>
      sum + Math.max(1, Number(item.qty) || 1) * Math.max(0, Number(moneyDigits(item.price)) || 0),
    0,
  );

  const resetAll = () => {
    setSelected({});
    setQuery('');
    setError('');
  };

  const close = () => {
    resetAll();
    setOpen(false);
  };

  const toggleService = (service: ClinicService) => {
    const key = `service:${service.id}`;
    setError('');
    setSelected((current) => {
      if (current[key]) {
        const next = { ...current };
        delete next[key];
        return next;
      }
      return {
        ...current,
        [key]: {
          key,
          serviceId: service.id,
          name: service.name,
          qty: '1',
          price: String(service.price),
          note: '',
          manual: false,
        },
      };
    });
  };

  const manualKey = `manual:${q}`;
  const manualExists =
    q.length >= 2 &&
    !activeServices.some((service) => service.name.trim().toLowerCase() === q) &&
    !selected[manualKey];

  const addManual = () => {
    const name = query.trim();
    if (name.length < 2) return;
    setError('');
    setSelected((current) => ({
      ...current,
      [manualKey]: {
        key: manualKey,
        name,
        qty: '1',
        price: '',
        note: '',
        manual: true,
      },
    }));
    setQuery('');
  };

  const updateSelected = (key: string, patch: Partial<SelectedService>) => {
    setSelected((current) =>
      current[key] ? { ...current, [key]: { ...current[key], ...patch } } : current,
    );
  };

  const removeSelected = (key: string) => {
    setSelected((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const save = () => {
    const drafts = Object.values(selected)
      .map((item) => ({
        name: item.name.trim(),
        qty: Math.max(1, Math.round(Number(item.qty) || 1)),
        unit: Math.max(0, Math.round(Number(moneyDigits(item.price)) || 0)),
        note: item.note,
        serviceId: item.serviceId,
      }))
      .filter((item) => item.name.length > 0);
    if (drafts.length === 0) {
      setError('Pilih minimal satu layanan terlebih dahulu.');
      focusFirstInvalid();
      return;
    }
    const saved = addVisitServices(
      drafts.map((item) => ({
        code,
        patient,
        name: item.name,
        qty: item.qty,
        unit: item.unit,
        note: item.note,
        serviceId: item.serviceId,
        createdBy,
      })),
    );
    if (!saved) {
      setError('Tagihan kunjungan sudah dibayar; layanan tidak bisa ditambah.');
      focusFirstInvalid();
      return;
    }
    pushToast(`${drafts.length} layanan ditambahkan ke layanan kunjungan.`);
    close();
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
            resetAll();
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
        widthClass="sm:w-[460px]"
        footer={
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <span
                key={selectedCount}
                className="anim-tick inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-alt px-2 py-1 text-[11px] font-medium text-ink"
              >
                <span
                  className={`inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm border transition-colors duration-200 ease-out ${
                    selectedCount > 0
                      ? 'border-brand bg-brand text-white'
                      : 'border-border bg-surface text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  <Check size={10} strokeWidth={3} />
                </span>
                {selectedCount} layanan dipilih
              </span>
              <span
                key={subtotal}
                className="anim-tick font-mono text-[13px] font-semibold tabular-nums text-ink"
              >
                {formatIDR(subtotal)}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={close} className="btn btn-ghost">
                Tutup
              </button>
              <button
                type="button"
                onClick={save}
                disabled={selectedCount === 0}
                className={`btn btn-primary transition-[opacity,background-color,border-color,transform] duration-200 ease-out ${
                  selectedCount === 0 ? 'opacity-50' : 'opacity-100'
                }`}
              >
                <Check size={14} strokeWidth={2} aria-hidden="true" />
                Simpan
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
              Cari layanan <span className="font-normal normal-case">(opsional)</span>
            </span>
            <div className="relative">
              <Search
                size={13}
                strokeWidth={1.8}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Filter nama atau kategori layanan"
                aria-label="Cari layanan"
                className="h-10 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </div>
          </label>

          <div className="rounded-sm border border-border bg-surface-alt p-2">
            <p className="flex items-center justify-between px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
              <span>Katalog layanan</span>
              <span className="font-mono tabular-nums">{suggestions.length}</span>
            </p>
            <ul className="space-y-1">
              {suggestions.length === 0 ? (
                <li className="px-2 py-2 text-[11px] text-muted">
                  Tidak ada layanan katalog yang cocok.
                </li>
              ) : (
                suggestions.map((service) => {
                  const key = `service:${service.id}`;
                  const item = selected[key];
                  const checked = Boolean(item);
                  return (
                    <li
                      key={service.id}
                      className={`rounded-sm border transition-[background-color,border-color] duration-200 ease-out ${
                        checked
                          ? 'border-brand bg-surface'
                          : 'border-transparent bg-surface hover:bg-sand'
                      }`}
                    >
                      <label className="flex cursor-pointer items-start gap-2.5 px-2.5 py-2">
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border transition-[background-color,border-color,transform] duration-200 ease-out ${
                            checked
                              ? 'scale-100 border-brand bg-brand text-white'
                              : 'border-border bg-surface text-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          <Check size={11} strokeWidth={3} />
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleService(service)}
                          className="sr-only"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] font-medium text-ink">
                                {service.name}
                              </span>
                              <span className="block truncate text-[10px] text-muted">
                                {service.category}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink">
                              {formatIDR(service.price)}
                            </span>
                          </span>
                        </span>
                      </label>
                      <div
                        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                          checked ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                        }`}
                        aria-hidden={!checked}
                      >
                        <div className="overflow-hidden px-3 pb-3">
                          {item && (
                            <ServiceDetails
                              item={item}
                              onChange={(patch) => updateSelected(key, patch)}
                              onRemove={() => removeSelected(key)}
                            />
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })
              )}
            </ul>
          </div>

          {manualExists && (
            <button
              type="button"
              onClick={addManual}
              className="anim-tick flex w-full items-center justify-between gap-2 rounded-sm border border-dashed border-border bg-surface px-3 py-2 text-left text-[11.5px] font-medium text-ink transition-colors duration-200 ease-out hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            >
              <span className="min-w-0 truncate">
                Tambah “{query.trim()}” sebagai layanan manual
              </span>
              <Plus size={13} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            </button>
          )}

          {selectedList.some((item) => item.manual) && (
            <div className="rounded-sm border border-border bg-surface-alt p-2">
              <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted">
                Layanan manual dipilih
              </p>
              <ul className="space-y-1">
                {selectedList
                  .filter((item) => item.manual)
                  .map((item) => (
                    <li
                      key={item.key}
                      className="rounded-sm border border-brand bg-surface px-2.5 py-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 truncate text-[12px] font-medium text-ink">
                          {item.name || 'Layanan manual'}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeSelected(item.key)}
                          aria-label={`Hapus ${item.name}`}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted transition-colors duration-200 ease-out hover:bg-danger-bg hover:text-danger-ink"
                        >
                          <X size={12} strokeWidth={2} aria-hidden="true" />
                        </button>
                      </div>
                      <ServiceDetails
                        item={item}
                        onChange={(patch) => updateSelected(item.key, patch)}
                        onRemove={() => removeSelected(item.key)}
                      />
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {error && (
            <p
              role="alert"
              data-invalid="true"
              className="rounded-sm bg-danger-bg px-3 py-2 text-[11px] text-danger-ink"
            >
              {error}
            </p>
          )}
          <p className="text-[10.5px] leading-relaxed text-muted">
            Centang semua layanan yang dilakukan sekaligus, atur jumlah dan harga bila perlu, lalu
            tekan <span className="font-medium text-ink">Simpan</span>. Layanan disimpan pada
            kunjungan ini dan ikut ditagihkan di langkah Bayar.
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
