import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { Boxes, PackagePlus, Pencil, Plus, Search, TriangleAlert } from 'lucide-react';
import Select from '../../ui/react/Select';
import Drawer from '../../ui/react/Drawer';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { $catalog, $stock, addStock, saveStockEntry } from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { STOCK_THRESHOLD, etiketOf } from '../../../stores/seed';
import { formatIDR } from '../../../lib/format';

interface StockEdit {
  original: string;
  name: string;
  price: string;
  count: string;
  unit: string;
}

export default function StockView() {
  const stock = useStore($stock);
  const catalog = useStore($catalog);
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<StockEdit | null>(null);
  const [editError, setEditError] = useState('');

  const drugOf = (name: string) => catalog.find((drug) => drug.name === name);

  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const clean = query.trim().toLowerCase();
  const visible = clean
    ? stock.filter((item) => {
        const drug = drugOf(item.name);
        return (
          item.name.toLowerCase().includes(clean) ||
          (drug ? etiketOf(drug.route).toLowerCase().includes(clean) : false)
        );
      })
    : stock;
  const lowCount = stock.filter((item) => item.count < STOCK_THRESHOLD).length;
  const totalUnits = stock.reduce((sum, item) => sum + item.count, 0);

  /** Stok hanya bisa ditambah; dosis & jadwal minum tetap ditentukan dokter. */
  const submit = () => {
    const name = pick.trim();
    const value = Number(amount.replace(/\D/g, ''));
    if (!name) {
      setError('Pilih obat yang akan ditambah stoknya.');
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError('Jumlah stok harus lebih dari 0.');
      return;
    }
    const unit = stock.find((item) => item.name === name)?.unit ?? 'unit';
    addStock(name, value, unit);
    pushToast(`Stok ${name} ditambah ${value} ${unit}.`);
    setPick('');
    setAmount('');
    setError('');
  };

  const openEdit = (name: string) => {
    const item = stock.find((entry) => entry.name === name);
    if (!item) return;
    setEditing({
      original: name,
      name,
      price: String(drugOf(name)?.price ?? 0),
      count: String(item.count),
      unit: item.unit,
    });
    setEditError('');
  };

  /** Simpan nama, harga, stok, dan satuan obat lewat modal edit. */
  const saveEdit = () => {
    if (!editing) return;
    const name = editing.name.trim();
    const price = Number(editing.price.replace(/\D/g, ''));
    const count = Number(editing.count.replace(/\D/g, ''));
    if (!name) {
      setEditError('Nama obat wajib diisi.');
      return;
    }
    const duplicate = stock.some(
      (item) => item.name.toLowerCase() === name.toLowerCase() && item.name !== editing.original,
    );
    if (duplicate) {
      setEditError('Nama obat tersebut sudah ada di daftar stok.');
      return;
    }
    if (!editing.price.trim()) {
      setEditError('Harga obat wajib diisi.');
      return;
    }
    if (!editing.count.trim()) {
      setEditError('Jumlah stok wajib diisi.');
      return;
    }
    saveStockEntry(editing.original, { name, price, count, unit: editing.unit });
    if (pick === editing.original) setPick(name);
    pushToast(`Data ${name} diperbarui.`);
    setEditing(null);
    setEditError('');
  };

  return (
    <div className="space-y-4">
      <section className="anim-fade-up grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            <Boxes size={12} strokeWidth={1.8} aria-hidden="true" /> Jenis obat
          </p>
          <p className="mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums text-ink">
            {stock.length}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Total unit</p>
          <p className="mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums text-ink">
            {totalUnits}
          </p>
        </div>
        <div className="rounded-md border border-border bg-surface p-4 shadow-hairline">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            <TriangleAlert size={12} strokeWidth={1.8} aria-hidden="true" /> Stok rendah
          </p>
          <p
            className={`mt-1 font-mono text-[20px] font-semibold leading-none tabular-nums ${
              lowCount > 0 ? 'text-danger-ink' : 'text-ink'
            }`}
          >
            {lowCount}
          </p>
        </div>
      </section>

      <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface p-4 shadow-hairline">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
          <PackagePlus size={12} strokeWidth={1.8} aria-hidden="true" /> Tambah stok obat
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">
          Pilih obat lalu masukkan jumlah masuk. Stok obat bertambah otomatis di checklist apoteker.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px_auto]">
          <Select
            value={pick || null}
            ariaLabel="Pilih obat untuk tambah stok"
            placeholder="Pilih obat…"
            options={catalog.map((drug) => ({ value: drug.name, label: drug.name }))}
            onChange={(value) => {
              setPick(value);
              setError('');
            }}
          />
          <input
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value.replace(/\D/g, ''));
              setError('');
            }}
            inputMode="numeric"
            placeholder="Jumlah"
            aria-label="Jumlah stok masuk"
            className="h-10 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          />
          <button
            type="button"
            onClick={submit}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-sm border border-brand bg-brand px-4 text-[12px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
          >
            <Plus size={14} strokeWidth={2} aria-hidden="true" />
            Tambah Stok
          </button>
        </div>
        {error && <p className="mt-2 text-[11px] text-danger-ink">{error}</p>}
        <p className="mt-2 text-[10px] leading-relaxed text-muted">
          Ambang minimum <span className="font-mono tabular-nums">{STOCK_THRESHOLD}</span> unit per
          item. Dosis dan jadwal minum obat tetap ditentukan dokter pada resep.
        </p>
      </section>

      <section className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface shadow-hairline">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Persediaan</p>
            <p className="mt-0.5 text-[13px] font-semibold text-ink">Daftar stok obat</p>
          </div>
          <div className="relative w-full sm:w-[280px]">
            <Search
              size={14}
              strokeWidth={1.7}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari nama obat atau etiket…"
              aria-label="Cari stok obat"
              className="h-9 w-full rounded-sm border border-border bg-surface pl-8 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
            />
          </div>
        </div>

        {visible.length === 0 ? (
          <p className="px-4 py-10 text-center text-[12px] text-muted">
            Obat tidak ditemukan. Coba kata kunci lain.
          </p>
        ) : (
          <>
            <div className="scroll-slim hidden overflow-x-auto md:block">
              <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
                <thead>
                  <tr className="border-b border-border text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                    <th className="px-4 py-2.5 font-semibold">Obat</th>
                    <th className="px-4 py-2.5 font-semibold">Etiket</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Harga</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Stok</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((item) => {
                    const drug = drugOf(item.name);
                    const low = item.count < STOCK_THRESHOLD;
                    return (
                      <tr key={item.name} className="border-b border-border last:border-b-0 hover:bg-surface-alt">
                        <td className="px-4 py-2.5 text-[12px] text-ink">{item.name}</td>
                        <td className="px-4 py-2.5 text-[11px] text-muted">
                          {drug ? etiketOf(drug.route) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[12px] tabular-nums text-muted">
                          {formatIDR(drug?.price ?? 0)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono text-[12px] tabular-nums ${
                            low ? 'text-danger-ink' : 'text-ink'
                          }`}
                        >
                          {item.count} {item.unit}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.05em] ${
                              low ? 'bg-danger-bg text-danger-ink' : 'bg-ok-bg text-ok-ink'
                            }`}
                          >
                            {low ? 'Stok Rendah' : 'Available'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(item.name)}
                              aria-label={`Edit data ${item.name}`}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPick(item.name);
                                setError('');
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                            >
                              <Plus size={11} strokeWidth={2} aria-hidden="true" />
                              Tambah
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {visible.map((item) => {
                const low = item.count < STOCK_THRESHOLD;
                return (
                  <li key={item.name} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[12px] text-ink">{item.name}</p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        <span className={`font-mono tabular-nums ${low ? 'text-danger-ink' : 'text-ink'}`}>
                          {item.count} {item.unit}
                        </span>
                        {' · '}
                        {low ? 'Stok Rendah' : 'Available'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(item.name)}
                        aria-label={`Edit data ${item.name}`}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        <Pencil size={11} strokeWidth={2} aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPick(item.name);
                          setError('');
                        }}
                        aria-label={`Tambah stok ${item.name}`}
                        className="flex h-8 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand"
                      >
                        <Plus size={11} strokeWidth={2} aria-hidden="true" />
                        Tambah
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      <Drawer
        open={editing !== null}
        onClose={() => {
          setEditing(null);
          setEditError('');
        }}
        title="Edit data obat"
        eyebrow="Persediaan"
        widthClass="sm:w-[380px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setEditError('');
              }}
              className="inline-flex h-9 items-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              Simpan
            </button>
          </div>
        }
      >
        {editing && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Nama obat
              </span>
              <input
                value={editing.name}
                onChange={(event) => {
                  setEditing({ ...editing, name: event.target.value });
                  setEditError('');
                }}
                aria-label="Nama obat"
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                Harga per unit
              </span>
              <input
                value={editing.price}
                onChange={(event) => {
                  setEditing({ ...editing, price: event.target.value.replace(/\D/g, '') });
                  setEditError('');
                }}
                inputMode="numeric"
                aria-label="Harga per unit"
                className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
              <span className="mt-1 block text-[10.5px] text-muted">
                {formatIDR(Number(editing.price) || 0)} · dipakai di checklist apoteker.
              </span>
            </label>
            <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Jumlah stok
                </span>
                <input
                  value={editing.count}
                  onChange={(event) => {
                    setEditing({ ...editing, count: event.target.value.replace(/\D/g, '') });
                    setEditError('');
                  }}
                  inputMode="numeric"
                  aria-label="Jumlah stok"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Satuan
                </span>
                <input
                  value={editing.unit}
                  onChange={(event) => {
                    setEditing({ ...editing, unit: event.target.value });
                    setEditError('');
                  }}
                  aria-label="Satuan"
                  className="h-9 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>
            </div>
            {editError && <p className="text-[11px] text-danger-ink">{editError}</p>}
            <p className="text-[10.5px] leading-relaxed text-muted">
              Perubahan nama ikut dipakai resep yang sudah masuk. Ambang stok rendah tetap{' '}
              <span className="font-mono tabular-nums">{STOCK_THRESHOLD}</span> unit.
            </p>
          </div>
        )}
      </Drawer>

      <ToastHost />
    </div>
  );
}
