import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { Boxes, Check, ClipboardList, FlaskConical, ListChecks, Megaphone, Plus, Printer, Search } from 'lucide-react';
import Select from '../../ui/react/Select';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { RxStatusPill } from '../../ui/react/StatusPill';
import {
  $prescriptions,
  $stock,
  addStock,
  advancePrescription,
  setActiveCall,
  toggleRxCheck,
  updatePrescription,
} from '../../../stores/clinic';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  CLINIC,
  DRUG_CATALOG,
  STOCK_THRESHOLD,
  etiketOf,
} from '../../../stores/seed';
import { formatIDR } from '../../../lib/format';

const priceOf = (name: string) => DRUG_CATALOG.find((drug) => drug.name === name)?.price ?? 0;

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char,
  );

/** Sticker obat ukuran label kecil (60 × 40 mm), satu label per obat. */
const stickerStyles = `
@page { size: 60mm 40mm; margin: 1mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; }
body { font-family: "Segoe UI", system-ui, -apple-system, sans-serif; }
.sticker {
  width: 58mm; height: 38mm; padding: 2.2mm 2.5mm; overflow: hidden;
  border: 0.4mm solid #111; border-radius: 1mm;
  display: flex; flex-direction: column; gap: 0.8mm;
  page-break-after: always;
}
.sticker:last-child { page-break-after: auto; }
.row { display: flex; justify-content: space-between; align-items: baseline; gap: 2mm; }
.clinic { font-size: 6.5pt; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
.etiket { font-size: 5.6pt; font-weight: 700; text-transform: uppercase; border: 0.3mm solid #111; border-radius: 0.8mm; padding: 0.3mm 0.9mm; white-space: nowrap; }
.name { font-size: 10pt; font-weight: 700; line-height: 1.1; }
.dose { font-size: 8pt; font-weight: 600; }
.app { font-size: 7.2pt; line-height: 1.25; flex: 1; }
.note { font-size: 6.4pt; font-style: italic; }
.meta { display: flex; justify-content: space-between; gap: 2mm; font-size: 6.4pt; }
.foot { display: flex; justify-content: space-between; gap: 2mm; border-top: 0.25mm solid #111; padding-top: 0.7mm; font-size: 6.2pt; }
`;

export default function ApotekerView() {
  const prescriptions = useStore($prescriptions);
  const stock = useStore($stock);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stockQuery, setStockQuery] = useState('');
  const [stockPick, setStockPick] = useState('');
  const [stockAmount, setStockAmount] = useState('');
  const [stockError, setStockError] = useState('');

  const stockOf = (name: string) => stock.find((item) => item.name === name);
  const stockQueryClean = stockQuery.trim().toLowerCase();
  const visibleStock = stockQueryClean
    ? stock.filter((item) => item.name.toLowerCase().includes(stockQueryClean))
    : stock;

  /** Hanya jumlah yang ditambah; dosis & jadwal minum tetap milik dokter. */
  const submitStock = () => {
    const name = stockPick.trim();
    const amount = Number(stockAmount.replace(/\D/g, ''));
    if (!name) {
      setStockError('Pilih obat yang akan ditambah stoknya.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setStockError('Jumlah stok harus lebih dari 0.');
      return;
    }
    const unit = stockOf(name)?.unit ?? 'unit';
    addStock(name, amount, unit);
    pushToast(`Stok ${name} ditambah ${amount} ${unit}.`);
    setStockPick('');
    setStockAmount('');
    setStockError('');
  };

  const selected = prescriptions.find((item) => item.id === selectedId) ?? prescriptions[0] ?? null;

  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const printStickers = () => {
    if (!selected) return;
    const win = window.open('', '_blank', 'width=520,height=680');
    if (!win) {
      pushToast('Izinkan pop-up di browser ini untuk mencetak sticker obat.');
      return;
    }
    const printDate = new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const expiry = selected.expiryDate
      ? new Date(`${selected.expiryDate}T00:00:00`).toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '';
    const stickers = selected.items
      .map((item) => {
        const note = item.notes?.trim();
        return `
          <div class="sticker">
            <div class="row">
              <span class="clinic">${escapeHtml(CLINIC.name)}</span>
              <span class="etiket">${escapeHtml(etiketOf(item.route))}</span>
            </div>
            <div class="name">${escapeHtml(item.name)}</div>
            <div class="dose">${escapeHtml(item.dosage)} · jumlah ${escapeHtml(String(item.qty))}</div>
            <div class="app">${escapeHtml(item.application)}</div>
            ${note ? `<div class="note">Keterangan: ${escapeHtml(note)}</div>` : ''}
            <div class="meta">
              <span>Pasien: ${escapeHtml(selected.patient)}</span>
              <span>${escapeHtml(selected.code)} · ${escapeHtml(selected.id)}</span>
            </div>
            <div class="foot">
              <span>${escapeHtml(selected.doctor)}</span>
              <span>${expiry ? `ED ${escapeHtml(expiry)}` : escapeHtml(printDate)}</span>
            </div>
          </div>`;
      })
      .join('');

    win.document.title = `Sticker Obat — ${selected.patient}`;
    win.document.head.innerHTML = `<meta charset="utf-8" /><style>${stickerStyles}</style>`;
    win.document.body.innerHTML = stickers;
    win.document.close();
    win.focus();
    win.setTimeout(() => win.print(), 300);
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_380px_200px]">
      <section className="anim-fade-up rounded-md border border-border bg-surface shadow-hairline">
        <div className="border-b border-border px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">E-prescription queue</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <ClipboardList size={14} strokeWidth={1.8} aria-hidden="true" /> Resep Masuk
          </p>
          <p className="font-mono text-[11px] tabular-nums text-muted">{prescriptions.length} resep hari ini</p>
        </div>
        <ul>
          {prescriptions.map((rx) => {
            const isSelected = selected?.id === rx.id;
            return (
              <li key={rx.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => setSelectedId(rx.id)}
                  className={`w-full border-l-2 px-4 py-3 text-left transition-colors ${
                    isSelected ? 'border-brand bg-surface-alt' : 'border-transparent hover:bg-surface-alt'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold tabular-nums text-ink">{rx.code}</span>
                        <span className="text-[13px] text-ink">{rx.patient}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-muted">
                        {rx.doctor} · <span className="font-mono tabular-nums">{rx.arrival}</span>
                      </p>
                      <p className="mt-1 text-[11px] text-muted">
                        {rx.type} · <span className="font-mono tabular-nums">{rx.items.length} item</span>
                      </p>
                    </div>
                    <RxStatusPill status={rx.status} />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="anim-fade-up anim-delay-1 rounded-md border border-border bg-surface shadow-hairline">
        {selected ? (
          <div className="flex h-full flex-col">
            <div className="border-b border-border px-4 py-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <FlaskConical size={11} strokeWidth={1.9} aria-hidden="true" /> Detail resep
              </p>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <p className="text-[14px] font-semibold text-ink">{selected.patient}</p>
                <RxStatusPill status={selected.status} />
              </div>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-muted">
                {selected.code} · {selected.id} · {selected.arrival}
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {selected.doctor} · {selected.type}
              </p>
            </div>

            <div className="flex-1 px-4 py-4">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <ListChecks size={11} strokeWidth={1.9} aria-hidden="true" /> Checklist sediaan
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-muted">
                Dosis &amp; jadwal minum obat ditetapkan dokter pada resep; apoteker menyiapkan sesuai resep.
              </p>
              <ul className="mt-2 space-y-2">
                {selected.items.map((item) => {
                  const checked = (selected.checked ?? []).includes(item.name);
                  const stock = stockOf(item.name);
                  const low = stock ? stock.count < STOCK_THRESHOLD : false;
                  return (
                    <li key={item.name} className="rounded-sm border border-border p-3">
                      <label className="flex cursor-pointer items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${
                            checked ? 'border-brand bg-brand text-white' : 'border-border bg-surface'
                          }`}
                          aria-hidden="true"
                        >
                          {checked && <Check size={11} strokeWidth={2.6} />}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRxCheck(selected.id, item.name)}
                          className="sr-only"
                        />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12px] font-medium text-ink">{item.name}</span>
                            <span
                              className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.05em] ${
                                item.route === 'oral' ? 'bg-surface-alt text-muted' : 'bg-sand text-sand-ink'
                              }`}
                            >
                              {etiketOf(item.route)}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[11px] text-muted">
                            <span className="font-mono tabular-nums">{item.dosage}</span> · qty{' '}
                            <span className="font-mono tabular-nums">{item.qty}</span>
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{item.application}</span>
                          {item.notes?.trim() && (
                            <span className="mt-0.5 block text-[11px] italic leading-relaxed text-muted">
                              Keterangan: {item.notes}
                            </span>
                          )}
                          <span className="mt-1 flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-sm px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.05em] ${
                                low ? 'bg-danger-bg text-danger-ink' : 'bg-ok-bg text-ok-ink'
                              }`}
                            >
                              {low ? 'Stok Rendah' : 'Available'}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-muted">
                              {stock ? `${stock.count} ${stock.unit}` : '—'} · {formatIDR(priceOf(item.name))}
                            </span>
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <label className="mt-4 block">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  Preparation notes
                </span>
                <textarea
                  rows={3}
                  value={selected.notes ?? ''}
                  onChange={(event) => updatePrescription(selected.id, { notes: event.target.value })}
                  placeholder="Catatan racikan, nomor batch, catatan etiket…"
                  className="w-full rounded-sm border border-border bg-surface p-3 text-[12px] leading-relaxed text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                />
              </label>

              <button
                type="button"
                aria-pressed={!!selected.batchVerified}
                onClick={() =>
                  updatePrescription(
                    selected.id,
                    selected.batchVerified
                      ? { batchVerified: false, expiryDate: undefined }
                      : { batchVerified: true, expiryDate: selected.expiryDate ?? '' },
                  )
                }
                className={`mt-3 flex w-full items-center justify-between gap-3 rounded-sm border px-3 py-2 text-left text-[12px] ${
                  selected.batchVerified
                    ? 'border-brand bg-sand text-sand-ink'
                    : 'border-border bg-surface text-muted hover:bg-surface-alt'
                }`}
              >
                <span>Batch &amp; expiry verified</span>
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-sm border ${
                    selected.batchVerified ? 'border-brand bg-brand text-white' : 'border-border bg-surface'
                  }`}
                  aria-hidden="true"
                >
                  {selected.batchVerified && <Check size={11} strokeWidth={2.6} />}
                </span>
              </button>

              {selected.batchVerified && (
                <label className="mt-2 block">
                  <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                    Tanggal kedaluwarsa batch
                  </span>
                  <input
                    type="date"
                    value={selected.expiryDate ?? ''}
                    onChange={(event) =>
                      updatePrescription(selected.id, { expiryDate: event.target.value || undefined })
                    }
                    className="h-9 w-full rounded-sm border border-border bg-surface px-3 font-mono text-[12px] tabular-nums text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  />
                  <span className="mt-1 block text-[10px] leading-relaxed text-muted">
                    Tanggal ini tercetak sebagai <span className="font-mono">ED</span> pada sticker obat.
                  </span>
                </label>
              )}
            </div>

            <div className="border-t border-border px-4 py-3">
              {selected.status === 'Pending' && (
                <button
                  type="button"
                  onClick={() => {
                    advancePrescription(selected.id, 'Compounding');
                    pushToast(`${selected.id} mulai diracik.`);
                  }}
                  className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  Start Preparing / Racik
                </button>
              )}
              {selected.status === 'Compounding' && (
                <button
                  type="button"
                  onClick={() => {
                    advancePrescription(selected.id, 'Ready for Pickup');
                    pushToast(`${selected.id} siap · kasir dinotifikasi.`);
                  }}
                  className="h-10 w-full rounded-sm border border-brand bg-brand px-4 text-[13px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  Mark Ready &amp; Notify Cashier
                </button>
              )}
              {selected.status === 'Ready for Pickup' && (
                <div className="space-y-2">
                  <p className="flex items-center justify-center gap-1.5 rounded-sm bg-ok-bg px-3 py-2.5 text-[12px] font-medium text-ok-ink">
                    <Check size={13} strokeWidth={2.2} aria-hidden="true" /> Siap diambil · kasir sudah dinotifikasi
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCall({ code: selected.code, name: selected.patient, point: 'apoteker' });
                      pushToast(`${selected.code} dikirim ke layar Panggilan.`);
                    }}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <Megaphone size={14} strokeWidth={1.8} aria-hidden="true" />
                    Panggil ke Apotek
                  </button>
                </div>
              )}

              <div className="mt-3 border-t border-border pt-3">
                <button
                  type="button"
                  onClick={printStickers}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                >
                  <Printer size={14} strokeWidth={1.8} aria-hidden="true" />
                  Cetak Sticker Obat ({selected.items.length})
                </button>
                <p className="mt-1 text-center text-[10px] leading-relaxed text-muted">
                  Satu sticker per obat · kertas label 60 × 40 mm
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium text-ink">Belum ada resep masuk.</p>
            <p className="mt-1 text-[12px] text-muted">Resep dari dokter akan muncul di sini.</p>
          </div>
        )}
      </section>

      <aside className="anim-fade-up anim-delay-2 rounded-md border border-border bg-surface p-4 shadow-hairline lg:col-span-2 xl:col-span-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Stock Watchlist</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <Boxes size={13} strokeWidth={1.8} aria-hidden="true" /> Fast-moving items
        </p>

        <div className="relative mt-3">
          <Search
            size={13}
            strokeWidth={1.7}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            value={stockQuery}
            onChange={(event) => setStockQuery(event.target.value)}
            placeholder="Cari obat…"
            aria-label="Cari stok obat"
            className="h-8 w-full rounded-sm border border-border bg-surface pl-8 pr-2.5 text-[11px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
          />
        </div>

        <ul className="mt-3 space-y-2">
          {visibleStock.length === 0 ? (
            <li className="rounded-sm border border-dashed border-border px-2.5 py-4 text-center text-[10px] text-muted">
              Obat tidak ditemukan.
            </li>
          ) : (
            visibleStock.map((item) => {
              const low = item.count < STOCK_THRESHOLD;
              return (
                <li key={item.name} className="flex items-start justify-between gap-2 border-b border-border pb-2 last:border-b-0">
                  <div className="min-w-0">
                    <p className="truncate text-[11px] text-ink">{item.name}</p>
                    <p className="font-mono text-[10px] tabular-nums text-muted">{item.unit}</p>
                    {low && (
                      <span className="mt-0.5 inline-block rounded-sm bg-danger-bg px-1 py-0.5 text-[9px] font-medium uppercase tracking-[0.05em] text-danger-ink">
                        Stok Rendah
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <p className={`font-mono text-[12px] tabular-nums ${low ? 'text-danger-ink' : 'text-ink'}`}>
                      {item.count}
                    </p>
                    <button
                      type="button"
                      onClick={() => setStockPick(item.name)}
                      aria-label={`Tambah stok ${item.name}`}
                      className="flex h-6 w-6 items-center justify-center rounded-sm border border-border bg-surface text-muted hover:bg-sand hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                    >
                      <Plus size={11} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })
          )}
        </ul>

        <div className="mt-3 border-t border-border pt-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">Tambah stok obat</p>
          <div className="mt-1.5">
            <Select
              value={stockPick || null}
              ariaLabel="Pilih obat untuk tambah stok"
              placeholder="Pilih obat…"
              options={DRUG_CATALOG.map((drug) => ({ value: drug.name, label: drug.name }))}
              onChange={(value) => {
                setStockPick(value);
                setStockError('');
              }}
            />
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <input
              value={stockAmount}
              onChange={(event) => {
                setStockAmount(event.target.value.replace(/\D/g, ''));
                setStockError('');
              }}
              inputMode="numeric"
              placeholder="Jumlah"
              aria-label="Jumlah stok masuk"
              className="h-8 w-full min-w-0 rounded-sm border border-border bg-surface px-2 font-mono text-[11px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            />
            <button
              type="button"
              onClick={submitStock}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border border-brand bg-brand px-2.5 text-[11px] font-medium text-white hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              <Plus size={11} strokeWidth={2} aria-hidden="true" />
              Tambah
            </button>
          </div>
          {stockError && <p className="mt-1 text-[10px] text-danger-ink">{stockError}</p>}
        </div>

        <p className="mt-3 text-[10px] leading-relaxed text-muted">
          Ambang minimum <span className="font-mono tabular-nums">{STOCK_THRESHOLD}</span> unit per item.
          Stok hanya bisa ditambah; jadwal minum obat tetap ditentukan dokter.
        </p>
      </aside>

      <ToastHost />
    </div>
  );
}
