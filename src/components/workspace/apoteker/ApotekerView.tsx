import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { Boxes, Check, ClipboardList, FlaskConical, ListChecks, Megaphone } from 'lucide-react';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import { RxStatusPill } from '../../ui/react/StatusPill';
import {
  $prescriptions,
  advancePrescription,
  setActiveCall,
  toggleRxCheck,
  updatePrescription,
} from '../../../stores/clinic';
import { announceCall } from '../../../lib/announce';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import { DRUG_CATALOG, STOCK_THRESHOLD, STOCK_WATCHLIST, etiketOf } from '../../../stores/seed';
import { formatIDR } from '../../../lib/format';

const stockOf = (name: string) => STOCK_WATCHLIST.find((item) => item.name === name);
const priceOf = (name: string) => DRUG_CATALOG.find((drug) => drug.name === name)?.price ?? 0;

export default function ApotekerView() {
  const prescriptions = useStore($prescriptions);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = prescriptions.find((item) => item.id === selectedId) ?? prescriptions[0] ?? null;

  const { mounted, me, allowed } = useWorkspaceAccess(['apoteker', 'dokter', 'superadmin']);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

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
                onClick={() => updatePrescription(selected.id, { batchVerified: !selected.batchVerified })}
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
                      const spoken = announceCall('apoteker', selected.code);
                      setActiveCall({ code: selected.code, name: selected.patient, point: 'apoteker' });
                      pushToast(
                        spoken
                          ? `${selected.code} dipanggil ke apotek.`
                          : `${selected.code} dipanggil, tetapi browser ini tidak mendukung suara.`,
                      );
                    }}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 text-[13px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
                  >
                    <Megaphone size={14} strokeWidth={1.8} aria-hidden="true" />
                    Panggil ke Apotek
                  </button>
                </div>
              )}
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
        <ul className="mt-3 space-y-2">
          {STOCK_WATCHLIST.map((item) => {
            const low = item.count < STOCK_THRESHOLD;
            return (
              <li key={item.name} className="flex items-start justify-between gap-2 border-b border-border pb-2 last:border-b-0">
                <div className="min-w-0">
                  <p className="truncate text-[11px] text-ink">{item.name}</p>
                  <p className="font-mono text-[10px] tabular-nums text-muted">{item.unit}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`font-mono text-[12px] tabular-nums ${low ? 'text-danger-ink' : 'text-ink'}`}>
                    {item.count}
                  </p>
                  {low && (
                    <span className="rounded-sm bg-danger-bg px-1 py-0.5 text-[9px] font-medium uppercase tracking-[0.05em] text-danger-ink">
                      Stok Rendah
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[10px] leading-relaxed text-muted">
          Ambang minimum <span className="font-mono tabular-nums">{STOCK_THRESHOLD}</span> unit per item.
        </p>
      </aside>

      <ToastHost />
    </div>
  );
}
